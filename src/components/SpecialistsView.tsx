import { useEffect, useState } from "react";
import {
  Users,
  Sparkles,
  Plus,
  Wand2,
  Pencil,
  Trash2,
  X,
  Save,
} from "lucide-react";
import { ipc } from "@/lib/ipc";
import { useStore } from "@/store/useStore";
import type { Agent, Skill } from "@/lib/types";
import { clsx } from "@/lib/clsx";

type Tab = "agents" | "skills";

const EMPTY_AGENT: Agent = {
  name: "",
  description: "",
  tools: "",
  model: "",
  prompt: "",
  path: "",
  builtin: false,
};

const EMPTY_SKILL: Skill = {
  name: "",
  description: "",
  body: "",
  path: "",
  builtin: false,
};

export function SpecialistsView() {
  const agents = useStore((s) => s.agents);
  const skills = useStore((s) => s.skills);
  const refreshAgents = useStore((s) => s.refreshAgents);
  const refreshSkills = useStore((s) => s.refreshSkills);
  const [tab, setTab] = useState<Tab>("agents");
  const [editingAgent, setEditingAgent] = useState<Agent | null>(null);
  const [editingSkill, setEditingSkill] = useState<Skill | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void refreshAgents();
    void refreshSkills();
  }, [refreshAgents, refreshSkills]);

  async function seed() {
    setBusy(true);
    if (tab === "agents") {
      await ipc.seedDefaultAgents();
      await refreshAgents();
    } else {
      await ipc.seedDefaultSkills();
      await refreshSkills();
    }
    setBusy(false);
  }

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-3xl">
        {/* Abas + ações */}
        <div className="mb-4 flex items-center justify-between">
          <div className="flex gap-1 rounded-DEFAULT border border-line bg-elevated p-0.5">
            <TabButton active={tab === "agents"} onClick={() => setTab("agents")}>
              <Users className="h-3.5 w-3.5" /> Especialistas
            </TabButton>
            <TabButton active={tab === "skills"} onClick={() => setTab("skills")}>
              <Sparkles className="h-3.5 w-3.5" /> Skills
            </TabButton>
          </div>
          <div className="flex gap-2">
            <button className="btn-ghost h-8" onClick={() => void seed()} disabled={busy}>
              <Wand2 className="h-3.5 w-3.5" />
              Semear padrões
            </button>
            <button
              className="btn-accent h-8"
              onClick={() =>
                tab === "agents"
                  ? setEditingAgent({ ...EMPTY_AGENT })
                  : setEditingSkill({ ...EMPTY_SKILL })
              }
            >
              <Plus className="h-3.5 w-3.5" />
              Novo
            </button>
          </div>
        </div>

        <p className="mb-4 text-xs leading-relaxed text-faint">
          {tab === "agents" ? (
            <>
              Especialistas são <span className="text-muted">subagentes nativos</span> em{" "}
              <span className="font-mono">~/.claude/agents/</span>. O Claude delega a
              eles automaticamente conforme a descrição — e você vê quem foi acionado
              na conversa.
            </>
          ) : (
            <>
              Skills vivem em <span className="font-mono">~/.claude/skills/</span> e são
              disparadas <span className="text-muted">automaticamente</span> quando a
              descrição casa com a tarefa. Nenhuma chamada manual é necessária.
            </>
          )}
        </p>

        {/* Listas */}
        {tab === "agents" ? (
          <div className="space-y-2">
            {agents.length === 0 && <EmptyHint kind="especialista" />}
            {agents.map((a) => (
              <ItemCard
                key={a.name}
                title={a.name}
                description={a.description}
                builtin={a.builtin}
                meta={a.tools}
                onEdit={() => setEditingAgent(a)}
                onDelete={async () => {
                  await ipc.deleteAgent(a.name);
                  await refreshAgents();
                }}
              />
            ))}
          </div>
        ) : (
          <div className="space-y-2">
            {skills.length === 0 && <EmptyHint kind="skill" />}
            {skills.map((s) => (
              <ItemCard
                key={s.name}
                title={s.name}
                description={s.description}
                builtin={s.builtin}
                onEdit={() => setEditingSkill(s)}
                onDelete={async () => {
                  await ipc.deleteSkill(s.name);
                  await refreshSkills();
                }}
              />
            ))}
          </div>
        )}
      </div>

      {editingAgent && (
        <AgentEditor
          agent={editingAgent}
          onClose={() => setEditingAgent(null)}
          onSaved={async () => {
            await refreshAgents();
            setEditingAgent(null);
          }}
        />
      )}
      {editingSkill && (
        <SkillEditor
          skill={editingSkill}
          onClose={() => setEditingSkill(null)}
          onSaved={async () => {
            await refreshSkills();
            setEditingSkill(null);
          }}
        />
      )}
    </div>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={clsx(
        "flex items-center gap-1.5 rounded px-3 py-1 text-xs transition-colors",
        active ? "bg-overlay text-ink" : "text-muted hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}

function EmptyHint({ kind }: { kind: string }) {
  return (
    <div className="flex h-32 flex-col items-center justify-center gap-1 rounded-lg border border-line bg-surface text-sm text-faint">
      <span>Nenhum {kind} ainda.</span>
      <span className="text-xs">
        Use “Semear padrões” para criar o conjunto inicial.
      </span>
    </div>
  );
}

function ItemCard({
  title,
  description,
  builtin,
  meta,
  onEdit,
  onDelete,
}: {
  title: string;
  description: string;
  builtin: boolean;
  meta?: string;
  onEdit: () => void;
  onDelete: () => void | Promise<void>;
}) {
  return (
    <div className="group flex items-start gap-3 rounded-lg border border-line bg-surface p-3 transition-colors hover:border-line-strong">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="font-mono text-sm text-ink">{title}</span>
          {builtin && (
            <span className="rounded-full border border-line bg-elevated px-1.5 py-0.5 text-[10px] text-faint">
              padrão
            </span>
          )}
        </div>
        <p className="mt-0.5 text-xs leading-relaxed text-muted">{description}</p>
        {meta && (
          <p className="mt-1 font-mono text-[10px] text-faint">🔧 {meta}</p>
        )}
      </div>
      <div className="flex shrink-0 gap-1 opacity-0 transition-opacity group-hover:opacity-100">
        <button className="btn-ghost h-7 w-7 p-0" onClick={onEdit} title="Editar">
          <Pencil className="h-3.5 w-3.5" />
        </button>
        <button
          className="btn-ghost h-7 w-7 p-0 hover:text-danger"
          onClick={() => void onDelete()}
          title="Apagar"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6 backdrop-blur-sm">
      <div className="flex max-h-[85vh] w-[620px] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="text-sm font-semibold text-ink">{title}</h2>
          <button className="btn-ghost h-7 w-7 p-0" onClick={onClose}>
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
      </div>
    </div>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="mb-3 block">
      <span className="mb-1 block text-xs font-medium text-muted">{label}</span>
      {hint && <span className="mb-1 block text-[11px] text-faint">{hint}</span>}
      {children}
    </label>
  );
}

const inputCls =
  "w-full rounded-DEFAULT border border-line bg-elevated px-2.5 py-2 text-sm text-ink placeholder:text-faint focus:border-accent focus:outline-none";

function AgentEditor({
  agent,
  onClose,
  onSaved,
}: {
  agent: Agent;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [draft, setDraft] = useState<Agent>(agent);
  const [saving, setSaving] = useState(false);
  const isNew = !agent.path;

  async function save() {
    if (!draft.name.trim() || !draft.description.trim() || !draft.prompt.trim()) return;
    setSaving(true);
    await ipc.saveAgent(draft);
    setSaving(false);
    await onSaved();
  }

  return (
    <Modal title={isNew ? "Novo especialista" : `Editar: ${agent.name}`} onClose={onClose}>
      <Field label="Nome" hint="Identificador curto (vira o nome do arquivo .md)">
        <input
          className={inputCls}
          value={draft.name}
          disabled={!isNew}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          placeholder="ex.: copywriter"
        />
      </Field>
      <Field
        label="Descrição"
        hint="O que define QUANDO o Claude delega a este especialista. Seja específico."
      >
        <textarea
          className={clsx(inputCls, "min-h-[64px] resize-y")}
          value={draft.description}
          onChange={(e) => setDraft({ ...draft, description: e.target.value })}
          placeholder="Use para... (gatilhos claros)"
        />
      </Field>
      <Field label="Ferramentas" hint="Opcional. Lista separada por vírgula (ex.: Read, Write, Edit). Vazio = herda todas.">
        <input
          className={inputCls}
          value={draft.tools}
          onChange={(e) => setDraft({ ...draft, tools: e.target.value })}
          placeholder="Read, Write, Edit, WebSearch"
        />
      </Field>
      <Field label="Modelo" hint="Opcional (opus / sonnet / haiku). Vazio = padrão.">
        <input
          className={inputCls}
          value={draft.model}
          onChange={(e) => setDraft({ ...draft, model: e.target.value })}
          placeholder="sonnet"
        />
      </Field>
      <Field label="System prompt" hint="A personalidade e a expertise do especialista.">
        <textarea
          className={clsx(inputCls, "min-h-[180px] resize-y font-mono text-[13px]")}
          value={draft.prompt}
          onChange={(e) => setDraft({ ...draft, prompt: e.target.value })}
          placeholder="Você é um especialista em..."
        />
      </Field>
      <div className="flex justify-end gap-2">
        <button className="btn-ghost" onClick={onClose}>
          Cancelar
        </button>
        <button className="btn-accent" onClick={() => void save()} disabled={saving}>
          <Save className="h-3.5 w-3.5" />
          Salvar
        </button>
      </div>
    </Modal>
  );
}

function SkillEditor({
  skill,
  onClose,
  onSaved,
}: {
  skill: Skill;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [draft, setDraft] = useState<Skill>(skill);
  const [saving, setSaving] = useState(false);
  const isNew = !skill.path;

  async function save() {
    if (!draft.name.trim() || !draft.description.trim() || !draft.body.trim()) return;
    setSaving(true);
    await ipc.saveSkill(draft);
    setSaving(false);
    await onSaved();
  }

  return (
    <Modal title={isNew ? "Nova skill" : `Editar: ${skill.name}`} onClose={onClose}>
      <Field label="Nome" hint="Vira o nome da pasta da skill.">
        <input
          className={inputCls}
          value={draft.name}
          disabled={!isNew}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          placeholder="ex.: copywriting"
        />
      </Field>
      <Field
        label="Descrição"
        hint="O gatilho da skill — o Claude a dispara quando isto casa com a tarefa."
      >
        <textarea
          className={clsx(inputCls, "min-h-[64px] resize-y")}
          value={draft.description}
          onChange={(e) => setDraft({ ...draft, description: e.target.value })}
          placeholder="Dispare ao..."
        />
      </Field>
      <Field label="Conteúdo (SKILL.md)" hint="As instruções e o conhecimento da skill, em Markdown.">
        <textarea
          className={clsx(inputCls, "min-h-[220px] resize-y font-mono text-[13px]")}
          value={draft.body}
          onChange={(e) => setDraft({ ...draft, body: e.target.value })}
          placeholder="# Minha skill..."
        />
      </Field>
      <div className="flex justify-end gap-2">
        <button className="btn-ghost" onClick={onClose}>
          Cancelar
        </button>
        <button className="btn-accent" onClick={() => void save()} disabled={saving}>
          <Save className="h-3.5 w-3.5" />
          Salvar
        </button>
      </div>
    </Modal>
  );
}
