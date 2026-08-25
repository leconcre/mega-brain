// Tipos espelhando as structs do backend Rust.

export type PermissionLevel = "ask" | "auto_read" | "autonomous";

export interface Conversation {
  id: string;
  title: string;
  session_id: string | null;
  cwd: string | null;
  model: string;
  permission_level: string;
  created_at: string;
  updated_at: string;
  message_count: number;
  cost_usd: number; // custo acumulado (US$) somado da telemetria real
}

// Resultado da busca global no conteúdo das conversas.
export interface SearchHit {
  conversation_id: string;
  conversation_title: string;
  message_id: string;
  role: string;
  snippet: string; // termo destacado entre « e »
  created_at: string;
}

// Resultado do "Reverter turno" (checkpoint via git).
export interface RevertOutcome {
  reverted: string[];
  failed: string[];
}

export interface Message {
  id: string;
  conversation_id: string;
  role: string; // user | assistant | tool_use
  content: string;
  created_at: string;
}

export interface ConversationDetail {
  conversation: Conversation;
  messages: Message[];
}

// Prospecção: lead de empresa (potencial cliente para venda de sites).
export interface Lead {
  id: string;
  place_id: string;
  name: string;
  category: string | null;
  address: string | null;
  phone: string | null;
  whatsapp: string | null; // link wa.me quando o contato é WhatsApp (celular)
  website: string | null; // null/"" = sem site (lead quente)
  rating: number | null;
  user_ratings: number | null;
  maps_url: string | null;
  status: string; // novo | contatado | respondido | descartado
  message: string | null;
  search_query: string | null;
  created_at: string;
  requested_at: string | null; // quando pedi a mensagem ao Claude (divisória)
}

export interface PlacesKeyStatus {
  present: boolean;
  last4: string | null;
}

export interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens: number;
  cache_read_input_tokens: number;
}

export interface BackendStatus {
  ok: boolean;
  backend: string;
  executable_path: string | null;
  version: string | null;
  message: string;
}

export interface DayPoint {
  day: string;
  input_tokens: number;
  output_tokens: number;
  cache_tokens: number;
  cost_usd: number;
}

export interface ToolCount {
  name: string;
  count: number;
}

export interface ModelPoint {
  model: string;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
}

export interface ProjectPoint {
  cwd: string;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
  conversations: number;
}

export interface UsageSummary {
  total_input_tokens: number;
  total_output_tokens: number;
  total_cache_creation: number;
  total_cache_read: number;
  total_cost_usd: number;
  total_messages: number;
  total_conversations: number;
  by_day: DayPoint[];
  top_tools: ToolCount[];
  by_model: ModelPoint[];
  by_cwd: ProjectPoint[];
}

export interface VaultNote {
  file_name: string;
  path: string;
  size_bytes: number;
}

// Estimativa local de uso por janela móvel (5h e 7d), medida pelo app.
export interface UsageWindow {
  tokens: number;
  cost_usd: number;
  messages: number;
}

export interface UsageWindows {
  five_hour: UsageWindow;
  seven_day: UsageWindow;
}

// Uso OFICIAL por janela (via token de assinatura) — % igual ao Claude Desktop.
export interface OfficialWindow {
  limit_type: string;
  status: string;
  resets_at: number;
  utilization: number; // 0–1
}

// Esfera de memória 3D — grafo do vault.
export interface GraphNode {
  id: string;
  label: string;
  path: string;
  cluster: string;
  tags: string[];
  size: number;
  is_conversation: boolean;
}
export interface GraphLink {
  source: string;
  target: string;
  kind: string; // "link" | "similar"
}
export interface ClusterInfo {
  key: string;
  count: number;
}
export interface VaultGraph {
  nodes: GraphNode[];
  links: GraphLink[];
  clusters: ClusterInfo[];
  total_notes: number;
  truncated: boolean;
}

export interface RateLimitInfo {
  limit_type: string;
  status: string;
  resets_at: number;
  is_using_overage: boolean;
  utilization: number | null;
}

export interface Agent {
  name: string;
  description: string;
  tools: string;
  model: string;
  prompt: string;
  path: string;
  builtin: boolean;
}

export interface UserConfigField {
  key: string;
  title: string;
  description: string;
  field_type: string;
  required: boolean;
  multiple: boolean;
  value: string;
}

export interface DesktopExtension {
  id: string;
  name: string;
  display_name: string;
  version: string;
  description: string;
  desktop_enabled: boolean;
  mega_enabled: boolean;
  command_preview: string;
  config_fields: UserConfigField[];
}

export interface Connector {
  name: string;
  detail: string;
  status: string; // "connected" | "needs_auth" | "failed" | "unknown"
}

export interface NativeCapability {
  id: string;
  name: string;
  description: string;
  category: string; // "arquivos" | "navegador" | "raciocinio" | "memoria"
  package: string;
  scoped_to_dir: boolean;
  enabled: boolean;
  note: string;
}

export interface AuditEntry {
  id: string;
  conversation_id: string | null;
  tool_name: string;
  detail: string;
  permission_level: string;
  cwd: string | null;
  created_at: string;
}

export interface ApiKeyStatus {
  present: boolean;
  last4: string | null;
  looks_valid: boolean;
}

// Imagem anexada (multimodal), em base64.
export interface ImageInput {
  media_type: string;
  data: string;
}

export interface Skill {
  name: string;
  description: string;
  body: string;
  path: string;
  builtin: boolean;
}

// Eventos de streaming (evento Tauri "claude:stream").
export type StreamEvent =
  | {
      kind: "system_init";
      session_id: string;
      model: string | null;
      cwd: string | null;
      tools: string[];
    }
  | { kind: "text_delta"; text: string }
  | { kind: "thinking_delta"; text: string }
  | { kind: "tool_use"; id: string; name: string; input: unknown }
  | {
      kind: "tool_result";
      tool_use_id: string;
      content: unknown;
      is_error: boolean;
    }
  | {
      kind: "permission_request";
      request_id: string;
      tool_name: string;
      input: unknown;
    }
  | {
      kind: "pending_approval";
      tools: { tool_name: string; input: unknown }[];
    }
  | {
      kind: "rate_limit";
      status: string;
      resets_at: number;
      limit_type: string;
      is_using_overage: boolean;
      utilization: number | null;
    }
  | {
      kind: "result";
      usage: Usage;
      cost_usd: number;
      duration_ms: number;
      num_turns: number;
      is_error: boolean;
      result_text: string | null;
    }
  | { kind: "error"; message: string }
  | { kind: "done" };

export type StreamPayload = {
  conversation_id: string;
  turn_id: string;
} & StreamEvent;

// Item de ferramenta exibido na timeline da resposta.
export interface ToolCallView {
  id: string;
  name: string;
  input: unknown;
  result?: unknown;
  isError?: boolean;
}
