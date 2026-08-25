import { memo, useCallback, useMemo, useState } from "react";
import { Search, Play, PencilLine, ArrowRight, Info, Terminal } from "lucide-react";
import { useStore } from "@/store/useStore";
import { COMMAND_GROUPS, type SlashCommand } from "@/lib/commands";

export function CommandsView() {
  const [query, setQuery] = useState("");

  // Assina o store UMA vez aqui (e não em cada um dos ~24 cards). As ações são
  // estáveis; só `streaming` é reativo — isso evita a travada ao abrir a tela.
  const send = useStore((s) => s.send);
  const newConversation = useStore((s) => s.newConversation);
  const setView = useStore((s) => s.setView);
  const prefillComposer = useStore((s) => s.prefillComposer);
  const streaming = useStore((s) => s.streaming);

  const run = useCallback(
    async (c: SlashCommand) => {
      switch (c.action) {
        case "send":
          if (useStore.getState().streaming) return;
          setView("chat");
          await send(c.cmd);
          break;
        case "insert":
          prefillComposer(c.template ?? c.cmd + " ");
          break;
        case "new":
          await newConversation();
          break;
        case "view":
          if (c.view) setView(c.view);
          break;
        case "info":
          break;
      }
    },
    [send, newConversation, setView, prefillComposer],
  );

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return COMMAND_GROUPS;
    return COMMAND_GROUPS.map((g) => ({
      ...g,
      commands: g.commands.filter(
        (c) =>
          c.cmd.toLowerCase().includes(q) ||
          c.title.toLowerCase().includes(q) ||
          c.desc.toLowerCase().includes(q),
      ),
    })).filter((g) => g.commands.length > 0);
  }, [query]);

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-4xl">
        <p className="mb-4 text-sm text-muted">
          Todos os comandos do Claude Code, explicados em português. Clique para
          executar no chat, inserir no compositor ou abrir a tela equivalente do
          Mega Brain.
        </p>

        <div className="sticky top-0 z-10 mb-5 bg-base/80 pb-2 pt-1 backdrop-blur">
          <div className="flex items-center gap-2 rounded-DEFAULT border border-line bg-elevated px-3 py-2">
            <Search className="h-4 w-4 text-faint" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar comando (ex.: revisar, contexto, custo)…"
              className="w-full bg-transparent text-sm text-ink placeholder:text-faint focus:outline-none"
            />
          </div>
        </div>

        {groups.length === 0 ? (
          <p className="py-10 text-center text-sm text-faint">
            Nenhum comando encontrado para “{query}”.
          </p>
        ) : (
          groups.map((g) => (
            <section key={g.category} className="mb-6">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-faint">
                {g.category}
              </h3>
              <div className="grid grid-cols-1 gap-2">
                {g.commands.map((c) => (
                  <CommandCard
                    key={c.cmd}
                    c={c}
                    streaming={streaming}
                    onRun={() => void run(c)}
                  />
                ))}
              </div>
            </section>
          ))
        )}
      </div>
    </div>
  );
}

const CommandCard = memo(function CommandCard({
  c,
  streaming,
  onRun,
}: {
  c: SlashCommand;
  streaming: boolean;
  onRun: () => void;
}) {
  return (
    <div className="surface flex items-start justify-between gap-4 rounded-lg p-3.5">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <code className="rounded bg-overlay px-1.5 py-0.5 font-mono text-xs text-accent">
            {c.cmd}
          </code>
          <span className="text-sm font-medium text-ink">{c.title}</span>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-muted">{c.desc}</p>
        {c.action === "info" && c.note && (
          <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-faint">
            <Info className="h-3 w-3 shrink-0" />
            {c.note}
          </p>
        )}
      </div>
      <div className="shrink-0">
        <ActionButton c={c} onRun={onRun} disabled={c.action === "send" && streaming} />
      </div>
    </div>
  );
});

function ActionButton({
  c,
  onRun,
  disabled,
}: {
  c: SlashCommand;
  onRun: () => void;
  disabled: boolean;
}) {
  if (c.action === "info") {
    return (
      <span className="flex items-center gap-1.5 rounded-DEFAULT border border-line px-2.5 py-1.5 text-[11px] text-faint">
        <Terminal className="h-3.5 w-3.5" />
        Referência
      </span>
    );
  }

  const { label, icon } =
    c.action === "send"
      ? { label: "Executar", icon: <Play className="h-3.5 w-3.5" /> }
      : c.action === "insert"
        ? { label: "Inserir", icon: <PencilLine className="h-3.5 w-3.5" /> }
        : c.action === "new"
          ? { label: "Abrir", icon: <ArrowRight className="h-3.5 w-3.5" /> }
          : { label: "Abrir", icon: <ArrowRight className="h-3.5 w-3.5" /> };

  return (
    <button
      onClick={onRun}
      disabled={disabled}
      className="btn-subtle h-8 disabled:cursor-not-allowed disabled:opacity-50"
      title={
        c.action === "send"
          ? `Enviar ${c.cmd} no chat`
          : c.action === "insert"
            ? `Inserir ${c.cmd} no compositor`
            : "Abrir no Mega Brain"
      }
    >
      {icon}
      <span className="text-sm">{label}</span>
    </button>
  );
}
