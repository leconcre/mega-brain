import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import ForceGraph3D from "react-force-graph-3d";
import { Vector2 } from "three";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { Search, Loader2, RefreshCw, X, FileText, MessageSquare } from "lucide-react";
import { openPath } from "@/lib/open";
import { ipc } from "@/lib/ipc";
import type { GraphNode, VaultGraph } from "@/lib/types";

// Paleta neon (cores vivas para brilhar com o bloom no fundo preto).
const NEON = [
  "#22d3ee", // ciano
  "#a855f7", // violeta
  "#f472b6", // rosa
  "#4ade80", // verde-lima
  "#fb923c", // laranja
  "#60a5fa", // azul
  "#facc15", // amarelo
  "#f87171", // vermelho
  "#2dd4bf", // turquesa
  "#c084fc", // lilás
];

const DIM = "#3a3a3a";

export function MemorySphere() {
  const fgRef = useRef<any>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const bloomAdded = useRef(false);
  const [graph, setGraph] = useState<VaultGraph | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<GraphNode | null>(null);
  const [dims, setDims] = useState({ w: 0, h: 0 });
  // Perda de contexto WebGL: deixa o erro visível e permite remontar o canvas
  // com um contexto novo (key) em vez de ficar numa tela preta silenciosa.
  const [glLost, setGlLost] = useState(false);
  const [glKey, setGlKey] = useState(0);

  // Cor por cluster (estável pela ordem em `clusters`).
  const clusterColor = useMemo(() => {
    const map = new Map<string, string>();
    graph?.clusters.forEach((c, i) => map.set(c.key, NEON[i % NEON.length]));
    return map;
  }, [graph]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const g = await ipc.vaultGraph(350);
      setGraph(g);
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Mede o container (canvas precisa de width/height explícitos). Faz retry por
  // frame até o layout resolver: se medíssemos 0×0 no mount (corrida do flex /
  // reveal do Suspense), o gráfico nunca renderizava — causa intermitente de
  // "esfera não aparece".
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    let raf = 0;
    const apply = (w: number, h: number) => {
      if (w > 0 && h > 0) setDims({ w, h });
    };
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) {
        setDims({ w, h });
      } else {
        raf = requestAnimationFrame(measure); // layout ainda não pronto
      }
    };
    const ro = new ResizeObserver(() => apply(el.clientWidth, el.clientHeight));
    ro.observe(el);
    measure();
    return () => {
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  // Libera o contexto WebGL ao desmontar (fechamento do app). Belt-and-suspenders.
  useEffect(() => {
    return () => {
      try {
        const r = fgRef.current?.renderer?.();
        r?.dispose?.();
        r?.forceContextLoss?.();
      } catch {
        /* renderer já liberado */
      }
    };
  }, []);

  // Como a view fica viva mas escondida (keep-alive) ao trocar de aba, pausamos
  // o loop de render do force-graph quando a esfera não está visível — e o
  // retomamos (com re-medição) ao voltar. Sem isso, gastaria GPU à toa em
  // segundo plano.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => {
      const fg = fgRef.current;
      if (!fg) return;
      if (entry.isIntersecting) {
        fg.resumeAnimation?.();
        // Recalcula tamanho ao reaparecer (estava 0×0 enquanto escondida).
        if (el.clientWidth > 0 && el.clientHeight > 0) {
          setDims({ w: el.clientWidth, h: el.clientHeight });
        }
      } else {
        fg.pauseAnimation?.();
      }
    });
    io.observe(el);
    return () => io.disconnect();
  }, [graph]);

  // Bloom (brilho neon) + pausa de render quando a janela está oculta.
  useEffect(() => {
    const fg = fgRef.current;
    if (!fg || !graph) return;
    // Cap do pixel ratio: corta o custo em telas de alta densidade sem perda
    // visível — uma das maiores fontes de travamento.
    try {
      fg.renderer().setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    } catch {
      /* renderer ainda não pronto */
    }
    // Bloom UMA única vez, em metade da resolução e intensidade contida.
    // (Antes recriava o passe a cada recarga, empilhando custo.)
    if (!bloomAdded.current) {
      try {
        const res = new Vector2(
          Math.max(160, Math.round((dims.w || 800) / 2)),
          Math.max(120, Math.round((dims.h || 600) / 2)),
        );
        const bloom = new UnrealBloomPass(res, 1.0, 0.6, 0.18);
        fg.postProcessingComposer().addPass(bloom);
        bloomAdded.current = true;
      } catch {
        /* composer ainda não pronto */
      }
    }
    const onVis = () => {
      if (document.hidden) fg.pauseAnimation?.();
      else fg.resumeAnimation?.();
    };
    document.addEventListener("visibilitychange", onVis);

    // Perda de contexto WebGL (limite de GPU, sleep, troca de GPU): evita o
    // comportamento padrão (canvas preto mudo) e mostra um aviso com "Recarregar".
    let canvas: HTMLCanvasElement | undefined;
    try {
      canvas = fg.renderer()?.domElement;
    } catch {
      /* renderer ainda não pronto */
    }
    const onLost = (e: Event) => {
      e.preventDefault();
      setGlLost(true);
    };
    canvas?.addEventListener("webglcontextlost", onLost);

    return () => {
      document.removeEventListener("visibilitychange", onVis);
      canvas?.removeEventListener("webglcontextlost", onLost);
      fg.pauseAnimation?.();
    };
    // glKey: re-roda ao remontar o canvas (reanexa listener, reaplica bloom).
  }, [graph, glKey]);

  const q = query.trim().toLowerCase();
  const matches = useCallback(
    (n: GraphNode) =>
      !q ||
      n.label.toLowerCase().includes(q) ||
      n.cluster.toLowerCase().includes(q) ||
      n.tags.some((t) => t.includes(q)),
    [q],
  );

  const nodeColor = useCallback(
    (n: GraphNode) => {
      if (q && !matches(n)) return DIM;
      return clusterColor.get(n.cluster) || NEON[0];
    },
    [q, matches, clusterColor],
  );

  const graphData = useMemo(
    () => (graph ? { nodes: graph.nodes, links: graph.links } : { nodes: [], links: [] }),
    [graph],
  );

  function focusNode(n: GraphNode) {
    const fg = fgRef.current;
    const node = n as any;
    if (!fg || node.x == null) return;
    const dist = 120;
    const ratio = 1 + dist / Math.hypot(node.x, node.y, node.z || 0 || 1);
    fg.cameraPosition(
      { x: node.x * ratio, y: node.y * ratio, z: (node.z || 0) * ratio },
      node,
      1200,
    );
  }

  const hasNotes = (graph?.nodes.length ?? 0) > 0;

  return (
    <div ref={wrapRef} className="relative h-full w-full overflow-hidden bg-black">
      {dims.w > 0 && hasNotes && !glLost && (
        <ForceGraph3D
          key={glKey}
          ref={fgRef}
          width={dims.w}
          height={dims.h}
          graphData={graphData}
          backgroundColor="#000000"
          showNavInfo={false}
          nodeLabel={(n: any) => `<div style="font:12px Inter;color:#fff">${n.label}<br/><span style="color:#888">${n.cluster}</span></div>`}
          nodeVal={(n: any) => 1 + n.size * 0.3}
          nodeColor={nodeColor as any}
          nodeOpacity={0.92}
          nodeResolution={8}
          linkColor={(l: any) =>
            l.kind === "link" ? "#8a8aff" : l.kind === "similar" ? "#5a5a99" : "#444466"
          }
          linkOpacity={0.5}
          linkWidth={(l: any) => (l.kind === "link" ? 0.7 : 0.35)}
          cooldownTicks={120}
          warmupTicks={0}
          onNodeClick={(n: any) => {
            setSelected(n as GraphNode);
            focusNode(n as GraphNode);
          }}
        />
      )}

      {/* Busca */}
      {hasNotes && (
        <div className="absolute left-4 top-4 z-10 w-72">
          <div className="flex items-center gap-2 rounded-lg border border-line/60 bg-base/80 px-3 py-2 backdrop-blur">
            <Search className="h-4 w-4 text-faint" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar nota, pasta ou tag…"
              className="w-full bg-transparent text-sm text-ink placeholder:text-faint focus:outline-none"
            />
            {query && (
              <button onClick={() => setQuery("")} className="text-faint hover:text-ink">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {q && (
            <p className="mt-1 px-1 text-[11px] text-faint">
              {graph?.nodes.filter(matches).length ?? 0} em destaque
            </p>
          )}
        </div>
      )}

      {/* Legenda de clusters */}
      {hasNotes && (
        <div className="absolute right-4 top-4 z-10 max-h-[40%] w-52 overflow-y-auto rounded-lg border border-line/60 bg-base/80 p-3 backdrop-blur">
          <p className="mb-2 text-[10px] uppercase tracking-wide text-faint">Clusters</p>
          <div className="space-y-1">
            {graph?.clusters.slice(0, 12).map((c) => (
              <button
                key={c.key}
                onClick={() => setQuery(c.key)}
                className="flex w-full items-center gap-2 text-left"
                title={`Destacar ${c.key}`}
              >
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ background: clusterColor.get(c.key), boxShadow: `0 0 6px ${clusterColor.get(c.key)}` }}
                />
                <span className="min-w-0 flex-1 truncate text-xs text-muted">{c.key}</span>
                <span className="text-[11px] text-faint">{c.count}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Detalhe do nó selecionado */}
      {selected && (
        <div className="absolute bottom-4 left-4 z-10 w-80 rounded-lg border border-line/60 bg-base/85 p-3 backdrop-blur">
          <div className="flex items-start gap-2.5">
            {selected.is_conversation ? (
              <MessageSquare className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
            ) : (
              <FileText className="mt-0.5 h-4 w-4 shrink-0 text-faint" />
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm text-ink" title={selected.label}>
                {selected.label}
              </p>
              <p className="truncate text-[11px] text-faint">{selected.cluster}</p>
              {selected.tags.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {selected.tags.slice(0, 6).map((t) => (
                    <span key={t} className="chip text-[10px]">
                      #{t}
                    </span>
                  ))}
                </div>
              )}
              <button
                className="btn-subtle mt-2 h-7 text-xs"
                onClick={() => void openPath(selected.path)}
              >
                Abrir nota
              </button>
            </div>
            <button onClick={() => setSelected(null)} className="text-faint hover:text-ink">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Rodapé: contagem + atualizar */}
      {hasNotes && (
        <div className="absolute bottom-4 right-4 z-10 flex items-center gap-2 rounded-lg border border-line/60 bg-base/80 px-3 py-1.5 text-[11px] text-faint backdrop-blur">
          <span>
            {graph?.nodes.length} nós · {graph?.links.length} conexões
            {graph?.truncated && ` (de ${graph.total_notes})`}
          </span>
          <button onClick={() => void load()} className="hover:text-ink" title="Recarregar">
            <RefreshCw className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Contexto WebGL perdido: oferece remontar com um contexto novo. */}
      {glLost && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-black px-6 text-center">
          <p className="text-sm text-ink">A visualização 3D perdeu o contexto gráfico.</p>
          <button
            className="btn-subtle h-8"
            onClick={() => {
              bloomAdded.current = false;
              setGlKey((k) => k + 1);
              setGlLost(false);
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Recarregar a esfera
          </button>
        </div>
      )}

      {/* Estados */}
      {loading && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/40">
          <Loader2 className="h-6 w-6 animate-spin text-accent" />
        </div>
      )}
      {!loading && !hasNotes && (
        <div className="absolute inset-0 flex items-center justify-center px-6 text-center">
          <p className="max-w-sm text-sm text-faint">
            {error
              ? `Não consegui montar a esfera: ${error}`
              : "Nenhuma nota no vault ainda. Converse com o Claude (ou configure o vault em Configurações) para a esfera ganhar vida."}
          </p>
        </div>
      )}
    </div>
  );
}
