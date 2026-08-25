import { useEffect, useRef, useState, memo } from "react";
import {
  BrainCircuit,
  User,
  AlertCircle,
  AlertTriangle,
  FolderOpen,
  Brain,
  Target,
  Rocket,
  Clapperboard,
  BarChart3,
  ArrowUpRight,
  X,
  RefreshCw,
  Pencil,
  Undo2,
} from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import { ipc } from "@/lib/ipc";
import { useStore, type View } from "@/store/useStore";
import type { Message, ToolCallView } from "@/lib/types";
import { Markdown } from "./Markdown";
import { ToolCallCard } from "./ToolCallCard";
import { Composer } from "./Composer";
import { PermissionRequestBanner } from "./PermissionRequestBanner";
import { ApprovalBanner } from "./ApprovalBanner";
import { MascotPixel } from "./MascotPixel";
import { useMascotMood, useMascotTone, useActivityLabel } from "@/lib/useMascot";

export function ChatView() {
  const messages = useStore((s) => s.messages);
  const live = useStore((s) => s.live);
  const streaming = useStore((s) => s.streaming);
  const turnError = useStore((s) => s.turnError);
  const scrollRef = useRef<HTMLDivElement>(null);
  // "Grudar no fim": só auto-rola se o usuário já está perto do fim — rolar
  // para cima durante o streaming não pode ser desfeito a cada token.
  const stickRef = useRef(true);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [messages, live, turnError]);

  // Mostra a tela de boas-vindas em qualquer conversa vazia (inclusive logo após
  // "Nova conversa"), não só quando nenhuma conversa está selecionada.
  const empty = messages.length === 0 && !streaming && !live && !turnError;

  return (
    <div className="flex h-full flex-col">
      <div
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stickRef.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        {empty ? (
          <EmptyState />
        ) : (
          <div className="mx-auto max-w-3xl px-4 py-6">
            {messages.map((m) => (
              <RenderedMessage key={m.id} message={m} />
            ))}

            {streaming && live && <LiveBlock />}

            {/* Erro do turno: persiste na tela até o próximo envio. */}
            {!streaming && turnError && <TurnErrorBanner message={turnError} />}

            {/* Ações sobre o último turno (regenerar, editar, reverter). */}
            {!streaming && <TurnActions />}
          </div>
        )}
      </div>

      <div className="px-4">
        <div className="mx-auto max-w-3xl">
          <NoCwdWarning />
          <ApprovalBanner />
          <PermissionRequestBanner />
        </div>
      </div>
      <Composer />
    </div>
  );
}

// Ações sobre o último turno: regenerar a resposta, editar a última mensagem e
// reverter (via git) os arquivos que o turno alterou. Aparece discreta abaixo
// da conversa quando não há streaming.
function TurnActions() {
  const messages = useStore((s) => s.messages);
  const activeId = useStore((s) => s.activeId);
  const cwd = useStore((s) => s.cwd);
  const regenerateLast = useStore((s) => s.regenerateLast);
  const prefillComposer = useStore((s) => s.prefillComposer);
  const soundEnabled = useStore((s) => s.settings.sound_enabled === "true");

  const lastUser = [...messages].reverse().find((m) => m.role === "user");
  const [changes, setChanges] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [reverting, setReverting] = useState(false);
  const [resultMsg, setResultMsg] = useState<string | null>(null);

  // Quais arquivos o último turno alterou? (some quando não houve alteração)
  useEffect(() => {
    setConfirming(false);
    setResultMsg(null);
    if (!activeId || !cwd || messages.length === 0) {
      setChanges([]);
      return;
    }
    let alive = true;
    void ipc
      .listTurnChanges(activeId)
      .then((files) => alive && setChanges(files))
      .catch(() => alive && setChanges([]));
    return () => {
      alive = false;
    };
  }, [activeId, cwd, messages.length]);

  async function doRevert() {
    if (!activeId || reverting) return;
    setReverting(true);
    try {
      const out = await ipc.revertLastTurn(activeId);
      const parts: string[] = [];
      if (out.reverted.length)
        parts.push(
          `${out.reverted.length} arquivo${out.reverted.length === 1 ? "" : "s"} revertido${out.reverted.length === 1 ? "" : "s"}`,
        );
      if (out.failed.length)
        parts.push(
          out.failed.length === 1
            ? "1 não pôde ser revertido"
            : `${out.failed.length} não puderam ser revertidos`,
        );
      setResultMsg(parts.join(" · ") || "Nada para reverter.");
      setChanges([]);
      if (soundEnabled && out.reverted.length) {
        void import("@/lib/sound").then((m) => m.playRevert());
      }
    } catch (e) {
      setResultMsg(String(e));
    } finally {
      setReverting(false);
      setConfirming(false);
    }
  }

  if (!lastUser) return null;

  return (
    <div className="ml-9 flex flex-wrap items-center gap-1.5 text-xs">
      <button
        className="chip text-muted transition-colors hover:border-line-strong hover:text-ink"
        onClick={() => void regenerateLast()}
        title="Reenvia a última mensagem para gerar outra resposta"
      >
        <RefreshCw className="h-3 w-3" />
        Regenerar
      </button>
      <button
        className="chip text-muted transition-colors hover:border-line-strong hover:text-ink"
        onClick={() => prefillComposer(lastUser.content)}
        title="Coloca a última mensagem de volta no campo para ajustar e reenviar"
      >
        <Pencil className="h-3 w-3" />
        Editar última
      </button>
      {changes.length > 0 &&
        (confirming ? (
          <span className="flex items-center gap-1.5">
            <span className="text-warn">
              Reverter {changes.length} arquivo{changes.length === 1 ? "" : "s"} via git?
            </span>
            <button
              className="chip border-danger/40 text-danger hover:border-danger"
              onClick={() => void doRevert()}
              disabled={reverting}
            >
              {reverting ? "Revertendo…" : "Confirmar"}
            </button>
            <button
              className="chip text-muted hover:text-ink"
              onClick={() => setConfirming(false)}
              disabled={reverting}
            >
              Cancelar
            </button>
          </span>
        ) : (
          <button
            className="chip text-warn transition-colors hover:border-warn/50"
            onClick={() => setConfirming(true)}
            title={`Desfaz as alterações do último turno em: ${changes.join(", ")}`}
          >
            <Undo2 className="h-3 w-3" />
            Reverter turno ({changes.length})
          </button>
        ))}
      {resultMsg && <span className="text-faint">{resultMsg}</span>}
    </div>
  );
}

// Erro do último turno — diferente do erro dentro do LiveBlock (que morre junto
// com o streaming), este fica no chat até o usuário dispensar ou enviar de novo.
function TurnErrorBanner({ message }: { message: string }) {
  const clearTurnError = useStore((s) => s.clearTurnError);
  return (
    <div className="mb-5 ml-9 flex animate-fade-in items-start gap-2 rounded-DEFAULT border border-danger/30 bg-danger/10 p-2.5 text-sm text-danger">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      <span className="selectable min-w-0 flex-1 whitespace-pre-wrap break-words">
        {message}
      </span>
      <button
        className="shrink-0 text-danger/70 transition-colors hover:text-danger"
        onClick={clearTurnError}
        title="Dispensar"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

// Aviso persistente: sem uma pasta de trabalho, o processo `claude` roda no
// diretório onde o app foi aberto — não carrega o CLAUDE.md do projeto nem
// enxerga os arquivos certos, e a qualidade do código despenca. Mostramos isso
// de forma inconfundível, com um atalho para escolher a pasta na hora.
function NoCwdWarning() {
  const cwd = useStore((s) => s.cwd);
  const setCwd = useStore((s) => s.setCwd);
  if (cwd) return null;

  async function pickDir() {
    const selected = await open({ directory: true, multiple: false });
    if (typeof selected === "string") setCwd(selected);
  }

  return (
    <div className="mb-2 flex items-start gap-2.5 rounded-DEFAULT border border-warn/30 bg-warn/10 p-2.5 text-xs text-warn">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <span className="font-medium">Nenhuma pasta de trabalho selecionada.</span>{" "}
        <span className="text-warn/90">
          Sem ela, o Claude não carrega o <span className="font-mono">CLAUDE.md</span>{" "}
          nem o contexto do seu projeto — o código sai genérico e pior. Escolha a
          pasta do projeto para ele trabalhar com contexto real.
        </span>
      </div>
      <button
        className="chip shrink-0 border-warn/40 text-warn hover:border-warn"
        onClick={() => void pickDir()}
      >
        <FolderOpen className="h-3.5 w-3.5" />
        Escolher pasta
      </button>
    </div>
  );
}

// Memoizado: durante o streaming, só o LiveBlock muda. Sem isto, cada token
// re-renderizava (e re-parseava o markdown / re-destacava o código) de TODAS as
// mensagens antigas — a principal causa do congelamento ao responder.
const RenderedMessage = memo(function RenderedMessage({
  message,
}: {
  message: Message;
}) {
  if (message.role === "user") {
    return (
      <div className="mb-5 flex animate-fade-in justify-end">
        <div className="flex max-w-[85%] items-start gap-2.5">
          <div className="selectable rounded-lg rounded-tr-sm border border-line bg-elevated px-3.5 py-2 text-[15px] leading-relaxed text-ink">
            {message.content}
          </div>
          <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-elevated text-muted">
            <User className="h-3.5 w-3.5" />
          </div>
        </div>
      </div>
    );
  }

  if (message.role === "tool_use") {
    let tool: ToolCallView | null = null;
    try {
      const parsed = JSON.parse(message.content);
      tool = { id: message.id, name: parsed.name, input: parsed.input };
    } catch {
      tool = null;
    }
    if (!tool) return null;
    return (
      <div className="mb-3 ml-9 animate-fade-in">
        <ToolCallCard tool={tool} />
      </div>
    );
  }

  // assistant
  return (
    <div className="mb-6 flex animate-fade-in items-start gap-2.5">
      <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent">
        <BrainCircuit className="h-3.5 w-3.5" />
      </div>
      <div className="min-w-0 flex-1 pt-0.5">
        <Markdown content={message.content} />
      </div>
    </div>
  );
});

function LiveBlock() {
  const live = useStore((s) => s.live)!;
  // O mascote reflete o que o Claude está fazendo agora (pensa, fala, espera
  // sua aprovação, se preocupa com erros).
  const mood = useMascotMood();
  const tone = useMascotTone();
  const activity = useActivityLabel();

  return (
    <div className="mb-6 flex items-start gap-2.5">
      <div className="-mt-1 shrink-0">
        <MascotPixel className="h-8 w-8" state={mood} tone={tone} />
      </div>
      <div className="min-w-0 flex-1 pt-0.5">
        {/* Status de atividade ("Lendo arquivos", "Executando comando"…). */}
        {activity && (
          <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-accent">
            <span className="h-1.5 w-1.5 animate-pulse-soft rounded-full bg-accent" />
            <span className="animate-fade-in">{activity}…</span>
          </div>
        )}

        {live.thinking && (
          <details className="mb-2 rounded-DEFAULT border border-line bg-surface px-3 py-2">
            <summary className="flex cursor-pointer items-center gap-1.5 text-xs text-faint">
              <Brain className="h-3.5 w-3.5" />
              Raciocínio
            </summary>
            <p className="selectable mt-2 whitespace-pre-wrap text-xs leading-relaxed text-muted">
              {live.thinking}
            </p>
          </details>
        )}

        {live.tools.map((t) => (
          <ToolCallCard key={t.id} tool={t} />
        ))}

        {live.text && <Markdown content={live.text} streaming />}

        {live.text && (
          <span className="ml-0.5 inline-block h-4 w-1.5 animate-blink bg-accent align-middle" />
        )}

        {live.error && (
          <div className="mt-2 flex items-start gap-2 rounded-DEFAULT border border-danger/30 bg-danger/10 p-2.5 text-sm text-danger">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="selectable">{live.error}</span>
          </div>
        )}
      </div>
    </div>
  );
}

// Saudações + micro-dicas que giram no balão do mascote quando ele está
// ocioso na tela de boas-vindas. As dicas apontam recursos reais do app.
const GREETINGS = [
  "Pronto pra codar? ✨",
  "Bora construir algo?",
  "No que vamos trabalhar hoje?",
  "Escolhe um diretório e me chama!",
  "Manda a primeira tarefa 🚀",
  "Dica: Ctrl+K abre a paleta de comandos",
  "Dica: me veste no Guarda-roupa 👕",
  "Dica: o Studio cria vídeo e 3D",
  "Dica: a Prospecção acha clientes",
  "Dica: ligue o Modo Autônomo p/ tarefas longas",
  "Dica: a Memória guarda conversas no Obsidian",
];

function GreetingBubble() {
  const [idx, setIdx] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setIdx((i) => (i + 1) % GREETINGS.length), 3800);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="pointer-events-none absolute -top-7 left-[58%] z-10 animate-float">
      <div className="relative whitespace-nowrap rounded-lg border border-accent/30 bg-surface px-2.5 py-1 text-xs font-medium text-ink shadow-[0_4px_16px_-6px_rgba(45,212,191,0.4)]">
        <span key={idx} className="animate-fade-in inline-block">
          {GREETINGS[idx]}
        </span>
        {/* rabinho do balão apontando pro mascote */}
        <span className="absolute -bottom-1 left-3 h-2 w-2 rotate-45 border-b border-r border-accent/30 bg-surface" />
      </div>
    </div>
  );
}

function EmptyState() {
  const send = useStore((s) => s.send);
  const setView = useStore((s) => s.setView);
  const heroMood = useMascotMood();
  const heroTone = useMascotTone();

  const quickActions: {
    icon: typeof Target;
    label: string;
    desc: string;
    view: View;
  }[] = [
    { icon: Target, label: "Prospecção", desc: "Achar clientes", view: "prospeccao" },
    { icon: Rocket, label: "Playbooks", desc: "Modelos de venda", view: "playbooks" },
    { icon: Clapperboard, label: "Studio", desc: "Vídeo · 3D · ref.", view: "studio" },
    { icon: BarChart3, label: "Uso", desc: "Tokens e custo", view: "dashboard" },
  ];

  const suggestions = [
    "Explique a arquitetura deste projeto",
    "Crie um README para a pasta atual",
    "Encontre e corrija bugs no código",
    "Escreva testes para o módulo principal",
  ];

  return (
    <div className="relative flex h-full flex-col items-center justify-center overflow-hidden px-4 py-8 text-center">
      <div className="hero-aurora pointer-events-none absolute inset-0 -z-10" />

      {/* Mascote em pixel art com halo pulsante e balão de saudação */}
      <div className="relative mb-5 flex items-center justify-center">
        <div className="absolute h-32 w-32 animate-glow-pulse rounded-full bg-accent/20 blur-2xl" />
        <GreetingBubble />
        <div className="relative animate-float">
          <MascotPixel
            state={heroMood}
            tone={heroTone}
            trackCursor
            interactive
            className="h-24 w-auto drop-shadow-[0_0_14px_rgba(45,212,191,0.35)]"
          />
        </div>
      </div>

      <h2 className="animate-fade-in text-xl font-semibold tracking-tight text-ink">
        Bem-vindo ao Mega Brain
      </h2>
      <p className="mt-1.5 max-w-md animate-fade-in text-sm leading-relaxed text-muted">
        Sua central para o Claude Code. Escolha um diretório no topo e comece a
        conversar — ou vá direto para uma das ferramentas abaixo.
      </p>

      {/* Ações rápidas — destacam os módulos do app */}
      <div className="mt-6 grid w-full max-w-lg grid-cols-2 gap-2 sm:grid-cols-4">
        {quickActions.map((a, i) => (
          <button
            key={a.view}
            onClick={() => setView(a.view)}
            style={{ animationDelay: `${i * 60}ms` }}
            className="surface group flex animate-pop-in flex-col items-center gap-1.5 rounded-lg px-3 py-3 transition-all duration-200 hover:-translate-y-0.5 hover:border-line-strong hover:bg-elevated hover:shadow-[0_8px_24px_-12px_rgba(45,212,191,0.35)]"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent transition-all duration-200 group-hover:bg-accent/20 group-hover:scale-110">
              <a.icon className="h-4 w-4" />
            </span>
            <span className="text-xs font-medium text-ink">{a.label}</span>
            <span className="text-[10px] text-faint">{a.desc}</span>
          </button>
        ))}
      </div>

      {/* Sugestões de prompt */}
      <div className="mt-5 w-full max-w-lg">
        <p className="mb-2 text-left text-[11px] font-medium uppercase tracking-wide text-faint">
          Ou peça ao Claude
        </p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {suggestions.map((s) => (
            <button
              key={s}
              className="surface group flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-sm text-muted transition-all duration-200 hover:-translate-y-0.5 hover:border-line-strong hover:text-ink"
              onClick={() => void send(s)}
            >
              <span className="min-w-0 truncate">{s}</span>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-faint transition-colors group-hover:text-accent" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
