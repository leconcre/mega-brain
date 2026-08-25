import { useEffect, useState, lazy, Suspense } from "react";
import {
  Brain,
  FileText,
  RefreshCw,
  FolderOpen,
  Save,
  AlertCircle,
  Orbit,
  List,
  Loader2,
} from "lucide-react";
import { openPath } from "@/lib/open";
import { useStore } from "@/store/useStore";
import { clsx } from "@/lib/clsx";
import { ErrorBoundary } from "./ErrorBoundary";

// Lazy: o canvas 3D (three + force-graph, ~pesado) só carrega ao abrir a esfera.
const MemorySphere = lazy(() =>
  import("./MemorySphere").then((m) => ({ default: m.MemorySphere })),
);

type Mode = "esfera" | "lista";

export function MemoryView() {
  const notes = useStore((s) => s.vaultNotes);
  const refresh = useStore((s) => s.refreshVaultNotes);
  const exportCurrent = useStore((s) => s.exportCurrent);
  const activeId = useStore((s) => s.activeId);
  const settings = useStore((s) => s.settings);
  const vault = settings.vault_path;
  const memoryOn = settings.memory_enabled === "true";
  const [mode, setMode] = useState<Mode>("esfera");

  useEffect(() => {
    void refresh();
  }, [refresh]);

  function fmtSize(bytes: number) {
    if (bytes < 1024) return `${bytes} B`;
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  return (
    <div className="flex h-full flex-col">
      {/* Cabeçalho */}
      <div className="flex items-center justify-between border-b border-line px-6 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10">
            <Brain className="h-4.5 w-4.5 text-accent" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-ink">Memória Obsidian</h2>
            <p className="text-xs text-muted">
              {notes.length} {notes.length === 1 ? "nota salva" : "notas salvas"}
              {memoryOn ? " · recuperação ativa" : " · recuperação desligada"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Alternância Esfera | Lista */}
          <div className="flex rounded-DEFAULT border border-line bg-elevated p-0.5">
            <SegBtn active={mode === "esfera"} onClick={() => setMode("esfera")} icon={<Orbit className="h-3.5 w-3.5" />}>
              Esfera
            </SegBtn>
            <SegBtn active={mode === "lista"} onClick={() => setMode("lista")} icon={<List className="h-3.5 w-3.5" />}>
              Lista
            </SegBtn>
          </div>
          <button
            className="btn-subtle h-8"
            onClick={() => activeId && void exportCurrent()}
            disabled={!activeId || !vault}
            title="Salvar a conversa atual no vault"
          >
            <Save className="h-3.5 w-3.5" />
            Salvar atual
          </button>
          {vault && (
            <button className="btn-ghost h-8" onClick={() => void openPath(vault)} title="Abrir a pasta do vault">
              <FolderOpen className="h-3.5 w-3.5" />
            </button>
          )}
          <button className="btn-ghost h-8" onClick={() => void refresh()} title="Atualizar">
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Conteúdo */}
      <div className="min-h-0 flex-1">
        {mode === "esfera" ? (
          <ErrorBoundary label="a esfera de memória">
            <Suspense
              fallback={
                <div className="flex h-full items-center justify-center bg-black">
                  <Loader2 className="h-6 w-6 animate-spin text-accent" />
                </div>
              }
            >
              <MemorySphere />
            </Suspense>
          </ErrorBoundary>
        ) : (
          <div className="h-full overflow-y-auto px-6 py-6">
            <div className="mx-auto max-w-3xl">
              {!vault && (
                <div className="mb-4 flex items-start gap-2.5 rounded-lg border border-warn/30 bg-warn/10 p-3 text-sm text-warn">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Nenhum vault Obsidian configurado. Vá em{" "}
                    <span className="font-medium">Configurações → Memória Obsidian</span> e escolha a
                    pasta do seu vault.
                  </span>
                </div>
              )}

              <p className="mb-4 text-xs leading-relaxed text-faint">
                Cada conversa é salva como uma nota Markdown na subpasta{" "}
                <span className="font-mono text-muted">Mega Brain/</span> do seu vault. Com a
                recuperação ativa, o Claude busca e lê essas notas (via Grep/Read) quando o contexto
                passado for útil — e as buscas aparecem como tool calls na conversa.
              </p>

              {notes.length === 0 ? (
                <div className="flex h-40 items-center justify-center rounded-lg border border-line bg-surface text-sm text-faint">
                  Nenhuma nota ainda. Converse com o Claude para gerar memória.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {notes.map((n) => (
                    <button
                      key={n.path}
                      className="flex w-full items-center gap-3 rounded-DEFAULT border border-line bg-surface px-3 py-2.5 text-left transition-colors hover:border-line-strong"
                      onClick={() => void openPath(n.path)}
                      title={n.path}
                    >
                      <FileText className="h-4 w-4 shrink-0 text-faint" />
                      <span className="min-w-0 flex-1 truncate font-mono text-xs text-ink">
                        {n.file_name}
                      </span>
                      <span className="shrink-0 text-xs text-faint">{fmtSize(n.size_bytes)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function SegBtn({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={clsx(
        "flex items-center gap-1.5 rounded-[5px] px-2.5 py-1 text-xs transition-colors",
        active ? "bg-accent/15 text-accent" : "text-muted hover:text-ink",
      )}
    >
      {icon}
      {children}
    </button>
  );
}
