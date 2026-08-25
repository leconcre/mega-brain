import { useEffect, useState } from "react";
import { useStore } from "@/store/useStore";
import type { MascotState, MascotTone, MascotCostume } from "@/components/MascotPixel";

// Rastreamento de atividade compartilhado entre TODOS os mascotes: um único
// conjunto de listeners no window (instalado uma vez), em vez de um por
// instância do hook. Cada mascote só lê `lastActivity` no seu próprio intervalo.
let lastActivity = Date.now();
let activityInstalled = false;
function ensureActivityTracking() {
  if (activityInstalled || typeof window === "undefined") return;
  activityInstalled = true;
  const bump = () => {
    lastActivity = Date.now();
  };
  window.addEventListener("pointermove", bump, { passive: true });
  window.addEventListener("pointerdown", bump);
  window.addEventListener("keydown", bump);
}

// Decide a "expressão" do mascote a partir do estado real do app — assim
// qualquer mascote espalhado pela interface reage de forma consistente:
//   • pensando / trabalhando (rodando ferramentas) / falando enquanto responde
//   • curioso quando espera você aprovar algo (permissão/continuação)
//   • preocupado quando dá erro
//   • comemorando logo após terminar um turno com sucesso
//   • dormindo depois de um tempo ocioso (acorda ao mexer o mouse/teclar)
export function useMascotMood(): MascotState {
  const streaming = useStore((s) => s.streaming);
  const hasText = useStore((s) => !!s.live?.text);
  const liveError = useStore((s) => !!s.live?.error);
  const working = useStore((s) => !!s.live?.tools?.some((t) => t.result === undefined));
  const waiting = useStore((s) => !!s.pendingPermission || !!s.pendingApproval);
  const celebrateSeq = useStore((s) => s.celebrateSeq);
  const errorSeq = useStore((s) => s.errorSeq);

  // Reações de curta duração disparadas por eventos (contadores na store).
  const [flash, setFlash] = useState<MascotState | null>(null);

  useEffect(() => {
    if (celebrateSeq === 0) return;
    setFlash("celebrating");
    const t = setTimeout(() => setFlash(null), 1800);
    return () => clearTimeout(t);
  }, [celebrateSeq]);

  useEffect(() => {
    if (errorSeq === 0) return;
    setFlash("worried");
    const t = setTimeout(() => setFlash(null), 2800);
    return () => clearTimeout(t);
  }, [errorSeq]);

  // Humor "base" (sem considerar o sono).
  let base: MascotState;
  if (streaming) {
    if (liveError) base = "worried";
    else if (waiting) base = "curious";
    else if (working) base = "working";
    else base = hasText ? "talking" : "thinking";
  } else if (flash) {
    base = flash;
  } else if (liveError) {
    base = "worried";
  } else if (waiting) {
    base = "curious";
  } else {
    base = "idle";
  }

  // Sono: só quando ocioso por mais de ~14s sem interação do usuário.
  const [asleep, setAsleep] = useState(false);
  useEffect(() => {
    ensureActivityTracking();
    if (base !== "idle") {
      setAsleep(false);
      return;
    }
    const id = setInterval(() => {
      setAsleep(Date.now() - lastActivity > 14000);
    }, 1000);
    return () => clearInterval(id);
  }, [base]);

  if (base === "idle" && asleep) return "sleeping";
  return base;
}

// Roupinha do mês quando o modo sazonal está ligado (estações pelo hemisfério
// sul / Brasil): dezembro = Natal, verão (jan–mar) = praia, inverno (jun–ago) =
// agasalhado, e surfe no resto do ano.
function seasonalCostume(): MascotCostume {
  const m = new Date().getMonth(); // 0 = janeiro
  if (m === 11) return "candy"; // dezembro: Natal
  if (m <= 2) return "summer"; // jan–mar: verão
  if (m >= 5 && m <= 7) return "winter"; // jun–ago: inverno
  return "surf"; // demais meses
}

// Roupinha ativa do mascote: respeita o modo sazonal automático; senão usa a
// escolha manual salva no Guarda-roupa. Centralizado aqui para que todos os
// mascotes do app fiquem em sincronia.
export function useMascotCostume(): MascotCostume {
  const seasonal = useStore((s) => s.settings.mascot_costume_seasonal === "true");
  const manual = useStore(
    (s) => s.settings.mascot_costume as MascotCostume | undefined,
  );
  if (seasonal) return seasonalCostume();
  return manual ?? "none";
}

// Skin do mascote conforme o modelo selecionado (Fable = rosa, Opus = violeta,
// Haiku = âmbar, Sonnet/demais = teal padrão).
export function useMascotTone(): MascotTone {
  const model = useStore((s) => s.model.toLowerCase());
  if (model.includes("fable")) return "rose";
  if (model.includes("opus")) return "violet";
  if (model.includes("haiku")) return "amber";
  return "teal";
}

// Texto curto pt-BR do que o Claude está fazendo agora — para uma "status line".
const TOOL_LABELS: { match: RegExp; label: string }[] = [
  { match: /bash|shell|terminal|exec/i, label: "Executando comando" },
  { match: /read|cat|open/i, label: "Lendo arquivos" },
  { match: /edit|write|update|str_replace|apply/i, label: "Editando arquivos" },
  { match: /glob|grep|search|find/i, label: "Procurando no código" },
  { match: /web|fetch|http|url/i, label: "Pesquisando na web" },
  { match: /task|agent/i, label: "Coordenando subtarefas" },
];

// Toca sons de feedback (chime ao concluir, thud ao errar) quando a config
// `sound_enabled` está ligada. Pensado para ser montado uma vez no App.
export function useFeedbackSounds() {
  const celebrateSeq = useStore((s) => s.celebrateSeq);
  const errorSeq = useStore((s) => s.errorSeq);
  const enabled = useStore((s) => s.settings.sound_enabled === "true");

  useEffect(() => {
    if (!enabled || celebrateSeq === 0) return;
    void import("@/lib/sound").then((m) => m.playChime());
  }, [celebrateSeq, enabled]);

  useEffect(() => {
    if (!enabled || errorSeq === 0) return;
    void import("@/lib/sound").then((m) => m.playThud());
  }, [errorSeq, enabled]);
}

export function useActivityLabel(): string | null {
  const streaming = useStore((s) => s.streaming);
  const hasText = useStore((s) => !!s.live?.text);
  const runningTool = useStore((s) =>
    s.live?.tools?.find((t) => t.result === undefined)?.name ?? null,
  );
  const waiting = useStore((s) => !!s.pendingPermission || !!s.pendingApproval);

  if (!streaming && !waiting) return null;
  if (waiting) return "Aguardando sua aprovação";
  if (runningTool) {
    const hit = TOOL_LABELS.find((l) => l.match.test(runningTool));
    return hit ? hit.label : `Usando ${runningTool}`;
  }
  if (hasText) return "Escrevendo a resposta";
  return "Pensando";
}
