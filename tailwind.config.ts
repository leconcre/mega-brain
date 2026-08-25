import type { Config } from "tailwindcss";

// Tema "all-black" do Mega Brain. Camadas por elevação sutil, texto off-white,
// uma única cor de acento fria (ciano/verde-água discreto).
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Camadas de fundo (quase-preto real, não cinza).
        base: "#0A0A0A",
        surface: "#111111",
        elevated: "#1A1A1A",
        overlay: "#202020",
        // Texto.
        ink: "#EDEDED",
        muted: "#8A8A8A",
        faint: "#5A5A5A",
        // Bordas de baixíssimo contraste.
        line: "#222222",
        "line-strong": "#2E2E2E",
        // Acento (temável via variáveis CSS — ver src/lib/theme.ts). O padrão
        // é o verde-água; a sintaxe `<alpha-value>` mantém os modificadores de
        // opacidade do Tailwind (ex.: bg-accent/15) funcionando.
        accent: {
          DEFAULT: "rgb(var(--accent-rgb) / <alpha-value>)",
          dim: "rgb(var(--accent-dim-rgb) / <alpha-value>)",
          glow: "rgb(var(--accent-rgb) / 0.12)",
        },
        // Estados.
        danger: "#F87171",
        warn: "#FBBF24",
        success: "#4ADE80",
      },
      fontFamily: {
        sans: [
          "Inter",
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "Segoe UI",
          "sans-serif",
        ],
        mono: [
          "JetBrains Mono",
          "Geist Mono",
          "ui-monospace",
          "SFMono-Regular",
          "Menlo",
          "monospace",
        ],
      },
      borderRadius: {
        sm: "6px",
        DEFAULT: "10px",
        lg: "14px",
        xl: "18px",
      },
      transitionDuration: {
        fast: "150ms",
        DEFAULT: "180ms",
      },
      keyframes: {
        "fade-in": {
          from: { opacity: "0", transform: "translateY(4px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "pop-in": {
          from: { opacity: "0", transform: "translateY(-6px) scale(0.98)" },
          to: { opacity: "1", transform: "translateY(0) scale(1)" },
        },
        "pulse-soft": {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0.4" },
        },
        blink: {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0" },
        },
        float: {
          "0%, 100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-7px)" },
        },
        "glow-pulse": {
          "0%, 100%": { opacity: "0.45", transform: "scale(1)" },
          "50%": { opacity: "0.8", transform: "scale(1.08)" },
        },
        "view-in": {
          from: { opacity: "0", transform: "translateY(8px) scale(0.995)" },
          to: { opacity: "1", transform: "translateY(0) scale(1)" },
        },
      },
      animation: {
        "fade-in": "fade-in 180ms ease-out",
        "pop-in": "pop-in 200ms cubic-bezier(0.16, 1, 0.3, 1)",
        "pulse-soft": "pulse-soft 1.6s ease-in-out infinite",
        blink: "blink 1s step-end infinite",
        float: "float 3.6s ease-in-out infinite",
        "glow-pulse": "glow-pulse 4.5s ease-in-out infinite",
        "view-in": "view-in 260ms cubic-bezier(0.16, 1, 0.3, 1)",
      },
    },
  },
  plugins: [],
} satisfies Config;
