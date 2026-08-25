import { useState } from "react";
import { FolderOpen, Square, ShieldAlert, TerminalSquare, Download, Check } from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import { useStore } from "@/store/useStore";
import { proc } from "@/lib/proc";
import { exportConversation } from "@/lib/exporter";
import { ModelDropdown } from "./ModelDropdown";
import { EffortDropdown } from "./EffortDropdown";
import { PermissionControl } from "./PermissionControl";
import { RateLimitChip } from "./RateLimitWidgets";
import { MascotPixel } from "./MascotPixel";
import { useMascotMood, useMascotTone } from "@/lib/useMascot";

export function TopBar() {
  const view = useStore((s) => s.view);
  const cwd = useStore((s) => s.cwd);
  const setCwd = useStore((s) => s.setCwd);
  const streaming = useStore((s) => s.streaming);
  const stop = useStore((s) => s.stop);
  const permission = useStore((s) => s.permission);
  const activeId = useStore((s) => s.activeId);
  const conversations = useStore((s) => s.conversations);
  const messages = useStore((s) => s.messages);

  const mood = useMascotMood();
  const tone = useMascotTone();

  const activeConv = conversations.find((c) => c.id === activeId);
  const session = activeConv?.session_id ?? null;
  const canExport = view === "chat" && !!activeId && messages.length > 0;

  const [exported, setExported] = useState(false);
  async function doExport() {
    const path = await exportConversation(activeConv?.title ?? "conversa", messages);
    if (path) {
      setExported(true);
      setTimeout(() => setExported(false), 1800);
    }
  }

  const title =
    view === "dashboard"
      ? "Dashboard de uso"
      : view === "settings"
        ? "Configurações"
        : view === "memory"
          ? "Memória"
          : view === "specialists"
            ? "Especialistas & Skills"
            : view === "studio"
              ? "Studio — vídeo e web 3D"
              : "Conversa";

  async function pickDir() {
    const selected = await open({ directory: true, multiple: false });
    if (typeof selected === "string") setCwd(selected);
  }

  return (
    <>
      {/* min-h + flex-wrap: em janelas estreitas os chips quebram para uma
          segunda linha, em vez de vazarem para fora da borda. */}
      <header className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-line bg-base px-4 py-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <MascotPixel className="h-6 w-6 shrink-0" state={mood} tone={tone} interactive />
          <h1 className="truncate text-sm font-medium text-ink">{title}</h1>
        </div>

        <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
          <RateLimitChip />
          {streaming && (
            <button className="btn-danger h-8" onClick={() => void stop()} title="Parar execução">
              <Square className="h-3.5 w-3.5 fill-current" />
              Parar
            </button>
          )}

          <button
            className={
              cwd
                ? "chip max-w-[150px] hover:border-line-strong lg:max-w-[220px] xl:max-w-[280px]"
                : "chip max-w-[150px] border-warn/40 bg-warn/10 text-warn hover:border-warn lg:max-w-[220px] xl:max-w-[280px]"
            }
            onClick={() => void pickDir()}
            title={
              cwd
                ? "Escolher diretório de trabalho"
                : "Sem pasta, o Claude não carrega o CLAUDE.md nem o contexto do projeto — clique para escolher"
            }
          >
            <FolderOpen
              className={`h-3.5 w-3.5 shrink-0 ${cwd ? "text-accent" : "text-warn"}`}
            />
            <span className="truncate font-mono text-[11px]">
              {cwd ?? "Selecione uma pasta de trabalho"}
            </span>
          </button>

          {cwd && (
            <button
              className="btn-ghost h-8 w-8 p-0"
              onClick={() => void proc.openInTerminal(cwd, session)}
              title="Abrir esta sessão no terminal"
            >
              <TerminalSquare className="h-4 w-4" />
            </button>
          )}

          {canExport && (
            <button
              className="btn-ghost h-8 w-8 p-0"
              onClick={() => void doExport()}
              title="Exportar conversa (Markdown ou HTML/PDF)"
            >
              {exported ? (
                <Check className="h-4 w-4 text-success" />
              ) : (
                <Download className="h-4 w-4" />
              )}
            </button>
          )}

          <ModelDropdown />
          <EffortDropdown />
          <PermissionControl />
        </div>
      </header>

      {/* Indicador persistente e inconfundível do Modo Autônomo. */}
      {permission === "autonomous" && (
        <div className="flex items-center justify-center gap-2 border-b border-warn/30 bg-warn/10 px-4 py-1.5 text-xs font-medium text-warn">
          <ShieldAlert className="h-3.5 w-3.5" />
          Modo Autônomo total ativo — o Claude executa ferramentas sem pedir
          aprovação dentro de{" "}
          <span className="font-mono">{cwd ?? "(sem diretório definido)"}</span>
        </div>
      )}
    </>
  );
}
