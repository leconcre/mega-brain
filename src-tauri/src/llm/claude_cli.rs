//! Backend que pilota o binário `claude` (Claude Code) em modo headless
//! streaming. Responsável por: localizar o executável, montar os argumentos
//! conforme o nível de permissão, e traduzir o `stream-json` bruto nos
//! [`StreamEvent`] que a UI entende.

use super::{BackendStatus, LLMBackend, PendingTool, PermissionLevel, StreamEvent, Usage};
use serde::{Deserialize, Serialize};
use std::process::Command as StdCommand;
use std::sync::OnceLock;

/// Uma imagem anexada pelo usuário (multimodal), em base64.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImageInput {
    /// Ex.: "image/png", "image/jpeg", "image/webp", "image/gif".
    pub media_type: String,
    /// Dados da imagem em base64 (sem o prefixo data:).
    pub data: String,
}

/// System prompt injetado quando a Memória Obsidian está ligada. Instrui o Claude
/// a recuperar contexto das notas anteriores usando as ferramentas nativas.
const MEMORY_SYSTEM_PROMPT: &str = "Há um cofre de memória do usuário (vault Obsidian em Markdown, subpasta \"Mega Brain\") nos diretórios permitidos, com notas de conversas anteriores. Consulte-o (Grep/Glob/Read) APENAS quando o usuário se referir explicitamente a algo passado, retomar um projeto ou pedir continuidade — não em toda pergunta. Para perguntas autônomas, responda direto sem vasculhar o vault. Ao usar uma nota, cite brevemente a fonte; não invente memórias.";

/// Localiza o executável `claude` no sistema (cacheado).
///
/// Prefere o binário nativo (`claude.exe`) ao shim `claude.cmd` do npm: o shim
/// adiciona uma camada `cmd.exe` que é mais frágil quando o pai é um app GUI
/// sem console e faz o botão Parar matar o `cmd.exe` em vez do próprio claude.
pub fn resolve_claude_path() -> Option<String> {
    static CACHE: OnceLock<Option<String>> = OnceLock::new();
    CACHE
        .get_or_init(|| {
            which::which("claude.exe")
                .or_else(|_| which::which("claude"))
                .ok()
                .map(|p| p.to_string_lossy().into_owned())
        })
        .clone()
}

/// Backend concreto do Claude Code via CLI.
#[derive(Clone)]
pub struct ClaudeCodeCliBackend {
    /// Caminho do executável (resolvido ou configurado pelo usuário).
    executable: String,
}

impl ClaudeCodeCliBackend {
    pub fn new() -> Self {
        Self {
            executable: resolve_claude_path().unwrap_or_else(|| "claude".to_string()),
        }
    }

    pub fn executable(&self) -> &str {
        &self.executable
    }

    /// Monta os argumentos do processo para um turno.
    ///
    /// `session_id` retoma uma conversa existente (`--resume`); `None` inicia
    /// uma nova. O nível de permissão é traduzido aqui — a UI nunca vê flags.
    /// `system_prompt` é uma instrução extra (ex.: diretiva do modo time) que vai
    /// via `--append-system-prompt` — nunca misturada ao texto do usuário.
    #[allow(clippy::too_many_arguments)]
    pub fn build_args(
        &self,
        session_id: Option<&str>,
        model: &str,
        permission: PermissionLevel,
        cwd: Option<&str>,
        memory_vault: Option<&str>,
        effort: Option<&str>,
        mcp_config: Option<&str>,
        system_prompt: Option<&str>,
    ) -> Vec<String> {
        let mut args: Vec<String> = vec![
            "-p".into(),
            "--output-format".into(),
            "stream-json".into(),
            "--input-format".into(),
            "stream-json".into(),
            "--include-partial-messages".into(),
            "--verbose".into(),
        ];

        if !model.is_empty() {
            args.push("--model".into());
            args.push(model.into());
        }

        // Nível de esforço/raciocínio do modelo (low, medium, high, xhigh, max).
        // Vazio = deixa o Claude Code usar o padrão.
        if let Some(level) = effort {
            if !level.is_empty() {
                args.push("--effort".into());
                args.push(level.into());
            }
        }

        if let Some(sid) = session_id {
            if !sid.is_empty() {
                args.push("--resume".into());
                args.push(sid.into());
            }
        }

        if let Some(dir) = cwd {
            if !dir.is_empty() {
                args.push("--add-dir".into());
                args.push(dir.into());
            }
        }

        // Conectores MCP importados das extensões do Claude Desktop. Sem
        // --strict-mcp-config: estes SOMAM aos conectores que o CLI já conhece.
        if let Some(path) = mcp_config {
            if !path.is_empty() {
                args.push("--mcp-config".into());
                args.push(path.into());
            }
        }

        // Instruções extras de sistema (memória + diretivas) combinadas num único
        // --append-system-prompt.
        let mut extra_prompts: Vec<&str> = Vec::new();

        // Memória Obsidian: dá ao Claude acesso ao vault + instrução de recuperação.
        if let Some(vault) = memory_vault {
            if !vault.is_empty() {
                args.push("--add-dir".into());
                args.push(vault.into());
                extra_prompts.push(MEMORY_SYSTEM_PROMPT);
            }
        }

        if let Some(sp) = system_prompt {
            if !sp.trim().is_empty() {
                extra_prompts.push(sp);
            }
        }

        if !extra_prompts.is_empty() {
            args.push("--append-system-prompt".into());
            args.push(extra_prompts.join("\n\n"));
        }

        // Tradução do nível de permissão para o Claude Code.
        match permission {
            PermissionLevel::Ask => {
                // Modo padrão: ferramentas sensíveis disparam um control_request
                // que a UI aprova/nega.
                args.push("--permission-mode".into());
                args.push("default".into());
            }
            PermissionLevel::AutoRead => {
                // Leituras + edições de arquivo pré-aprovadas; rodar comando ainda
                // é negado e cai no fluxo de aprovação.
                args.push("--permission-mode".into());
                args.push("acceptEdits".into());
            }
            PermissionLevel::Autonomous => {
                // Autônomo total — não pergunta nada.
                args.push("--permission-mode".into());
                args.push("bypassPermissions".into());
            }
        }

        args
    }
}

impl Default for ClaudeCodeCliBackend {
    fn default() -> Self {
        Self::new()
    }
}

impl LLMBackend for ClaudeCodeCliBackend {
    fn name(&self) -> &str {
        "claude-code-cli"
    }

    fn check(&self) -> BackendStatus {
        let path = resolve_claude_path();
        match &path {
            None => BackendStatus {
                ok: false,
                backend: self.name().to_string(),
                executable_path: None,
                version: None,
                message: "Não encontrei o executável `claude` no PATH. Instale o Claude Code e garanta que `claude --version` funciona no terminal.".into(),
            },
            Some(p) => {
                let mut cmd = StdCommand::new(p);
                cmd.arg("--version");
                #[cfg(windows)]
                {
                    use std::os::windows::process::CommandExt;
                    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
                    cmd.creation_flags(CREATE_NO_WINDOW);
                }
                let output = cmd.output();
                match output {
                    Ok(out) if out.status.success() => {
                        let version = String::from_utf8_lossy(&out.stdout).trim().to_string();
                        BackendStatus {
                            ok: true,
                            backend: self.name().to_string(),
                            executable_path: Some(p.clone()),
                            version: Some(version),
                            message: "Claude Code encontrado e respondendo.".into(),
                        }
                    }
                    Ok(out) => BackendStatus {
                        ok: false,
                        backend: self.name().to_string(),
                        executable_path: Some(p.clone()),
                        version: None,
                        message: format!(
                            "`claude --version` falhou: {}",
                            String::from_utf8_lossy(&out.stderr).trim()
                        ),
                    },
                    Err(e) => BackendStatus {
                        ok: false,
                        backend: self.name().to_string(),
                        executable_path: Some(p.clone()),
                        version: None,
                        message: format!("Não consegui executar o `claude`: {e}"),
                    },
                }
            }
        }
    }
}

/// Monta a linha JSON de uma mensagem do usuário no formato `stream-json`.
///
/// Sem imagens, o `content` é uma string (compatível com o comportamento
/// anterior). Com imagens, vira um array de blocos `text` + `image` (base64),
/// que é o formato multimodal nativo da API/Claude Code.
pub fn user_message_line(text: &str, attachments: &[String], images: &[ImageInput]) -> String {
    let mut note = text.to_string();
    if !attachments.is_empty() {
        note.push_str("\n\n[Arquivos anexados pelo usuário — leia-os se forem relevantes: ");
        note.push_str(&attachments.join(", "));
        note.push(']');
    }

    let content = if images.is_empty() {
        serde_json::Value::String(note)
    } else {
        let mut blocks: Vec<serde_json::Value> = Vec::new();
        if !note.trim().is_empty() {
            blocks.push(serde_json::json!({ "type": "text", "text": note }));
        }
        for img in images {
            blocks.push(serde_json::json!({
                "type": "image",
                "source": {
                    "type": "base64",
                    "media_type": img.media_type,
                    "data": img.data,
                }
            }));
        }
        serde_json::Value::Array(blocks)
    };

    let value = serde_json::json!({
        "type": "user",
        "message": { "role": "user", "content": content }
    });
    value.to_string()
}

/// Traduz mensagens de erro cruas do CLI/API em avisos claros e acionáveis.
///
/// Quando a conta atinge o limite de uso, o CLI encerra o turno com um `result`
/// de `is_error: true` e um texto como "Claude AI usage limit reached|1783890000"
/// (o sufixo é o epoch do reset). Sem tradução, o usuário vê o turno morrer em
/// silêncio ou um erro críptico — e acha que o app quebrou.
pub fn friendly_error(raw: &str) -> String {
    let raw = raw.trim();
    if raw.is_empty() {
        return "O processo do Claude encerrou sem produzir resultado.".to_string();
    }
    let lower = raw.to_lowercase();

    // Limite de sessão (janela de 5h) — o CLI manda o horário de reset em texto:
    // "You've hit your session limit · resets 6:50pm (America/Sao_Paulo)".
    if lower.contains("session limit") || (lower.contains("hit your") && lower.contains("limit")) {
        let quando = raw
            .split_once("resets")
            .map(|(_, resto)| resto.trim().trim_start_matches(':').trim())
            .filter(|s| !s.is_empty());
        return match quando {
            Some(q) => format!(
                "Você atingiu o limite de uso da janela de 5 horas do seu plano Claude. \
                 Ele libera de novo {q}. Até lá, novas mensagens vão falhar — não é um defeito do Mega Brain.",
                q = format!("às {}", q.replace("pm", " da tarde").replace("am", " da manhã"))
            ),
            None => "Você atingiu o limite de uso da janela de 5 horas do seu plano Claude. \
                     Aguarde a janela resetar (veja o chip de uso no topo) e tente de novo."
                .to_string(),
        };
    }

    // Limite de uso do plano (janela de 5h/semanal). Extrai o horário de reset
    // quando o CLI o envia no formato "…|<epoch>".
    if lower.contains("usage limit reached") || lower.contains("rate limit") {
        let reset = raw
            .rsplit('|')
            .next()
            .and_then(|s| s.trim().parse::<i64>().ok())
            .and_then(|epoch| {
                use chrono::TimeZone;
                chrono::Local.timestamp_opt(epoch, 0).single()
            })
            .map(|dt| dt.format("%d/%m às %H:%M").to_string());
        return match reset {
            Some(quando) => format!(
                "Você atingiu o limite de uso do seu plano Claude. Ele libera de novo em {quando}. \
                 Até lá, novas mensagens vão falhar — não é um defeito do Mega Brain."
            ),
            None => "Você atingiu o limite de uso do seu plano Claude. Aguarde a janela resetar \
                     (veja o chip de uso no topo) e tente de novo."
                .to_string(),
        };
    }
    if lower.contains("credit balance") {
        return "Sua conta Anthropic está sem créditos de API. Recarregue em console.anthropic.com \
                ou use o login por assinatura (rode `claude` no terminal)."
            .to_string();
    }
    if lower.contains("overloaded") {
        return "Os servidores da Anthropic estão sobrecarregados neste momento. \
                Aguarde alguns minutos e tente novamente."
            .to_string();
    }
    if lower.contains("invalid api key")
        || lower.contains("authentication")
        || lower.contains("oauth token")
        || lower.contains("token has expired")
        || lower.contains("please run /login")
    {
        return "O Claude Code está desautenticado. Abra um terminal, rode `claude` e faça login; \
                depois volte aqui e tente de novo."
            .to_string();
    }
    if lower.contains("no conversation found") {
        return "Não encontrei mais a sessão desta conversa no Claude Code (sessões antigas expiram). \
                Comece uma conversa nova — o histórico local continua salvo."
            .to_string();
    }
    raw.to_string()
}

#[cfg(test)]
mod tests {
    use super::friendly_error;

    #[test]
    fn limite_de_uso_com_epoch_inclui_horario_do_reset() {
        let msg = friendly_error("Claude AI usage limit reached|1783890000");
        assert!(msg.contains("limite de uso"), "msg: {msg}");
        assert!(msg.contains("12/07"), "deveria conter a data do reset: {msg}");
    }

    #[test]
    fn limite_de_uso_sem_epoch_tem_fallback() {
        let msg = friendly_error("Claude AI usage limit reached");
        assert!(msg.contains("limite de uso"), "msg: {msg}");
    }

    #[test]
    fn erro_desconhecido_passa_intacto() {
        assert_eq!(friendly_error("algo inesperado"), "algo inesperado");
    }

    #[test]
    fn limite_de_sessao_traduz_e_mantem_horario() {
        let msg =
            friendly_error("You've hit your session limit · resets 6:50pm (America/Sao_Paulo)");
        assert!(msg.contains("janela de 5 horas"), "msg: {msg}");
        assert!(msg.contains("6:50"), "deveria conter o horário: {msg}");
    }

    #[test]
    fn mensagem_sintetica_de_erro_vira_evento_de_erro() {
        let linha = serde_json::json!({
            "type": "assistant",
            "isApiErrorMessage": true,
            "message": {
                "model": "<synthetic>",
                "role": "assistant",
                "content": [{ "type": "text", "text": "You've hit your session limit · resets 6:50pm" }]
            }
        });
        let eventos = super::parse_line(&linha);
        assert_eq!(eventos.len(), 1);
        match &eventos[0] {
            crate::llm::StreamEvent::Error { message } => {
                assert!(message.contains("janela de 5 horas"), "msg: {message}");
            }
            outro => panic!("esperava Error, veio {outro:?}"),
        }
    }

    #[test]
    fn vazio_vira_mensagem_generica() {
        assert!(friendly_error("  ").contains("sem produzir resultado"));
    }
}

/// Monta a resposta a um pedido de permissão (control_response).
pub fn permission_response_line(
    request_id: &str,
    allow: bool,
    original_input: &serde_json::Value,
) -> String {
    let response = if allow {
        serde_json::json!({ "behavior": "allow", "updatedInput": original_input })
    } else {
        serde_json::json!({ "behavior": "deny", "message": "Negado pelo usuário no Mega Brain." })
    };
    let value = serde_json::json!({
        "type": "control_response",
        "response": {
            "subtype": "success",
            "request_id": request_id,
            "response": response
        }
    });
    value.to_string()
}

/// Traduz UMA linha de `stream-json` (já desserializada) em zero ou mais
/// [`StreamEvent`]. A acumulação de texto/telemetria fica a cargo de quem chama.
pub fn parse_line(v: &serde_json::Value) -> Vec<StreamEvent> {
    let t = v.get("type").and_then(|x| x.as_str()).unwrap_or("");
    match t {
        "system" => {
            let subtype = v.get("subtype").and_then(|x| x.as_str()).unwrap_or("");
            if subtype == "init" {
                let session_id = v
                    .get("session_id")
                    .and_then(|x| x.as_str())
                    .unwrap_or("")
                    .to_string();
                let model = v
                    .get("model")
                    .and_then(|x| x.as_str())
                    .map(|s| s.to_string());
                let cwd = v
                    .get("cwd")
                    .and_then(|x| x.as_str())
                    .map(|s| s.to_string());
                let tools = v
                    .get("tools")
                    .and_then(|x| x.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|t| t.as_str().map(|s| s.to_string()))
                            .collect()
                    })
                    .unwrap_or_default();
                vec![StreamEvent::SystemInit {
                    session_id,
                    model,
                    cwd,
                    tools,
                }]
            } else {
                vec![]
            }
        }
        // Eventos parciais (streaming token a token).
        "stream_event" => {
            let event = match v.get("event") {
                Some(e) => e,
                None => return vec![],
            };
            let etype = event.get("type").and_then(|x| x.as_str()).unwrap_or("");
            if etype == "content_block_delta" {
                let delta = event.get("delta");
                if let Some(delta) = delta {
                    let dtype = delta.get("type").and_then(|x| x.as_str()).unwrap_or("");
                    match dtype {
                        "text_delta" => {
                            let text = delta
                                .get("text")
                                .and_then(|x| x.as_str())
                                .unwrap_or("")
                                .to_string();
                            return vec![StreamEvent::TextDelta { text }];
                        }
                        "thinking_delta" => {
                            let text = delta
                                .get("thinking")
                                .and_then(|x| x.as_str())
                                .unwrap_or("")
                                .to_string();
                            return vec![StreamEvent::ThinkingDelta { text }];
                        }
                        _ => return vec![],
                    }
                }
            }
            vec![]
        }
        // Mensagem do assistente já consolidada — pegamos apenas os tool_use
        // (o texto já foi transmitido via deltas).
        "assistant" => {
            let mut out = vec![];
            // Erros de API viram uma mensagem SINTÉTICA do assistente (sem
            // deltas): ex. 429 "You've hit your session limit · resets 6:50pm".
            // Sem este tratamento o texto se perdia e o turno morria mudo.
            let message = v.get("message");
            let is_api_error = v
                .get("isApiErrorMessage")
                .and_then(|x| x.as_bool())
                .unwrap_or(false)
                || message
                    .and_then(|m| m.get("model"))
                    .and_then(|x| x.as_str())
                    .map(|m| m == "<synthetic>")
                    .unwrap_or(false);
            if is_api_error {
                let texto = message
                    .and_then(|m| m.get("content"))
                    .and_then(|c| c.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|b| b.get("text").and_then(|x| x.as_str()))
                            .collect::<Vec<_>>()
                            .join("\n")
                    })
                    .unwrap_or_default();
                if !texto.trim().is_empty() {
                    return vec![StreamEvent::Error {
                        message: friendly_error(&texto),
                    }];
                }
            }
            if let Some(content) = v
                .get("message")
                .and_then(|m| m.get("content"))
                .and_then(|c| c.as_array())
            {
                for block in content {
                    let btype = block.get("type").and_then(|x| x.as_str()).unwrap_or("");
                    if btype == "tool_use" {
                        out.push(StreamEvent::ToolUse {
                            id: block
                                .get("id")
                                .and_then(|x| x.as_str())
                                .unwrap_or("")
                                .to_string(),
                            name: block
                                .get("name")
                                .and_then(|x| x.as_str())
                                .unwrap_or("")
                                .to_string(),
                            input: block.get("input").cloned().unwrap_or(serde_json::Value::Null),
                        });
                    }
                }
            }
            out
        }
        // Resultados de ferramentas chegam como mensagem de "user".
        "user" => {
            let mut out = vec![];
            if let Some(content) = v
                .get("message")
                .and_then(|m| m.get("content"))
                .and_then(|c| c.as_array())
            {
                for block in content {
                    let btype = block.get("type").and_then(|x| x.as_str()).unwrap_or("");
                    if btype == "tool_result" {
                        out.push(StreamEvent::ToolResult {
                            tool_use_id: block
                                .get("tool_use_id")
                                .and_then(|x| x.as_str())
                                .unwrap_or("")
                                .to_string(),
                            content: block.get("content").cloned().unwrap_or(serde_json::Value::Null),
                            is_error: block
                                .get("is_error")
                                .and_then(|x| x.as_bool())
                                .unwrap_or(false),
                        });
                    }
                }
            }
            out
        }
        "result" => {
            let usage: Usage = v
                .get("usage")
                .and_then(|u| serde_json::from_value(u.clone()).ok())
                .unwrap_or_default();
            let cost_usd = v
                .get("total_cost_usd")
                .and_then(|x| x.as_f64())
                .unwrap_or(0.0);
            let duration_ms = v.get("duration_ms").and_then(|x| x.as_u64()).unwrap_or(0);
            let num_turns = v.get("num_turns").and_then(|x| x.as_u64()).unwrap_or(0);
            let is_error = v.get("is_error").and_then(|x| x.as_bool()).unwrap_or(false);
            let result_text = v
                .get("result")
                .and_then(|x| x.as_str())
                .map(|s| s.to_string());
            let mut out = vec![StreamEvent::Result {
                usage,
                cost_usd,
                duration_ms,
                num_turns,
                is_error,
                result_text,
            }];
            // Ferramentas negadas por falta de permissão → aguardam aprovação.
            if let Some(denials) = v.get("permission_denials").and_then(|x| x.as_array()) {
                let tools: Vec<PendingTool> = denials
                    .iter()
                    .map(|d| PendingTool {
                        tool_name: d
                            .get("tool_name")
                            .and_then(|x| x.as_str())
                            .unwrap_or("")
                            .to_string(),
                        input: d.get("tool_input").cloned().unwrap_or(serde_json::Value::Null),
                    })
                    .filter(|t| !t.tool_name.is_empty())
                    .collect();
                if !tools.is_empty() {
                    out.push(StreamEvent::PendingApproval { tools });
                }
            }
            out
        }
        // Estado do limite de uso da conta.
        //
        // Observação: o `rate_limit_event` do CLI traz `status`, `resetsAt`,
        // `rateLimitType` e dados de overage — mas NÃO uma porcentagem de uso.
        // Ainda assim tentamos extrair utilização caso uma versão futura passe a
        // enviar, e aceitamos múltiplas janelas (5h e semanal).
        "rate_limit_event" => {
            // Porcentagem usada (0–1), se algum dia o CLI passar a enviar.
            fn extract_util(info: &serde_json::Value) -> Option<f64> {
                for key in [
                    "utilization",
                    "percentUsed",
                    "percent_used",
                    "percent",
                    "usedPercent",
                    "usedPct",
                ] {
                    if let Some(x) = info.get(key).and_then(|x| x.as_f64()) {
                        // Aceita tanto fração (0–1) quanto porcentagem (0–100).
                        return Some(if x > 1.5 { x / 100.0 } else { x });
                    }
                }
                let limit = info
                    .get("limit")
                    .and_then(|x| x.as_f64())
                    .filter(|l| *l > 0.0);
                if let (Some(used), Some(l)) =
                    (info.get("used").and_then(|x| x.as_f64()), limit)
                {
                    return Some((used / l).clamp(0.0, 1.0));
                }
                if let (Some(rem), Some(l)) =
                    (info.get("remaining").and_then(|x| x.as_f64()), limit)
                {
                    return Some((1.0 - rem / l).clamp(0.0, 1.0));
                }
                None
            }

            // Converte um objeto de janela em um evento (None se não tiver tipo).
            fn parse_window(info: &serde_json::Value) -> Option<StreamEvent> {
                let limit_type = info
                    .get("rateLimitType")
                    .or_else(|| info.get("rate_limit_type"))
                    .or_else(|| info.get("type"))
                    .and_then(|x| x.as_str())
                    .unwrap_or("")
                    .to_string();
                if limit_type.is_empty() {
                    return None;
                }
                Some(StreamEvent::RateLimit {
                    status: info
                        .get("status")
                        .and_then(|x| x.as_str())
                        .unwrap_or("")
                        .to_string(),
                    resets_at: info
                        .get("resetsAt")
                        .or_else(|| info.get("resets_at"))
                        .and_then(|x| x.as_i64())
                        .unwrap_or(0),
                    limit_type,
                    is_using_overage: info
                        .get("isUsingOverage")
                        .and_then(|x| x.as_bool())
                        .unwrap_or(false),
                    utilization: extract_util(info),
                })
            }

            let mut out = vec![];
            if let Some(info) = v.get("rate_limit_info") {
                if let Some(ev) = parse_window(info) {
                    out.push(ev);
                }
                // Janelas adicionais (ex.: semanal) que alguns formatos aninham.
                for key in [
                    "secondaryRateLimitInfo",
                    "secondary_rate_limit_info",
                    "weekly",
                    "sevenDay",
                    "seven_day",
                ] {
                    if let Some(extra) = info.get(key) {
                        if let Some(ev) = parse_window(extra) {
                            out.push(ev);
                        }
                    }
                }
            }
            // Formatos que entregam uma lista de janelas.
            for key in ["rate_limits", "rateLimits", "windows"] {
                if let Some(arr) = v.get(key).and_then(|x| x.as_array()) {
                    for info in arr {
                        if let Some(ev) = parse_window(info) {
                            out.push(ev);
                        }
                    }
                }
            }
            out
        }
        // Pedido de permissão (modo "perguntar sempre").
        "control_request" => {
            let request_id = v
                .get("request_id")
                .and_then(|x| x.as_str())
                .unwrap_or("")
                .to_string();
            let request = v.get("request");
            let subtype = request
                .and_then(|r| r.get("subtype"))
                .and_then(|x| x.as_str())
                .unwrap_or("");
            if subtype == "can_use_tool" {
                let tool_name = request
                    .and_then(|r| r.get("tool_name"))
                    .and_then(|x| x.as_str())
                    .unwrap_or("")
                    .to_string();
                let input = request
                    .and_then(|r| r.get("input"))
                    .cloned()
                    .unwrap_or(serde_json::Value::Null);
                vec![StreamEvent::PermissionRequest {
                    request_id,
                    tool_name,
                    input,
                }]
            } else {
                vec![]
            }
        }
        _ => vec![],
    }
}
