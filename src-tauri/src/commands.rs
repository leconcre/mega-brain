//! Comandos expostos ao frontend via `tauri::command`. A UI só conhece estes —
//! nenhuma flag de CLI vaza para cá.

use crate::llm::claude_cli::ClaudeCodeCliBackend;
use crate::llm::{BackendStatus, LLMBackend, PermissionLevel};
use crate::runner::{ProcInfo, ProcRunner};
use crate::session::{Db, SessionManager, StartTurn};
use crate::voice::VoiceManager;
use crate::store::{self, Conversation, Message, UsageSummary, UsageWindows};
use parking_lot::Mutex as PMutex;
use serde::Serialize;
use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;
use tauri::{AppHandle, Manager, State};

/// Estado global da aplicação.
pub struct AppState {
    pub db: Db,
    pub backend: ClaudeCodeCliBackend,
    pub sessions: Arc<SessionManager>,
    pub runner: Arc<ProcRunner>,
    pub voice: Arc<VoiceManager>,
    /// Runtime Tokio próprio (mantido vivo): onde processos e tasks de IO rodam.
    #[allow(dead_code)]
    pub runtime: tokio::runtime::Runtime,
}

impl AppState {
    pub fn new(conn: rusqlite::Connection) -> Self {
        let runtime = tokio::runtime::Builder::new_multi_thread()
            .enable_all()
            .build()
            .expect("não consegui criar o runtime Tokio");
        let handle = runtime.handle().clone();
        Self {
            db: Arc::new(PMutex::new(conn)),
            backend: ClaudeCodeCliBackend::new(),
            sessions: Arc::new(SessionManager::new(handle.clone())),
            runner: Arc::new(ProcRunner::new(handle.clone())),
            voice: Arc::new(VoiceManager::new(handle)),
            runtime,
        }
    }
}

fn parse_permission(s: &str) -> PermissionLevel {
    match s {
        "auto_read" => PermissionLevel::AutoRead,
        "autonomous" => PermissionLevel::Autonomous,
        _ => PermissionLevel::Ask,
    }
}

#[derive(Serialize)]
pub struct ConversationDetail {
    pub conversation: Conversation,
    pub messages: Vec<Message>,
}

#[tauri::command]
pub async fn check_claude(state: State<'_, AppState>) -> Result<BackendStatus, String> {
    // `check()` roda `claude --version` (subprocesso). Como comando síncrono,
    // isso bloqueava a thread da UI logo no init do app. Fora dela agora.
    let backend = state.backend.clone();
    tokio::task::spawn_blocking(move || backend.check())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_conversations(state: State<AppState>) -> Result<Vec<Conversation>, String> {
    let conn = state.db.lock();
    store::list_conversations(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_conversation(
    state: State<AppState>,
    id: String,
) -> Result<Option<ConversationDetail>, String> {
    let conn = state.db.lock();
    let conversation = store::get_conversation(&conn, &id).map_err(|e| e.to_string())?;
    match conversation {
        None => Ok(None),
        Some(conversation) => {
            let messages = store::get_messages(&conn, &id).map_err(|e| e.to_string())?;
            Ok(Some(ConversationDetail {
                conversation,
                messages,
            }))
        }
    }
}

#[tauri::command]
pub fn create_conversation(
    state: State<AppState>,
    title: Option<String>,
    cwd: Option<String>,
    model: String,
    permission: String,
) -> Result<Conversation, String> {
    let conn = state.db.lock();
    let title = title
        .filter(|t| !t.trim().is_empty())
        .unwrap_or_else(|| "Nova conversa".to_string());
    store::create_conversation(&conn, &title, cwd.as_deref(), &model, &permission)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_conversation(state: State<AppState>, id: String) -> Result<(), String> {
    let conn = state.db.lock();
    store::delete_conversation(&conn, &id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn rename_conversation(
    state: State<AppState>,
    id: String,
    title: String,
) -> Result<(), String> {
    let conn = state.db.lock();
    store::rename_conversation(&conn, &id, &title).map_err(|e| e.to_string())
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub fn send_message(
    app: AppHandle,
    state: State<AppState>,
    conversation_id: String,
    text: String,
    attachments: Option<Vec<String>>,
    images: Option<Vec<crate::llm::claude_cli::ImageInput>>,
    model: String,
    permission: String,
    cwd: Option<String>,
    effort: Option<String>,
    system_prompt: Option<String>,
) -> Result<String, String> {
    let permission_str = permission.clone();
    let permission = parse_permission(&permission);
    // Normaliza o effort: trata "" como "sem effort" (padrão do Claude Code).
    let effort = effort.filter(|e| !e.trim().is_empty());
    let system_prompt = system_prompt.filter(|s| !s.trim().is_empty());

    // Diretório de dados do app (onde gravamos o arquivo --mcp-config gerado).
    let data_dir = app.path().app_data_dir().ok();

    // Lê a conversa para obter session_id e, se preciso, auto-titular.
    let session_id;
    let memory_vault;
    let autosave_vault;
    let mcp_config;
    {
        let conn = state.db.lock();
        let conv = store::get_conversation(&conn, &conversation_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "Conversa não encontrada.".to_string())?;
        session_id = conv.session_id.clone();
        // Escopo de arquivos = cwd informado ou o da conversa.
        let scope_dir = cwd.clone().or_else(|| conv.cwd.clone());
        mcp_config = data_dir
            .as_deref()
            .and_then(|d| crate::mcp::active_config_path(&conn, d, scope_dir.as_deref()));

        // Configuração da Memória Obsidian (Fase 2).
        let settings = store::all_settings(&conn).unwrap_or_default();
        let vault = settings
            .get("vault_path")
            .cloned()
            .filter(|v| !v.trim().is_empty());
        memory_vault = match (&vault, settings.get("memory_enabled").map(|s| s.as_str())) {
            (Some(v), Some("true")) => Some(v.clone()),
            _ => None,
        };
        // Auto-save é ligado por padrão quando há vault (a menos que desligado).
        autosave_vault = match (&vault, settings.get("vault_autosave").map(|s| s.as_str())) {
            (Some(v), Some("false")) => {
                let _ = v;
                None
            }
            (Some(v), _) => Some(v.clone()),
            _ => None,
        };

        // Auto-título a partir da primeira mensagem. Quebras de linha e espaços
        // repetidos viram um espaço só (título multilinha quebrava o YAML da
        // nota exportada para o Obsidian).
        if conv.message_count == 0 && (conv.title == "Nova conversa" || conv.title.trim().is_empty())
        {
            let normalized = text.split_whitespace().collect::<Vec<_>>().join(" ");
            let title: String = normalized.chars().take(48).collect();
            let title = title.trim().to_string();
            if !title.is_empty() {
                let _ = store::rename_conversation(&conn, &conversation_id, &title);
            }
        }
        // Persiste a escolha de modelo/permissão na conversa.
        let _ = conn.execute(
            "UPDATE conversations SET model = ?2, permission_level = ?3, cwd = COALESCE(?4, cwd) WHERE id = ?1",
            rusqlite::params![conversation_id, model, permission_str, cwd],
        );
        // Guarda o effort escolhido como padrão (usado também ao aprovar/continuar).
        let _ = store::set_setting(&conn, "effort", effort.as_deref().unwrap_or(""));
    }

    state
        .sessions
        .start_turn(
            app,
            state.db.clone(),
            &state.backend,
            StartTurn {
                conversation_id,
                session_id,
                text,
                attachments: attachments.unwrap_or_default(),
                images: images.unwrap_or_default(),
                model,
                permission,
                cwd,
                effort,
                system_prompt,
                mcp_config,
                memory_vault,
                autosave_vault,
            },
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn export_conversation_now(
    state: State<'_, AppState>,
    conversation_id: String,
) -> Result<String, String> {
    // Escrita da nota no vault (disco) fora da thread da UI.
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || -> Result<String, String> {
        let conn = db.lock();
        let vault = store::get_setting(&conn, "vault_path")
            .map_err(|e| e.to_string())?
            .filter(|v| !v.trim().is_empty())
            .ok_or_else(|| "Nenhum vault Obsidian configurado nas Configurações.".to_string())?;
        let path =
            crate::vault::export_conversation(&conn, &conversation_id, std::path::Path::new(&vault))
                .map_err(|e| e.to_string())?;
        Ok(path.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Grava texto em um caminho escolhido pelo usuário (ex.: exportar a conversa
/// em Markdown/HTML). O caminho vem do diálogo nativo de "salvar como".
#[tauri::command]
pub async fn save_text_file(path: String, contents: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || std::fs::write(&path, contents).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

// --- Especialistas (subagentes) e Skills (Fase 3) ---

#[tauri::command]
pub async fn list_agents() -> Result<Vec<crate::agents::Agent>, String> {
    // Varre ~/.claude/agents e lê cada arquivo — fora da thread da UI (chamado no
    // init do app).
    tokio::task::spawn_blocking(|| crate::agents::list_agents().map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn save_agent(agent: crate::agents::Agent) -> Result<String, String> {
    crate::agents::save_agent(&agent).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_agent(name: String) -> Result<(), String> {
    crate::agents::delete_agent(&name).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn seed_default_agents() -> Result<usize, String> {
    // Escreve dezenas de arquivos de subagente — fora da thread da UI.
    tokio::task::spawn_blocking(|| crate::agents::seed_default_agents().map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn list_skills() -> Result<Vec<crate::agents::Skill>, String> {
    // Varre ~/.claude/skills e lê cada SKILL.md — fora da thread da UI (init).
    tokio::task::spawn_blocking(|| crate::agents::list_skills().map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn save_skill(skill: crate::agents::Skill) -> Result<String, String> {
    crate::agents::save_skill(&skill).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_skill(name: String) -> Result<(), String> {
    crate::agents::delete_skill(&name).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn seed_default_skills() -> Result<usize, String> {
    // Escreve vários SKILL.md — fora da thread da UI.
    tokio::task::spawn_blocking(|| crate::agents::seed_default_skills().map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

// --- Processos (preview/render/dev) e terminal (Fase 4) ---

#[tauri::command]
pub fn start_process(
    app: AppHandle,
    state: State<AppState>,
    program: String,
    args: Vec<String>,
    cwd: String,
    label: String,
) -> Result<String, String> {
    state
        .runner
        .start(app, &program, &args, &cwd, &label)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn stop_process(state: State<AppState>, id: String) {
    state.runner.stop(&id);
}

#[tauri::command]
pub fn list_processes(state: State<AppState>) -> Vec<ProcInfo> {
    state.runner.list()
}

/// Abre um arquivo, pasta ou URL com o aplicativo padrão do sistema.
///
/// Necessário porque o `shell:allow-open` do Tauri 2 valida a string e SÓ
/// aceita URLs http/mailto/tel — caminho de arquivo (nota do vault, pasta
/// out/ do Studio) era rejeitado silenciosamente e "não abria nada".
#[tauri::command]
pub fn open_path(target: String) -> Result<(), String> {
    let t = target.trim().to_string();
    if t.is_empty() {
        return Err("Caminho vazio.".to_string());
    }
    #[cfg(windows)]
    {
        // `explorer` resolve os três casos: pasta (abre no Explorer), arquivo
        // (abre no app padrão) e URL (abre no navegador).
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        std::process::Command::new("explorer")
            .arg(&t)
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Não consegui abrir: {e}"))?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        std::process::Command::new("xdg-open")
            .arg(&t)
            .spawn()
            .map_err(|e| format!("Não consegui abrir: {e}"))?;
        Ok(())
    }
}

#[tauri::command]
pub fn open_in_terminal(
    cwd: String,
    resume_session: Option<String>,
) -> Result<(), String> {
    crate::runner::open_in_terminal(&cwd, resume_session.as_deref()).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn list_vault_notes(
    state: State<'_, AppState>,
) -> Result<Vec<crate::vault::VaultNote>, String> {
    let vault = {
        let conn = state.db.lock();
        store::get_setting(&conn, "vault_path")
            .map_err(|e| e.to_string())?
            .filter(|v| !v.trim().is_empty())
    };
    match vault {
        None => Ok(vec![]),
        // Lê e parseia o frontmatter de todas as notas do disco — fora da thread
        // da UI para não travar a aba Memória.
        Some(v) => tokio::task::spawn_blocking(move || {
            crate::vault::list_notes(std::path::Path::new(&v))
        })
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string()),
    }
}

#[tauri::command]
pub fn stop_turn(state: State<AppState>, conversation_id: String) -> Result<(), String> {
    state.sessions.stop(&conversation_id).map_err(|e| e.to_string())
}

/// Aprova as ações pendentes: continua a MESMA sessão com permissão elevada
/// (autônoma só neste turno), para o Claude executar o que estava bloqueado.
#[tauri::command]
pub fn approve_continue(
    app: AppHandle,
    state: State<AppState>,
    conversation_id: String,
) -> Result<String, String> {
    let data_dir = app.path().app_data_dir().ok();
    let session_id;
    let cwd;
    let model;
    let effort;
    let mcp_config;
    let memory_vault;
    let autosave_vault;
    {
        let conn = state.db.lock();
        let conv = store::get_conversation(&conn, &conversation_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "Conversa não encontrada.".to_string())?;
        session_id = conv.session_id.clone();
        cwd = conv.cwd.clone();
        model = conv.model.clone();
        mcp_config = data_dir
            .as_deref()
            .and_then(|d| crate::mcp::active_config_path(&conn, d, cwd.as_deref()));

        let settings = store::all_settings(&conn).unwrap_or_default();
        effort = settings.get("effort").cloned().filter(|e| !e.trim().is_empty());
        let vault = settings
            .get("vault_path")
            .cloned()
            .filter(|v| !v.trim().is_empty());
        memory_vault = match (&vault, settings.get("memory_enabled").map(|s| s.as_str())) {
            (Some(v), Some("true")) => Some(v.clone()),
            _ => None,
        };
        autosave_vault = match (&vault, settings.get("vault_autosave").map(|s| s.as_str())) {
            (Some(_), Some("false")) => None,
            (Some(v), _) => Some(v.clone()),
            _ => None,
        };
    }

    state
        .sessions
        .start_turn(
            app,
            state.db.clone(),
            &state.backend,
            StartTurn {
                conversation_id,
                session_id,
                text: "Aprovado: pode prosseguir e executar as ações que estavam pendentes de permissão.".to_string(),
                attachments: vec![],
                images: vec![],
                model,
                permission: PermissionLevel::Autonomous,
                cwd,
                effort,
                system_prompt: None,
                mcp_config,
                memory_vault,
                autosave_vault,
            },
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn respond_permission(
    state: State<AppState>,
    conversation_id: String,
    request_id: String,
    allow: bool,
) -> Result<(), String> {
    state
        .sessions
        .respond_permission(&conversation_id, &request_id, allow)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn is_turn_running(state: State<AppState>, conversation_id: String) -> bool {
    state.sessions.is_running(&conversation_id)
}

/// Busca global no conteúdo de todas as conversas (FTS5, fallback LIKE).
#[tauri::command]
pub fn search_messages(
    state: State<AppState>,
    query: String,
    limit: Option<i64>,
) -> Result<Vec<store::SearchHit>, String> {
    let conn = state.db.lock();
    store::search_messages(&conn, &query, limit.unwrap_or(40)).map_err(|e| e.to_string())
}

/// Arquivos alterados pelo último turno da conversa (do log auditável).
#[tauri::command]
pub fn list_turn_changes(
    state: State<AppState>,
    conversation_id: String,
) -> Result<Vec<String>, String> {
    let conn = state.db.lock();
    store::last_turn_files(&conn, &conversation_id).map_err(|e| e.to_string())
}

/// Reverte via git os arquivos alterados pelo último turno (checkpoint):
/// rastreados voltam ao HEAD; novos são apagados (só dentro da pasta de
/// trabalho). A UI SEMPRE confirma com o usuário antes de chamar isto.
#[tauri::command]
pub async fn revert_last_turn(
    state: State<'_, AppState>,
    conversation_id: String,
) -> Result<crate::runner::RevertOutcome, String> {
    let (cwd, files) = {
        let conn = state.db.lock();
        let conv = store::get_conversation(&conn, &conversation_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "Conversa não encontrada.".to_string())?;
        let cwd = conv
            .cwd
            .filter(|c| !c.trim().is_empty())
            .ok_or_else(|| "A conversa não tem pasta de trabalho definida.".to_string())?;
        let files = store::last_turn_files(&conn, &conversation_id).map_err(|e| e.to_string())?;
        (cwd, files)
    };
    if files.is_empty() {
        return Err("O último turno não alterou arquivos.".to_string());
    }
    // git + IO de disco: fora da thread da UI.
    tokio::task::spawn_blocking(move || crate::runner::git_revert_files(&cwd, &files))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn usage_summary(
    state: State<AppState>,
    since: Option<String>,
) -> Result<UsageSummary, String> {
    let conn = state.db.lock();
    store::usage_summary(&conn, since.as_deref()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn usage_windows(state: State<AppState>) -> Result<UsageWindows, String> {
    let conn = state.db.lock();
    store::usage_windows(&conn).map_err(|e| e.to_string())
}

/// Uso OFICIAL da conta (igual ao Claude Desktop), via token de assinatura.
/// O usuário autorizou explicitamente o uso do token (ver `usage_api`).
/// Bloqueante (curl) → roda fora da thread principal.
#[tauri::command]
pub async fn fetch_official_usage() -> Result<Vec<crate::usage_api::OfficialWindow>, String> {
    tokio::task::spawn_blocking(crate::usage_api::fetch_official_usage)
        .await
        .map_err(|e| format!("falha ao agendar a consulta: {e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_settings(state: State<AppState>) -> Result<HashMap<String, String>, String> {
    let conn = state.db.lock();
    store::all_settings(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_setting(state: State<AppState>, key: String, value: String) -> Result<(), String> {
    let conn = state.db.lock();
    store::set_setting(&conn, &key, &value).map_err(|e| e.to_string())
}

// --- Conectores MCP e extensões do Claude Desktop ---

#[tauri::command]
pub async fn list_desktop_extensions(
    state: State<'_, AppState>,
) -> Result<Vec<crate::mcp::DesktopExtension>, String> {
    // Varre o diretório de extensões do Claude Desktop e lê um manifest.json por
    // extensão. Fora da thread da UI (chamado ao abrir a aba Conectores).
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || {
        let conn = db.lock();
        crate::mcp::list_desktop_extensions(&conn)
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_extension_enabled(
    state: State<'_, AppState>,
    id: String,
    enabled: bool,
) -> Result<(), String> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || {
        let conn = db.lock();
        crate::mcp::set_enabled(&conn, &id, enabled).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn set_extension_config(
    state: State<'_, AppState>,
    id: String,
    values: BTreeMap<String, String>,
) -> Result<(), String> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || {
        let conn = db.lock();
        crate::mcp::set_config(&conn, &id, values).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn list_mcp_connectors(
    state: State<'_, AppState>,
) -> Result<Vec<crate::mcp::Connector>, String> {
    // `claude mcp list` faz handshake com CADA servidor MCP — pode levar vários
    // segundos. Como comando síncrono, isso rodava na thread principal e
    // CONGELAVA a janela ao abrir a aba Conectores. Aqui jogamos o trabalho
    // bloqueante para um thread pool, mantendo a UI fluida.
    let exe = state.backend.executable().to_string();
    tokio::task::spawn_blocking(move || crate::mcp::list_connectors(&exe))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_native_capabilities(state: State<AppState>) -> Vec<crate::mcp::NativeCapability> {
    let conn = state.db.lock();
    crate::mcp::list_native_capabilities(&conn)
}

#[tauri::command]
pub fn set_native_capability(
    state: State<AppState>,
    id: String,
    enabled: bool,
) -> Result<(), String> {
    let conn = state.db.lock();
    crate::mcp::set_native_enabled(&conn, &id, enabled).map_err(|e| e.to_string())
}

// --- Log auditável de ações ---

#[tauri::command]
pub fn list_audit_log(
    state: State<AppState>,
    limit: Option<i64>,
) -> Result<Vec<store::AuditEntry>, String> {
    let conn = state.db.lock();
    store::list_audit(&conn, limit.unwrap_or(200)).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn clear_audit_log(state: State<AppState>) -> Result<(), String> {
    let conn = state.db.lock();
    store::clear_audit(&conn).map_err(|e| e.to_string())
}

// --- Backend de API própria (chave no cofre do SO) ---

#[derive(Serialize)]
pub struct ApiKeyStatus {
    pub present: bool,
    pub last4: Option<String>,
    pub looks_valid: bool,
}

#[tauri::command]
pub fn set_api_key(key: String) -> Result<(), String> {
    let key = key.trim().to_string();
    if key.is_empty() {
        return Err("Chave vazia.".to_string());
    }
    crate::secrets::set_api_key(&key).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn api_key_status() -> ApiKeyStatus {
    match crate::secrets::get_api_key() {
        Some(k) if !k.is_empty() => {
            let last4 = k.chars().rev().take(4).collect::<String>().chars().rev().collect();
            ApiKeyStatus {
                present: true,
                last4: Some(last4),
                looks_valid: k.starts_with("sk-ant-") && k.len() > 20,
            }
        }
        _ => ApiKeyStatus {
            present: false,
            last4: None,
            looks_valid: false,
        },
    }
}

#[tauri::command]
pub fn clear_api_key() -> Result<(), String> {
    crate::secrets::clear_api_key().map_err(|e| e.to_string())
}

// --- Voz local (TTS + STT via sidecar Python) ---

/// Sobe o sidecar de voz se ainda não estiver rodando, lendo o Python e o modelo
/// Whisper das settings.
fn ensure_voice(app: &AppHandle, state: &AppState) -> Result<(), String> {
    if state.voice.is_running() {
        return Ok(());
    }
    let (python, whisper) = {
        let conn = state.db.lock();
        let settings = store::all_settings(&conn).unwrap_or_default();
        (
            settings.get("voice_python").cloned(),
            settings.get("voice_whisper_model").cloned(),
        )
    };
    state
        .voice
        .ensure(app, python.as_deref(), whisper.as_deref())
        .map_err(|e| e.to_string())
}

/// Sobe o sidecar de voz (idempotente). Os resultados (health, áudio,
/// transcrição) chegam pelo evento Tauri `voice:event`, correlacionados por `id`.
#[tauri::command]
pub fn voice_start(app: AppHandle, state: State<AppState>) -> Result<(), String> {
    ensure_voice(&app, &state)
}

/// Envia uma requisição ao sidecar (health/voices/download/tts/stt/cancel).
/// Sobe o sidecar automaticamente se ainda não estiver rodando.
#[tauri::command]
pub fn voice_send(
    app: AppHandle,
    state: State<AppState>,
    request: serde_json::Value,
) -> Result<(), String> {
    ensure_voice(&app, &state)?;
    state.voice.send(&request).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn voice_stop(state: State<AppState>) {
    state.voice.stop();
}

#[tauri::command]
pub fn voice_running(state: State<AppState>) -> bool {
    state.voice.is_running()
}

// --- STT por nuvem (Groq/OpenAI Whisper) — ditado confiável no Windows ---

/// Transcreve um áudio (base64) em texto pt-BR usando a chave configurada.
#[tauri::command]
pub async fn transcribe_audio(
    state: State<'_, AppState>,
    audio_b64: String,
    format: String,
) -> Result<String, String> {
    // Lê a chave das settings antes de qualquer await (o guard é solto aqui).
    let key = {
        let conn = state.db.lock();
        store::get_setting(&conn, "groq_api_key")
            .ok()
            .flatten()
            .filter(|k| !k.trim().is_empty())
    };
    tokio::task::spawn_blocking(move || {
        crate::stt::transcribe(&audio_b64, &format, key.as_deref()).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Há chave de transcrição disponível (settings ou variável de ambiente)?
#[tauri::command]
pub fn stt_key_status(state: State<AppState>) -> bool {
    let key = {
        let conn = state.db.lock();
        store::get_setting(&conn, "groq_api_key")
            .ok()
            .flatten()
            .filter(|k| !k.trim().is_empty())
    };
    crate::stt::has_key(key.as_deref())
}

// --- Esfera de memória 3D (grafo do vault) ---

#[tauri::command]
pub async fn vault_graph(
    state: State<'_, AppState>,
    max_nodes: Option<usize>,
) -> Result<crate::graph::VaultGraph, String> {
    // Leitura rápida do caminho (o guard é solto antes de qualquer await).
    let vault = {
        let conn = state.db.lock();
        store::get_setting(&conn, "vault_path")
            .map_err(|e| e.to_string())?
            .filter(|v| !v.trim().is_empty())
    };
    match vault {
        None => Ok(crate::graph::VaultGraph {
            nodes: vec![],
            links: vec![],
            clusters: vec![],
            total_notes: 0,
            truncated: false,
        }),
        // `build_graph` lê o vault inteiro e calcula similaridade entre notas
        // (custo ~O(n²)). Como comando síncrono, isso CONGELAVA a aba Memória na
        // thread da UI. Movemos para um thread pool e a janela segue fluida.
        Some(v) => {
            let max = max_nodes.unwrap_or(600);
            tokio::task::spawn_blocking(move || {
                crate::graph::build_graph(std::path::Path::new(&v), max)
            })
            .await
            .map_err(|e| e.to_string())?
            .map_err(|e| e.to_string())
        }
    }
}

// --- Prospecção (leads de empresas para venda de sites) ---

#[tauri::command]
pub fn list_leads(state: State<AppState>) -> Result<Vec<crate::prospect::Lead>, String> {
    let conn = state.db.lock();
    crate::prospect::list_leads(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_lead_status(
    state: State<AppState>,
    id: String,
    status: String,
) -> Result<(), String> {
    let conn = state.db.lock();
    crate::prospect::update_status(&conn, &id, &status).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_lead_message(
    state: State<AppState>,
    id: String,
    message: String,
) -> Result<(), String> {
    let conn = state.db.lock();
    crate::prospect::update_message(&conn, &id, &message).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_lead_requested(
    state: State<AppState>,
    id: String,
    requested: bool,
) -> Result<(), String> {
    let conn = state.db.lock();
    crate::prospect::set_requested(&conn, &id, requested).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_lead(state: State<AppState>, id: String) -> Result<(), String> {
    let conn = state.db.lock();
    crate::prospect::delete_lead(&conn, &id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn clear_leads(state: State<AppState>) -> Result<(), String> {
    let conn = state.db.lock();
    crate::prospect::clear_leads(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn seed_example_leads(state: State<AppState>) -> Result<usize, String> {
    let conn = state.db.lock();
    crate::prospect::seed_examples(&conn).map_err(|e| e.to_string())
}

/// Busca empresas e persiste os leads. `provider` escolhe a fonte:
/// - "osm" (padrão): OpenStreetMap (Nominatim + Overpass) — gratuito, sem chave.
/// - "google": Google Places API (Text Search) — exige chave/faturamento.
///
/// `radius_m` fica reservado para uma futura busca por proximidade.
#[tauri::command]
pub async fn search_places(
    state: State<'_, AppState>,
    query: String,
    location: String,
    radius_m: Option<u32>,
    only_no_site: Option<bool>,
    provider: Option<String>,
    exclude_chains: Option<bool>,
    use_ai: Option<bool>,
) -> Result<Vec<crate::prospect::Lead>, String> {
    let _ = (radius_m, only_no_site); // filtro de site é aplicado na UI
    let provider = provider.unwrap_or_else(|| "osm".to_string());
    let exclude_chains = exclude_chains.unwrap_or(true); // foco em PMEs
    let use_ai = use_ai.unwrap_or(true); // interpreta nichos livres com o Claude

    // A chave do Google é resolvida ANTES do spawn (keyring é rápido).
    let google_key = if provider == "google" {
        Some(
            crate::secrets::get_places_key()
                .filter(|k| !k.trim().is_empty())
                .ok_or_else(|| {
                    "Nenhuma chave da Google Places API configurada. Use a fonte \
                     OpenStreetMap (grátis) ou adicione a chave no topo da aba."
                        .to_string()
                })?,
        )
    } else {
        None
    };

    // Fonte "Claude (web)": precisa do executável `claude` no PATH.
    let claude_path = if provider == "claude" {
        Some(
            crate::llm::claude_cli::resolve_claude_path().ok_or_else(|| {
                "Não encontrei o `claude` no PATH. Instale o Claude Code para usar a busca \
                 por IA, ou use a fonte OpenStreetMap (grátis)."
                    .to_string()
            })?,
        )
    } else {
        None
    };

    let db = state.db.clone();
    // curl/claude + parse + escrita no banco: fora da thread da UI.
    tokio::task::spawn_blocking(move || -> Result<Vec<crate::prospect::Lead>, String> {
        let found = if let Some(key) = google_key {
            crate::prospect::search(&key, &query, &location)
        } else if let Some(path) = claude_path {
            crate::prospect::search_claude(&path, &query, &location, exclude_chains)
        } else {
            crate::prospect::search_osm(&query, &location, exclude_chains, use_ai)
        }
        .map_err(|e| e.to_string())?;
        let conn = db.lock();
        for lead in &found {
            let _ = crate::prospect::upsert_lead(&conn, lead);
        }
        Ok(found)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Enriquece leads existentes com o Claude (busca na web): preenche telefone,
/// WhatsApp e site que faltam e grava no banco. Roda fora da thread da UI.
/// Devolve quantos leads receberam ao menos um contato novo.
#[tauri::command]
pub async fn enrich_leads_ai(
    state: State<'_, AppState>,
    ids: Vec<String>,
    whatsapp_only: Option<bool>,
) -> Result<usize, String> {
    if ids.is_empty() {
        return Ok(0);
    }
    let whatsapp_only = whatsapp_only.unwrap_or(false);
    let claude_path = crate::llm::claude_cli::resolve_claude_path().ok_or_else(|| {
        "Não encontrei o `claude` no PATH. Instale o Claude Code para usar o enriquecimento."
            .to_string()
    })?;

    let db = state.db.clone();
    tokio::task::spawn_blocking(move || -> Result<usize, String> {
        // Carrega os leads escolhidos.
        let leads: Vec<crate::prospect::Lead> = {
            let conn = db.lock();
            crate::prospect::list_leads(&conn)
                .map_err(|e| e.to_string())?
                .into_iter()
                .filter(|l| ids.contains(&l.id))
                .collect()
        };
        if leads.is_empty() {
            return Ok(0);
        }

        let updates = crate::prospect::enrich_leads(&claude_path, &leads, whatsapp_only)
            .map_err(|e| e.to_string())?;

        let conn = db.lock();
        let mut n = 0;
        for u in &updates {
            let has_new = u.phone.is_some() || u.whatsapp.is_some() || u.website.is_some();
            if crate::prospect::update_contacts(
                &conn,
                &u.id,
                u.phone.as_deref(),
                u.whatsapp.as_deref(),
                u.website.as_deref(),
            )
            .is_ok()
                && has_new
            {
                n += 1;
            }
        }
        Ok(n)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Serialize)]
pub struct PlacesKeyStatus {
    pub present: bool,
    pub last4: Option<String>,
}

#[tauri::command]
pub fn set_places_key(key: String) -> Result<(), String> {
    let key = key.trim().to_string();
    if key.is_empty() {
        return Err("Chave vazia.".to_string());
    }
    crate::secrets::set_places_key(&key).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn places_key_status() -> PlacesKeyStatus {
    match crate::secrets::get_places_key() {
        Some(k) if !k.is_empty() => {
            let last4 = k.chars().rev().take(4).collect::<String>().chars().rev().collect();
            PlacesKeyStatus {
                present: true,
                last4: Some(last4),
            }
        }
        _ => PlacesKeyStatus {
            present: false,
            last4: None,
        },
    }
}

#[tauri::command]
pub fn clear_places_key() -> Result<(), String> {
    crate::secrets::clear_places_key().map_err(|e| e.to_string())
}
