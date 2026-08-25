import { useEffect, useRef, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { openPath } from "@/lib/open";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  Clapperboard,
  Boxes,
  Wand2,
  Play,
  Square,
  Film,
  FolderOpen,
  RefreshCw,
  AlertCircle,
  Video,
  ShieldAlert,
  ExternalLink,
} from "lucide-react";
import { useStore } from "@/store/useStore";
import { proc, onProcOutput, onProcExit, detectLocalUrl } from "@/lib/proc";
import { clsx } from "@/lib/clsx";
import { MascotPixel } from "./MascotPixel";
import { useMascotTone } from "@/lib/useMascot";

type Tab = "video" | "web" | "referencia";

export function StudioView() {
  const [tab, setTab] = useState<Tab>("video");
  const cwd = useStore((s) => s.cwd);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-1 border-b border-line bg-base px-4 py-2">
        <div className="flex gap-1 rounded-DEFAULT border border-line bg-elevated p-0.5">
          <TabButton active={tab === "video"} onClick={() => setTab("video")}>
            <Clapperboard className="h-3.5 w-3.5" /> Vídeo (Remotion)
          </TabButton>
          <TabButton active={tab === "web"} onClick={() => setTab("web")}>
            <Boxes className="h-3.5 w-3.5" /> Web 3D
          </TabButton>
          <TabButton active={tab === "referencia"} onClick={() => setTab("referencia")}>
            <Video className="h-3.5 w-3.5" /> Referência de vídeo
          </TabButton>
        </div>
      </div>

      {!cwd ? (
        <NoCwd />
      ) : tab === "video" ? (
        <VideoTab cwd={cwd} />
      ) : tab === "web" ? (
        <WebTab cwd={cwd} />
      ) : (
        <ReferenceTab cwd={cwd} />
      )}
    </div>
  );
}

function NoCwd() {
  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <div className="flex max-w-md items-start gap-2.5 rounded-lg border border-warn/30 bg-warn/10 p-3 text-sm text-warn">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          Escolha um <span className="font-medium">diretório de trabalho</span> no
          topo. É onde o Claude vai criar o projeto e de onde o preview/render
          rodam.
        </span>
      </div>
    </div>
  );
}

// Hook que gerencia um processo (preview/render/dev).
function useManagedProcess() {
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [url, setUrl] = useState<string | null>(null);
  const [exitCode, setExitCode] = useState<number | null | undefined>(undefined);
  const idRef = useRef<string | null>(null);

  useEffect(() => {
    let un1: (() => void) | undefined;
    let un2: (() => void) | undefined;
    void onProcOutput((p) => {
      if (p.id !== idRef.current) return;
      setLog((l) => [...l.slice(-400), p.line]);
      const u = detectLocalUrl(p.line);
      if (u) setUrl(u);
    }).then((u) => (un1 = u));
    void onProcExit((p) => {
      if (p.id !== idRef.current) return;
      setRunning(false);
      setExitCode(p.code);
    }).then((u) => (un2 = u));
    return () => {
      un1?.();
      un2?.();
    };
  }, []);

  async function start(program: string, args: string[], cwd: string, label: string) {
    setLog([]);
    setUrl(null);
    setExitCode(undefined);
    const id = await proc.start(program, args, cwd, label);
    idRef.current = id;
    setRunning(true);
  }

  async function stop() {
    if (idRef.current) await proc.stop(idRef.current);
    setRunning(false);
  }

  return { running, log, url, exitCode, start, stop };
}

function VideoTab({ cwd }: { cwd: string }) {
  const send = useStore((s) => s.send);
  const setView = useStore((s) => s.setView);
  const [theme, setTheme] = useState("");
  const [duration, setDuration] = useState("15");
  const [scenes, setScenes] = useState("3");
  const [palette, setPalette] = useState("");
  const [track, setTrack] = useState("");
  const [videoPath, setVideoPath] = useState<string | null>(null);

  const preview = useManagedProcess();
  const render = useManagedProcess();

  useEffect(() => {
    if (render.exitCode === 0) {
      setVideoPath(`${cwd}/out/video.mp4`);
    }
  }, [render.exitCode, cwd]);

  function generate() {
    const prompt = `Crie um projeto Remotion (React + TypeScript) completo NESTA PASTA, pronto para preview e render.

Tema: ${theme || "(defina algo apropriado)"}
Duração: ${duration} segundos
Número de cenas: ${scenes}
Paleta: ${palette || "(escolha uma paleta coerente)"}
Trilha/estilo de áudio: ${track || "(opcional)"}

Requisitos:
- Configure o Remotion com fps 30 e a duração total em frames correspondente aos ${duration}s.
- Crie ${scenes} cenas como componentes separados, com tipografia animada (entradas/saídas suaves via interpolate/spring), respeitando a paleta.
- Garanta que \`npx remotion studio\` abra o preview e que \`npx remotion render\` gere o arquivo em out/video.mp4.
- Instale as dependências necessárias (npm install).
- Use o especialista de vídeo e a skill video-remotion, se disponíveis.

Ao final, confirme os comandos exatos de preview e de render.`;
    void send(prompt);
    setView("chat");
  }

  return (
    <div className="flex min-h-0 flex-1">
      {/* Painel de controle */}
      <div className="w-80 shrink-0 overflow-y-auto border-r border-line p-4">
        <p className="mb-3 text-xs leading-relaxed text-faint">
          Descreva o vídeo, deixe o Claude gerar o projeto Remotion, e use o
          preview/render aqui dentro.
        </p>
        <LabeledInput label="Tema" value={theme} onChange={setTheme} placeholder="Lançamento do produto X" />
        <div className="grid grid-cols-2 gap-2">
          <LabeledInput label="Duração (s)" value={duration} onChange={setDuration} />
          <LabeledInput label="Cenas" value={scenes} onChange={setScenes} />
        </div>
        <LabeledInput label="Paleta" value={palette} onChange={setPalette} placeholder="preto, ciano, off-white" />
        <LabeledInput label="Trilha / estilo" value={track} onChange={setTrack} placeholder="eletrônico minimalista" />

        <button className="btn-accent mt-2 w-full" onClick={generate}>
          <Wand2 className="h-3.5 w-3.5" />
          Gerar projeto com o Claude
        </button>

        <div className="my-4 border-t border-line" />

        <div className="space-y-2">
          {preview.running ? (
            <button className="btn-danger w-full" onClick={() => void preview.stop()}>
              <Square className="h-3.5 w-3.5 fill-current" />
              Parar preview
            </button>
          ) : (
            <button
              className="btn-subtle w-full"
              onClick={() =>
                void preview.start("npx", ["remotion", "studio", "--port", "3000"], cwd, "Remotion Studio")
              }
            >
              <Play className="h-3.5 w-3.5" />
              Iniciar preview (Studio)
            </button>
          )}
          {render.running ? (
            <button className="btn-danger w-full" onClick={() => void render.stop()}>
              <Square className="h-3.5 w-3.5 fill-current" />
              Cancelar render
            </button>
          ) : (
            <button
              className="btn-subtle w-full"
              onClick={() =>
                void render.start("npx", ["remotion", "render", "--output", "out/video.mp4"], cwd, "Render")
              }
            >
              <Film className="h-3.5 w-3.5" />
              Renderizar .mp4
            </button>
          )}
        </div>

        <ProcessLog lines={[...preview.log, ...render.log]} />
      </div>

      {/* Preview */}
      <div className="min-w-0 flex-1 bg-[#070707] p-4">
        {videoPath ? (
          <div className="flex h-full flex-col">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs text-muted">Vídeo renderizado</span>
              <button className="btn-ghost h-7" onClick={() => void openPath(`${cwd}/out`)}>
                <FolderOpen className="h-3.5 w-3.5" />
                Abrir pasta
              </button>
            </div>
            <video
              key={videoPath}
              src={convertFileSrc(videoPath)}
              controls
              className="min-h-0 flex-1 rounded-lg border border-line bg-black"
            />
          </div>
        ) : preview.url ? (
          <iframe
            title="Remotion Studio"
            src={preview.url}
            className="h-full w-full rounded-lg border border-line bg-white"
          />
        ) : (
          <PreviewEmpty
            label={
              preview.running
                ? "Iniciando o Remotion Studio…"
                : "Gere o projeto e inicie o preview para ver aqui."
            }
          />
        )}
      </div>
    </div>
  );
}

function WebTab({ cwd }: { cwd: string }) {
  const send = useStore((s) => s.send);
  const setView = useStore((s) => s.setView);
  const [theme, setTheme] = useState("");
  const [description, setDescription] = useState("");
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const dev = useManagedProcess();

  function generate() {
    const prompt = `Crie um site interativo com FUNDO 3D ANIMADO nesta pasta, em site/index.html, totalmente self-contained (Three.js via CDN), pronto para abrir no navegador.

Tema/estilo: ${theme || "(escolha um estilo premium e coerente)"}
Descrição: ${description || "uma landing page com hero, título e CTA"}

Requisitos:
- Um único arquivo site/index.html com HTML + CSS + JS, carregando Three.js por CDN.
- Fundo 3D animado e performático (requestAnimationFrame, dispose correto), respeitando prefers-reduced-motion com fallback estático.
- Conteúdo legível sobre o fundo (hero com título e CTA), responsivo.
- Use o especialista web-interativa-3d e a skill correspondente, se disponíveis.

Ao final, confirme que site/index.html foi criado.`;
    void send(prompt);
    setView("chat");
  }

  function loadPreview() {
    // Cache-bust para refletir mudanças no arquivo.
    const url = convertFileSrc(`${cwd}/site/index.html`) + `?t=${Date.now()}`;
    setPreviewSrc(url);
  }

  return (
    <div className="flex min-h-0 flex-1">
      <div className="w-80 shrink-0 overflow-y-auto border-r border-line p-4">
        <p className="mb-3 text-xs leading-relaxed text-faint">
          O Claude gera um site com fundo 3D em <span className="font-mono">site/index.html</span>.
          Veja o preview ao vivo ao lado.
        </p>
        <LabeledInput label="Tema / estilo" value={theme} onChange={setTheme} placeholder="dark-tech, cinematográfico" />
        <LabeledTextarea
          label="Descrição"
          value={description}
          onChange={setDescription}
          placeholder="Landing de um app de IA, com partículas animadas e CTA."
        />

        <button className="btn-accent mt-2 w-full" onClick={generate}>
          <Wand2 className="h-3.5 w-3.5" />
          Gerar site com o Claude
        </button>

        <div className="my-4 border-t border-line" />

        <div className="space-y-2">
          <button className="btn-subtle w-full" onClick={loadPreview}>
            <RefreshCw className="h-3.5 w-3.5" />
            Carregar / atualizar preview
          </button>
          {dev.running ? (
            <button className="btn-danger w-full" onClick={() => void dev.stop()}>
              <Square className="h-3.5 w-3.5 fill-current" />
              Parar dev server
            </button>
          ) : (
            <button
              className="btn-ghost w-full"
              onClick={() => void dev.start("npm", ["run", "dev"], cwd, "Dev server")}
              title="Para projetos com bundler (Vite etc.)"
            >
              <Play className="h-3.5 w-3.5" />
              Iniciar dev server (opcional)
            </button>
          )}
          <button className="btn-ghost w-full" onClick={() => void openPath(`${cwd}/site`)}>
            <FolderOpen className="h-3.5 w-3.5" />
            Abrir pasta do site
          </button>
        </div>

        <ProcessLog lines={dev.log} />
      </div>

      <div className="min-w-0 flex-1 bg-[#070707] p-4">
        {dev.url ? (
          <iframe
            title="Dev server"
            src={dev.url}
            className="h-full w-full rounded-lg border border-line bg-white"
          />
        ) : previewSrc ? (
          <iframe
            title="Preview do site"
            src={previewSrc}
            className="h-full w-full rounded-lg border border-line bg-white"
          />
        ) : (
          <PreviewEmpty label="Gere o site e clique em “Carregar preview”." />
        )}
      </div>
    </div>
  );
}

// Aba "Referência de vídeo": colar URL (ou escolher um arquivo local) → o Claude
// ASSISTE ao vídeo de verdade pela skill `watch` (plugin claude-video: yt-dlp +
// ffmpeg extraem frames + transcrição) e grava a análise técnica em
// `referencias/<slug>/` do projeto. A lista do que já entrou fica por projeto.

type CapturedRef = { url: string; slug: string; focus: string; at: number };

const FOCUS_OPTIONS = ["Layout", "Motion", "Estrutura", "Transições"];

function refsKey(cwd: string) {
  return `mb:videorefs:${cwd}`;
}

function loadRefs(cwd: string): CapturedRef[] {
  try {
    return JSON.parse(localStorage.getItem(refsKey(cwd)) || "[]");
  } catch {
    return [];
  }
}

// Slug curto e estável a partir da URL (usado como nome de pasta da referência).
function slugFromUrl(url: string): string {
  const base = url
    .replace(/^https?:\/\//, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  return (base || "video").slice(0, 48);
}

function ReferenceTab({ cwd }: { cwd: string }) {
  const sendInNewChat = useStore((s) => s.sendInNewChat);
  const [url, setUrl] = useState("");
  const [focus, setFocus] = useState<string[]>([...FOCUS_OPTIONS]);
  const [notes, setNotes] = useState("");
  const [refs, setRefs] = useState<CapturedRef[]>(() => loadRefs(cwd));

  useEffect(() => {
    setRefs(loadRefs(cwd));
  }, [cwd]);

  function toggleFocus(f: string) {
    setFocus((cur) => (cur.includes(f) ? cur.filter((x) => x !== f) : [...cur, f]));
  }

  const u0 = url.trim();
  const valid =
    /^https?:\/\/\S+$/i.test(u0) ||
    /\.(mp4|mov|mkv|webm|avi|m4v)$/i.test(u0);

  async function pickLocal() {
    const picked = await openDialog({
      multiple: false,
      directory: false,
      filters: [{ name: "Vídeo", extensions: ["mp4", "mov", "mkv", "webm", "avi", "m4v"] }],
    }).catch(() => null);
    if (typeof picked === "string") setUrl(picked);
  }

  function capture() {
    const u = url.trim();
    if (!valid) return;
    const slug = slugFromUrl(u);
    const focusLabel = focus.length ? focus.join(", ") : "geral (layout, motion, estrutura, transições)";

    const prompt = `Quero usar este vídeo como REFERÊNCIA TÉCNICA do meu projeto (não para copiar o conteúdo).

Vídeo: ${u}
Foco da análise: ${focusLabel}
${notes.trim() ? `Observações: ${notes.trim()}\n` : ""}
Passo 1 — ASSISTA ao vídeo de verdade usando a skill \`watch\` (do plugin claude-video): ela baixa o vídeo, extrai os frames e a transcrição e te entrega as imagens. Se for uma URL, passe a URL; se for um arquivo local, passe o caminho.

Passo 2 — Com base no que VOCÊ VIU (frames + transcrição), escreva uma análise técnica focada em: ${focusLabel}. Cubra ritmo/timing, layout e composição, tipografia, paleta/cor, motion e transições, estrutura/roteiro, e o que faz o vídeo funcionar — sempre citando os timestamps relevantes.

Passo 3 — Salve em \`referencias/${slug}/\` deste projeto: a análise em \`REFERENCIA.md\` e, se houver, a transcrição em \`transcript.md\`. Trate o material como contexto de referência do projeto atual.

Limites: use apenas como referência técnica; não reproduza/recrie conteúdo protegido por direitos autorais; respeite os Termos de cada plataforma.

Ao final, liste o que entrou: quantos frames você viu, se houve transcrição e o caminho do REFERENCIA.md.`;

    // Registra "o que entrou" para este projeto.
    const entry: CapturedRef = { url: u, slug, focus: focusLabel, at: Date.now() };
    const next = [entry, ...refs.filter((r) => r.slug !== slug)].slice(0, 20);
    setRefs(next);
    try {
      localStorage.setItem(refsKey(cwd), JSON.stringify(next));
    } catch {
      /* sem persistência: segue só na sessão */
    }

    // Abre um chat novo (a análise traz muitos frames; não polui conversa antiga).
    void sendInNewChat(prompt, `Referência de vídeo — ${slug}`);
  }

  function forget(slug: string) {
    const next = refs.filter((r) => r.slug !== slug);
    setRefs(next);
    try {
      localStorage.setItem(refsKey(cwd), JSON.stringify(next));
    } catch {
      /* ignora */
    }
  }

  return (
    <div className="flex min-h-0 flex-1">
      {/* Painel de controle */}
      <div className="w-80 shrink-0 overflow-y-auto border-r border-line p-4">
        <p className="mb-3 text-xs leading-relaxed text-faint">
          Cole a URL de um vídeo (YouTube, Instagram, TikTok…) ou escolha um
          arquivo local. O Claude <span className="text-muted">assiste</span> ao
          vídeo (frames + transcrição) e grava a análise como referência do
          projeto.
        </p>
        <LabeledInput
          label="URL do vídeo (ou arquivo local)"
          value={url}
          onChange={setUrl}
          placeholder="https://youtube.com/watch?v=…"
        />
        <button
          className="btn-ghost mb-3 -mt-1 h-7 text-xs"
          onClick={() => void pickLocal()}
        >
          <FolderOpen className="h-3.5 w-3.5" />
          Escolher arquivo local…
        </button>

        <span className="mb-1 mt-1 block text-xs text-muted">Foco da análise</span>
        <div className="mb-3 flex flex-wrap gap-1.5">
          {FOCUS_OPTIONS.map((f) => (
            <button
              key={f}
              onClick={() => toggleFocus(f)}
              className={clsx(
                "rounded-full border px-2.5 py-1 text-xs transition-colors",
                focus.includes(f)
                  ? "border-accent/40 bg-accent/10 text-accent"
                  : "border-line bg-elevated text-muted hover:text-ink",
              )}
            >
              {f}
            </button>
          ))}
        </div>

        <LabeledTextarea
          label="Observações (opcional)"
          value={notes}
          onChange={setNotes}
          placeholder="Ex.: foco na transição de abertura e no kerning dos títulos."
        />

        <button className="btn-accent mt-2 w-full" disabled={!valid} onClick={capture}>
          <Wand2 className="h-3.5 w-3.5" />
          Capturar referência
        </button>

        {/* Limites (sempre visíveis) */}
        <div className="mt-4 flex items-start gap-2 rounded-DEFAULT border border-warn/25 bg-warn/5 p-2.5 text-[11px] leading-relaxed text-warn/90">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Uso só como referência técnica — sem reproduzir conteúdo protegido por
            direitos autorais. Respeite os Termos de cada plataforma.
          </span>
        </div>
      </div>

      {/* O que entrou */}
      <div className="min-w-0 flex-1 overflow-y-auto bg-[#070707] p-4">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-xs text-muted">Referências do projeto</span>
          {refs.length > 0 && (
            <button className="btn-ghost h-7" onClick={() => void openPath(`${cwd}/referencias`)}>
              <FolderOpen className="h-3.5 w-3.5" />
              Abrir pasta
            </button>
          )}
        </div>

        {refs.length === 0 ? (
          <PreviewEmpty label="Cole uma URL e capture para o vídeo virar referência do projeto." />
        ) : (
          <div className="space-y-2">
            {refs.map((r) => (
              <div
                key={r.slug}
                className="flex items-start gap-3 rounded-lg border border-line bg-surface p-3"
              >
                <Video className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-ink" title={r.url}>
                    {r.url}
                  </p>
                  <p className="mt-0.5 text-[11px] text-faint">
                    Foco: {r.focus} · <span className="font-mono">referencias/{r.slug}</span>
                  </p>
                  <div className="mt-2 flex gap-3">
                    <button
                      className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-ink"
                      onClick={() => void openPath(`${cwd}/referencias/${r.slug}`)}
                    >
                      <FolderOpen className="h-3 w-3" /> Abrir
                    </button>
                    <button
                      className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-ink"
                      onClick={() => void openPath(r.url)}
                    >
                      <ExternalLink className="h-3 w-3" /> Fonte
                    </button>
                    <button
                      className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-danger"
                      onClick={() => forget(r.slug)}
                    >
                      Remover
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// --- Componentes auxiliares ---

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={clsx(
        "flex items-center gap-1.5 rounded px-3 py-1 text-xs transition-colors",
        active ? "bg-overlay text-ink" : "text-muted hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}

const inputCls =
  "w-full rounded-DEFAULT border border-line bg-elevated px-2.5 py-1.5 text-sm text-ink placeholder:text-faint focus:border-accent focus:outline-none";

function LabeledInput({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="mb-2 block">
      <span className="mb-1 block text-xs text-muted">{label}</span>
      <input
        className={inputCls}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
    </label>
  );
}

function LabeledTextarea({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="mb-2 block">
      <span className="mb-1 block text-xs text-muted">{label}</span>
      <textarea
        className={clsx(inputCls, "min-h-[80px] resize-y")}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
    </label>
  );
}

function ProcessLog({ lines }: { lines: string[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [lines]);
  if (lines.length === 0) return null;
  return (
    <div
      ref={ref}
      className="mt-4 max-h-48 overflow-y-auto rounded-DEFAULT border border-line bg-[#0c0c0c] p-2 font-mono text-[10px] leading-relaxed text-muted"
    >
      {lines.map((l, i) => (
        <div key={i} className="whitespace-pre-wrap break-all">
          {l}
        </div>
      ))}
    </div>
  );
}

function PreviewEmpty({ label }: { label: string }) {
  const tone = useMascotTone();
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-line px-6 text-center text-sm text-faint">
      <div className="relative">
        <div className="absolute inset-0 -z-10 animate-glow-pulse rounded-full bg-accent/15 blur-2xl" />
        <div className="animate-float">
          <MascotPixel state="idle" tone={tone} interactive className="h-14 w-auto" />
        </div>
      </div>
      <p className="max-w-xs leading-relaxed">{label}</p>
    </div>
  );
}
