import { useEffect, useState } from "react";
import { Plug, RefreshCw, Puzzle, Check, AlertCircle, X, Loader2 } from "lucide-react";
import { useStore } from "@/store/useStore";
import { clsx } from "@/lib/clsx";
import type { DesktopExtension } from "@/lib/types";
import { NativeCapabilities } from "./NativeCapabilities";
import { AuditLog } from "./AuditLog";

export function ConnectorsView() {
  const connectors = useStore((s) => s.connectors);
  const extensions = useStore((s) => s.extensions);
  const refreshConnectors = useStore((s) => s.refreshConnectors);
  const refreshExtensions = useStore((s) => s.refreshExtensions);
  const [loadingConn, setLoadingConn] = useState(false);

  useEffect(() => {
    void refreshExtensions();
    void reloadConnectors();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function reloadConnectors() {
    setLoadingConn(true);
    await refreshConnectors();
    setLoadingConn(false);
  }

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-4xl">
        <p className="mb-5 text-sm text-muted">
          Conexões do Claude com o mundo: capacidades nativas (arquivos, navegador…),
          conectores que o Claude Code já conhece e extensões do Claude Desktop. Tudo
          pilotando o CLI oficial — o token de assinatura nunca é tocado.
        </p>

        {/* Capacidades nativas (catálogo curado) */}
        <NativeCapabilities />

        {/* Conectores herdados do CLI */}
        <section className="mb-7">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
              <Plug className="h-4 w-4 text-accent" />
              Conectores ativos
            </h3>
            <button
              className="btn-subtle h-8"
              onClick={() => void reloadConnectors()}
              disabled={loadingConn}
              title="Recarregar (verifica a saúde de cada servidor)"
            >
              {loadingConn ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Atualizar
            </button>
          </div>

          {connectors.length === 0 ? (
            <p className="surface rounded-lg p-4 text-sm text-faint">
              {loadingConn
                ? "Consultando o Claude Code…"
                : "Nenhum conector encontrado pelo CLI. Clique em Atualizar."}
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {connectors.map((c) => (
                <div key={c.name} className="surface flex items-start gap-3 rounded-lg p-3">
                  <StatusDot status={c.status} />
                  <div className="min-w-0">
                    <p className="truncate text-sm text-ink">{c.name}</p>
                    <p className="truncate font-mono text-[11px] text-faint" title={c.detail}>
                      {c.detail}
                    </p>
                    <StatusLabel status={c.status} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Extensões do Claude Desktop */}
        <section>
          <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold text-ink">
            <Puzzle className="h-4 w-4 text-accent" />
            Extensões do Claude Desktop
          </h3>
          <p className="mb-3 text-xs text-faint">
            Ligar uma extensão aqui faz o Mega Brain iniciá-la como servidor MCP
            local em cada conversa (via <span className="font-mono">--mcp-config</span>).
          </p>

          {extensions.length === 0 ? (
            <p className="surface rounded-lg p-4 text-sm text-faint">
              Nenhuma extensão do Claude Desktop encontrada neste computador.
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {extensions.map((e) => (
                <ExtensionCard key={e.id} ext={e} />
              ))}
            </div>
          )}
        </section>

        {/* Log auditável de ações */}
        <AuditLog />
      </div>
    </div>
  );
}

function ExtensionCard({ ext }: { ext: DesktopExtension }) {
  const setExtensionEnabled = useStore((s) => s.setExtensionEnabled);
  const setExtensionConfig = useStore((s) => s.setExtensionConfig);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(ext.config_fields.map((f) => [f.key, f.value])),
  );
  const [saved, setSaved] = useState(false);

  const hasConfig = ext.config_fields.length > 0;

  async function save() {
    await setExtensionConfig(ext.id, values);
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  }

  return (
    <div className="surface rounded-lg p-3.5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-ink">{ext.display_name}</span>
            <span className="text-[10px] text-faint">v{ext.version}</span>
            {ext.desktop_enabled && (
              <span className="rounded bg-overlay px-1.5 py-0.5 text-[10px] text-muted">
                ativa no Desktop
              </span>
            )}
          </div>
          {ext.description && (
            <p className="mt-1 text-xs leading-relaxed text-muted">{ext.description}</p>
          )}
          <p
            className="mt-1.5 truncate font-mono text-[10px] text-faint"
            title={ext.command_preview}
          >
            {ext.command_preview}
          </p>
        </div>

        {/* Toggle */}
        <button
          role="switch"
          aria-checked={ext.mega_enabled}
          onClick={() => void setExtensionEnabled(ext.id, !ext.mega_enabled)}
          className={clsx(
            "relative h-5 w-9 shrink-0 rounded-full transition-colors",
            ext.mega_enabled ? "bg-accent" : "bg-overlay",
          )}
          title={ext.mega_enabled ? "Desligar no Mega Brain" : "Ligar no Mega Brain"}
        >
          <span
            className={clsx(
              "absolute top-0.5 h-4 w-4 rounded-full bg-base transition-all",
              ext.mega_enabled ? "left-[18px]" : "left-0.5",
            )}
          />
        </button>
      </div>

      {/* Campos de configuração */}
      {hasConfig && ext.mega_enabled && (
        <div className="mt-3 border-t border-line pt-3">
          {ext.config_fields.map((f) => (
            <div key={f.key} className="mb-2.5">
              <label className="mb-1 block text-xs text-muted">
                {f.title}
                {f.required && <span className="text-danger"> *</span>}
                {f.multiple && (
                  <span className="text-faint"> (um por linha)</span>
                )}
              </label>
              {f.description && (
                <p className="mb-1 text-[11px] text-faint">{f.description}</p>
              )}
              {f.multiple ? (
                <textarea
                  value={values[f.key] ?? ""}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                  rows={2}
                  placeholder="C:\\Users\\lucas\\Documentos"
                  className="selectable w-full resize-y rounded-DEFAULT border border-line bg-elevated px-2.5 py-1.5 font-mono text-xs text-ink placeholder:text-faint focus:border-line-strong focus:outline-none"
                />
              ) : (
                <input
                  value={values[f.key] ?? ""}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                  placeholder={f.field_type === "directory" ? "C:\\caminho\\da\\pasta" : ""}
                  className="w-full rounded-DEFAULT border border-line bg-elevated px-2.5 py-1.5 font-mono text-xs text-ink placeholder:text-faint focus:border-line-strong focus:outline-none"
                />
              )}
            </div>
          ))}
          <button className="btn-subtle h-8" onClick={() => void save()}>
            {saved ? <Check className="h-3.5 w-3.5 text-success" /> : null}
            {saved ? "Salvo" : "Salvar configuração"}
          </button>
        </div>
      )}
    </div>
  );
}

function StatusDot({ status }: { status: string }) {
  const color =
    status === "connected"
      ? "bg-success"
      : status === "needs_auth"
        ? "bg-warn"
        : status === "failed"
          ? "bg-danger"
          : "bg-faint";
  return <span className={clsx("mt-1.5 h-2 w-2 shrink-0 rounded-full", color)} />;
}

function StatusLabel({ status }: { status: string }) {
  if (status === "connected")
    return (
      <span className="mt-0.5 flex items-center gap-1 text-[11px] text-success">
        <Check className="h-3 w-3" /> Conectado
      </span>
    );
  if (status === "needs_auth")
    return (
      <span className="mt-0.5 flex items-center gap-1 text-[11px] text-warn">
        <AlertCircle className="h-3 w-3" /> Precisa autenticar
      </span>
    );
  if (status === "failed")
    return (
      <span className="mt-0.5 flex items-center gap-1 text-[11px] text-danger">
        <X className="h-3 w-3" /> Falhou
      </span>
    );
  return <span className="mt-0.5 text-[11px] text-faint">Status desconhecido</span>;
}
