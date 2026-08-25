import { useEffect, useState } from "react";
import { ScrollText, RefreshCw, Trash2, ShieldCheck } from "lucide-react";
import { ipc } from "@/lib/ipc";
import { clsx } from "@/lib/clsx";
import type { AuditEntry } from "@/lib/types";

const PERM_STYLE: Record<string, string> = {
  "perguntar": "text-muted",
  "auto-leitura": "text-accent",
  "autônomo": "text-warn",
};

export function AuditLog() {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(false);

  async function refresh() {
    setLoading(true);
    setEntries(await ipc.listAuditLog(200).catch(() => []));
    setLoading(false);
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function clear() {
    await ipc.clearAuditLog();
    await refresh();
  }

  function fmtTime(iso: string) {
    try {
      return new Date(iso).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return iso;
    }
  }

  return (
    <section className="mt-7">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
          <ScrollText className="h-4 w-4 text-accent" />
          Log auditável
        </h3>
        <div className="flex gap-2">
          <button className="btn-subtle h-8" onClick={() => void refresh()} disabled={loading}>
            <RefreshCw className={loading ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"} />
            Atualizar
          </button>
          {entries.length > 0 && (
            <button className="btn-ghost h-8" onClick={() => void clear()} title="Limpar o log">
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <p className="mb-3 flex items-start gap-1.5 text-xs text-faint">
        <ShieldCheck className="mt-px h-3.5 w-3.5 shrink-0 text-accent" />
        Cada ferramenta que o Claude executa fica registrada aqui — o que rodou, em qual alvo e com
        qual nível de permissão. Tudo local; o token de assinatura nunca é tocado.
      </p>

      {entries.length === 0 ? (
        <p className="surface rounded-lg p-4 text-sm text-faint">
          Nenhuma ação registrada ainda.
        </p>
      ) : (
        <div className="overflow-hidden rounded-lg border border-line">
          {entries.map((e, i) => (
            <div
              key={e.id}
              className={clsx(
                "flex items-center gap-3 px-3 py-2 text-xs",
                i % 2 === 0 ? "bg-surface" : "bg-base",
              )}
            >
              <span className="shrink-0 font-mono text-[11px] text-faint">{fmtTime(e.created_at)}</span>
              <span className="shrink-0 rounded bg-overlay px-1.5 py-0.5 font-mono text-[11px] text-ink">
                {e.tool_name}
              </span>
              <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted" title={e.detail}>
                {e.detail || "—"}
              </span>
              <span className={clsx("shrink-0 text-[11px]", PERM_STYLE[e.permission_level] ?? "text-faint")}>
                {e.permission_level}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
