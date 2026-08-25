import { useEffect, useState, Suspense, lazy, type ReactNode } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useStore } from "@/store/useStore";
import { Sidebar } from "@/components/Sidebar";
import { TopBar } from "@/components/TopBar";
import { ChatView } from "@/components/ChatView";
import { CommandPalette } from "@/components/CommandPalette";
import { RateLimitBanner } from "@/components/RateLimitWidgets";
import { Confetti } from "@/components/Confetti";
import { OnboardingOverlay } from "@/components/OnboardingOverlay";
import { useFeedbackSounds } from "@/lib/useMascot";

// Backdrop ambiente, carregado sob demanda. Montado UMA vez aqui (não dentro
// das views) para nunca remontar ao trocar de seção — evita o "pisca e some".
const AmbientCanvas = lazy(() => import("@/components/AmbientCanvas"));

// Views pesadas carregadas sob demanda (chunk separado, só na 1ª visita).
const UsageDashboard = lazy(() =>
  import("@/components/UsageDashboard").then((m) => ({ default: m.UsageDashboard })),
);
const SettingsView = lazy(() =>
  import("@/components/SettingsView").then((m) => ({ default: m.SettingsView })),
);
const MemoryView = lazy(() =>
  import("@/components/MemoryView").then((m) => ({ default: m.MemoryView })),
);
const SpecialistsView = lazy(() =>
  import("@/components/SpecialistsView").then((m) => ({ default: m.SpecialistsView })),
);
const StudioView = lazy(() =>
  import("@/components/StudioView").then((m) => ({ default: m.StudioView })),
);
const CommandsView = lazy(() =>
  import("@/components/CommandsView").then((m) => ({ default: m.CommandsView })),
);
const ConnectorsView = lazy(() =>
  import("@/components/ConnectorsView").then((m) => ({ default: m.ConnectorsView })),
);
const ProspeccaoView = lazy(() =>
  import("@/components/ProspeccaoView").then((m) => ({ default: m.ProspeccaoView })),
);
const PlaybooksView = lazy(() =>
  import("@/components/PlaybooksView").then((m) => ({ default: m.PlaybooksView })),
);
const GuardaRoupaView = lazy(() =>
  import("@/components/GuardaRoupaView").then((m) => ({ default: m.GuardaRoupaView })),
);

function ViewFallback() {
  return (
    <div className="h-full overflow-hidden p-6">
      <div className="mx-auto max-w-4xl space-y-4">
        <div className="shimmer h-7 w-48 rounded-md" />
        <div className="shimmer h-4 w-72 rounded" />
        <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="shimmer h-28 rounded-lg" />
          ))}
        </div>
        <div className="mt-4 space-y-3">
          <div className="shimmer h-4 w-full rounded" />
          <div className="shimmer h-4 w-5/6 rounded" />
          <div className="shimmer h-4 w-4/6 rounded" />
        </div>
      </div>
    </div>
  );
}

// Keep-alive: monta a view na 1ª vez que fica ativa e a MANTÉM montada,
// apenas escondendo-a (display:none) quando inativa. Evita reconstruir cenas
// pesadas (WebGL/3D, recharts) a cada troca de aba — o que travava/sumia a
// esfera de Memória ao voltar para a aba.
function KeepAlive({ active, children }: { active: boolean; children: ReactNode }) {
  const [everActive, setEverActive] = useState(active);
  useEffect(() => {
    if (active) setEverActive(true);
  }, [active]);
  if (!everActive) return null;
  return (
    <div
      className={active ? "h-full animate-view-in" : "hidden"}
      aria-hidden={!active}
    >
      <Suspense fallback={<ViewFallback />}>{children}</Suspense>
    </div>
  );
}

export default function App() {
  const init = useStore((s) => s.init);
  const view = useStore((s) => s.view);
  useFeedbackSounds();

  useEffect(() => {
    void init();
  }, [init]);

  // F11 alterna tela cheia (e Esc sai dela).
  useEffect(() => {
    async function onKey(e: KeyboardEvent) {
      const win = getCurrentWindow();
      if (e.key === "F11") {
        e.preventDefault();
        const isFs = await win.isFullscreen();
        await win.setFullscreen(!isFs);
      } else if (e.key === "Escape") {
        if (await win.isFullscreen()) await win.setFullscreen(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="flex h-full w-full overflow-hidden bg-base text-ink">
      <Sidebar />
      {/* `isolate` cria um contexto de empilhamento próprio para que o backdrop
          em -z-10 fique ATRÁS do conteúdo mas À FRENTE do fundo preto do App
          (sem isso, o -z-10 escapava e o bg-base opaco cobria o canvas). */}
      <div className="relative isolate flex min-w-0 flex-1 flex-col">
        <AmbientBackdrop />
        <RateLimitBanner />
        <TopBar />
        <main className="min-h-0 flex-1">
          {/* ChatView fica eager: é a tela inicial e precisa pintar na hora. */}
          {view === "chat" && (
            <div className="h-full animate-view-in">
              <ChatView />
            </div>
          )}
          {/* Demais views: lazy + keep-alive (montadas uma vez, escondidas depois). */}
          <KeepAlive active={view === "dashboard"}>
            <UsageDashboard />
          </KeepAlive>
          <KeepAlive active={view === "memory"}>
            <MemoryView />
          </KeepAlive>
          <KeepAlive active={view === "specialists"}>
            <SpecialistsView />
          </KeepAlive>
          <KeepAlive active={view === "studio"}>
            <StudioView />
          </KeepAlive>
          <KeepAlive active={view === "comandos"}>
            <CommandsView />
          </KeepAlive>
          <KeepAlive active={view === "conectores"}>
            <ConnectorsView />
          </KeepAlive>
          <KeepAlive active={view === "prospeccao"}>
            <ProspeccaoView />
          </KeepAlive>
          <KeepAlive active={view === "playbooks"}>
            <PlaybooksView />
          </KeepAlive>
          <KeepAlive active={view === "guardaroupa"}>
            <GuardaRoupaView />
          </KeepAlive>
          <KeepAlive active={view === "settings"}>
            <SettingsView />
          </KeepAlive>
        </main>
      </div>
      <CommandPalette />
      <Confetti />
      <OnboardingOverlay />
    </div>
  );
}

// Backdrop ambiente atrás da área principal. Aparece SOMENTE no chat vazio
// (nova conversa / tela de boas-vindas) e some assim que há mensagens ou em
// outras seções. Como mora aqui no App, é montado uma única vez — trocar de
// seção não o recria (o canvas só fica invisível via opacidade).
function AmbientBackdrop() {
  const view = useStore((s) => s.view);
  const empty = useStore(
    (s) => s.messages.length === 0 && !s.streaming && !s.live,
  );
  const inChat = view === "chat";
  return (
    <Suspense fallback={null}>
      <div
        className={`pointer-events-none absolute inset-0 -z-10 transition-opacity duration-700 ${
          inChat && empty ? "opacity-100" : "opacity-0"
        }`}
      >
        <AmbientCanvas />
      </div>
    </Suspense>
  );
}
