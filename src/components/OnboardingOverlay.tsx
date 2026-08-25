import { open } from "@tauri-apps/plugin-dialog";
import { FolderOpen, Cpu, ShieldCheck, Sparkles } from "lucide-react";
import { useStore } from "@/store/useStore";
import { MascotPixel } from "./MascotPixel";
import { ModelDropdown } from "./ModelDropdown";
import { PermissionControl } from "./PermissionControl";
import { useMascotTone } from "@/lib/useMascot";

// Boas-vindas da 1ª execução: o mascote se apresenta e ajuda a configurar o
// essencial (diretório, modelo, permissão). Fica gravado em `onboarded`.
export function OnboardingOverlay() {
  const backendStatus = useStore((s) => s.backendStatus);
  const onboarded = useStore((s) => s.settings.onboarded === "true");
  const cwd = useStore((s) => s.cwd);
  const setCwd = useStore((s) => s.setCwd);
  const saveSetting = useStore((s) => s.saveSetting);
  const tone = useMascotTone();

  // Só aparece depois que as configurações carregaram (backendStatus != null),
  // para não piscar para quem já passou pelo onboarding.
  if (backendStatus === null || onboarded) return null;

  async function pickDir() {
    const sel = await open({ directory: true, multiple: false });
    if (typeof sel === "string") setCwd(sel);
  }

  return (
    <div className="fixed inset-0 z-[70] flex animate-fade-in items-center justify-center bg-black/70 p-4 backdrop-blur-md">
      <div className="w-[480px] max-w-full animate-pop-in rounded-2xl border border-line bg-surface p-6 shadow-2xl ring-1 ring-accent/10">
        <div className="flex flex-col items-center text-center">
          <div className="relative mb-3">
            <div className="absolute inset-0 -z-10 animate-glow-pulse rounded-full bg-accent/20 blur-2xl" />
            <MascotPixel
              state="celebrating"
              tone={tone}
              interactive
              className="h-20 w-auto"
            />
          </div>
          <h2 className="text-lg font-semibold tracking-tight text-ink">
            Oi! Eu sou o Mega Brain 👋
          </h2>
          <p className="mt-1 max-w-xs text-sm leading-relaxed text-muted">
            Sua central para o Claude Code. Vamos deixar 3 coisinhas prontas e já
            podemos começar.
          </p>
        </div>

        <div className="mt-5 space-y-2.5">
          {/* 1 — Diretório */}
          <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-elevated px-3 py-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-accent/10 text-accent">
                <FolderOpen className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink">Diretório de trabalho</p>
                <p className="truncate font-mono text-[11px] text-faint">
                  {cwd ?? "Nenhum selecionado"}
                </p>
              </div>
            </div>
            <button className="btn-subtle h-8 shrink-0" onClick={() => void pickDir()}>
              Escolher
            </button>
          </div>

          {/* 2 — Modelo */}
          <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-elevated px-3 py-2.5">
            <div className="flex items-center gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-accent/10 text-accent">
                <Cpu className="h-4 w-4" />
              </span>
              <p className="text-sm font-medium text-ink">Modelo</p>
            </div>
            <ModelDropdown />
          </div>

          {/* 3 — Permissão */}
          <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-elevated px-3 py-2.5">
            <div className="flex items-center gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-accent/10 text-accent">
                <ShieldCheck className="h-4 w-4" />
              </span>
              <p className="text-sm font-medium text-ink">Permissão</p>
            </div>
            <PermissionControl />
          </div>
        </div>

        <button
          className="btn-accent mt-5 w-full"
          onClick={() => void saveSetting("onboarded", "true")}
        >
          <Sparkles className="h-4 w-4" />
          Começar a usar
        </button>
        <button
          className="btn-ghost mt-1 w-full text-xs"
          onClick={() => void saveSetting("onboarded", "true")}
        >
          Pular
        </button>
      </div>
    </div>
  );
}
