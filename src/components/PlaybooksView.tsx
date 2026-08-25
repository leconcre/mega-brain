import { useMemo, useState } from "react";
import {
  Rocket,
  Globe,
  GraduationCap,
  Megaphone,
  Workflow,
  Sparkles,
  X,
  ArrowRight,
  Copy,
  Check,
} from "lucide-react";
import { useStore } from "@/store/useStore";
import { clsx } from "@/lib/clsx";
import {
  CATEGORIES,
  playbooksByCategory,
  type CategoryInfo,
  type Playbook,
  type PlaybookCategory,
} from "@/lib/playbooks";

// Mapeia o nome do ícone (string nos dados) para o componente lucide.
const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  Globe,
  GraduationCap,
  Megaphone,
  Workflow,
};

export function PlaybooksView() {
  const [active, setActive] = useState<Playbook | null>(null);
  const [filter, setFilter] = useState<PlaybookCategory | "all">("all");

  const cats = useMemo(
    () => (filter === "all" ? CATEGORIES : CATEGORIES.filter((c) => c.key === filter)),
    [filter],
  );

  return (
    <div className="flex h-full flex-col">
      {/* Cabeçalho */}
      <div className="flex items-center justify-between border-b border-line px-6 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10">
            <Rocket className="h-4.5 w-4.5 text-accent" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-ink">Playbooks</h2>
            <p className="text-xs text-muted">
              Modelos prontos por tarefa — preencha e gere num chat novo.
            </p>
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto max-w-5xl space-y-6">
          {/* Filtro por categoria */}
          <div className="flex flex-wrap items-center gap-1.5">
            <FilterChip
              label="Tudo"
              active={filter === "all"}
              onClick={() => setFilter("all")}
            />
            {CATEGORIES.map((c) => (
              <FilterChip
                key={c.key}
                label={c.label}
                active={filter === c.key}
                onClick={() => setFilter(c.key)}
              />
            ))}
          </div>

          {cats.map((cat) => (
            <CategorySection key={cat.key} cat={cat} onPick={setActive} />
          ))}
        </div>
      </div>

      {active && <PlaybookModal playbook={active} onClose={() => setActive(null)} />}
    </div>
  );
}

function FilterChip({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={clsx(
        "rounded-full border px-3 py-1 text-xs transition-colors",
        active
          ? "border-accent/40 bg-accent/15 text-accent"
          : "border-line bg-elevated text-muted hover:text-ink",
      )}
    >
      {label}
    </button>
  );
}

function CategorySection({
  cat,
  onPick,
}: {
  cat: CategoryInfo;
  onPick: (p: Playbook) => void;
}) {
  const items = playbooksByCategory(cat.key);
  const Icon = ICONS[cat.icon] ?? Sparkles;
  if (items.length === 0) return null;

  return (
    <section>
      <div className="mb-2.5 flex items-center gap-2">
        <Icon className="h-4 w-4 text-accent" />
        <h3 className="text-sm font-semibold text-ink">{cat.label}</h3>
        <span className="text-xs text-faint">· {cat.blurb}</span>
      </div>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((p) => (
          <button
            key={p.id}
            onClick={() => onPick(p)}
            className="surface group flex h-full flex-col rounded-lg p-3.5 text-left transition-colors hover:border-line-strong"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-sm font-medium text-ink">{p.title}</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-accent" />
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted">{p.desc}</p>
          </button>
        ))}
      </div>
    </section>
  );
}

function PlaybookModal({
  playbook,
  onClose,
}: {
  playbook: Playbook;
  onClose: () => void;
}) {
  const sendInNewChat = useStore((s) => s.sendInNewChat);
  const streaming = useStore((s) => s.streaming);
  const [values, setValues] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState(false);

  const set = (k: string, v: string) => setValues((prev) => ({ ...prev, [k]: v }));

  const missing = playbook.fields.filter(
    (f) => f.required && !(values[f.key] && values[f.key].trim()),
  );
  const prompt = playbook.build(values);

  function chatTitle(): string {
    const first = playbook.fields[0]?.key;
    const hint = first ? (values[first] || "").trim() : "";
    return hint ? `${playbook.title} — ${hint}` : playbook.title;
  }

  async function generate() {
    if (missing.length || streaming) return;
    await sendInNewChat(prompt, chatTitle());
    onClose();
  }

  async function copyPrompt() {
    await navigator.clipboard.writeText(prompt).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="surface flex max-h-[85vh] w-full max-w-lg flex-col rounded-xl border border-line-strong"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabeçalho do modal */}
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-3.5">
          <div>
            <h3 className="text-sm font-semibold text-ink">{playbook.title}</h3>
            <p className="mt-0.5 text-xs text-muted">{playbook.desc}</p>
          </div>
          <button className="text-faint hover:text-ink" onClick={onClose} title="Fechar">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Campos */}
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {playbook.fields.map((field) => (
            <div key={field.key}>
              <label className="mb-1 flex items-center gap-1 text-xs font-medium text-muted">
                {field.label}
                {field.required && <span className="text-accent">*</span>}
              </label>
              {field.type === "textarea" ? (
                <textarea
                  value={values[field.key] ?? ""}
                  onChange={(e) => set(field.key, e.target.value)}
                  placeholder={field.placeholder}
                  rows={3}
                  className="w-full resize-y rounded-DEFAULT border border-line bg-elevated px-2.5 py-1.5 text-sm text-ink placeholder:text-faint focus:border-line-strong focus:outline-none"
                />
              ) : field.type === "select" ? (
                <select
                  value={values[field.key] ?? ""}
                  onChange={(e) => set(field.key, e.target.value)}
                  className="w-full rounded-DEFAULT border border-line bg-elevated px-2.5 py-1.5 text-sm text-ink focus:border-line-strong focus:outline-none"
                >
                  <option value="">Selecione…</option>
                  {field.options?.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  value={values[field.key] ?? ""}
                  onChange={(e) => set(field.key, e.target.value)}
                  placeholder={field.placeholder}
                  className="w-full rounded-DEFAULT border border-line bg-elevated px-2.5 py-1.5 text-sm text-ink placeholder:text-faint focus:border-line-strong focus:outline-none"
                />
              )}
              {field.help && (
                <p className="mt-1 text-[11px] text-faint">{field.help}</p>
              )}
            </div>
          ))}
          <p className="text-[11px] text-faint">
            Campos em branco viram suposições do Claude — ele sinaliza entre
            [colchetes] o que você deve confirmar. Os campos com{" "}
            <span className="text-accent">*</span> são obrigatórios.
          </p>
        </div>

        {/* Rodapé */}
        <div className="flex items-center justify-between gap-2 border-t border-line px-5 py-3">
          <button
            className="btn-ghost h-8 text-xs"
            onClick={() => void copyPrompt()}
            title="Copiar o prompt gerado"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-success" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            {copied ? "Copiado" : "Copiar prompt"}
          </button>
          <button
            className="btn-accent h-8"
            onClick={() => void generate()}
            disabled={missing.length > 0 || streaming}
            title={
              missing.length
                ? `Preencha: ${missing.map((m) => m.label).join(", ")}`
                : "Abre um chat novo com o prompt pronto"
            }
          >
            <Sparkles className="h-3.5 w-3.5" />
            Gerar no chat
          </button>
        </div>
      </div>
    </div>
  );
}
