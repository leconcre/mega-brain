// Temas de cor de acento. O Mega Brain continua all-black; o que muda é a cor
// de destaque (botões, navegação, brilhos). Aplicamos via variáveis CSS
// (`--accent-rgb` / `--accent-dim-rgb`) que o Tailwind consome em `bg-accent`,
// `text-accent`, `bg-accent/15`, etc. — então trocar o tema reflete no app
// inteiro sem recompilar.

export interface AccentTheme {
  id: string;
  label: string;
  rgb: string; // "r g b" — cor principal
  dimRgb: string; // "r g b" — variante mais escura (hover de botão)
}

export const ACCENT_THEMES: AccentTheme[] = [
  { id: "teal", label: "Verde-água", rgb: "45 212 191", dimRgb: "20 184 166" },
  { id: "violet", label: "Violeta", rgb: "167 139 250", dimRgb: "139 92 246" },
  { id: "blue", label: "Azul", rgb: "96 165 250", dimRgb: "59 130 246" },
  { id: "rose", label: "Rosé", rgb: "251 113 133", dimRgb: "244 63 94" },
  { id: "amber", label: "Âmbar", rgb: "251 191 36", dimRgb: "245 158 11" },
  { id: "green", label: "Verde", rgb: "74 222 128", dimRgb: "34 197 94" },
];

export const DEFAULT_ACCENT = ACCENT_THEMES[0];

// Escreve as variáveis no <html>. Chamado no boot (a partir das settings) e
// sempre que o usuário troca o tema.
export function applyAccent(id?: string | null): void {
  if (typeof document === "undefined") return;
  const t = ACCENT_THEMES.find((x) => x.id === id) ?? DEFAULT_ACCENT;
  const root = document.documentElement;
  root.style.setProperty("--accent-rgb", t.rgb);
  root.style.setProperty("--accent-dim-rgb", t.dimRgb);
}
