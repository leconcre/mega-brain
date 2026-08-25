import { useEffect, useMemo, useRef, useState } from "react";
import {
  Plus,
  Search,
  MessageSquare,
  BarChart3,
  Settings,
  Trash2,
  Brain,
  Users,
  Clapperboard,
  TerminalSquare,
  Plug,
  Target,
  Rocket,
  Shirt,
  Star,
  Tag,
  X,
} from "lucide-react";
import { useStore } from "@/store/useStore";
import { clsx } from "@/lib/clsx";
import { ipc } from "@/lib/ipc";
import { MascotPixel } from "./MascotPixel";
import { useMascotMood, useMascotTone } from "@/lib/useMascot";
import { parseIdList, parseTagMap } from "@/lib/history";
import type { Conversation, SearchHit } from "@/lib/types";

// Versão do app (do tauri.conf.json) — visível para saber qual build está
// instalada (ex.: conferir se uma atualização realmente entrou).
function useAppVersion(): string {
  const [v, setV] = useState("");
  useEffect(() => {
    void import("@tauri-apps/api/app")
      .then((m) => m.getVersion())
      .then(setV)
      .catch(() => {});
  }, []);
  return v;
}

export function Sidebar() {
  const conversations = useStore((s) => s.conversations);
  const activeId = useStore((s) => s.activeId);
  const view = useStore((s) => s.view);
  const select = useStore((s) => s.selectConversation);
  const create = useStore((s) => s.newConversation);
  const del = useStore((s) => s.deleteConversation);
  const setView = useStore((s) => s.setView);
  const saveSetting = useStore((s) => s.saveSetting);
  const favRaw = useStore((s) => s.settings.fav_convs);
  const tagsRaw = useStore((s) => s.settings.conv_tags);
  const [query, setQuery] = useState("");
  const [onlyFav, setOnlyFav] = useState(false);
  // Busca global: acertos no CONTEÚDO das conversas (FTS5 no backend),
  // atualizados com debounce enquanto se digita.
  const [hits, setHits] = useState<SearchHit[]>([]);

  const favs = useMemo(() => new Set(parseIdList(favRaw)), [favRaw]);
  const tagMap = useMemo(() => parseTagMap(tagsRaw), [tagsRaw]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      return;
    }
    const t = setTimeout(() => {
      void ipc
        .searchMessages(q, 20)
        .then(setHits)
        .catch(() => setHits([]));
    }, 250);
    return () => clearTimeout(t);
  }, [query]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return conversations.filter((c) => {
      if (onlyFav && !favs.has(c.id)) return false;
      if (!q) return true;
      const inTitle = c.title.toLowerCase().includes(q);
      const inTags = (tagMap[c.id] ?? []).some((t) => t.toLowerCase().includes(q));
      return inTitle || inTags;
    });
  }, [conversations, query, onlyFav, favs, tagMap]);

  function toggleFav(id: string) {
    const next = new Set(favs);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    void saveSetting("fav_convs", JSON.stringify([...next]));
  }

  function setTags(id: string, tags: string[]) {
    const next = { ...tagMap };
    if (tags.length) next[id] = tags;
    else delete next[id];
    void saveSetting("conv_tags", JSON.stringify(next));
  }

  return (
    <aside className="flex h-full w-72 flex-col border-r border-line bg-surface">
      {/* Marca — o mascote reage ao Claude (pensa, fala e comemora). */}
      <div className="flex items-center gap-2.5 px-4 pb-3 pt-4">
        <BrandMascot />
        <span className="text-sm font-semibold tracking-tight">Mega Brain</span>
        <AppVersionBadge />
      </div>

      {/* Nova conversa */}
      <div className="px-3">
        <button className="btn-subtle w-full justify-start" onClick={() => void create()}>
          <Plus className="h-4 w-4" />
          Nova conversa
        </button>
      </div>

      {/* Busca + filtro de favoritas */}
      <div className="px-3 pt-3">
        <div className="flex items-center gap-2 rounded-DEFAULT border border-line bg-elevated px-2.5 py-1.5">
          <Search className="h-3.5 w-3.5 text-faint" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar em títulos, tags e mensagens"
            className="w-full bg-transparent text-sm text-ink placeholder:text-faint focus:outline-none"
          />
          <button
            onClick={() => setOnlyFav((v) => !v)}
            title={onlyFav ? "Mostrar todas" : "Só favoritas"}
            className={clsx(
              "shrink-0 transition-colors",
              onlyFav ? "text-warn" : "text-faint hover:text-ink",
            )}
          >
            <Star className={clsx("h-3.5 w-3.5", onlyFav && "fill-current")} />
          </button>
        </div>
      </div>

      {/* Lista */}
      <nav className="mt-3 min-h-0 flex-1 overflow-y-auto px-2">
        {filtered.length === 0 && (
          <p className="px-3 py-6 text-center text-xs text-faint">
            {onlyFav ? "Nenhuma favorita ainda." : "Nenhuma conversa ainda."}
          </p>
        )}
        {filtered.map((c) => (
          <ConvRow
            key={c.id}
            conv={c}
            active={activeId === c.id && view === "chat"}
            fav={favs.has(c.id)}
            tags={tagMap[c.id] ?? []}
            onSelect={() => void select(c.id)}
            onDelete={() => void del(c.id)}
            onToggleFav={() => toggleFav(c.id)}
            onSetTags={(t) => setTags(c.id, t)}
          />
        ))}

        {/* Busca global: acertos dentro do conteúdo das conversas. */}
        {query.trim().length >= 2 && hits.length > 0 && (
          <div className="mt-3">
            <p className="px-2.5 pb-1 text-[10px] font-medium uppercase tracking-wide text-faint">
              No conteúdo das conversas
            </p>
            {hits.map((h) => (
              <button
                key={h.message_id}
                className="mb-0.5 w-full rounded-DEFAULT px-2.5 py-2 text-left transition-colors hover:bg-elevated/60"
                onClick={() => void select(h.conversation_id)}
                title={h.conversation_title}
              >
                <span className="block truncate text-xs font-medium text-ink">
                  {h.conversation_title}
                </span>
                <span className="mt-0.5 block truncate text-[11px] text-faint">
                  <SnippetText snippet={h.snippet} />
                </span>
              </button>
            ))}
          </div>
        )}
      </nav>

      {/* Navegação inferior */}
      <div className="border-t border-line p-2">
        <NavItem
          icon={<Users className="h-4 w-4" />}
          label="Especialistas"
          active={view === "specialists"}
          onClick={() => setView("specialists")}
        />
        <NavItem
          icon={<Target className="h-4 w-4" />}
          label="Prospecção"
          active={view === "prospeccao"}
          onClick={() => setView("prospeccao")}
        />
        <NavItem
          icon={<Rocket className="h-4 w-4" />}
          label="Playbooks"
          active={view === "playbooks"}
          onClick={() => setView("playbooks")}
        />
        <NavItem
          icon={<Clapperboard className="h-4 w-4" />}
          label="Studio (vídeo / 3D)"
          active={view === "studio"}
          onClick={() => setView("studio")}
        />
        <NavItem
          icon={<TerminalSquare className="h-4 w-4" />}
          label="Comandos"
          active={view === "comandos"}
          onClick={() => setView("comandos")}
        />
        <NavItem
          icon={<Plug className="h-4 w-4" />}
          label="Conectores"
          active={view === "conectores"}
          onClick={() => setView("conectores")}
        />
        <NavItem
          icon={<Shirt className="h-4 w-4" />}
          label="Guarda-roupa"
          active={view === "guardaroupa"}
          onClick={() => setView("guardaroupa")}
        />
        <NavItem
          icon={<Brain className="h-4 w-4" />}
          label="Memória"
          active={view === "memory"}
          onClick={() => setView("memory")}
        />
        <NavItem
          icon={<BarChart3 className="h-4 w-4" />}
          label="Dashboard de uso"
          active={view === "dashboard"}
          onClick={() => setView("dashboard")}
        />
        <NavItem
          icon={<Settings className="h-4 w-4" />}
          label="Configurações"
          active={view === "settings"}
          onClick={() => setView("settings")}
        />
      </div>
    </aside>
  );
}

function NavItem({
  icon,
  label,
  active,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={clsx(
        "group relative flex w-full items-center gap-2.5 rounded-DEFAULT px-2.5 py-2 text-sm transition-all duration-200",
        active
          ? "bg-elevated text-ink"
          : "text-muted hover:translate-x-0.5 hover:bg-elevated/60 hover:text-ink",
      )}
    >
      {/* Barra de acento que desliza ao ficar ativo. */}
      <span
        className={clsx(
          "absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-full bg-accent transition-all duration-200",
          active ? "scale-y-100 opacity-100" : "scale-y-0 opacity-0",
        )}
      />
      <span
        className={clsx(
          "shrink-0 transition-transform duration-200 group-hover:scale-110",
          active && "text-accent",
        )}
      >
        {icon}
      </span>
      {label}
    </button>
  );
}

// Trecho de busca com o termo destacado: o backend marca com « e »; aqui os
// marcadores viram texto em cor de acento.
function SnippetText({ snippet }: { snippet: string }) {
  const parts = snippet.split(/[«»]/);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <span key={i} className="font-medium text-accent">
            {p}
          </span>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

// Formata o custo acumulado de uma conversa (US$, vírgula pt-BR).
function fmtCost(v: number): string {
  if (v < 0.005) return "";
  return `US$ ${v.toFixed(2).replace(".", ",")}`;
}

// Linha de uma conversa no histórico: seleciona, favorita (estrela), edita tags
// e apaga. As tags aparecem como chips abaixo do título.
function ConvRow({
  conv,
  active,
  fav,
  tags,
  onSelect,
  onDelete,
  onToggleFav,
  onSetTags,
}: {
  conv: Conversation;
  active: boolean;
  fav: boolean;
  tags: string[];
  onSelect: () => void;
  onDelete: () => void;
  onToggleFav: () => void;
  onSetTags: (tags: string[]) => void;
}) {
  const [editing, setEditing] = useState(false);

  return (
    <div
      className={clsx(
        "group relative mb-0.5 cursor-pointer rounded-DEFAULT px-2.5 py-2 transition-all duration-200",
        active
          ? "bg-elevated text-ink"
          : "text-muted hover:translate-x-0.5 hover:bg-elevated/60 hover:text-ink",
      )}
      onClick={onSelect}
    >
      <div className="flex items-center gap-2">
        <MessageSquare
          className={clsx(
            "h-3.5 w-3.5 shrink-0 transition-colors",
            active ? "text-accent" : "text-faint",
          )}
        />
        <span className="min-w-0 flex-1 truncate text-sm">{conv.title}</span>
        {/* Estrela: visível sempre se favorita; senão, só no hover. */}
        <button
          className={clsx(
            "shrink-0 transition-colors",
            fav
              ? "text-warn"
              : "hidden text-faint hover:text-warn group-hover:block",
          )}
          title={fav ? "Desfavoritar" : "Favoritar"}
          onClick={(e) => {
            e.stopPropagation();
            onToggleFav();
          }}
        >
          <Star className={clsx("h-3.5 w-3.5", fav && "fill-current")} />
        </button>
        <button
          className="hidden shrink-0 text-faint hover:text-accent group-hover:block"
          title="Tags"
          onClick={(e) => {
            e.stopPropagation();
            setEditing((v) => !v);
          }}
        >
          <Tag className="h-3.5 w-3.5" />
        </button>
        <button
          className="hidden shrink-0 text-faint hover:text-danger group-hover:block"
          title="Apagar conversa"
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Custo real acumulado + chips de tags */}
      {(fmtCost(conv.cost_usd) || tags.length > 0) && (
        <div className="ml-5 mt-1 flex flex-wrap items-center gap-1">
          {fmtCost(conv.cost_usd) && (
            <span className="text-[10px] tabular-nums text-faint" title="Custo total desta conversa (telemetria real)">
              {fmtCost(conv.cost_usd)}
            </span>
          )}
          {tags.map((t) => (
            <span
              key={t}
              className="rounded-full border border-line bg-surface px-1.5 py-0.5 text-[10px] text-muted"
            >
              {t}
            </span>
          ))}
        </div>
      )}

      {editing && (
        <TagEditor
          tags={tags}
          onChange={onSetTags}
          onClose={() => setEditing(false)}
        />
      )}
    </div>
  );
}

// Editor inline de tags de uma conversa: adiciona com Enter, remove no x.
function TagEditor({
  tags,
  onChange,
  onClose,
}: {
  tags: string[];
  onChange: (tags: string[]) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [onClose]);

  function add() {
    const t = value.trim().toLowerCase();
    if (t && !tags.includes(t)) onChange([...tags, t]);
    setValue("");
  }

  return (
    <div
      ref={ref}
      className="mt-2 rounded-DEFAULT border border-line bg-surface p-2"
      onClick={(e) => e.stopPropagation()}
    >
      {tags.length > 0 && (
        <div className="mb-1.5 flex flex-wrap gap-1">
          {tags.map((t) => (
            <span
              key={t}
              className="flex items-center gap-1 rounded-full border border-line bg-elevated px-1.5 py-0.5 text-[10px] text-muted"
            >
              {t}
              <button
                className="text-faint hover:text-danger"
                onClick={() => onChange(tags.filter((x) => x !== t))}
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </span>
          ))}
        </div>
      )}
      <input
        autoFocus
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            add();
          } else if (e.key === "Escape") {
            onClose();
          }
        }}
        placeholder="nova tag + Enter"
        className="w-full bg-transparent text-xs text-ink placeholder:text-faint focus:outline-none"
      />
    </div>
  );
}

function AppVersionBadge() {
  const version = useAppVersion();
  if (!version) return null;
  return (
    <span className="rounded-full border border-line bg-elevated px-1.5 py-0.5 text-[10px] text-faint">
      v{version}
    </span>
  );
}

// Mascote da marca: reflete o estado do Claude em tempo real (pensa, fala,
// fica curioso esperando você, comemora ao terminar e se preocupa com erros).
function BrandMascot() {
  const mood = useMascotMood();
  const tone = useMascotTone();
  return <MascotPixel className="h-6 w-auto" state={mood} tone={tone} interactive />;
}
