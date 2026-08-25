import { useEffect, useState } from "react";
import { FolderTree, Globe, Brain, ListTree, Cpu, ShieldCheck } from "lucide-react";
import { ipc } from "@/lib/ipc";
import { useStore } from "@/store/useStore";
import { clsx } from "@/lib/clsx";
import type { NativeCapability } from "@/lib/types";

const ICONS: Record<string, React.ReactNode> = {
  arquivos: <FolderTree className="h-4 w-4" />,
  navegador: <Globe className="h-4 w-4" />,
  memoria: <Brain className="h-4 w-4" />,
  raciocinio: <ListTree className="h-4 w-4" />,
};

export function NativeCapabilities() {
  const [caps, setCaps] = useState<NativeCapability[]>([]);
  const cwd = useStore((s) => s.cwd);
  const settings = useStore((s) => s.settings);
  const saveSetting = useStore((s) => s.saveSetting);

  async function refresh() {
    setCaps(await ipc.listNativeCapabilities().catch(() => []));
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function toggle(id: string, enabled: boolean) {
    await ipc.setNativeCapability(id, enabled);
    await refresh();
  }

  const fsEnabled = caps.find((c) => c.id === "filesystem")?.enabled;

  return (
    <section className="mb-7">
      <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold text-ink">
        <Cpu className="h-4 w-4 text-accent" />
        Capacidades nativas
      </h3>
      <p className="mb-3 text-xs text-faint">
        Servidores MCP públicos que o Mega Brain liga sozinho (via{" "}
        <span className="font-mono">npx</span>) e injeta nas conversas — dando ao Claude poderes
        reais na sua máquina, sempre pilotando o CLI oficial.
      </p>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {caps.map((c) => (
          <div key={c.id} className="surface rounded-lg p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-2.5">
                <span className="mt-0.5 text-accent">{ICONS[c.category] ?? <Cpu className="h-4 w-4" />}</span>
                <div className="min-w-0">
                  <p className="text-sm text-ink">{c.name}</p>
                  <p className="mt-0.5 text-[11px] leading-snug text-muted">{c.description}</p>
                  <p className="mt-1 truncate font-mono text-[10px] text-faint" title={c.package}>
                    npx {c.package}
                  </p>
                </div>
              </div>
              <Switch checked={c.enabled} onClick={() => void toggle(c.id, !c.enabled)} />
            </div>
            {c.note && (
              <p className="mt-2 flex items-start gap-1.5 border-t border-line pt-2 text-[11px] text-warn">
                <ShieldCheck className="mt-px h-3 w-3 shrink-0" />
                {c.note}
              </p>
            )}
          </div>
        ))}
      </div>

      {/* Escopo de arquivos (sempre visível e configurável quando o FS está ligado) */}
      {fsEnabled && (
        <div className="mt-3 rounded-lg border border-line bg-elevated p-3">
          <p className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted">
            <FolderTree className="h-3.5 w-3.5 text-accent" />
            Escopo de arquivos
          </p>
          <p className="mb-2 text-[11px] text-faint">
            O servidor de arquivos é limitado a estas pastas. O diretório de trabalho
            entra automaticamente:{" "}
            <span className="font-mono text-muted">{cwd || "(nenhum definido)"}</span>
          </p>
          <textarea
            defaultValue={settings.mcpnative_fs_dirs || ""}
            onBlur={(e) => void saveSetting("mcpnative_fs_dirs", e.target.value)}
            rows={2}
            placeholder={"Pastas extras, uma por linha\nC:\\Users\\lucas\\Projetos"}
            className="selectable w-full resize-y rounded-DEFAULT border border-line bg-base px-2.5 py-1.5 font-mono text-xs text-ink placeholder:text-faint focus:border-line-strong focus:outline-none"
          />
        </div>
      )}
    </section>
  );
}

function Switch({ checked, onClick }: { checked: boolean; onClick: () => void }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      onClick={onClick}
      className={clsx(
        "relative h-5 w-9 shrink-0 rounded-full transition-colors",
        checked ? "bg-accent" : "bg-overlay",
      )}
    >
      <span
        className={clsx(
          "absolute top-0.5 h-4 w-4 rounded-full bg-base transition-all",
          checked ? "left-[18px]" : "left-0.5",
        )}
      />
    </button>
  );
}
