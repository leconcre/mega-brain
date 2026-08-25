// Camada fina sobre os comandos Tauri. Tipa as chamadas ao backend.

import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  Agent,
  ApiKeyStatus,
  AuditEntry,
  BackendStatus,
  Connector,
  Conversation,
  ConversationDetail,
  DesktopExtension,
  Lead,
  NativeCapability,
  PlacesKeyStatus,
  RevertOutcome,
  SearchHit,
  Skill,
  StreamPayload,
  OfficialWindow,
  UsageSummary,
  UsageWindows,
  VaultGraph,
  VaultNote,
} from "./types";

export const ipc = {
  checkClaude: () => invoke<BackendStatus>("check_claude"),

  listConversations: () => invoke<Conversation[]>("list_conversations"),

  getConversation: (id: string) =>
    invoke<ConversationDetail | null>("get_conversation", { id }),

  createConversation: (args: {
    title?: string;
    cwd?: string | null;
    model: string;
    permission: string;
  }) => invoke<Conversation>("create_conversation", args),

  deleteConversation: (id: string) =>
    invoke<void>("delete_conversation", { id }),

  renameConversation: (id: string, title: string) =>
    invoke<void>("rename_conversation", { id, title }),

  sendMessage: (args: {
    conversationId: string;
    text: string;
    attachments?: string[];
    images?: { media_type: string; data: string }[];
    model: string;
    permission: string;
    cwd?: string | null;
    effort?: string | null;
    // Instrução extra de sistema (ex.: diretiva do modo time) — vai via
    // --append-system-prompt no backend, sem sujar o texto do usuário.
    systemPrompt?: string | null;
  }) => invoke<string>("send_message", args),

  stopTurn: (conversationId: string) =>
    invoke<void>("stop_turn", { conversationId }),

  approveContinue: (conversationId: string) =>
    invoke<string>("approve_continue", { conversationId }),

  respondPermission: (
    conversationId: string,
    requestId: string,
    allow: boolean,
  ) => invoke<void>("respond_permission", { conversationId, requestId, allow }),

  isTurnRunning: (conversationId: string) =>
    invoke<boolean>("is_turn_running", { conversationId }),

  // Busca global no conteúdo de todas as conversas.
  searchMessages: (query: string, limit?: number) =>
    invoke<SearchHit[]>("search_messages", { query, limit: limit ?? null }),

  // Checkpoint: arquivos alterados pelo último turno e reversão via git.
  listTurnChanges: (conversationId: string) =>
    invoke<string[]>("list_turn_changes", { conversationId }),
  revertLastTurn: (conversationId: string) =>
    invoke<RevertOutcome>("revert_last_turn", { conversationId }),

  usageSummary: (since?: string | null) =>
    invoke<UsageSummary>("usage_summary", { since: since ?? null }),

  usageWindows: () => invoke<UsageWindows>("usage_windows"),

  // Ditado por nuvem (Groq/OpenAI Whisper) — confiável no Windows.
  transcribeAudio: (audioB64: string, format: string) =>
    invoke<string>("transcribe_audio", { audioB64, format }),
  sttKeyStatus: () => invoke<boolean>("stt_key_status"),

  fetchOfficialUsage: () => invoke<OfficialWindow[]>("fetch_official_usage"),

  getSettings: () => invoke<Record<string, string>>("get_settings"),

  setSetting: (key: string, value: string) =>
    invoke<void>("set_setting", { key, value }),

  exportConversationNow: (conversationId: string) =>
    invoke<string>("export_conversation_now", { conversationId }),

  // Grava texto num caminho escolhido (exportar conversa em .md/.html).
  saveTextFile: (path: string, contents: string) =>
    invoke<void>("save_text_file", { path, contents }),

  listVaultNotes: () => invoke<VaultNote[]>("list_vault_notes"),

  vaultGraph: (maxNodes?: number) =>
    invoke<VaultGraph>("vault_graph", { maxNodes: maxNodes ?? null }),

  // Especialistas (subagentes) e Skills
  listAgents: () => invoke<Agent[]>("list_agents"),
  saveAgent: (agent: Agent) => invoke<string>("save_agent", { agent }),
  deleteAgent: (name: string) => invoke<void>("delete_agent", { name }),
  seedDefaultAgents: () => invoke<number>("seed_default_agents"),
  listSkills: () => invoke<Skill[]>("list_skills"),
  saveSkill: (skill: Skill) => invoke<string>("save_skill", { skill }),
  deleteSkill: (name: string) => invoke<void>("delete_skill", { name }),
  seedDefaultSkills: () => invoke<number>("seed_default_skills"),

  // Conectores MCP e extensões do Claude Desktop
  listDesktopExtensions: () =>
    invoke<DesktopExtension[]>("list_desktop_extensions"),
  setExtensionEnabled: (id: string, enabled: boolean) =>
    invoke<void>("set_extension_enabled", { id, enabled }),
  setExtensionConfig: (id: string, values: Record<string, string>) =>
    invoke<void>("set_extension_config", { id, values }),
  listMcpConnectors: () => invoke<Connector[]>("list_mcp_connectors"),

  // Capacidades nativas (servidores MCP curados)
  listNativeCapabilities: () =>
    invoke<NativeCapability[]>("list_native_capabilities"),
  setNativeCapability: (id: string, enabled: boolean) =>
    invoke<void>("set_native_capability", { id, enabled }),

  // Log auditável
  listAuditLog: (limit?: number) =>
    invoke<AuditEntry[]>("list_audit_log", { limit: limit ?? null }),
  clearAuditLog: () => invoke<void>("clear_audit_log"),

  // Backend de API própria (chave no cofre do SO)
  setApiKey: (key: string) => invoke<void>("set_api_key", { key }),
  apiKeyStatus: () => invoke<ApiKeyStatus>("api_key_status"),
  clearApiKey: () => invoke<void>("clear_api_key"),

  // Prospecção (leads de empresas)
  listLeads: () => invoke<Lead[]>("list_leads"),
  updateLeadStatus: (id: string, status: string) =>
    invoke<void>("update_lead_status", { id, status }),
  updateLeadMessage: (id: string, message: string) =>
    invoke<void>("update_lead_message", { id, message }),
  updateLeadRequested: (id: string, requested: boolean) =>
    invoke<void>("update_lead_requested", { id, requested }),
  deleteLead: (id: string) => invoke<void>("delete_lead", { id }),
  clearLeads: () => invoke<void>("clear_leads"),
  seedExampleLeads: () => invoke<number>("seed_example_leads"),
  searchPlaces: (args: {
    query: string;
    location: string;
    radiusM?: number | null;
    onlyNoSite?: boolean | null;
    provider?: string; // "osm" (grátis) | "google" | "claude" (web)
    excludeChains?: boolean; // ocultar redes/franquias (foco em PMEs)
    useAi?: boolean; // interpretar nichos livres com o Claude (fallback)
  }) => invoke<Lead[]>("search_places", args),
  // Enriquece leads existentes com o Claude (web): preenche telefone/WhatsApp/site
  // que faltam. Com `whatsappOnly`, faz a varredura enxuta (só o número — mais
  // rápido e barato). Retorna quantos leads receberam ao menos um contato novo.
  enrichLeads: (ids: string[], whatsappOnly = false) =>
    invoke<number>("enrich_leads_ai", { ids, whatsappOnly }),
  setPlacesKey: (key: string) => invoke<void>("set_places_key", { key }),
  placesKeyStatus: () => invoke<PlacesKeyStatus>("places_key_status"),
  clearPlacesKey: () => invoke<void>("clear_places_key"),
};

/** Assina o stream de eventos do Claude. Retorna a função para cancelar. */
export function onStream(
  handler: (payload: StreamPayload) => void,
): Promise<UnlistenFn> {
  return listen<StreamPayload>("claude:stream", (event) => handler(event.payload));
}
