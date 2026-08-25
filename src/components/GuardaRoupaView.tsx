import { Check, Sparkles, Palette } from "lucide-react";
import { useStore } from "@/store/useStore";
import { MascotPixel, type MascotCostume } from "./MascotPixel";
import { useMascotTone, useMascotCostume } from "@/lib/useMascot";
import { ACCENT_THEMES } from "@/lib/theme";
import { Toggle } from "./Toggle";
import { clsx } from "@/lib/clsx";

// Guarda-roupa: inventário das roupinhas do mascote + temas de cor. É só seu —
// nada de loja nem desbloqueio; escolheu, vestiu.
const COSTUMES: { id: MascotCostume; label: string; desc: string }[] = [
  { id: "none", label: "Padrão", desc: "O Mega Brain do dia a dia" },
  { id: "winter", label: "Inverno", desc: "Agasalhado, com chocolate quente" },
  { id: "candy", label: "Natal", desc: "Gorro e bengala de doce" },
  { id: "surf", label: "Surf", desc: "Pegando onda de óculos escuros" },
  { id: "summer", label: "Verão", desc: "Sunga do Brasil e solzão" },
  { id: "wizard", label: "Mago", desc: "Chapéu estrelado e cajado com orbe" },
  { id: "king", label: "Rei", desc: "Coroa de ouro e manto real" },
  { id: "chef", label: "Chef", desc: "Toque branca e colher de pau" },
  { id: "ninja", label: "Ninja", desc: "Máscara, faixa e katana" },
  { id: "party", label: "Festa", desc: "Chapéu de festa e chuva de confete" },
];

export function GuardaRoupaView() {
  const settings = useStore((s) => s.settings);
  const saveSetting = useStore((s) => s.saveSetting);
  const tone = useMascotTone();
  const active = useMascotCostume();
  const seasonal = settings.mascot_costume_seasonal === "true";
  const accent = settings.accent_theme || "teal";

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-3xl space-y-4">
        {/* Cabeçalho com o mascote vestindo a roupinha ativa, ao vivo. */}
        <div className="surface flex items-center gap-4 rounded-lg p-5">
          <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-lg bg-elevated">
            <MascotPixel state="celebrating" tone={tone} className="h-14 w-auto" interactive />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-ink">Guarda-roupa</h2>
            <p className="mt-0.5 text-sm text-muted">
              Vista o Mega Brain do jeito que quiser. Ele ainda toma um cafezinho
              sozinho enquanto programa e espera o código ficar pronto. ☕
            </p>
          </div>
        </div>

        {/* Modo sazonal automático */}
        <div className="surface rounded-lg p-4">
          <Toggle
            label="Trocar de roupa conforme a estação"
            hint="Natal em dezembro, verão no calor, agasalhado no frio — automático"
            checked={seasonal}
            onChange={(v) => void saveSetting("mascot_costume_seasonal", v ? "true" : "false")}
          />
          {seasonal && (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-accent">
              <Sparkles className="h-3.5 w-3.5" />
              Agora vestindo: {COSTUMES.find((c) => c.id === active)?.label ?? "Padrão"}
            </p>
          )}
        </div>

        {/* Inventário de roupinhas */}
        <div className="surface rounded-lg p-4">
          <h3 className="mb-1 text-sm font-semibold text-ink">Roupinhas</h3>
          <p className="mb-3 text-xs text-muted">
            {seasonal
              ? "O modo sazonal está ligado — desligue acima para escolher na mão."
              : "Clique para vestir. A escolha vale em todo o app."}
          </p>
          <div
            className={clsx(
              "grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5",
              seasonal && "pointer-events-none opacity-50",
            )}
          >
            {COSTUMES.map((c) => {
              const selected = !seasonal && (settings.mascot_costume || "none") === c.id;
              return (
                <button
                  key={c.id}
                  onClick={() => void saveSetting("mascot_costume", c.id)}
                  className={clsx(
                    "group relative flex flex-col items-center gap-2 rounded-lg border p-3 transition-all",
                    selected
                      ? "border-accent bg-accent/10"
                      : "border-line bg-elevated hover:-translate-y-0.5 hover:border-line-strong",
                  )}
                >
                  {selected && (
                    <span className="absolute right-2 top-2 flex h-4 w-4 items-center justify-center rounded-full bg-accent text-base">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                  <div className="flex h-16 w-full items-center justify-center">
                    <MascotPixel
                      state="idle"
                      tone={tone}
                      costume={c.id}
                      className="h-14 w-auto"
                    />
                  </div>
                  <span
                    className={clsx(
                      "text-sm font-medium",
                      selected ? "text-accent" : "text-ink",
                    )}
                  >
                    {c.label}
                  </span>
                  <span className="text-center text-[11px] leading-tight text-faint">
                    {c.desc}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Temas de cor (acento do app) */}
        <div className="surface rounded-lg p-4">
          <h3 className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-ink">
            <Palette className="h-4 w-4 text-accent" />
            Cor de destaque
          </h3>
          <p className="mb-3 text-xs text-muted">
            O fundo segue all-black; muda só a cor de acento (botões, navegação,
            brilhos).
          </p>
          <div className="flex flex-wrap gap-3">
            {ACCENT_THEMES.map((t) => {
              const selected = accent === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => void saveSetting("accent_theme", t.id)}
                  title={t.label}
                  className={clsx(
                    "flex items-center gap-2 rounded-DEFAULT border px-3 py-2 transition-all",
                    selected
                      ? "border-accent bg-accent/10"
                      : "border-line bg-elevated hover:border-line-strong",
                  )}
                >
                  <span
                    className="h-5 w-5 rounded-full ring-1 ring-white/10"
                    style={{ backgroundColor: `rgb(${t.rgb})` }}
                  />
                  <span className={clsx("text-sm", selected ? "text-ink" : "text-muted")}>
                    {t.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
