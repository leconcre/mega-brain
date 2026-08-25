import { useEffect, useState } from "react";
import {
  CheckCircle2,
  XCircle,
  RefreshCw,
  FolderOpen,
  Terminal,
  Brain,
  RotateCcw,
} from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import { ipc } from "@/lib/ipc";
import { useStore } from "@/store/useStore";
import { Toggle } from "./Toggle";
import { VoiceSettings } from "./VoiceSettings";
import { BackendSettings } from "./BackendSettings";
import { Shirt } from "lucide-react";

export function SettingsView() {
  const backendStatus = useStore((s) => s.backendStatus);
  const cwd = useStore((s) => s.cwd);
  const setCwd = useStore((s) => s.setCwd);
  const settings = useStore((s) => s.settings);
  const saveSetting = useStore((s) => s.saveSetting);
  const setView = useStore((s) => s.setView);
  const [checking, setChecking] = useState(false);
  const [status, setStatus] = useState(backendStatus);

  useEffect(() => setStatus(backendStatus), [backendStatus]);

  async function recheck() {
    setChecking(true);
    const s = await ipc.checkClaude();
    setStatus(s);
    setChecking(false);
  }

  async function pickCwd() {
    const sel = await open({ directory: true, multiple: false });
    if (typeof sel === "string") setCwd(sel);
  }

  async function pickVault() {
    const sel = await open({ directory: true, multiple: false });
    if (typeof sel === "string") void saveSetting("vault_path", sel);
  }

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-3xl space-y-4">
        {/* Diagnóstico do Claude Code */}
        <Section
          title="Claude Code"
          desc="O Mega Brain é um cliente do binário `claude`. Ele precisa estar instalado e autenticado."
        >
          <div className="flex items-start gap-3 rounded-DEFAULT border border-line bg-elevated p-3">
            {status?.ok ? (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" />
            ) : (
              <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm text-ink">
                {status?.ok ? "Conectado" : "Indisponível"}
                {status?.version && (
                  <span className="ml-2 font-mono text-xs text-muted">
                    {status.version}
                  </span>
                )}
              </p>
              <p className="mt-0.5 text-xs text-muted">{status?.message}</p>
              {status?.executable_path && (
                <p className="mt-1 truncate font-mono text-[11px] text-faint">
                  {status.executable_path}
                </p>
              )}
            </div>
            <button className="btn-subtle h-8" onClick={() => void recheck()} disabled={checking}>
              <RefreshCw className={checking ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"} />
              Verificar
            </button>
          </div>
          <p className="mt-2 flex items-center gap-1.5 text-xs text-faint">
            <Terminal className="h-3.5 w-3.5" />
            Dica: para autenticar, rode <span className="font-mono text-muted">claude</span> uma
            vez no terminal e faça login.
          </p>
        </Section>

        {/* Diretório de trabalho */}
        <Section
          title="Diretório de trabalho padrão"
          desc="Define o alcance do que o Claude pode tocar — especialmente importante no Modo Autônomo."
        >
          <button
            className="flex w-full items-center gap-2.5 rounded-DEFAULT border border-line bg-elevated px-3 py-2.5 text-left hover:border-line-strong"
            onClick={() => void pickCwd()}
          >
            <FolderOpen className="h-4 w-4 shrink-0 text-accent" />
            <span className="min-w-0 flex-1 truncate font-mono text-xs text-ink">
              {cwd ?? "Clique para escolher uma pasta"}
            </span>
          </button>
        </Section>

        {/* Memória Obsidian (Fase 2) */}
        <Section
          title="Memória Obsidian"
          desc="As conversas são salvas como notas Markdown no seu vault, e o Claude pode recuperá-las quando o contexto passado for útil. Não é memória infinita — é recuperação sob demanda."
        >
          <button
            className="mb-2 flex w-full items-center gap-2.5 rounded-DEFAULT border border-line bg-elevated px-3 py-2.5 text-left hover:border-line-strong"
            onClick={() => void pickVault()}
          >
            <Brain className="h-4 w-4 shrink-0 text-accent" />
            <span className="min-w-0 flex-1 truncate font-mono text-xs text-ink">
              {settings.vault_path || "Clique para escolher a pasta do seu vault Obsidian"}
            </span>
          </button>
          <div className="space-y-2">
            <Toggle
              label="Salvar conversas automaticamente"
              hint="Grava/atualiza uma nota no vault ao fim de cada turno"
              checked={settings.vault_autosave !== "false"}
              onChange={(v) =>
                void saveSetting("vault_autosave", v ? "true" : "false")
              }
            />
            <Toggle
              label="Usar memória (recuperação)"
              hint="Dá ao Claude acesso de leitura ao vault para recuperar contexto"
              checked={settings.memory_enabled === "true"}
              onChange={(v) =>
                void saveSetting("memory_enabled", v ? "true" : "false")
              }
            />
          </div>
          {!settings.vault_path && (
            <p className="mt-2 text-xs text-faint">
              Defina o vault acima para habilitar o salvamento e a recuperação.
            </p>
          )}
        </Section>

        {/* Backend do modelo (Claude Code vs API própria) */}
        <BackendSettings />

        {/* Voz local (TTS + STT) */}
        <VoiceSettings />

        {/* Notificações */}
        <Section
          title="Notificações"
          desc="Receba um aviso do sistema quando o Claude terminar a tarefa principal."
        >
          <div className="space-y-2">
            <Toggle
              label="Notificar quando a tarefa terminar"
              hint="Dispara uma notificação nativa com um resumo curto"
              checked={settings.notify_enabled !== "false"}
              onChange={(v) => void saveSetting("notify_enabled", v ? "true" : "false")}
            />
            <Toggle
              label="Só quando a janela estiver em segundo plano"
              hint="Evita notificar se você já está olhando para o app"
              checked={settings.notify_only_bg !== "false"}
              onChange={(v) => void saveSetting("notify_only_bg", v ? "true" : "false")}
            />
            <Toggle
              label="Tocar som"
              hint="Som do sistema junto com a notificação"
              checked={settings.notify_sound === "true"}
              onChange={(v) => void saveSetting("notify_sound", v ? "true" : "false")}
            />
            <Toggle
              label="Resumo semanal"
              hint="Uma vez por semana, ao abrir, notifica seu uso dos últimos 7 dias"
              checked={settings.weekly_summary !== "false"}
              onChange={(v) => void saveSetting("weekly_summary", v ? "true" : "false")}
            />
          </div>
        </Section>

        {/* Aparência & efeitos */}
        <Section
          title="Aparência & efeitos"
          desc="Pequenos detalhes que dão vida ao app."
        >
          <div className="space-y-3">
            {/* Roupinha do mascote e temas vivem no Guarda-roupa. */}
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm text-ink">Roupinha do mascote & temas</p>
                <p className="text-xs text-faint">
                  Vista o mascote e escolha a cor de destaque no Guarda-roupa
                </p>
              </div>
              <button
                className="btn-subtle h-8 shrink-0"
                onClick={() => setView("guardaroupa")}
              >
                <Shirt className="h-3.5 w-3.5" />
                Abrir Guarda-roupa
              </button>
            </div>
            <Toggle
              label="Efeitos sonoros do mascote"
              hint="Um 'ploc' alegre ao concluir uma tarefa e um tom discreto em erros"
              checked={settings.sound_enabled === "true"}
              onChange={(v) => void saveSetting("sound_enabled", v ? "true" : "false")}
            />
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm text-ink">Tela de boas-vindas</p>
                <p className="text-xs text-faint">
                  Reabre a apresentação do mascote e a configuração inicial
                </p>
              </div>
              <button
                className="btn-subtle h-8 shrink-0"
                onClick={() => void saveSetting("onboarded", "false")}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Rever boas-vindas
              </button>
            </div>
          </div>
        </Section>

        {/* Modo Autônomo */}
        <Section
          title="Modo Autônomo"
          desc="O aviso de segurança aparece na primeira vez que você liga o modo autônomo total."
        >
          <div className="flex items-center justify-between rounded-DEFAULT border border-line bg-elevated px-3 py-2.5">
            <span className="text-sm text-muted">
              Aviso já confirmado:{" "}
              <span className="text-ink">
                {settings.autonomous_ack === "true" ? "sim" : "não"}
              </span>
            </span>
            <button
              className="btn-ghost h-8"
              onClick={() => void saveSetting("autonomous_ack", "false")}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Mostrar aviso de novo
            </button>
          </div>
        </Section>
      </div>
    </div>
  );
}

function Section({
  title,
  desc,
  badge,
  children,
}: {
  title: string;
  desc: string;
  badge?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="surface rounded-lg p-4">
      <div className="mb-3 flex items-center gap-2">
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        {badge && (
          <span className="rounded-full border border-line bg-elevated px-2 py-0.5 text-[10px] text-faint">
            {badge}
          </span>
        )}
      </div>
      <p className="mb-3 text-xs text-muted">{desc}</p>
      {children}
    </div>
  );
}
