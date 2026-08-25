import { useState } from "react";
import {
  ChevronRight,
  Wrench,
  FileEdit,
  FilePlus,
  Search,
  Terminal,
  CheckCircle2,
  XCircle,
  Brain,
  Users,
  Loader2,
} from "lucide-react";
import type { ToolCallView } from "@/lib/types";
import { clsx } from "@/lib/clsx";
import { useStore } from "@/store/useStore";
import { lineDiff, countChanges } from "@/lib/diff";

function touchesVault(input: any, vault?: string): boolean {
  if (!vault) return false;
  const candidates = [input?.file_path, input?.path].filter(
    (x): x is string => typeof x === "string",
  );
  const norm = (s: string) => s.replace(/\\/g, "/").toLowerCase();
  const v = norm(vault);
  return candidates.some((c) => norm(c).includes(v));
}

function iconFor(name: string) {
  if (name === "Edit" || name === "MultiEdit") return <FileEdit className="h-3.5 w-3.5" />;
  if (name === "Write") return <FilePlus className="h-3.5 w-3.5" />;
  if (name === "Bash") return <Terminal className="h-3.5 w-3.5" />;
  if (name === "Grep" || name === "Glob" || name === "Read")
    return <Search className="h-3.5 w-3.5" />;
  return <Wrench className="h-3.5 w-3.5" />;
}

function summarize(input: any): string {
  if (!input || typeof input !== "object") return "";
  if (input.file_path) return input.file_path;
  if (input.path) return input.path;
  if (input.command) return String(input.command).slice(0, 80);
  if (input.pattern) return String(input.pattern);
  if (input.query) return String(input.query);
  return "";
}

// O `content` de um tool_result vem do CLI como string OU como array de blocos
// ({type:"text", text}). Extrai o texto em vez de despejar o JSON bruto.
function resultToText(result: unknown): string {
  if (typeof result === "string") return result;
  if (Array.isArray(result)) {
    return result
      .map((b: any) =>
        b && typeof b === "object" && b.type === "text" && typeof b.text === "string"
          ? b.text
          : JSON.stringify(b, null, 2),
      )
      .join("\n");
  }
  return JSON.stringify(result, null, 2);
}

export function ToolCallCard({ tool }: { tool: ToolCallView }) {
  const [open, setOpen] = useState(false);
  const vault = useStore((s) => s.settings.vault_path);
  const input = tool.input as any;
  const memoryHit = touchesVault(input, vault);

  // A ferramenta "Task" = delegação a um especialista (subagente).
  if (tool.name === "Task") {
    return <AgentInvocationCard tool={tool} />;
  }
  // Pares (antigo, novo) para o diff: Edit gera um; MultiEdit gera vários.
  const editPairs: { old: string; new: string }[] =
    tool.name === "MultiEdit" && Array.isArray(input?.edits)
      ? input.edits.map((e: any) => ({
          old: e.old_string ?? "",
          new: e.new_string ?? "",
        }))
      : tool.name === "Edit" && input?.old_string !== undefined
        ? [{ old: input.old_string, new: input.new_string ?? "" }]
        : [];
  const isDiff = editPairs.length > 0;
  const isWrite = tool.name === "Write" && input?.content !== undefined;
  const summary = summarize(input);
  const running = tool.result === undefined;

  return (
    <div
      className={clsx(
        "my-2 overflow-hidden rounded-DEFAULT border bg-surface transition-colors duration-300",
        running ? "border-accent/40" : "border-line",
      )}
    >
      <button
        className="flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-elevated/60"
        onClick={() => setOpen((o) => !o)}
      >
        <ChevronRight
          className={clsx(
            "h-3.5 w-3.5 text-faint transition-transform duration-fast",
            open && "rotate-90",
          )}
        />
        <span className="text-accent">{iconFor(tool.name)}</span>
        <span className="font-mono text-xs font-medium text-ink">{tool.name}</span>
        {memoryHit && (
          <span className="inline-flex items-center gap-1 rounded-full border border-accent/30 bg-accent/10 px-1.5 py-0.5 text-[10px] text-accent">
            <Brain className="h-2.5 w-2.5" />
            memória
          </span>
        )}
        {summary && (
          <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-faint">
            {summary}
          </span>
        )}
        {running ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-accent" />
        ) : tool.isError ? (
          <XCircle className="h-3.5 w-3.5 shrink-0 animate-pop-in text-danger" />
        ) : (
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 animate-pop-in text-success" />
        )}
      </button>

      {open && (
        <div className="animate-fade-in border-t border-line px-3 py-2 text-[12px]">
          {isDiff ? (
            <div className="space-y-2">
              {editPairs.map((p, i) => (
                <DiffView key={i} oldStr={p.old} newStr={p.new} />
              ))}
            </div>
          ) : isWrite ? (
            <DiffView oldStr="" newStr={input.content} newFile />
          ) : (
            <pre className="selectable max-h-60 overflow-auto rounded bg-[#0c0c0c] p-2 font-mono text-[11px] text-muted">
              {JSON.stringify(input, null, 2)}
            </pre>
          )}

          {tool.result !== undefined && (
            <div className="mt-2">
              <p className="mb-1 text-[10px] uppercase tracking-wide text-faint">
                Resultado
              </p>
              <pre
                className={clsx(
                  "selectable max-h-60 overflow-auto whitespace-pre-wrap rounded bg-[#0c0c0c] p-2 font-mono text-[11px]",
                  tool.isError ? "text-danger" : "text-muted",
                )}
              >
                {resultToText(tool.result)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function AgentInvocationCard({ tool }: { tool: ToolCallView }) {
  const [open, setOpen] = useState(false);
  const input = tool.input as any;
  const role = input?.subagent_type ?? input?.description ?? "especialista";
  const description = input?.description ?? "";
  const running = tool.result === undefined;

  return (
    <div
      className={clsx(
        "my-2 overflow-hidden rounded-DEFAULT border bg-accent-glow transition-colors duration-300",
        running ? "border-accent/50" : "border-accent/30",
      )}
    >
      <button
        className="flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-accent/10"
        onClick={() => setOpen((o) => !o)}
      >
        <ChevronRight
          className={clsx(
            "h-3.5 w-3.5 text-accent/70 transition-transform duration-fast",
            open && "rotate-90",
          )}
        />
        <Users className="h-3.5 w-3.5 text-accent" />
        <span className="text-xs font-medium text-ink">Especialista acionado</span>
        <span className="rounded-full border border-accent/30 bg-accent/10 px-2 py-0.5 font-mono text-[10px] text-accent">
          {role}
        </span>
        {description && (
          <span className="min-w-0 flex-1 truncate text-[11px] text-muted">
            {description}
          </span>
        )}
        {running ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-accent" />
        ) : tool.isError ? (
          <XCircle className="h-3.5 w-3.5 shrink-0 animate-pop-in text-danger" />
        ) : (
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 animate-pop-in text-success" />
        )}
      </button>
      {open && (
        <div className="animate-fade-in border-t border-accent/20 px-3 py-2 text-[12px]">
          {input?.prompt && (
            <>
              <p className="mb-1 text-[10px] uppercase tracking-wide text-faint">
                Tarefa delegada
              </p>
              <pre className="selectable mb-2 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-[#0c0c0c] p-2 font-mono text-[11px] text-muted">
                {input.prompt}
              </pre>
            </>
          )}
          {tool.result !== undefined && (
            <>
              <p className="mb-1 text-[10px] uppercase tracking-wide text-faint">
                Resultado do especialista
              </p>
              <pre
                className={clsx(
                  "selectable max-h-72 overflow-auto whitespace-pre-wrap rounded bg-[#0c0c0c] p-2 font-mono text-[11px]",
                  tool.isError ? "text-danger" : "text-muted",
                )}
              >
                {resultToText(tool.result)}
              </pre>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// Visualizador de diff real (linha a linha): contexto em cinza, remoções em
// vermelho, adições em verde, com numeração das linhas e um cabeçalho +/−.
function DiffView({
  oldStr,
  newStr,
  newFile,
}: {
  oldStr: string;
  newStr: string;
  newFile?: boolean;
}) {
  const rows = lineDiff(oldStr, newStr);
  const { added, removed } = countChanges(rows);
  const cell = "w-8 shrink-0 select-none pr-1 text-right text-faint/70";

  return (
    <div className="overflow-hidden rounded border border-line">
      <div className="flex items-center gap-3 border-b border-line bg-elevated px-2 py-1 text-[10px]">
        {newFile && <span className="text-faint">arquivo novo</span>}
        <span className="text-success">+{added}</span>
        <span className="text-danger">−{removed}</span>
      </div>
      <div className="selectable max-h-72 overflow-auto font-mono text-[12px] leading-relaxed">
        {rows.map((r, i) => (
          <div
            key={i}
            className={clsx(
              "flex px-1",
              r.type === "del" && "bg-danger/10 text-danger/90",
              r.type === "add" && "bg-success/10 text-success/90",
              r.type === "eq" && "text-muted/70",
            )}
          >
            <span className={cell}>{r.oldNo ?? ""}</span>
            <span className={cell}>{r.newNo ?? ""}</span>
            <span className="mr-1.5 w-2 shrink-0 select-none text-center opacity-60">
              {r.type === "del" ? "-" : r.type === "add" ? "+" : ""}
            </span>
            <span className="whitespace-pre-wrap break-all">{r.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
