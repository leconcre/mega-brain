//! Voz local (Bloco "Voz do Claude"): gerencia o **sidecar de voz** Python
//! (`sidecars/voice/voice_server.py`), que faz TTS (Kokoro/XTTS/Piper) e STT
//! (faster-whisper) 100% local.
//!
//! Arquitetura idêntica ao resto do app: um processo de longa duração que fala
//! **JSON por linha** em stdin/stdout. Aqui nós:
//!   * subimos o processo sob demanda (lazy),
//!   * escrevemos requisições no stdin (`voice_send`),
//!   * lemos os eventos do stdout e os repassamos à UI via o evento Tauri
//!     [`VOICE_EVENT`] — a UI correlaciona pela chave `id`.
//!
//! Nenhum áudio sai da máquina. A UI nunca conhece o engine: ela só fala
//! "sintetizar"/"transcrever" e ouve eventos.

use anyhow::Result;
use parking_lot::Mutex as PMutex;
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, Command};
use tokio::runtime::Handle;
use tokio::sync::{mpsc, Mutex as TokioMutex};

/// Evento Tauri pelo qual a UI recebe as respostas do sidecar de voz.
pub const VOICE_EVENT: &str = "voice:event";

struct Running {
    /// Canal para escrever linhas JSON no stdin do sidecar.
    writer_tx: mpsc::UnboundedSender<String>,
    child: Arc<TokioMutex<Child>>,
}

pub struct VoiceManager {
    running: PMutex<Option<Running>>,
    handle: Handle,
    /// Caminho do `python` resolvido (cacheado).
    python: PMutex<Option<String>>,
}

impl VoiceManager {
    pub fn new(handle: Handle) -> Self {
        Self {
            running: PMutex::new(None),
            handle,
            python: PMutex::new(None),
        }
    }

    pub fn is_running(&self) -> bool {
        self.running.lock().is_some()
    }

    /// Resolve o interpretador Python a usar: setting `voice_python`, senão
    /// procura `python`/`python3`/`py` no PATH.
    fn resolve_python(&self, configured: Option<&str>) -> Result<String> {
        if let Some(p) = self.python.lock().as_ref() {
            return Ok(p.clone());
        }
        let found = if let Some(c) = configured.filter(|c| !c.trim().is_empty()) {
            c.to_string()
        } else {
            ["python", "python3", "py"]
                .iter()
                .find_map(|name| which::which(name).ok())
                .map(|p| p.to_string_lossy().into_owned())
                .ok_or_else(|| {
                    anyhow::anyhow!(
                        "Python não encontrado. Instale o Python 3.11+ e/ou informe o caminho nas Configurações de Voz."
                    )
                })?
        };
        *self.python.lock() = Some(found.clone());
        Ok(found)
    }

    /// Localiza o script do sidecar. Em dev fica em `sidecars/voice/`; quando
    /// empacotado, é um recurso do app.
    fn resolve_script(app: &AppHandle) -> Result<PathBuf> {
        // 1) Recurso empacotado (produção).
        if let Ok(dir) = app.path().resource_dir() {
            let candidate = dir.join("sidecars/voice/voice_server.py");
            if candidate.is_file() {
                return Ok(candidate);
            }
        }
        // 2) Árvore de desenvolvimento (relativo ao crate).
        let dev = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("sidecars/voice/voice_server.py");
        if dev.is_file() {
            return Ok(dev);
        }
        anyhow::bail!("Sidecar de voz (voice_server.py) não encontrado.")
    }

    /// Garante que o sidecar está rodando. Idempotente.
    pub fn ensure(
        &self,
        app: &AppHandle,
        python_setting: Option<&str>,
        whisper_model: Option<&str>,
    ) -> Result<()> {
        if self.is_running() {
            return Ok(());
        }
        let python = self.resolve_python(python_setting)?;
        let script = Self::resolve_script(app)?;

        // Cache dos modelos dentro do app-data.
        let cache_dir = app
            .path()
            .app_data_dir()
            .map(|d| d.join("voice"))
            .unwrap_or_else(|_| PathBuf::from("voice"));
        std::fs::create_dir_all(&cache_dir).ok();

        let mut std_cmd = std::process::Command::new(&python);
        std_cmd.arg(&script);
        std_cmd.env("MEGABRAIN_VOICE_CACHE", &cache_dir);
        std_cmd.env("PYTHONIOENCODING", "utf-8");
        std_cmd.env("PYTHONUNBUFFERED", "1");
        if let Some(m) = whisper_model.filter(|m| !m.trim().is_empty()) {
            std_cmd.env("MEGABRAIN_WHISPER_MODEL", m);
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

        let _enter = self.handle.enter();
        let mut child = cmd
            .spawn()
            .map_err(|e| anyhow::anyhow!("Falha ao iniciar o sidecar de voz com `{python}`: {e}"))?;

        let mut stdin = child.stdin.take().expect("stdin piped");
        let stdout = child.stdout.take().expect("stdout piped");
        let stderr = child.stderr.take().expect("stderr piped");
        let child = Arc::new(TokioMutex::new(child));

        let (writer_tx, mut writer_rx) = mpsc::unbounded_channel::<String>();

        // Writer: envia requisições JSON ao stdin.
        tokio::spawn(async move {
            while let Some(line) = writer_rx.recv().await {
                if stdin.write_all(line.as_bytes()).await.is_err() {
                    break;
                }
                if stdin.write_all(b"\n").await.is_err() {
                    break;
                }
                let _ = stdin.flush().await;
            }
            let _ = stdin.shutdown().await;
        });

        // Reader: repassa cada linha de evento para a UI.
        {
            let app = app.clone();
            let child_for_reap = child.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(stdout).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    let line = line.trim();
                    if line.is_empty() {
                        continue;
                    }
                    match serde_json::from_str::<serde_json::Value>(line) {
                        Ok(value) => {
                            let _ = app.emit(VOICE_EVENT, value);
                        }
                        Err(_) => { /* linha não-JSON: ignora */ }
                    }
                }
                // stdout fechou: o sidecar morreu. Limpa o estado.
                {
                    let mut c = child_for_reap.lock().await;
                    let _ = c.wait().await;
                }
                if let Some(state) = app.try_state::<Arc<VoiceManager>>() {
                    *state.running.lock() = None;
                }
                let _ = app.emit(
                    VOICE_EVENT,
                    serde_json::json!({ "type": "exited" }),
                );
            });
        }

        // Stderr: diagnóstico (encaminha como log para a UI).
        {
            let app = app.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(stderr).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    if !line.trim().is_empty() {
                        let _ = app.emit(
                            VOICE_EVENT,
                            serde_json::json!({ "type": "log", "level": "stderr", "message": line }),
                        );
                    }
                }
            });
        }

        *self.running.lock() = Some(Running { writer_tx, child });
        Ok(())
    }

    /// Escreve uma requisição JSON (já contendo `id`/`type`) no sidecar.
    pub fn send(&self, request: &serde_json::Value) -> Result<()> {
        let guard = self.running.lock();
        let running = guard
            .as_ref()
            .ok_or_else(|| anyhow::anyhow!("O sidecar de voz não está em execução."))?;
        let line = serde_json::to_string(request)?;
        running
            .writer_tx
            .send(line)
            .map_err(|_| anyhow::anyhow!("Não foi possível enviar a requisição de voz."))?;
        Ok(())
    }

    /// Encerra o sidecar (e libera os modelos da memória).
    pub fn stop(&self) {
        let running = self.running.lock().take();
        if let Some(running) = running {
            // Pede shutdown educado; o kill_on_drop garante o encerramento.
            let _ = running.writer_tx.send("{\"type\":\"shutdown\"}".to_string());
            let child = running.child.clone();
            let _enter = self.handle.enter();
            tokio::spawn(async move {
                let mut c = child.lock().await;
                let _ = c.start_kill();
            });
        }
    }
}
