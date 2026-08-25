// Mascote do Mega Brain em pixel art (estilo "bonequinho" do Claude Code):
// um robozinho desenhado num grid 16×14 e renderizado como <rect> de 1px cada
// (SVG com bordas nítidas), então escala sem borrar.
//
// Cada parte do corpo vai para um <g> próprio com classe — assim o CSS anima
// olhos, boca, antena e bochechas de forma independente (ver index.css). O prop
// `state` troca a "expressão"; `tone` troca a cor (skin por modelo);
// `trackCursor` faz os olhos seguirem o mouse e `interactive` dá um giro ao clicar.

import { useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "@/store/useStore";
import { useMascotCostume } from "@/lib/useMascot";

export type MascotState =
  | "idle"
  | "thinking"
  | "talking"
  | "celebrating"
  | "worried"
  | "curious"
  | "working"
  | "sleeping";

export type MascotTone = "teal" | "violet" | "amber" | "rose";

// Cada caractere é um pixel:
//   o = contorno   T = corpo   h = brilho do corpo   a = haste da antena
//   d = luz da antena   e = olhos   m = boca   c = bochecha (rosado)
const ROWS = [
  "                ", // folga p/ o pulinho, o balão de pensar e o zZz
  "       aa       ", // haste da antena
  "       dd       ", // luz da antena
  "  oooooooooooo  ",
  "  oTTTTTTTTTTo  ",
  "  oThhhhhhhhTo  ", // faixa de brilho
  "  oTeeTTTTeeTo  ", // olhos
  "  oTeeTTTTeeTo  ",
  "  oTTTTTTTTTTo  ",
  "  oTcTmmmmTcTo  ", // boca + bochechas
  "  oTTmmmmmmTTo  ",
  "  oTTTTTTTTTTo  ",
  "  oooooooooooo  ",
  "   oo    oo    ", // pezinhos
];

// Paletas (skins). Olhos e boca são sempre escuros; a bochecha usa o `blush`
// da paleta (na skin rosa do Fable, um vinho mais forte para não sumir no corpo).
const TONES: Record<MascotTone, Record<string, string>> = {
  teal: { o: "#0f766e", T: "#2DD4BF", h: "#5eead4", a: "#0f766e", d: "#99f6e4", accent: "#5eead4" },
  violet: { o: "#6d28d9", T: "#a78bfa", h: "#c4b5fd", a: "#6d28d9", d: "#ddd6fe", accent: "#c4b5fd" },
  amber: { o: "#b45309", T: "#fbbf24", h: "#fde68a", a: "#b45309", d: "#fef3c7", accent: "#fde68a" },
  // Fable (Claude 5): rosa-místico.
  rose: { o: "#9d174d", T: "#f472b6", h: "#f9a8d4", a: "#9d174d", d: "#fbcfe8", accent: "#f9a8d4", blush: "#be123c" },
};
const DARK = "#042722";
const BLUSH = "#fb7185";

// Em qual grupo cada caractere entra (governa qual animação CSS o atinge).
const PART: Record<string, "body" | "eyes" | "mouth" | "light" | "blush"> = {
  o: "body",
  T: "body",
  h: "body",
  a: "body",
  d: "light",
  e: "eyes",
  m: "mouth",
  c: "blush",
};

// "..." do estado pensando, posicionados acima/à direita da cabeça.
const DOTS: [number, number][] = [
  [12, 2],
  [13, 1],
  [14, 0],
];

// Gota de suor (estado preocupado), à direita da cabeça — escorre e some.
const SWEAT: [number, number][] = [
  [14, 4],
  [14, 5],
];

// "z" 3×3 (estado dormindo). Cada origem gera um z que sobe e some.
const ZBASE: [number, number][] = [
  [0, 0],
  [1, 0],
  [2, 0],
  [1, 1],
  [0, 2],
  [1, 2],
  [2, 2],
];
const ZS: [number, number][] = [
  [11, 3],
  [12, 1],
  [13, -1],
];

// Coraçãozinho 3×3 (reação de clique "love"). Sobe e some.
const HEART: [number, number][] = [
  [0, 0],
  [2, 0],
  [0, 1],
  [1, 1],
  [2, 1],
  [1, 2],
];
const HEARTS: [number, number][] = [
  [3, 2],
  [7, 0],
  [11, 2],
];

// Reações sorteadas a cada clique (cada uma é uma animação CSS diferente).
// As quatro últimas são coreografias mais longas (dança, mortal, moonwalk e
// tontura) — ver os keyframes em index.css.
const CLICK_REACTIONS = [
  "spin",
  "jump",
  "wiggle",
  "flip",
  "bounce",
  "love",
  "dance",
  "backflip",
  "moonwalk",
  "dizzy",
];

// ──────────────── Roupinhas (costumes) ────────────────
// Acessórios cosméticos em pixel art sobrepostos ao corpo. O costume é
// escolhido nas Configurações (setting `mascot_costume`) e aparece em TODOS os
// mascotes do app. As cores são fixas (independem do `tone`). Cada costume tem
// camadas: back (atrás do corpo), front/hat/glasses/hand (na frente) e
// partículas (steam = vapor, sparkle = faíscas) que sobem/brilham via CSS.
export type MascotCostume =
  | "none"
  | "winter"
  | "candy"
  | "surf"
  | "summer"
  | "wizard"
  | "king"
  | "chef"
  | "ninja"
  | "party";

const CC = {
  red: "#dc2626",
  redL: "#f87171",
  white: "#f8fafc",
  cream: "#f5deb3",
  choc: "#6f4e37",
  green: "#16a34a",
  yellow: "#facc15",
  blue: "#38bdf8",
  foam: "#e0f2fe",
  board: "#f59e0b",
  tip: "#ef4444",
  dark: "#0f172a",
  sun: "#fde047",
  purple: "#7c3aed",
  purpleL: "#a78bfa",
  steel: "#cbd5e1",
  wood: "#92400e",
  pink: "#f472b6",
};

type Px = [number, number, string]; // x, y, cor (pixel 1×1)

// Linha horizontal de pixels (de x0 a x1, inclusivo) — atalho p/ aba de touca,
// cachecol, prancha etc.
function hrun(y: number, x0: number, x1: number, fill: string): Px[] {
  const out: Px[] = [];
  for (let x = x0; x <= x1; x++) out.push([x, y, fill]);
  return out;
}

interface CostumeArt {
  back: Px[];
  front: Px[];
  hat: Px[];
  glasses: Px[];
  hand: Px[];
  steam: [number, number][];
  sparkle: [number, number][];
}

const EMPTY: CostumeArt = {
  back: [],
  front: [],
  hat: [],
  glasses: [],
  hand: [],
  steam: [],
  sparkle: [],
};

// Óculos escuros (reaproveitado por surf e verão).
const SHADES: Px[] = [
  [4, 6, CC.dark],
  [5, 6, CC.dark],
  [4, 7, CC.dark],
  [5, 7, CC.dark],
  [10, 6, CC.dark],
  [11, 6, CC.dark],
  [10, 7, CC.dark],
  [11, 7, CC.dark],
  ...hrun(6, 6, 9, CC.dark),
];

const COSTUMES: Record<MascotCostume, CostumeArt> = {
  none: EMPTY,
  // Inverno: agasalhado com touca e cachecol, tomando um chocolate quente.
  winter: {
    ...EMPTY,
    hat: [
      ...hrun(3, 2, 13, CC.white), // aba felpuda
      ...hrun(2, 3, 12, CC.red),
      ...hrun(1, 5, 10, CC.red),
      [7, 0, CC.white],
      [8, 0, CC.white], // pompom
    ],
    front: [
      ...hrun(11, 2, 13, CC.red), // cachecol
      [13, 11, CC.redL],
      [13, 12, CC.red],
      [13, 13, CC.redL], // ponta caindo
    ],
    hand: [
      [13, 10, CC.red], // luvinha
      [14, 9, CC.cream],
      [15, 9, CC.cream], // borda da caneca
      [14, 10, CC.choc],
      [15, 10, CC.choc],
      [14, 11, CC.choc],
      [15, 11, CC.choc], // chocolate quente
    ],
    steam: [
      [14, 7],
      [15, 6],
      [14, 5],
    ],
  },
  // Natal: gorro de Papai Noel e bengala de doce, com faíscas.
  candy: {
    ...EMPTY,
    hat: [
      ...hrun(3, 2, 13, CC.white),
      ...hrun(2, 7, 12, CC.red),
      ...hrun(1, 9, 11, CC.red),
      [11, 0, CC.red],
      [12, 0, CC.white], // pompom
    ],
    hand: [
      [13, 6, CC.red],
      [14, 6, CC.white],
      [15, 6, CC.red], // cabo curvo da bengala
      [15, 7, CC.white],
      [15, 8, CC.red],
      [15, 9, CC.white],
      [15, 10, CC.red],
      [15, 11, CC.white], // listras
    ],
    sparkle: [
      [13, 4],
      [12, 9],
      [15, 13],
    ],
  },
  // Surfe: prancha, ondinha quebrando e óculos escuros.
  surf: {
    ...EMPTY,
    back: [
      ...hrun(14, 2, 13, CC.board), // prancha
      [2, 14, CC.tip],
      [13, 14, CC.tip],
      [7, 14, CC.tip],
      [8, 14, CC.tip], // bicos + faixa central
      [0, 12, CC.foam],
      [0, 13, CC.blue],
      [1, 13, CC.blue],
      [0, 14, CC.blue],
      [1, 14, CC.blue], // onda esquerda
      [15, 12, CC.foam],
      [15, 13, CC.blue],
      [14, 13, CC.blue],
      [15, 14, CC.blue],
      [14, 14, CC.blue], // onda direita
    ],
    glasses: SHADES,
  },
  // Verão no Brasil: óculos escuros, sunga verde-amarela e um solzão.
  summer: {
    ...EMPTY,
    back: [
      [14, 1, CC.sun],
      [13, 1, CC.yellow],
      [15, 1, CC.yellow],
      [14, 0, CC.yellow],
      [14, 2, CC.yellow],
      [13, 0, CC.sun],
      [15, 0, CC.sun], // sol com raios
    ],
    front: [
      ...hrun(11, 3, 12, CC.green), // sunga
      ...hrun(12, 4, 11, CC.green),
      [7, 11, CC.yellow],
      [8, 11, CC.yellow], // faixa amarela
    ],
    glasses: SHADES,
    sparkle: [
      [13, 3],
      [15, 2],
      [12, 1],
    ],
  },
  // Mago: chapéu pontudo estrelado e cajado com orbe que pulsa.
  wizard: {
    ...EMPTY,
    hat: [
      ...hrun(3, 2, 13, CC.purple), // aba
      ...hrun(2, 4, 11, CC.purple),
      ...hrun(1, 5, 9, CC.purpleL),
      [6, 0, CC.purple],
      [7, 0, CC.purple], // ponta
      [8, 2, CC.yellow], // estrela
      [5, 1, CC.white], // brilho
    ],
    hand: [
      [15, 3, CC.blue], // orbe mágico
      ...([4, 5, 6, 7, 8, 9, 10, 11] as const).map(
        (y) => [15, y, CC.wood] as Px,
      ), // cajado
    ],
    sparkle: [
      [14, 2],
      [13, 5],
      [14, 8],
    ],
  },
  // Rei: coroa de ouro com joias e manto vermelho que balança atrás.
  king: {
    ...EMPTY,
    back: [
      ...([4, 5, 6, 7, 8, 9, 10, 11, 12] as const).flatMap(
        (y) => [[1, y, CC.red] as Px, [14, y, CC.red] as Px],
      ),
      [0, 11, CC.red],
      [0, 12, CC.red],
      [15, 11, CC.red],
      [15, 12, CC.red], // abertura do manto
      [1, 12, CC.redL],
      [14, 12, CC.redL], // barra clara
    ],
    hat: [
      ...hrun(2, 4, 11, CC.yellow), // faixa da coroa
      [4, 1, CC.yellow],
      [7, 1, CC.yellow],
      [8, 1, CC.yellow],
      [11, 1, CC.yellow], // pontas
      [6, 2, CC.red],
      [9, 2, CC.blue], // joias
    ],
    sparkle: [
      [3, 2],
      [12, 1],
      [14, 3],
    ],
  },
  // Chef: toque branca, lencinho vermelho e colher de pau soltando vapor.
  chef: {
    ...EMPTY,
    hat: [
      ...hrun(3, 3, 12, CC.white),
      ...hrun(2, 3, 12, CC.white),
      ...hrun(1, 4, 11, CC.white),
      [4, 0, CC.white],
      [6, 0, CC.white],
      [8, 0, CC.white],
      [10, 0, CC.white], // fofuras da touca
    ],
    front: [
      ...hrun(11, 4, 11, CC.red), // lencinho
      [7, 12, CC.red],
      [8, 12, CC.red], // nó
    ],
    hand: [
      [14, 6, CC.cream],
      [15, 6, CC.cream],
      [14, 7, CC.cream],
      [15, 7, CC.cream], // concha da colher
      [15, 8, CC.wood],
      [15, 9, CC.wood],
      [15, 10, CC.wood], // cabo
    ],
    steam: [
      [14, 4],
      [15, 3],
      [14, 2],
    ],
  },
  // Ninja: faixa vermelha, máscara cobrindo a boca e katana nas costas.
  ninja: {
    ...EMPTY,
    back: [
      [11, 0, CC.dark], // empunhadura
      [12, 1, CC.steel],
      [13, 2, CC.steel], // lâmina
    ],
    hat: [
      ...hrun(5, 2, 13, CC.red), // faixa na testa
      [14, 5, CC.red],
      [15, 6, CC.red],
      [15, 7, CC.redL], // pontas soltas
    ],
    front: [
      ...hrun(9, 3, 12, CC.dark), // máscara
      ...hrun(10, 3, 12, CC.dark),
    ],
  },
  // Festa: chapéu de aniversário listrado, gravata-borboleta e confete.
  party: {
    ...EMPTY,
    hat: [
      ...hrun(3, 5, 10, CC.pink),
      ...hrun(2, 6, 9, CC.yellow),
      ...hrun(1, 6, 8, CC.blue),
      [7, 0, CC.pink], // pompom
    ],
    front: [
      [6, 11, CC.blue],
      [7, 11, CC.yellow],
      [8, 11, CC.yellow],
      [9, 11, CC.blue], // gravata-borboleta
    ],
    sparkle: [
      [2, 2],
      [13, 1],
      [1, 7],
      [14, 6],
      [3, 12],
    ],
  },
};

function rects(list: Px[], prefix: string) {
  return list.map(([x, y, fill], i) => (
    <rect key={`${prefix}-${i}`} x={x} y={y} width={1} height={1} fill={fill} />
  ));
}

function particles(list: [number, number][], cls: string, fill: string) {
  return list.map(([x, y], i) => (
    <g key={`${cls}-${i}`} className={`${cls}-${i + 1}`}>
      <rect x={x} y={y} width={0.6} height={0.6} fill={fill} />
    </g>
  ));
}

function buildGroups(tone: MascotTone) {
  const c = TONES[tone];
  const color = (ch: string): string | undefined => {
    if (ch === "e" || ch === "m") return DARK;
    if (ch === "c") return c.blush ?? BLUSH;
    return c[ch];
  };
  const groups: Record<string, React.ReactNode[]> = {
    body: [],
    eyes: [],
    mouth: [],
    light: [],
    blush: [],
  };
  for (let y = 0; y < ROWS.length; y++) {
    const row = ROWS[y];
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      const fill = color(ch);
      if (!fill) continue;
      groups[PART[ch]].push(
        <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={fill} />,
      );
    }
  }
  return groups;
}

export function MascotPixel({
  className,
  state = "idle",
  tone = "teal",
  costume,
  trackCursor = false,
  interactive = false,
}: {
  className?: string;
  state?: MascotState;
  tone?: MascotTone;
  costume?: MascotCostume;
  trackCursor?: boolean;
  interactive?: boolean;
}) {
  const groups = useMemo(() => buildGroups(tone), [tone]);
  const accent = TONES[tone].accent;
  // Prop tem prioridade (ex.: prévias no Guarda-roupa); senão usa a roupinha
  // ativa (sazonal automática ou a escolha manual salva).
  const autoCostume = useMascotCostume();
  const activeCostume: MascotCostume = costume ?? autoCostume;
  const art = COSTUMES[activeCostume] ?? EMPTY;
  const svgRef = useRef<SVGSVGElement>(null);
  const followRef = useRef<SVGGElement>(null);
  const [clickAnim, setClickAnim] = useState<string | null>(null);
  const lastReaction = useRef("");
  const clickTimer = useRef<number | undefined>(undefined);
  const soundEnabled = useStore((s) => s.settings.sound_enabled === "true");

  // Olhos seguem o cursor (só no hero, via trackCursor).
  useEffect(() => {
    if (!trackCursor) return;
    let raf = 0;
    const clamp = (v: number) => Math.max(-1, Math.min(1, v));
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const svg = svgRef.current;
        const follow = followRef.current;
        if (!svg || !follow) return;
        const r = svg.getBoundingClientRect();
        const dx = clamp((e.clientX - (r.left + r.width / 2)) / (r.width / 2));
        const dy = clamp((e.clientY - (r.top + r.height / 2)) / (r.height / 2));
        follow.style.transform = `translate(${dx * 0.7}px, ${dy * 0.6}px)`;
      });
    };
    window.addEventListener("pointermove", onMove);
    return () => {
      window.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(raf);
    };
  }, [trackCursor]);

  // Limpa o timer da reação ao desmontar.
  useEffect(() => () => window.clearTimeout(clickTimer.current), []);

  function handleClick() {
    if (!interactive) return;
    // Sorteia uma reação diferente da última (mais variedade).
    let pick = CLICK_REACTIONS[Math.floor(Math.random() * CLICK_REACTIONS.length)];
    if (pick === lastReaction.current) {
      const i = CLICK_REACTIONS.indexOf(pick);
      pick = CLICK_REACTIONS[(i + 1) % CLICK_REACTIONS.length];
    }
    lastReaction.current = pick;
    setClickAnim(pick);
    if (soundEnabled) {
      void import("@/lib/sound").then((m) => m.playReaction(pick));
    }
    window.clearTimeout(clickTimer.current);
    clickTimer.current = window.setTimeout(() => setClickAnim(null), 900);
  }

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 16 14"
      shapeRendering="crispEdges"
      aria-hidden
      data-state={state}
      data-costume={activeCostume === "none" ? undefined : activeCostume}
      data-click={clickAnim ?? undefined}
      onClick={handleClick}
      className={`mascot ${interactive ? "cursor-pointer" : ""} ${className ?? ""}`}
    >
      <g className="mascot-inner">
        {/* Camada da roupinha que fica ATRÁS do corpo (prancha, onda, sol). */}
        {art.back.length > 0 && (
          <g className="mascot-cos-back">{rects(art.back, "cb")}</g>
        )}
        <g className="mascot-body">{groups.body}</g>
        <g className="mascot-light">{groups.light}</g>
        {/* Engrenagem do estado "trabalhando" (gira sobre a antena). */}
        <g className="mascot-gear">
          <rect x={7} y={1} width={2} height={2} fill={TONES[tone].o} />
          <rect x={7.5} y={1.5} width={1} height={1} fill={accent} />
        </g>
        <g ref={followRef} className="mascot-eyes-follow">
          <g className="mascot-eyes">{groups.eyes}</g>
        </g>
        <g className="mascot-mouth">{groups.mouth}</g>
        <g className="mascot-blush">{groups.blush}</g>
        {/* Camadas da roupinha na FRENTE do corpo. */}
        {art.front.length > 0 && (
          <g className="mascot-cos-front">{rects(art.front, "cf")}</g>
        )}
        {art.hat.length > 0 && (
          <g className="mascot-cos-hat">{rects(art.hat, "ch")}</g>
        )}
        {art.glasses.length > 0 && (
          <g className="mascot-cos-glasses">{rects(art.glasses, "cg")}</g>
        )}
        {art.hand.length > 0 && (
          <g className="mascot-cos-hand">{rects(art.hand, "cn")}</g>
        )}
        {art.steam.length > 0 && (
          <g className="mascot-steam">
            {particles(art.steam, "mascot-steam", CC.white)}
          </g>
        )}
        {art.sparkle.length > 0 && (
          <g className="mascot-sparkle">
            {particles(art.sparkle, "mascot-sparkle", CC.yellow)}
          </g>
        )}
        {/* Caneca de café "esperando o código": só aparece nos estados
            trabalhando/pensando (controlado por CSS via data-state). */}
        <g className="mascot-workmug">
          <rect x={0} y={9} width={1} height={1} fill={CC.cream} />
          <rect x={1} y={9} width={1} height={1} fill={CC.cream} />
          <rect x={0} y={10} width={1} height={1} fill={CC.choc} />
          <rect x={1} y={10} width={1} height={1} fill={CC.choc} />
          <rect x={0} y={11} width={1} height={1} fill={CC.choc} />
          <rect x={1} y={11} width={1} height={1} fill={CC.choc} />
          <g className="mascot-worksteam">
            <g className="mascot-wsteam-1">
              <rect x={0} y={8} width={0.6} height={0.6} fill={CC.white} />
            </g>
            <g className="mascot-wsteam-2">
              <rect x={1} y={7} width={0.6} height={0.6} fill={CC.white} />
            </g>
            <g className="mascot-wsteam-3">
              <rect x={0.4} y={6} width={0.6} height={0.6} fill={CC.white} />
            </g>
          </g>
        </g>
        <g className="mascot-dots">
          {DOTS.map(([x, y]) => (
            <rect
              key={`d-${x}-${y}`}
              className="mascot-dot"
              x={x}
              y={y}
              width={1}
              height={1}
              fill={accent}
            />
          ))}
        </g>
        <g className="mascot-sweat">
          {SWEAT.map(([x, y]) => (
            <rect key={`s-${x}-${y}`} x={x} y={y} width={1} height={1} fill="#bae6fd" />
          ))}
        </g>
        <g className="mascot-sleep">
          {ZS.map(([ox, oy], i) => (
            <g key={`z-${i}`} className={`mascot-z mascot-z-${i + 1}`}>
              {ZBASE.map(([x, y]) => (
                <rect
                  key={`z-${i}-${x}-${y}`}
                  x={ox + x * 0.5}
                  y={oy + y * 0.5}
                  width={0.5}
                  height={0.5}
                  fill={accent}
                />
              ))}
            </g>
          ))}
        </g>
        {/* Coraçõezinhos da reação de clique "love". */}
        <g className="mascot-hearts">
          {HEARTS.map(([ox, oy], i) => (
            <g key={`h-${i}`} className={`mascot-heart mascot-heart-${i + 1}`}>
              {HEART.map(([x, y]) => (
                <rect
                  key={`h-${i}-${x}-${y}`}
                  x={ox + x * 0.6}
                  y={oy + y * 0.6}
                  width={0.6}
                  height={0.6}
                  fill="#fb7185"
                />
              ))}
            </g>
          ))}
        </g>
      </g>
    </svg>
  );
}
