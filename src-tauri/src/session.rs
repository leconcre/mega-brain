//! Gestão de turnos: para cada mensagem enviada, sobe um processo `claude` em
//! modo streaming, transmite os eventos para a UI e persiste a telemetria.
//!
//! Arquitetura: **um processo por turno**. A continuidade da conversa é mantida
//! pelo `session_id` do Claude Code (`--resume`), persistido no banco. Isso é
//! simples e robusto: parar um turno é só encerrar o processo, e a próxima
//! mensagem retoma a sessão.

use crate::llm::claude_cli::{self, ClaudeCodeCliBackend};
use crate::llm::{PermissionLevel, StreamEvent};
use crate::store;
use crate::vault;
use std::path::Path;
use parking_lot::Mutex as PMutex;
use serde::Serialize;
use std::collections::HashMap;
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, Command};
use tokio::runtime::Handle;
use tokio::sync::{mpsc, Mutex as TokioMutex, Notify};
use uuid::Uuid;

pub type Db = Arc<PMutex<rusqlite::Connection>>;

/// Nome do evento Tauri pelo qual o frontend recebe o streaming.
pub const STREAM_EVENT: &str = "claude:stream";

/// Log de diagnóstico dos turnos em `<dados do app>/diagnostico-turnos.log`.
/// Sem ele, uma falha de spawn/CLI é invisível — foi o que transformou um
/// limite de uso atingido em "o app parou de funcionar" sem pista nenhuma.
fn diag_log(app: &AppHandle, msg: &str) {
    if let Ok(dir) = app.path().app_data_dir() {
        let _ = std::fs::create_dir_all(&dir);
        if let Ok(mut f) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(dir.join("diagnostico-turnos.log"))
        {
            use std::io::Write;
            let _ = writeln!(f, "[{}] {msg}", chrono::Local::now().format("%d/%m %H:%M:%S"));
        }
    }
}

/// Rótulo legível do nível de permissão (para o log auditável).
fn permission_label(p: PermissionLevel) -> String {
    match p {
        PermissionLevel::Ask => "perguntar",
        PermissionLevel::AutoRead => "auto-leitura",
        PermissionLevel::Autonomous => "autônomo",
    }
    .to_string()
}

/// Extrai um "alvo" legível do input de uma ferramenta (arquivo, comando, URL…).
fn tool_detail(input: &serde_json::Value) -> String {
    for key in [
        "file_path",
        "path",
        "command",
        "pattern",
        "query",
        "url",
        "notebook_path",
        "prompt",
    ] {
        if let Some(s) = input.get(key).and_then(|v| v.as_str()) {
            let s = s.trim();
            if !s.is_empty() {
                return s.chars().take(200).collect();
            }
        }
    }
    String::new()
}

#[derive(Serialize, Clone)]
struct StreamPayload {
    conversation_id: String,
    turn_id: String,
    #[serde(flatten)]
    event: StreamEvent,
}

/// Um turno em andamento.
struct RunningTurn {
    turn_id: String,
    /// Canal para escrever linhas no stdin do processo (mensagens, respostas de
    /// permissão).
    writer_tx: mpsc::UnboundedSender<String>,
    /// Sinaliza ao writer que feche o stdin (turno concluído).
    finish: Arc<Notify>,
    /// Para encerrar o processo (botão de parada).
    child: Arc<TokioMutex<Child>>,
    /// Último input de ferramenta pendente de permissão (para reenviar no allow).
    last_perm_input: Arc<PMutex<serde_json::Value>>,
    /// Marcada quando o usuário clicou em Parar — o fim sem `result` não é erro.
    stopped: Arc<AtomicBool>,
}

pub struct SessionManager {
    turns: PMutex<HashMap<String, RunningTurn>>,
    /// Handle do runtime Tokio onde os processos/tasks rodam.
    handle: Handle,
}

/// Parâmetros para iniciar um turno.
pub struct StartTurn {
    pub conversation_id: String,
    pub session_id: Option<String>,
    pub text: String,
    pub attachments: Vec<String>,
    pub images: Vec<crate::llm::claude_cli::ImageInput>,
    pub model: String,
    pub permission: PermissionLevel,
    pub cwd: Option<String>,
    /// Nível de esforço/raciocínio (low..max). None/"" = padrão do Claude Code.
    pub effort: Option<String>,
    /// Instrução extra de sistema (ex.: diretiva do modo time) — vai via
    /// `--append-system-prompt`, sem sujar o texto persistido do usuário.
    pub system_prompt: Option<String>,
    /// Caminho do arquivo --mcp-config (extensões do Desktop). None = nenhuma.
    pub mcp_config: Option<String>,
    /// Vault a expor ao Claude para recuperação de memória (None = memória off).
    pub memory_vault: Option<String>,
    /// Vault onde salvar a nota da conversa ao fim do turno (None = auto-save off).
    pub autosave_vault: Option<String>,
}

impl SessionManager {
    pub fn new(handle: Handle) -> Self {
        Self {
            turns: PMutex::new(HashMap::new()),
            handle,
        }
    }

    /// Já existe um turno rodando nessa conversa?
    pub fn is_running(&self, conversation_id: &str) -> bool {
        self.turns.lock().contains_key(conversation_id)
    }

    /// Inicia um novo turno e retorna o `turn_id`. Os eventos chegam pela UI via
    /// o evento Tauri [`STREAM_EVENT`].
    pub fn start_turn(
        &self,
        app: AppHandle,
        db: Db,
        backend: &ClaudeCodeCliBackend,
        req: StartTurn,
    ) -> anyhow::Result<String> {
        if self.is_running(&req.conversation_id) {
            anyhow::bail!("Já existe um turno em andamento nesta conversa.");
        }

        let turn_id = Uuid::new_v4().to_string();
        let args = backend.build_args(
            req.session_id.as_deref(),
            &req.model,
            req.permission,
            req.cwd.as_deref(),
            req.memory_vault.as_deref(),
            req.effort.as_deref(),
            req.mcp_config.as_deref(),
            req.system_prompt.as_deref(),
        );

        // Monta o comando via std (para setar flags do Windows) e converte p/ tokio.
        let mut std_cmd = std::process::Command::new(backend.executable());
        std_cmd.args(&args);
        if let Some(dir) = req.cwd.as_deref() {
            if !dir.is_empty() {
                std_cmd.current_dir(dir);
            }
        }
        std_cmd
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            std_cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let mut cmd = Command::from(std_cmd);
        cmd.kill_on_drop(true);

        // Entra no contexto do runtime Tokio: necessário para spawnar o processo
        // e as tasks de IO (os comandos do Tauri rodam fora de um runtime).
        let _enter = self.handle.enter();

        diag_log(
            &app,
            &format!(
                "turno {turn_id}: iniciando `{}` (conversa {}, modelo {}, resume {:?})",
                backend.executable(),
                req.conversation_id,
                req.model,
                req.session_id
            ),
        );

        let mut child = cmd.spawn().map_err(|e| {
            diag_log(&app, &format!("turno {turn_id}: FALHA NO SPAWN: {e}"));
            anyhow::anyhow!(
                "Falha ao iniciar o `claude` ({}): {e}",
                backend.executable()
            )
        })?;

        let mut stdin = child.stdin.take().expect("stdin piped");
        let stdout = child.stdout.take().expect("stdout piped");
        let stderr = child.stderr.take().expect("stderr piped");
        let child = Arc::new(TokioMutex::new(child));

        let (writer_tx, mut writer_rx) = mpsc::unbounded_channel::<String>();
        let finish = Arc::new(Notify::new());
        let last_perm_input = Arc::new(PMutex::new(serde_json::Value::Null));
        let stopped = Arc::new(AtomicBool::new(false));

        // Persiste a mensagem do usuário imediatamente.
        {
            let conn = db.lock();
            let _ = store::insert_message(&conn, &req.conversation_id, "user", &req.text);
        }

        // Envia a primeira linha (a mensagem do usuário, com imagens multimodais).
        let first_line = claude_cli::user_message_line(&req.text, &req.attachments, &req.images);
        let _ = writer_tx.send(first_line);

        // --- Writer task: escreve no stdin até o turno terminar. ---
        {
            let finish = finish.clone();
            tokio::spawn(async move {
                loop {
                    tokio::select! {
                        maybe = writer_rx.recv() => match maybe {
                            Some(line) => {
                                if stdin.write_all(line.as_bytes()).await.is_err() { break; }
                                if stdin.write_all(b"\n").await.is_err() { break; }
                                let _ = stdin.flush().await;
                            }
                            None => break,
                        },
                        _ = finish.notified() => break,
                    }
                }
                // Fecha o stdin -> EOF -> o claude encerra o processo.
                let _ = stdin.shutdown().await;
            });
        }

        // --- Stderr task: guarda mensagens de erro para diagnóstico. ---
        let stderr_buf = Arc::new(PMutex::new(String::new()));
        {
            let stderr_buf = stderr_buf.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(stderr).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    let mut b = stderr_buf.lock();
                    b.push_str(&line);
                    b.push('\n');
                }
            });
        }

        // --- Reader task: parseia o stdout, emite eventos e persiste. ---
        {
            let app = app.clone();
            let db = db.clone();
            let conversation_id = req.conversation_id.clone();
            let turn_id_inner = turn_id.clone();
            let model = req.model.clone();
            let finish = finish.clone();
            let child = child.clone();
            let last_perm_input = last_perm_input.clone();
            let stderr_buf = stderr_buf.clone();
            let manager_key = req.conversation_id.clone();
            let app_for_remove = app.clone();
            let autosave_vault = req.autosave_vault.clone();
            let stopped = stopped.clone();
            let perm_label = permission_label(req.permission);
            let cwd_for_audit = req.cwd.clone();

            tokio::spawn(async move {
                let mut reader = BufReader::new(stdout).lines();
                let mut assistant_text = String::new();
                let mut session_id: Option<String> = None;
                let mut result_seen = false;

                while let Ok(Some(line)) = reader.next_line().await {
                    let line = line.trim();
                    if line.is_empty() {
                        continue;
                    }
                    let value: serde_json::Value = match serde_json::from_str(line) {
                        Ok(v) => v,
                        Err(_) => continue, // linha não-JSON: ignora
                    };

                    for ev in claude_cli::parse_line(&value) {
                        match &ev {
                            StreamEvent::SystemInit { session_id: sid, .. } => {
                                if !sid.is_empty() {
                                    session_id = Some(sid.clone());
                                    let conn = db.lock();
                                    let _ = store::touch_conversation(
                                        &conn,
                                        &conversation_id,
                                        Some(sid),
                                        Some(&model),
                                    );
                                }
                            }
                            StreamEvent::TextDelta { text } => {
                                assistant_text.push_str(text);
                            }
                            StreamEvent::ToolUse { name, input, .. } => {
                                let conn = db.lock();
                                let _ = store::record_tool(
                                    &conn,
                                    &conversation_id,
                                    &turn_id_inner,
                                    name,
                                );
                                // Log auditável: o que rodou, em qual alvo, com qual nível.
                                let _ = store::record_audit(
                                    &conn,
                                    &conversation_id,
                                    &turn_id_inner,
                                    name,
                                    &tool_detail(input),
                                    &perm_label,
                                    cwd_for_audit.as_deref(),
                                );
                                let payload = serde_json::json!({ "name": name, "input": input });
                                let _ = store::insert_message(
                                    &conn,
                                    &conversation_id,
                                    "tool_use",
                                    &payload.to_string(),
                                );
                            }
                            StreamEvent::PermissionRequest { input, .. } => {
                                *last_perm_input.lock() = input.clone();
                            }
                            StreamEvent::RateLimit {
                                status,
                                resets_at,
                                limit_type,
                                is_using_overage,
                                utilization,
                            } => {
                                if !limit_type.is_empty() {
                                    let value = serde_json::json!({
                                        "status": status,
                                        "resets_at": resets_at,
                                        "is_using_overage": is_using_overage,
                                        "utilization": utilization,
                                    });
                                    let conn = db.lock();
                                    let _ = store::set_setting(
                                        &conn,
                                        &format!("ratelimit_{limit_type}"),
                                        &value.to_string(),
                                    );
                                }
                            }
                            StreamEvent::Result {
                                usage,
                                cost_usd,
                                duration_ms,
                                is_error,
                                result_text,
                                ..
                            } => {
                                result_seen = true;
                                // Turno encerrado com erro de API (limite de uso,
                                // autenticação, sobrecarga…): sem isto o turno morre
                                // em silêncio e parece que o app quebrou. Traduz e
                                // emite como erro visível no chat.
                                if *is_error {
                                    let raw = result_text
                                        .clone()
                                        .filter(|t| !t.trim().is_empty())
                                        .unwrap_or_else(|| stderr_buf.lock().trim().to_string());
                                    let _ = app.emit(
                                        STREAM_EVENT,
                                        StreamPayload {
                                            conversation_id: conversation_id.clone(),
                                            turn_id: turn_id_inner.clone(),
                                            event: StreamEvent::Error {
                                                message: claude_cli::friendly_error(&raw),
                                            },
                                        },
                                    );
                                }
                                {
                                    let conn = db.lock();
                                    if !assistant_text.trim().is_empty() {
                                        let _ = store::insert_message(
                                            &conn,
                                            &conversation_id,
                                            "assistant",
                                            &assistant_text,
                                        );
                                    }
                                    let _ = store::record_usage(
                                        &conn,
                                        &conversation_id,
                                        &turn_id_inner,
                                        &model,
                                        usage,
                                        *cost_usd,
                                        *duration_ms,
                                    );
                                    let _ = store::touch_conversation(
                                        &conn,
                                        &conversation_id,
                                        session_id.as_deref(),
                                        Some(&model),
                                    );
                                }
                                // Memória Obsidian: salva/atualiza a nota da conversa.
                                // O snapshot é lido sob o lock, mas a escrita em disco
                                // acontece FORA dele — sem segurar o banco durante IO.
                                if let Some(vault) =
                                    autosave_vault.as_deref().filter(|v| !v.is_empty())
                                {
                                    let snapshot = {
                                        let conn = db.lock();
                                        vault::snapshot(&conn, &conversation_id)
                                    };
                                    if let Ok((conv, msgs)) = snapshot {
                                        let _ =
                                            vault::write_note(&conv, &msgs, Path::new(vault));
                                    }
                                }
                                // Turno concluído: manda o writer fechar o stdin.
                                finish.notify_one();
                            }
                            _ => {}
                        }

                        let _ = app.emit(
                            STREAM_EVENT,
                            StreamPayload {
                                conversation_id: conversation_id.clone(),
                                turn_id: turn_id_inner.clone(),
                                event: ev.clone(),
                            },
                        );
                    }
                }

                // stdout encerrou. Garante que o writer feche e o processo seja reapado.
                finish.notify_one();
                let exit_status = {
                    let mut c = child.lock().await;
                    c.wait().await.ok()
                };
                {
                    let stderr_txt = stderr_buf.lock().trim().to_string();
                    let excerpt: String = stderr_txt.chars().take(500).collect();
                    diag_log(
                        &app,
                        &format!(
                            "turno {turn_id_inner}: fim (exit {:?}, result {result_seen}{})",
                            exit_status,
                            if excerpt.is_empty() {
                                ", stderr vazio".to_string()
                            } else {
                                format!(", stderr: {excerpt}")
                            }
                        ),
                    );
                }

                // Terminou sem `result` (parada manual ou falha): persiste o texto
                // parcial já streamado para a resposta não se perder do histórico.
                if !result_seen {
                    if !assistant_text.trim().is_empty() {
                        let conn = db.lock();
                        let _ = store::insert_message(
                            &conn,
                            &conversation_id,
                            "assistant",
                            &assistant_text,
                        );
                        let _ = store::touch_conversation(
                            &conn,
                            &conversation_id,
                            session_id.as_deref(),
                            Some(&model),
                        );
                    }
                    // Parada manual não é erro — só reporta quando o processo caiu.
                    if !stopped.load(Ordering::SeqCst) {
                        let msg = {
                            let b = stderr_buf.lock();
                            claude_cli::friendly_error(b.trim())
                        };
                        let _ = app.emit(
                            STREAM_EVENT,
                            StreamPayload {
                                conversation_id: conversation_id.clone(),
                                turn_id: turn_id_inner.clone(),
                                event: StreamEvent::Error { message: msg },
                            },
                        );
                    }
                }

                let _ = app.emit(
                    STREAM_EVENT,
                    StreamPayload {
                        conversation_id: conversation_id.clone(),
                        turn_id: turn_id_inner.clone(),
                        event: StreamEvent::Done,
                    },
                );

                // Remove o turno do gerenciador (estado vive em `app_for_remove`).
                if let Some(state) = app_for_remove.try_state::<Arc<SessionManager>>() {
                    state.turns.lock().remove(&manager_key);
                }
            });
        }

        self.turns.lock().insert(
            req.conversation_id.clone(),
            RunningTurn {
                turn_id: turn_id.clone(),
                writer_tx,
                finish,
                child,
                last_perm_input,
                stopped,
            },
        );

        Ok(turn_id)
    }

    /// Responde a um pedido de permissão (modo "perguntar sempre").
    pub fn respond_permission(
        &self,
        conversation_id: &str,
        request_id: &str,
        allow: bool,
    ) -> anyhow::Result<()> {
        let turns = self.turns.lock();
        let turn = turns
            .get(conversation_id)
            .ok_or_else(|| anyhow::anyhow!("Nenhum turno ativo para responder permissão."))?;
        let input = turn.last_perm_input.lock().clone();
        let line = claude_cli::permission_response_line(request_id, allow, &input);
        turn.writer_tx
            .send(line)
            .map_err(|_| anyhow::anyhow!("Não foi possível enviar a resposta de permissão."))?;
        Ok(())
    }

    /// Interrompe o turno em andamento (botão de parada).
    pub fn stop(&self, conversation_id: &str) -> anyhow::Result<()> {
        let turn = self.turns.lock().remove(conversation_id);
        if let Some(turn) = turn {
            // Sinaliza ANTES de matar: o reader vê a flag e não trata como erro.
            turn.stopped.store(true, Ordering::SeqCst);
            turn.finish.notify_one();
            let child = turn.child.clone();
            let _enter = self.handle.enter();
            tokio::spawn(async move {
                let mut c = child.lock().await;
                let _ = c.start_kill();
            });
            let _ = turn.turn_id;
        }
        Ok(())
    }
}
