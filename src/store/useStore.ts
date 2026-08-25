import { create } from "zustand";
import { ipc, onStream } from "@/lib/ipc";
import { speak, configureVoice } from "@/lib/voice";
import { notifyTurnDone } from "@/lib/notify";
import { applyAccent } from "@/lib/theme";
import { maybeNotifyWeekly } from "@/lib/weekly";
import type {
  Agent,
  BackendStatus,
  Connector,
  Conversation,
  DesktopExtension,
  Lead,
  Message,
  PermissionLevel,
  ImageInput,
  RateLimitInfo,
  Skill,
  StreamPayload,
  ToolCallView,
  UsageSummary,
  VaultNote,
} from "@/lib/types";

export type View =
  | "chat"
  | "dashboard"
  | "settings"
  | "memory"
  | "specialists"
  | "studio"
  | "comandos"
  | "conectores"
  | "prospeccao"
  | "playbooks"
  | "guardaroupa";

interface LiveTurn {
  turnId: string;
  text: string;
  thinking: string;
  tools: ToolCallView[];
  error?: string;
}

interface PendingPermission {
  requestId: string;
  toolName: string;
  input: unknown;
}

interface PendingApproval {
  tools: { tool_name: string; input: unknown }[];
}

// Mensagem aguardando na fila (digitada enquanto outro turno rodava).
export interface QueuedMessage {
  id: string;
  text: string;
  attachments?: string[];
  images?: ImageInput[];
}

// Toca um efeito sonoro respeitando a configuração `sound_enabled`.
function playIfEnabled(
  get: () => State,
  fn: (m: typeof import("@/lib/sound")) => void,
) {
  if (get().settings.sound_enabled !== "true") return;
  void import("@/lib/sound").then(fn);
}

interface State {
  // Navegação
  view: View;
  // Dados
  conversations: Conversation[];
  activeId: string | null;
  messages: Message[];
  // Configuração corrente do compositor
  model: string;
  effort: string; // nível de esforço do modelo ("" = padrão)
  permission: PermissionLevel;
  cwd: string | null;
  composerDraft: string | null; // texto a injetar no compositor (ex.: vindo dos Comandos)
  // Streaming
  streaming: boolean;
  streamingConvId: string | null;
  live: LiveTurn | null;
  // Erro do último turno — fica visível no chat até o próximo envio (o `live`
  // é zerado no fim do turno, então o erro não pode morar só nele).
  turnError: string | null;
  // Fila de mensagens: o que foi enviado durante um turno sai daqui sozinho
  // assim que o turno atual termina.
  queued: QueuedMessage[];
  pendingPermission: PendingPermission | null;
  pendingApproval: PendingApproval | null;
  // Contadores transitórios para as reações do mascote (incrementam a cada
  // evento; o mascote "comemora" / fica "preocupado" por alguns segundos).
  celebrateSeq: number;
  errorSeq: number;
  // Diagnóstico e settings
  backendStatus: BackendStatus | null;
  settings: Record<string, string>;
  usage: UsageSummary | null;
  usageSince: string | null; // filtro de período corrente do dashboard
  vaultNotes: VaultNote[];
  agents: Agent[];
  skills: Skill[];
  extensions: DesktopExtension[]; // extensões do Claude Desktop importáveis
  connectors: Connector[]; // conectores MCP que o CLI já conhece
  team: string[]; // nomes de especialistas escolhidos para o "modo time"
  ttsEnabled: boolean; // ler respostas em voz
  conversationMode: boolean; // modo hands-free
  rateLimits: Record<string, RateLimitInfo>; // limites de uso da conta Claude
  leads: Lead[]; // prospecção: empresas potenciais
  // Aba ativa da Prospecção — vive aqui para não resetar ao trocar de tela.
  prospectTab: "pending" | "done";
  // Ações
  init: () => Promise<void>;
  setView: (v: View) => void;
  setModel: (m: string) => void;
  setEffort: (e: string) => void;
  setPermission: (p: PermissionLevel) => void;
  setCwd: (c: string | null) => void;
  prefillComposer: (text: string) => void;
  clearComposerDraft: () => void;
  refreshConversations: () => Promise<void>;
  selectConversation: (id: string) => Promise<void>;
  newConversation: () => Promise<void>;
  deleteConversation: (id: string) => Promise<void>;
  renameConversation: (id: string, title: string) => Promise<void>;
  // Devolve `true` se o turno foi iniciado — o Composer usa para restaurar o
  // texto digitado quando o envio falha.
  send: (
    text: string,
    attachments?: string[],
    images?: ImageInput[],
  ) => Promise<boolean>;
  stop: () => Promise<void>;
  clearTurnError: () => void;
  setProspectTab: (t: "pending" | "done") => void;
  // Fila de mensagens (envio durante um turno em andamento).
  queueMessage: (
    text: string,
    attachments?: string[],
    images?: ImageInput[],
  ) => void;
  removeQueued: (id: string) => void;
  // Reenvia a última mensagem do usuário (regenerar a resposta).
  regenerateLast: () => Promise<void>;
  respondPermission: (allow: boolean) => Promise<void>;
  approveApproval: () => Promise<void>;
  denyApproval: () => void;
  refreshUsage: (since?: string | null) => Promise<void>;
  saveSetting: (key: string, value: string) => Promise<void>;
  refreshVaultNotes: () => Promise<void>;
  exportCurrent: () => Promise<string | null>;
  refreshAgents: () => Promise<void>;
  refreshSkills: () => Promise<void>;
  refreshExtensions: () => Promise<void>;
  setExtensionEnabled: (id: string, enabled: boolean) => Promise<void>;
  setExtensionConfig: (id: string, values: Record<string, string>) => Promise<void>;
  refreshConnectors: () => Promise<void>;
  setTeam: (team: string[]) => void;
  setTts: (v: boolean) => void;
  setConversationMode: (v: boolean) => void;
  refreshOfficialUsage: () => Promise<void>;
  // Prospecção
  refreshLeads: () => Promise<void>;
  loadExampleLeads: () => Promise<void>;
  setLeadStatus: (id: string, status: string) => Promise<void>;
  setLeadRequested: (id: string, requested: boolean) => Promise<void>;
  removeLead: (id: string) => Promise<void>;
  clearAllLeads: () => Promise<void>;
  // Abre uma conversa NOVA e já envia o texto nela (não reaproveita o último
  // chat). Usado por ações como "Gerar mensagens" da prospecção.
  sendInNewChat: (text: string, title?: string) => Promise<void>;
}

let streamSubscribed = false;
let autoRefreshInstalled = false;

// Mantém o uso da conta sempre em dia, mesmo sem turno rodando:
//  • a cada 2 min (janela visível), busca a % oficial — pega uso feito FORA do
//    app (terminal, celular, Claude Desktop), que antes só chegava no próximo
//    turno e deixava o chip desatualizado;
//  • ao focar a janela, atualiza na hora (o clássico "voltei e tá velho");
//  • com o Dashboard aberto, recarrega também a telemetria local.
// O backend segura um cache de 60s, então isso nunca vira spam de API.
function installAutoRefresh(get: () => State) {
  if (autoRefreshInstalled || typeof window === "undefined") return;
  autoRefreshInstalled = true;
  const tick = () => {
    if (document.hidden) return; // minimizado: não gasta chamada à toa
    void get().refreshOfficialUsage().catch(() => {});
    if (get().view === "dashboard") {
      void get().refreshUsage(get().usageSince).catch(() => {});
    }
  };
  window.setInterval(tick, 120_000);
  window.addEventListener("focus", () => {
    void get().refreshOfficialUsage().catch(() => {});
    void get().refreshUsage(get().usageSince).catch(() => {});
  });
}

export const useStore = create<State>((set, get) => ({
  view: "chat",
  conversations: [],
  activeId: null,
  messages: [],
  model: "opus",
  effort: "",
  permission: "ask",
  cwd: null,
  composerDraft: null,
  streaming: false,
  streamingConvId: null,
  live: null,
  turnError: null,
  queued: [],
  pendingPermission: null,
  pendingApproval: null,
  celebrateSeq: 0,
  errorSeq: 0,
  backendStatus: null,
  settings: {},
  usage: null,
  usageSince: null,
  vaultNotes: [],
  agents: [],
  skills: [],
  extensions: [],
  connectors: [],
  team: [],
  ttsEnabled: false,
  conversationMode: false,
  rateLimits: {},
  leads: [],
  prospectTab: "pending",

  init: async () => {
    // Assina o streaming uma única vez.
    if (!streamSubscribed) {
      streamSubscribed = true;
      await onStream((payload) => handleStream(set, get, payload));
    }
    // Atualização automática do uso (polling + foco da janela).
    installAutoRefresh(get);
    const [status, settings, conversations] = await Promise.all([
      ipc.checkClaude().catch(() => null),
      ipc.getSettings().catch(() => ({}) as Record<string, string>),
      ipc.listConversations().catch(() => [] as Conversation[]),
    ]);
    // Reconstrói os limites de uso conhecidos a partir das settings persistidas.
    const rateLimits: Record<string, RateLimitInfo> = {};
    for (const [k, v] of Object.entries(settings)) {
      if (k.startsWith("ratelimit_")) {
        try {
          const t = k.slice("ratelimit_".length);
          const p = JSON.parse(v);
          // Janela cujo reset já passou é dado velho de uma sessão anterior —
          // exibi-la congelava um "limite atingido" fantasma para sempre.
          // Eventos novos do CLI e o uso oficial repopulam com números frescos.
          if (p.resets_at && p.resets_at * 1000 < Date.now()) continue;
          rateLimits[t] = {
            limit_type: t,
            status: p.status,
            resets_at: p.resets_at,
            is_using_overage: p.is_using_overage,
            utilization: p.utilization ?? null,
          };
        } catch {
          // ignora entradas inválidas
        }
      }
    }

    set({
      backendStatus: status,
      settings,
      conversations,
      model: settings.model || get().model,
      effort: settings.effort ?? get().effort,
      permission: (settings.permission as PermissionLevel) || get().permission,
      cwd: settings.cwd || null,
      ttsEnabled: settings.tts_enabled === "true",
      conversationMode: settings.conversation_mode === "true",
      rateLimits,
    });
    // Configura o provider de voz (local vs Web Speech) a partir das settings.
    configureVoice(settings);
    // Aplica o tema de acento salvo (cor de destaque do app).
    applyAccent(settings.accent_theme);
    // O app abre na tela de conversa NOVA (boas-vindas) — as conversas antigas
    // ficam no Sidebar, sem carregar a última automaticamente.
    void get().refreshAgents();
    void get().refreshSkills();
    // Uso oficial (token de assinatura) — popula a % real do limite no início.
    void get().refreshOfficialUsage().catch(() => {});
    // Resumo semanal: notifica no máximo uma vez por semana.
    void maybeNotifyWeekly(settings, get().saveSetting);
  },

  setView: (view) => {
    set({ view });
    // Abrir o Dashboard já chega com números frescos (o cache de 60s do
    // backend evita chamadas repetidas).
    if (view === "dashboard") {
      void get().refreshUsage(get().usageSince).catch(() => {});
      void get().refreshOfficialUsage().catch(() => {});
    }
  },

  setModel: (model) => {
    set({ model });
    void ipc.setSetting("model", model);
  },

  setEffort: (effort) => {
    set({ effort });
    void ipc.setSetting("effort", effort);
  },

  prefillComposer: (text) => set({ composerDraft: text, view: "chat" }),
  clearComposerDraft: () => set({ composerDraft: null }),

  setPermission: (permission) => {
    set({ permission });
    void ipc.setSetting("permission", permission);
  },

  setCwd: (cwd) => {
    set({ cwd });
    void ipc.setSetting("cwd", cwd ?? "");
  },

  refreshConversations: async () => {
    const conversations = await ipc.listConversations();
    set({ conversations });
  },

  selectConversation: async (id) => {
    const detail = await ipc.getConversation(id);
    if (!detail) return;
    set({
      activeId: id,
      messages: detail.messages,
      view: "chat",
      model: detail.conversation.model || get().model,
      permission:
        (detail.conversation.permission_level as PermissionLevel) ||
        get().permission,
      cwd: detail.conversation.cwd ?? get().cwd,
    });
  },

  newConversation: async () => {
    const conv = await ipc.createConversation({
      cwd: get().cwd,
      model: get().model,
      permission: get().permission,
    });
    await get().refreshConversations();
    set({ activeId: conv.id, messages: [], view: "chat", live: null });
  },

  deleteConversation: async (id) => {
    await ipc.deleteConversation(id);
    await get().refreshConversations();
    if (get().activeId === id) {
      const next = get().conversations[0];
      if (next) await get().selectConversation(next.id);
      else set({ activeId: null, messages: [] });
    }
  },

  renameConversation: async (id, title) => {
    await ipc.renameConversation(id, title);
    await get().refreshConversations();
  },

  send: async (text, attachments, images) => {
    if (get().streaming) return false;
    let activeId = get().activeId;
    // Cria uma conversa se ainda não houver nenhuma ativa.
    if (!activeId) {
      const conv = await ipc.createConversation({
        cwd: get().cwd,
        model: get().model,
        permission: get().permission,
      });
      activeId = conv.id;
      set({ activeId });
      await get().refreshConversations();
    }
    const cid = activeId;

    // Modo time: a diretiva vai como system prompt — nunca misturada ao texto
    // do usuário (sujava o título automático e o histórico persistido).
    const team = get().team;
    const systemPrompt = team.length
      ? `Especialistas (subagentes) escolhidos pelo usuário para esta tarefa: ${team.join(", ")}. Delegue a eles apenas se a tarefa realmente exigir; para pedidos simples, responda direto.`
      : null;

    // Otimismo: adiciona a mensagem do usuário na hora.
    const imgNote = images?.length
      ? `${text}${text ? "\n\n" : ""}_[${images.length} ${images.length === 1 ? "imagem anexada" : "imagens anexadas"}]_`
      : text;
    const optimistic: Message = {
      id: `tmp-${Date.now()}`,
      conversation_id: cid,
      role: "user",
      content: imgNote,
      created_at: new Date().toISOString(),
    };
    set({
      messages: [...get().messages, optimistic],
      streaming: true,
      streamingConvId: cid,
      live: { turnId: "", text: "", thinking: "", tools: [] },
      turnError: null,
      pendingPermission: null,
      pendingApproval: null,
    });

    try {
      await ipc.sendMessage({
        conversationId: cid,
        text,
        attachments,
        images,
        model: get().model,
        permission: get().permission,
        cwd: get().cwd,
        effort: get().effort || null,
        systemPrompt,
      });
      playIfEnabled(get, (m) => m.playSend());
      return true;
    } catch (e) {
      // O turno nem começou: desfaz o estado de streaming por inteiro e guarda
      // o erro em `turnError` (o `live` some da tela quando streaming=false).
      set({
        streaming: false,
        streamingConvId: null,
        live: null,
        messages: get().messages.filter((m) => m.id !== optimistic.id),
        turnError: String(e),
        errorSeq: get().errorSeq + 1,
      });
      return false;
    }
  },

  stop: async () => {
    const cid = get().streamingConvId;
    if (cid) await ipc.stopTurn(cid);
  },

  clearTurnError: () => set({ turnError: null }),

  setProspectTab: (prospectTab) => set({ prospectTab }),

  queueMessage: (text, attachments, images) => {
    const trimmed = text.trim();
    if (!trimmed && !images?.length) return;
    set({
      queued: [
        ...get().queued,
        {
          id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          text: trimmed,
          attachments,
          images,
        },
      ],
    });
    playIfEnabled(get, (m) => m.playQueueTick());
  },

  removeQueued: (id) =>
    set({ queued: get().queued.filter((q) => q.id !== id) }),

  regenerateLast: async () => {
    if (get().streaming) return;
    const lastUser = [...get().messages].reverse().find((m) => m.role === "user");
    if (!lastUser || !lastUser.content.trim()) return;
    await get().send(lastUser.content);
  },

  respondPermission: async (allow) => {
    const cid = get().streamingConvId;
    const pending = get().pendingPermission;
    if (!cid || !pending) return;
    await ipc.respondPermission(cid, pending.requestId, allow);
    set({ pendingPermission: null });
  },

  approveApproval: async () => {
    const cid = get().activeId;
    if (!cid || get().streaming) return;
    set({
      streaming: true,
      streamingConvId: cid,
      live: { turnId: "", text: "", thinking: "", tools: [] },
      turnError: null,
      pendingApproval: null,
    });
    try {
      await ipc.approveContinue(cid);
    } catch (e) {
      set({
        streaming: false,
        streamingConvId: null,
        live: null,
        turnError: String(e),
        errorSeq: get().errorSeq + 1,
      });
    }
  },

  denyApproval: () => set({ pendingApproval: null }),

  refreshUsage: async (since) => {
    const usage = await ipc.usageSummary(since);
    set({ usage, usageSince: since ?? null });
  },

  saveSetting: async (key, value) => {
    await ipc.setSetting(key, value);
    const settings = { ...get().settings, [key]: value };
    set({ settings });
    // Mudanças de voz (provider/engine/voz/velocidade) valem na hora.
    if (key.startsWith("voice_")) configureVoice(settings);
    // Troca de tema de acento vale na hora.
    if (key === "accent_theme") applyAccent(value);
  },

  refreshVaultNotes: async () => {
    const notes = await ipc.listVaultNotes().catch(() => []);
    set({ vaultNotes: notes });
  },

  exportCurrent: async () => {
    const id = get().activeId;
    if (!id) return null;
    try {
      const path = await ipc.exportConversationNow(id);
      await get().refreshVaultNotes();
      return path;
    } catch {
      return null;
    }
  },

  refreshAgents: async () => {
    const agents = await ipc.listAgents().catch(() => []);
    set({ agents });
  },

  refreshSkills: async () => {
    const skills = await ipc.listSkills().catch(() => []);
    set({ skills });
  },

  refreshExtensions: async () => {
    const extensions = await ipc.listDesktopExtensions().catch(() => []);
    set({ extensions });
  },

  setExtensionEnabled: async (id, enabled) => {
    await ipc.setExtensionEnabled(id, enabled);
    await get().refreshExtensions();
  },

  setExtensionConfig: async (id, values) => {
    await ipc.setExtensionConfig(id, values);
    await get().refreshExtensions();
  },

  refreshConnectors: async () => {
    const connectors = await ipc.listMcpConnectors().catch(() => []);
    set({ connectors });
  },

  setTeam: (team) => set({ team }),

  setTts: (v) => {
    set({ ttsEnabled: v });
    void ipc.setSetting("tts_enabled", v ? "true" : "false");
  },

  setConversationMode: (v) => {
    set({ conversationMode: v });
    void ipc.setSetting("conversation_mode", v ? "true" : "false");
  },

  // --- Prospecção ---
  refreshLeads: async () => {
    const leads = await ipc.listLeads().catch(() => []);
    set({ leads });
  },

  loadExampleLeads: async () => {
    await ipc.seedExampleLeads().catch(() => 0);
    await get().refreshLeads();
  },

  setLeadStatus: async (id, status) => {
    // Otimista: atualiza na hora e persiste em seguida.
    set({
      leads: get().leads.map((l) => (l.id === id ? { ...l, status } : l)),
    });
    await ipc.updateLeadStatus(id, status).catch(() => {});
  },

  setLeadRequested: async (id, requested) => {
    // Otimista: move o lead de lado na divisória na hora.
    const requested_at = requested ? new Date().toISOString() : null;
    set({
      leads: get().leads.map((l) => (l.id === id ? { ...l, requested_at } : l)),
    });
    await ipc.updateLeadRequested(id, requested).catch(() => {});
  },

  removeLead: async (id) => {
    set({ leads: get().leads.filter((l) => l.id !== id) });
    await ipc.deleteLead(id).catch(() => {});
  },

  clearAllLeads: async () => {
    await ipc.clearLeads().catch(() => {});
    set({ leads: [] });
  },

  sendInNewChat: async (text, title) => {
    if (get().streaming) return;
    // Cria SEMPRE uma conversa nova e a torna ativa antes de enviar — assim a
    // mensagem não cai no último chat aberto.
    const conv = await ipc.createConversation({
      title,
      cwd: get().cwd,
      model: get().model,
      permission: get().permission,
    });
    await get().refreshConversations();
    set({ activeId: conv.id, messages: [], view: "chat", live: null });
    await get().send(text);
  },

  // Uso OFICIAL via token de assinatura — mescla a % real no mapa de limites,
  // fazendo o chip e o painel mostrarem o número igual ao Claude Desktop.
  refreshOfficialUsage: async () => {
    const windows = await ipc.fetchOfficialUsage();
    const rl = { ...get().rateLimits };
    for (const w of windows) {
      rl[w.limit_type] = {
        limit_type: w.limit_type,
        status: w.status,
        resets_at: w.resets_at,
        is_using_overage: false,
        utilization: w.utilization,
      };
    }
    set({ rateLimits: rl });
  },
}));

// Buffer de deltas de texto/raciocínio. Em vez de um `set()` por token (dezenas
// por segundo, cada um re-renderizando o chat inteiro), acumulamos os deltas e
// aplicamos no máximo uma vez por frame via requestAnimationFrame. Isso elimina
// a tempestade de re-renders que travava a tela durante a resposta.
const deltaBuf = { text: "", thinking: "" };
let flushScheduled = false;

function scheduleFlush(
  set: (partial: Partial<State>) => void,
  get: () => State,
) {
  if (flushScheduled) return;
  flushScheduled = true;
  requestAnimationFrame(() => {
    flushScheduled = false;
    const s = get();
    if (!s.live) {
      deltaBuf.text = "";
      deltaBuf.thinking = "";
      return;
    }
    if (!deltaBuf.text && !deltaBuf.thinking) return;
    set({
      live: {
        ...s.live,
        text: s.live.text + deltaBuf.text,
        thinking: s.live.thinking + deltaBuf.thinking,
      },
    });
    deltaBuf.text = "";
    deltaBuf.thinking = "";
  });
}

// Mescla qualquer delta pendente no `live` corrente e zera o buffer. Usado antes
// de eventos não-delta (tool_use, result, etc.) para preservar a ordem do fluxo.
function drainLive(live: LiveTurn): LiveTurn {
  if (!deltaBuf.text && !deltaBuf.thinking) return live;
  const merged = {
    ...live,
    text: live.text + deltaBuf.text,
    thinking: live.thinking + deltaBuf.thinking,
  };
  deltaBuf.text = "";
  deltaBuf.thinking = "";
  return merged;
}

// Processa um evento de streaming e atualiza o estado.
function handleStream(
  set: (partial: Partial<State>) => void,
  get: () => State,
  payload: StreamPayload,
) {
  const s = get();
  if (payload.conversation_id !== s.streamingConvId) return;

  // Deltas só engordam o buffer e agendam um flush por frame — sem set() aqui.
  if (payload.kind === "text_delta") {
    deltaBuf.text += payload.text;
    scheduleFlush(set, get);
    return;
  }
  if (payload.kind === "thinking_delta") {
    deltaBuf.thinking += payload.text;
    scheduleFlush(set, get);
    return;
  }

  // Eventos não-delta: drena o buffer primeiro para não perder texto pendente.
  const live = drainLive(s.live ?? { turnId: "", text: "", thinking: "", tools: [] });

  switch (payload.kind) {
    case "system_init":
      set({ live: { ...live, turnId: payload.session_id } });
      break;
    case "tool_use":
      set({
        live: {
          ...live,
          tools: [
            ...live.tools,
            { id: payload.id, name: payload.name, input: payload.input },
          ],
        },
      });
      break;
    case "tool_result":
      set({
        live: {
          ...live,
          tools: live.tools.map((t) =>
            t.id === payload.tool_use_id
              ? { ...t, result: payload.content, isError: payload.is_error }
              : t,
          ),
        },
      });
      break;
    case "permission_request":
      set({
        pendingPermission: {
          requestId: payload.request_id,
          toolName: payload.tool_name,
          input: payload.input,
        },
      });
      playIfEnabled(get, (m) => m.playAttention());
      break;
    case "pending_approval":
      set({ pendingApproval: { tools: payload.tools } });
      playIfEnabled(get, (m) => m.playAttention());
      break;
    case "rate_limit":
      if (payload.limit_type) {
        // O evento do CLI traz status/reset, mas NÃO a porcentagem. Se viesse
        // sem %, antes apagávamos a % oficial e o chip voltava a mostrar "OK".
        // Agora preservamos a última utilização conhecida quando o CLI não manda.
        const prev = get().rateLimits[payload.limit_type];
        set({
          rateLimits: {
            ...get().rateLimits,
            [payload.limit_type]: {
              limit_type: payload.limit_type,
              status: payload.status,
              resets_at: payload.resets_at || prev?.resets_at || 0,
              is_using_overage: payload.is_using_overage,
              utilization: payload.utilization ?? prev?.utilization ?? null,
            },
          },
        });
        // Busca o número oficial (que tem a %) para manter o chip preciso.
        void get().refreshOfficialUsage().catch(() => {});
      }
      break;
    case "error":
      // Também em `turnError`: o `live` é zerado no fim do turno e o erro
      // precisa continuar visível no chat.
      set({
        live: { ...live, error: payload.message },
        turnError: payload.message,
        errorSeq: get().errorSeq + 1,
      });
      break;
    case "result":
      // Telemetria já foi persistida no backend; nada a fazer aqui.
      break;
    case "done": {
      // Lê a resposta em voz, se o modo TTS estiver ligado.
      const finalText = live.text ?? "";
      if (get().ttsEnabled && finalText.trim()) {
        speak(finalText);
      }
      // Notifica o fim da tarefa (respeitando as Configurações).
      void notifyTurnDone(get().settings, finalText);
      void finishTurn(set, get);
      break;
    }
  }
}

async function finishTurn(
  set: (partial: Partial<State>) => void,
  get: () => State,
) {
  const cid = get().streamingConvId;
  // Captura se o turno terminou com erro ANTES de zerar o `live`, para o
  // mascote reagir certo (comemora se deu tudo certo, fica preocupado se não).
  const hadError = !!get().live?.error;
  set({
    streaming: false,
    pendingPermission: null,
    ...(hadError
      ? { errorSeq: get().errorSeq + 1 }
      : { celebrateSeq: get().celebrateSeq + 1 }),
  });
  if (cid && get().activeId === cid) {
    const detail = await ipc.getConversation(cid);
    // Se um turno NOVO começou durante o await, não sobrescreve as mensagens
    // (apagaria a mensagem otimista dele) — o próximo finishTurn recarrega tudo.
    if (detail && !get().streaming && get().activeId === cid) {
      set({ messages: detail.messages });
    }
  }
  // Só limpa o estado se ele ainda for DESTE turno — um envio rápido logo após
  // o `done` já pode ter iniciado outro (zerar aqui travaria a UI em streaming).
  if (!get().streaming && get().streamingConvId === cid) {
    set({ live: null, streamingConvId: null });
  }
  await get().refreshConversations();
  // Atualiza o dashboard de uso com a telemetria recém-gravada deste turno.
  void get().refreshUsage(get().usageSince);
  // Recarrega o uso oficial (% real das janelas de 5h/semana) ao fim do turno —
  // mantém o chip mostrando a porcentagem em vez de cair para "OK".
  void get().refreshOfficialUsage().catch(() => {});

  // Fila: turno terminou, envia a próxima mensagem aguardando (se houver).
  const next = get().queued[0];
  if (next && !get().streaming) {
    set({ queued: get().queued.slice(1) });
    const ok = await get().send(next.text, next.attachments, next.images);
    // Falhou ao iniciar: devolve à frente da fila para não perder a mensagem.
    if (!ok) set({ queued: [next, ...get().queued] });
  }
}
