import { useEffect, useState } from "react";
import { KeyRound, Check, ShieldCheck, Trash2, Lock } from "lucide-react";
import { ipc } from "@/lib/ipc";
import { useStore } from "@/store/useStore";
import { clsx } from "@/lib/clsx";
import type { ApiKeyStatus } from "@/lib/types";

export function BackendSettings() {
  const settings = useStore((s) => s.settings);
  const saveSetting = useStore((s) => s.saveSetting);
  const kind = settings.backend_kind || "claude_code";

  const [status, setStatus] = useState<ApiKeyStatus | null>(null);
  const [key, setKey] = useState("");
  const [saved, setSaved] = useState(false);

  async function refresh() {
    setStatus(await ipc.apiKeyStatus().catch(() => null));
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function saveKey() {
    if (!key.trim()) return;
    await ipc.setApiKey(key.trim());
    setKey("");
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
    await refresh();
  }

  async function clearKey() {
    await ipc.clearApiKey();
    await refresh();
  }

  return (
    <div className="surface rounded-lg p-4">
      <div className="mb-3 flex items-center gap-2">
        <h3 className="text-sm font-semibold text-ink">Backend do modelo</h3>
      </div>
      <p className="mb-3 text-xs text-muted">
        Por padrão o Mega Brain pilota o <span className="text-ink">Claude Code</span> (cliente
        autorizado). Para uso programático extra, você pode usar sua própria chave de API
        (pague-conforme-usa). A chave de assinatura do Claude Code nunca é extraída ou reutilizada.
      </p>

      <div className="mb-3 grid grid-cols-2 gap-2">
        <BackendCard
          active={kind === "claude_code"}
          title="Claude Code"
          desc="Pilota o CLI oficial (padrão)"
          onClick={() => void saveSetting("backend_kind", "claude_code")}
        />
        <BackendCard
          active={kind === "anthropic_api"}
          title="Minha API"
          desc="Chave própria, pague-conforme-usa"
          onClick={() => void saveSetting("backend_kind", "anthropic_api")}
        />
      </div>

      {kind === "anthropic_api" && (
        <div className="rounded-DEFAULT border border-line bg-elevated p-3">
          <p className="mb-2 flex items-center gap-1.5 text-xs text-muted">
            <Lock className="h-3.5 w-3.5 text-accent" />
            A chave fica no cofre de credenciais do sistema, nunca em texto puro.
          </p>

          {status?.present ? (
            <div className="flex items-center justify-between rounded-DEFAULT border border-line bg-base px-3 py-2">
              <span className="flex items-center gap-2 text-xs text-ink">
                <ShieldCheck className={clsx("h-4 w-4", status.looks_valid ? "text-success" : "text-warn")} />
                Chave salva · termina em{" "}
                <span className="font-mono">…{status.last4}</span>
                {!status.looks_valid && <span className="text-warn">(formato incomum)</span>}
              </span>
              <button className="btn-ghost h-7 text-xs" onClick={() => void clearKey()}>
                <Trash2 className="h-3.5 w-3.5" />
                Remover
              </button>
            </div>
          ) : (
            <div className="flex gap-2">
              <div className="flex flex-1 items-center gap-2 rounded-DEFAULT border border-line bg-base px-2.5">
                <KeyRound className="h-4 w-4 shrink-0 text-faint" />
                <input
                  type="password"
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                  placeholder="sk-ant-…"
                  className="w-full bg-transparent py-1.5 font-mono text-xs text-ink placeholder:text-faint focus:outline-none"
                />
              </div>
              <button className="btn-subtle h-8" onClick={() => void saveKey()} disabled={!key.trim()}>
                {saved ? <Check className="h-3.5 w-3.5 text-success" /> : null}
                Salvar chave
              </button>
            </div>
          )}

          <p className="mt-2 text-[11px] text-faint">
            A execução de turnos via API entra numa próxima etapa; por ora a chave fica guardada e
            pronta. O chat continua pilotando o Claude Code.
          </p>
        </div>
      )}
    </div>
  );
}

function BackendCard({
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
