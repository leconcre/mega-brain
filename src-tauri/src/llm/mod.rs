//! Abstração de provider de LLM.
//!
//! TODA a comunicação com um modelo passa por aqui. Hoje só existe o
//! [`claude_cli::ClaudeCodeCliBackend`] (pilota o binário `claude`), mas a UI
//! nunca fala diretamente com o CLI — ela fala com este módulo. Isso permite,
//! no futuro, trocar para um `AnthropicApiBackend` (chave própria) sem reescrever
//! nada da interface, conforme exige a especificação.

pub mod claude_cli;

use serde::{Deserialize, Serialize};

/// Níveis de permissão expostos na UI (o "Modo Autônomo").
///
/// Cada nível é traduzido internamente para flags/modos do Claude Code dentro
/// do backend — a UI nunca vê uma flag de CLI.
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PermissionLevel {
    /// Pergunta antes de cada ferramenta (padrão). Usa o protocolo de controle
    /// do stream-json para pedir aprovação à UI.
    #[default]
    Ask,
    /// Auto-aprova ferramentas de leitura; pede confirmação para escrever/rodar.
    AutoRead,
    /// Autônomo total — não pergunta nada (pula as verificações de permissão).
    Autonomous,
}

/// Contagem de tokens lida do `stream-json` real (nunca estimada).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Usage {
    #[serde(default)]
    pub input_tokens: u64,
    #[serde(default)]
    pub output_tokens: u64,
    #[serde(default)]
    pub cache_creation_input_tokens: u64,
    #[serde(default)]
    pub cache_read_input_tokens: u64,
}

/// Eventos semânticos enviados do backend para o frontend (via evento Tauri
/// `claude:stream`). O frontend só conhece estes — não precisa entender o
/// formato bruto do `stream-json`.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum StreamEvent {
    /// Início do turno: traz o `session_id` para continuidade via `--resume`.
    SystemInit {
        session_id: String,
        model: Option<String>,
        cwd: Option<String>,
        tools: Vec<String>,
    },
    /// Pedaço de texto da resposta (streaming token a token).
    TextDelta { text: String },
    /// Pedaço de "raciocínio" (thinking), quando o modelo o expõe.
    ThinkingDelta { text: String },
    /// O modelo decidiu usar uma ferramenta.
    ToolUse {
        id: String,
        name: String,
        input: serde_json::Value,
    },
    /// Resultado de uma ferramenta executada.
    ToolResult {
        tool_use_id: String,
        content: serde_json::Value,
        is_error: bool,
    },
    /// O Claude pede permissão para usar uma ferramenta (modo "perguntar sempre").
    PermissionRequest {
        request_id: String,
        tool_name: String,
        input: serde_json::Value,
    },
    /// O turno terminou porque ferramentas foram negadas por falta de permissão.
    /// A UI mostra "Aprovar/Negar"; aprovar continua a sessão com mais permissão.
    PendingApproval { tools: Vec<PendingTool> },
    /// Estado do limite de uso da conta Claude (janela de 5h / semanal).
    RateLimit {
        status: String,
        resets_at: i64,
        limit_type: String,
        is_using_overage: bool,
        /// Fração usada (0.0–1.0). None quando o CLI não informa (uso baixo).
        utilization: Option<f64>,
    },
    /// Fim do turno, com telemetria real.
    Result {
        usage: Usage,
        cost_usd: f64,
        duration_ms: u64,
        num_turns: u64,
        is_error: bool,
        result_text: Option<String>,
    },
    /// Algo deu errado (stderr relevante ou falha de processo).
    Error { message: String },
    /// O turno terminou completamente (processo encerrou). Sempre o último.
    Done,
}

/// Uma ferramenta negada por falta de permissão (aguardando aprovação).
#[derive(Debug, Clone, Serialize)]
pub struct PendingTool {
    pub tool_name: String,
    pub input: serde_json::Value,
}

/// Diagnóstico da instalação do Claude Code, mostrado na tela de configurações.
#[derive(Debug, Clone, Serialize)]
pub struct BackendStatus {
    pub ok: bool,
    pub backend: String,
    pub executable_path: Option<String>,
    pub version: Option<String>,
    pub message: String,
}

/// Interface comum a qualquer provider de LLM.
pub trait LLMBackend: Send + Sync {
    /// Nome curto do backend (ex.: "claude-code-cli").
    fn name(&self) -> &str;
    /// Verifica se o backend está pronto para uso (instalado, autenticado…).
    fn check(&self) -> BackendStatus;
}
