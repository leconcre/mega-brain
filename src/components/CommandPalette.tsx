import { useEffect, useMemo, useState } from "react";
import {
  Search,
  Plus,
  BarChart3,
  Settings,
  MessageSquare,
  Cpu,
  CornerDownLeft,
  Brain,
  Users,
  Clapperboard,
  TerminalSquare,
  Plug,
  Target,
  Rocket,
} from "lucide-react";
import { useStore } from "@/store/useStore";
import { MODELS } from "@/lib/models";
import { clsx } from "@/lib/clsx";

interface Command {
  id: string;
  label: string;
  icon: React.ReactNode;
  run: () => void;
}

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);

  const newConversation = useStore((s) => s.newConversation);
  const setView = useStore((s) => s.setView);
  const setModel = useStore((s) => s.setModel);
  const conversations = useStore((s) => s.conversations);
  const select = useStore((s) => s.selectConversation);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
        setQuery("");
        setIndex(0);
      }
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const commands = useMemo<Command[]>(() => {
    const base: Command[] = [
      {
        id: "new",
        label: "Nova conversa",
        icon: <Plus className="h-4 w-4" />,
        run: () => void newConversation(),
      },
      {
        id: "specialists",
        label: "Abrir especialistas & skills",
        icon: <Users className="h-4 w-4" />,
        run: () => setView("specialists"),
      },
      {
        id: "prospeccao",
        label: "Abrir prospecção (leads)",
        icon: <Target className="h-4 w-4" />,
        run: () => setView("prospeccao"),
      },
      {
        id: "playbooks",
        label: "Abrir playbooks (sites, ads, infoprodutos, automações)",
        icon: <Rocket className="h-4 w-4" />,
        run: () => setView("playbooks"),
      },
      {
        id: "studio",
        label: "Abrir studio (vídeo / web 3D / referência)",
        icon: <Clapperboard className="h-4 w-4" />,
        run: () => setView("studio"),
      },
      {
        id: "comandos",
        label: "Abrir comandos do Claude Code",
        icon: <TerminalSquare className="h-4 w-4" />,
        run: () => setView("comandos"),
      },
      {
        id: "conectores",
        label: "Abrir conectores & extensões (MCP)",
        icon: <Plug className="h-4 w-4" />,
        run: () => setView("conectores"),
      },
      {
        id: "memory",
        label: "Abrir memória (vault Obsidian)",
        icon: <Brain className="h-4 w-4" />,
        run: () => setView("memory"),
      },
      {
        id: "dash",
        label: "Abrir dashboard de uso",
        icon: <BarChart3 className="h-4 w-4" />,
        run: () => setView("dashboard"),
      },
      {
        id: "settings",
        label: "Abrir configurações",
        icon: <Settings className="h-4 w-4" />,
        run: () => setView("settings"),
      },
      ...MODELS.map((m) => ({
        id: `model-${m.id}`,
        label: `Usar modelo: ${m.label}`,
        icon: <Cpu className="h-4 w-4" />,
        run: () => setModel(m.id),
      })),
      ...conversations.slice(0, 8).map((c) => ({
        id: `conv-${c.id}`,
        label: c.title,
        icon: <MessageSquare className="h-4 w-4" />,
        run: () => void select(c.id),
      })),
    ];
    const q = query.trim().toLowerCase();
    if (!q) return base;
    return base.filter((c) => c.label.toLowerCase().includes(q));
  }, [query, conversations, newConversation, setView, setModel, select]);

  if (!open) return null;

  function runAt(i: number) {
    const cmd = commands[i];
    if (cmd) {
      cmd.run();
      setOpen(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex animate-fade-in items-start justify-center bg-black/50 pt-[18vh] backdrop-blur-sm"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-[560px] animate-pop-in overflow-hidden rounded-xl border border-line bg-surface shadow-2xl ring-1 ring-accent/10"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-line px-4 py-3">
          <Search className="h-4 w-4 text-faint" />
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setIndex((i) => Math.min(i + 1, commands.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setIndex((i) => Math.max(i - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                runAt(index);
              }
            }}
            placeholder="Digite um comando ou busque uma conversa…"
            className="w-full bg-transparent text-sm text-ink placeholder:text-faint focus:outline-none"
          />
          <kbd className="rounded border border-line bg-elevated px-1.5 py-0.5 text-[10px] text-faint">
            ESC
          </kbd>
        </div>
        <div className="max-h-80 overflow-y-auto p-1.5">
          {commands.length === 0 && (
            <p className="px-3 py-6 text-center text-sm text-faint">
              Nenhum comando encontrado.
            </p>
          )}
          {commands.map((c, i) => (
            <button
              key={c.id}
              className={clsx(
                "relative flex w-full items-center gap-3 rounded-DEFAULT px-3 py-2 text-left text-sm transition-all duration-150",
                i === index
                  ? "bg-elevated text-ink"
                  : "text-muted hover:translate-x-0.5 hover:bg-elevated/60",
              )}
              onMouseEnter={() => setIndex(i)}
              onClick={() => runAt(i)}
            >
              <span
                className={clsx(
                  "absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-full bg-accent transition-all duration-150",
                  i === index ? "scale-y-100 opacity-100" : "scale-y-0 opacity-0",
                )}
              />
              <span className={clsx(i === index ? "text-accent" : "text-faint")}>
                {c.icon}
              </span>
              <span className="min-w-0 flex-1 truncate">{c.label}</span>
              {i === index && <CornerDownLeft className="h-3.5 w-3.5 text-faint" />}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
