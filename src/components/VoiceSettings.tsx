import { useEffect, useMemo, useRef, useState } from "react";
import {
  Mic2,
  Download,
  Check,
  Loader2,
  Cpu,
  Zap,
  Play,
  AlertTriangle,
  RefreshCw,
  KeyRound,
  Square,
} from "lucide-react";
import { useStore } from "@/store/useStore";
import { clsx } from "@/lib/clsx";
import { ipc } from "@/lib/ipc";
import { getVoicesList } from "@/lib/speech";
import { Toggle } from "./Toggle";
import {
  voiceHealth,
  listVoices,
  downloadEngine,
  speak,
  cancel as cancelVoice,
  createDictation,
  getLastSttError,
  type VoiceHealth,
  type IDictation,
} from "@/lib/voice";

const TTS_ENGINES: { id: string; label: string; note: string; nonCommercial?: boolean }[] = [
  { id: "kokoro", label: "Kokoro", note: "Padrão · Apache 2.0 · roda em CPU" },
  { id: "xtts", label: "XTTS v2", note: "Alta qualidade + clonagem · usa a GPU", nonCommercial: true },
  { id: "piper", label: "Piper", note: "Fallback ultraleve · MIT" },
];

const WHISPER_MODELS = ["tiny", "base", "small", "medium", "large-v3"];

export function VoiceSettings() {
  const settings = useStore((s) => s.settings);
  const saveSetting = useStore((s) => s.saveSetting);

  const provider = settings.voice_provider || "webspeech";
  const engine = settings.voice_engine || "kokoro";
  const speed = parseFloat(settings.voice_speed || "1") || 1;

  const [health, setHealth] = useState<VoiceHealth | null>(null);
  const [healthErr, setHealthErr] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [voices, setVoices] = useState<{ id: string; label: string }[]>([]);
  const [download, setDownload] = useState<{ pct: number; label: string } | null>(null);

  async function refreshHealth() {
    setChecking(true);
    setHealthErr(null);
    try {
      const h = await voiceHealth();
      setHealth(h);
    } catch (e) {
      setHealthErr(String(e instanceof Error ? e.message : e));
      setHealth(null);
    } finally {
      setChecking(false);
    }
  }

  useEffect(() => {
    if (provider === "local") void refreshHealth();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider]);

  useEffect(() => {
    if (provider !== "local") return;
    listVoices(engine)
      .then(setVoices)
      .catch(() => setVoices([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, provider, health]);

  const engineInfo = health?.engines?.[engine];

  async function runDownload(target: string) {
    setDownload({ pct: 0, label: "Iniciando…" });
    try {
      await downloadEngine(target, (pct, label) => setDownload({ pct, label }));
      await refreshHealth();
    } catch (e) {
      setHealthErr(String(e instanceof Error ? e.message : e));
    } finally {
      setDownload(null);
    }
  }

  return (
    <div className="surface rounded-lg p-4">
      <div className="mb-3 flex items-center gap-2">
        <Mic2 className="h-4 w-4 text-accent" />
        <h3 className="text-sm font-semibold text-ink">Voz</h3>
        <span className="rounded-full border border-line bg-elevated px-2 py-0.5 text-[10px] text-faint">
          ditar e ouvir em pt-br
        </span>
      </div>
      <p className="mb-3 text-xs text-muted">
        Fale com o app (ditado) e ouça as respostas em voz. O modo{" "}
        <span className="text-ink">Navegador</span> funciona sem instalar nada e
        usa as vozes do Windows; o ditado é transcrito por nuvem (Whisper). O modo{" "}
        <span className="text-ink">Sidecar local</span> é 100% offline, mas exige
        instalar o Python e os modelos.
      </p>

      {/* Provider: Web Speech (padrão) vs sidecar local */}
      <div className="mb-3 grid grid-cols-2 gap-2">
        <ProviderCard
          active={provider === "webspeech"}
          title="Navegador (recomendado)"
          desc="Vozes do Windows + ditado por nuvem"
          onClick={() => void saveSetting("voice_provider", "webspeech")}
        />
        <ProviderCard
          active={provider === "local"}
          title="Sidecar local (avançado)"
          desc="Kokoro / XTTS / Piper + Whisper offline"
          onClick={() => void saveSetting("voice_provider", "local")}
        />
      </div>

      {provider === "webspeech" && <WebSpeechPanel />}

      {provider === "local" && (
        <>
          {/* Status do sidecar */}
          <div className="mb-3 flex items-start gap-2.5 rounded-DEFAULT border border-line bg-elevated p-3">
            {checking ? (
              <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-muted" />
            ) : health ? (
              health.device === "cuda" ? (
                <Zap className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
              ) : (
                <Cpu className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
              )
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
            )}
            <div className="min-w-0 flex-1">
              {health ? (
                <p className="text-xs text-ink">
                  Sidecar pronto · Python {health.python} ·{" "}
                  {health.device === "cuda" ? "GPU (CUDA)" : "CPU"}
                </p>
              ) : (
                <p className="text-xs text-muted">
                  {healthErr || "Sidecar de voz indisponível."}
                </p>
              )}
              {healthErr && health && (
                <p className="mt-0.5 text-[11px] text-warn">{healthErr}</p>
              )}
            </div>
            <button className="btn-subtle h-8" onClick={() => void refreshHealth()} disabled={checking}>
              <RefreshCw className={checking ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"} />
              Verificar
            </button>
          </div>

          {/* Seletor de engine de TTS */}
          <label className="mb-1.5 block text-xs font-medium text-muted">Voz (TTS)</label>
          <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
            {TTS_ENGINES.map((e) => {
              const info = health?.engines?.[e.id];
              return (
                <button
                  key={e.id}
                  onClick={() => void saveSetting("voice_engine", e.id)}
                  className={clsx(
                    "rounded-DEFAULT border p-2.5 text-left transition-colors",
                    engine === e.id
                      ? "border-accent/50 bg-accent/10"
                      : "border-line bg-elevated hover:border-line-strong",
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-ink">{e.label}</span>
                    {info?.installed ? (
                      <Check className="h-3.5 w-3.5 text-success" />
                    ) : (
                      <span className="text-[10px] text-faint">não instalado</span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] leading-snug text-faint">{e.note}</p>
                </button>
              );
            })}
          </div>

          {/* Aviso de licença do XTTS */}
          {engine === "xtts" && (
            <p className="mb-3 flex items-start gap-1.5 rounded-DEFAULT border border-warn/30 bg-warn/5 p-2.5 text-[11px] text-warn">
              <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
              XTTS v2 tem licença CPML (Coqui Public Model License) —{" "}
              <span className="text-muted">uso pessoal/não-comercial</span>. Ok para você usar no
              seu PC.
            </p>
          )}

          {/* Instalar/baixar a engine selecionada */}
          {engineInfo && !engineInfo.installed && (
            <div className="mb-3 rounded-DEFAULT border border-line bg-elevated p-3">
              <p className="text-xs text-muted">
                Dependência ausente. No venv do sidecar rode:
              </p>
              <p className="mt-1 selectable font-mono text-[11px] text-ink">{engineInfo.install}</p>
            </div>
          )}
          {engineInfo?.installed && (
            <div className="mb-3">
              {download ? (
                <div>
                  <div className="mb-1 flex items-center justify-between text-[11px] text-muted">
                    <span>{download.label}</span>
                    <span>{Math.round(download.pct * 100)}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-overlay">
                    <div
                      className="h-full rounded-full bg-accent transition-all"
                      style={{ width: `${Math.max(4, download.pct * 100)}%` }}
                    />
                  </div>
                </div>
              ) : (
                <button className="btn-subtle h-8" onClick={() => void runDownload(engine)}>
                  {engineInfo.ready ? (
                    <Check className="h-3.5 w-3.5 text-success" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  {engineInfo.ready ? "Modelo pronto · rebaixar" : "Baixar o modelo (1ª vez)"}
                </button>
              )}
            </div>
          )}

          {/* Voz específica do engine */}
          {voices.length > 0 && (
            <div className="mb-3">
              <label className="mb-1.5 block text-xs font-medium text-muted">Timbre</label>
              <select
                value={settings.voice_voice || ""}
                onChange={(e) => void saveSetting("voice_voice", e.target.value)}
                className="w-full rounded-DEFAULT border border-line bg-elevated px-2.5 py-1.5 text-sm text-ink focus:border-line-strong focus:outline-none"
              >
                {voices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Modelo do Whisper (STT) */}
          <div className="mb-3">
            <label className="mb-1.5 block text-xs font-medium text-muted">
              Reconhecimento de fala (Whisper)
            </label>
            <select
              value={settings.voice_whisper_model || "small"}
              onChange={(e) => void saveSetting("voice_whisper_model", e.target.value)}
              className="w-full rounded-DEFAULT border border-line bg-elevated px-2.5 py-1.5 text-sm text-ink focus:border-line-strong focus:outline-none"
            >
              {WHISPER_MODELS.map((m) => (
                <option key={m} value={m}>
                  {m}
                  {m === "small" ? " (recomendado)" : ""}
                </option>
              ))}
            </select>
            {health?.engines?.whisper && !health.engines.whisper.installed && (
              <p className="mt-1 font-mono text-[11px] text-faint">
                {health.engines.whisper.install}
              </p>
            )}
          </div>

          {/* Caminho do Python (opcional) */}
          <div className="mb-3">
            <label className="mb-1.5 block text-xs font-medium text-muted">
              Python do sidecar (opcional)
            </label>
            <input
              defaultValue={settings.voice_python || ""}
              onBlur={(e) => void saveSetting("voice_python", e.target.value.trim())}
              placeholder="Deixe vazio para usar o Python do PATH (ou C:\caminho\python.exe)"
              className="w-full rounded-DEFAULT border border-line bg-elevated px-2.5 py-1.5 font-mono text-xs text-ink placeholder:text-faint focus:border-line-strong focus:outline-none"
            />
          </div>
        </>
      )}

      {/* Velocidade */}
      <div className="mb-3">
        <div className="mb-1 flex items-center justify-between">
          <label className="text-xs font-medium text-muted">Velocidade</label>
          <span className="font-mono text-[11px] text-faint">{speed.toFixed(2)}×</span>
        </div>
        <input
          type="range"
          min={0.5}
          max={2}
          step={0.05}
          value={speed}
          onChange={(e) => void saveSetting("voice_speed", e.target.value)}
          className="w-full accent-accent"
        />
      </div>

      {/* Leitura automática + teste */}
      <div className="space-y-2">
        <Toggle
          label="Ler as respostas em voz automaticamente"
          hint="Fala assim que os primeiros trechos da resposta chegam"
          checked={settings.tts_enabled === "true"}
          onChange={(v) => void saveSetting("tts_enabled", v ? "true" : "false")}
        />
        <div className="flex gap-2">
          <button
            className="btn-subtle h-8"
            onClick={() => {
              cancelVoice();
              speak("Olá! Eu sou o Mega Brain. Esta é a voz que vai ler as respostas para você.");
            }}
          >
            <Play className="h-3.5 w-3.5" />
            Testar voz
          </button>
          <button className="btn-ghost h-8" onClick={() => cancelVoice()}>
            Parar
          </button>
        </div>
      </div>
    </div>
  );
}

// Painel do modo "Navegador": escolha da voz (TTS) e ditado por nuvem (STT).
function WebSpeechPanel() {
  const settings = useStore((s) => s.settings);
  const saveSetting = useStore((s) => s.saveSetting);

  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [keyPresent, setKeyPresent] = useState<boolean | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [keyInput, setKeyInput] = useState("");
  const [test, setTest] = useState<{ on: boolean; text: string; err: string }>({
    on: false,
    text: "",
    err: "",
  });
  const dictRef = useRef<IDictation | null>(null);

  function refreshKey() {
    void ipc.sttKeyStatus().then(setKeyPresent).catch(() => setKeyPresent(false));
  }

  useEffect(() => {
    const load = () => setVoices(getVoicesList());
    load();
    window.speechSynthesis?.addEventListener?.("voiceschanged", load);
    refreshKey();
    return () =>
      window.speechSynthesis?.removeEventListener?.("voiceschanged", load);
  }, []);

  // Vozes pt-br primeiro, depois o resto em ordem alfabética.
  const sorted = useMemo(() => {
    return [...voices].sort((a, b) => {
      const pa = a.lang?.toLowerCase().startsWith("pt") ? 0 : 1;
      const pb = b.lang?.toLowerCase().startsWith("pt") ? 0 : 1;
      return pa - pb || a.name.localeCompare(b.name);
    });
  }, [voices]);

  async function saveKey() {
    await saveSetting("groq_api_key", keyInput.trim());
    setKeyInput("");
    setShowKey(false);
    refreshKey();
  }

  function toggleTest() {
    if (test.on) {
      dictRef.current?.stop();
      return;
    }
    setTest({ on: true, text: "", err: "" });
    const d = createDictation();
    dictRef.current = d;
    d.start(
      (partial) => setTest((t) => ({ ...t, text: partial })),
      (final) =>
        setTest({ on: false, text: final, err: final ? "" : getLastSttError() }),
    );
  }

  return (
    <div className="mb-3 space-y-3">
      {/* Voz (TTS) — vozes do sistema */}
      <div>
        <label className="mb-1.5 block text-xs font-medium text-muted">
          Voz da leitura (TTS)
        </label>
        {sorted.length > 0 ? (
          <select
            value={settings.voice_webspeech_voice || ""}
            onChange={(e) => void saveSetting("voice_webspeech_voice", e.target.value)}
            className="w-full rounded-DEFAULT border border-line bg-elevated px-2.5 py-1.5 text-sm text-ink focus:border-line-strong focus:outline-none"
          >
            <option value="">Automática (melhor pt-br)</option>
            {sorted.map((v) => (
              <option key={v.name} value={v.name}>
                {v.name} · {v.lang}
              </option>
            ))}
          </select>
        ) : (
          <p className="text-[11px] text-faint">
            Nenhuma voz detectada no sistema. Instale vozes em Configurações do
            Windows → Hora e Idioma → Fala.
          </p>
        )}
        <p className="mt-1 text-[11px] text-faint">
          {sorted.length} {sorted.length === 1 ? "voz" : "vozes"} disponíveis. Dá
          para instalar mais vozes pt-br no Windows.
        </p>
      </div>

      {/* Ditado (STT) por nuvem */}
      <div className="rounded-DEFAULT border border-line bg-elevated p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm text-ink">
            <KeyRound className="h-4 w-4 text-accent" />
            Ditado por nuvem (Whisper)
            {keyPresent === true ? (
              <span className="rounded-full border border-success/30 bg-success/10 px-2 py-0.5 text-[10px] text-success">
                chave OK
              </span>
            ) : keyPresent === false ? (
              <span className="rounded-full border border-warn/30 bg-warn/10 px-2 py-0.5 text-[10px] text-warn">
                sem chave
              </span>
            ) : null}
          </div>
          <button className="btn-ghost h-7 text-xs" onClick={() => setShowKey((v) => !v)}>
            {keyPresent ? "Trocar chave" : "Adicionar chave"}
          </button>
        </div>
        <p className="mt-1.5 text-[11px] leading-relaxed text-faint">
          O microfone é gravado e transcrito por uma API Whisper (Groq, rápida e
          com plano gratuito generoso). Pegue uma chave grátis em{" "}
          <span className="font-mono text-muted">console.groq.com/keys</span> e
          cole abaixo — leva 1 minuto e o ditado passa a funcionar.
        </p>
        {showKey && (
          <div className="mt-2 flex items-center gap-2">
            <input
              type="password"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder="gsk_… (fica salva nas configurações)"
              className="w-full rounded-DEFAULT border border-line bg-base px-2.5 py-1.5 font-mono text-xs text-ink placeholder:text-faint focus:border-line-strong focus:outline-none"
            />
            <button className="btn-subtle h-8" onClick={() => void saveKey()}>
              Salvar
            </button>
          </div>
        )}

        {/* Teste do ditado */}
        <div className="mt-3 flex items-center gap-2">
          <button
            className={test.on ? "btn-danger h-8" : "btn-subtle h-8"}
            onClick={toggleTest}
          >
            {test.on ? (
              <>
                <Square className="h-3.5 w-3.5 fill-current" />
                Parar
              </>
            ) : (
              <>
                <Mic2 className="h-3.5 w-3.5" />
                Testar ditado
              </>
            )}
          </button>
          {test.text && <span className="text-xs text-muted">“{test.text}”</span>}
        </div>
        {test.err && (
          <p className="mt-2 flex items-start gap-1.5 text-[11px] text-danger">
            <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
            {test.err}
          </p>
        )}
      </div>
    </div>
  );
}

function ProviderCard({
  active,
  title,
  desc,
  onClick,
}: {
  active: boolean;
  title: string;
  desc: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={clsx(
        "rounded-DEFAULT border p-2.5 text-left transition-colors",
        active ? "border-accent/50 bg-accent/10" : "border-line bg-elevated hover:border-line-strong",
      )}
    >
      <div className="flex items-center justify-between">
        <span className="text-sm text-ink">{title}</span>
        {active && <Check className="h-3.5 w-3.5 text-accent" />}
      </div>
      <p className="mt-0.5 text-[11px] text-faint">{desc}</p>
    </button>
  );
}
