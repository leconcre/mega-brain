//! Runner de processos de longa duração (Fase 4): preview do Remotion Studio,
//! render de vídeo, dev server de sites etc. Faz streaming do stdout/stderr para
//! a UI (eventos `proc:output` / `proc:exit`) e permite parar por id.

use anyhow::Result;
use parking_lot::Mutex as PMutex;
use serde::Serialize;
use std::collections::HashMap;
use std::process::Stdio;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncBufReadExt, AsyncRead, BufReader};
use tokio::process::{Child, Command};
use tokio::runtime::Handle;
use tokio::sync::Mutex as TokioMutex;
use uuid::Uuid;

pub const PROC_OUTPUT: &str = "proc:output";
pub const PROC_EXIT: &str = "proc:exit";

#[derive(Serialize, Clone)]
struct OutPayload {
    id: String,
    line: String,
    stream: String,
}

#[derive(Serialize, Clone)]
struct ExitPayload {
    id: String,
    code: Option<i32>,
}

#[derive(Serialize, Clone)]
pub struct ProcInfo {
    pub id: String,
    pub label: String,
    pub cwd: String,
}

struct RunningProc {
    child: Arc<TokioMutex<Child>>,
    info: ProcInfo,
}

pub struct ProcRunner {
    procs: PMutex<HashMap<String, RunningProc>>,
    handle: Handle,
}

/// No Windows, executáveis instalados via npm são shims `.cmd`/`.bat` que não
/// rodam via CreateProcess direto — embrulhamos em `cmd /C`.
fn build_command(program: &str, args: &[String]) -> std::process::Command {
    #[cfg(windows)]
    {
        let is_exe = program.to_lowercase().ends_with(".exe");
        if !is_exe {
            let mut c = std::process::Command::new("cmd");
            c.arg("/C").arg(program);
            for a in args {
                c.arg(a);
            }
            return c;
        }
    }
    let mut c = std::process::Command::new(program);
    for a in args {
        c.arg(a);
    }
    c
}

/// Lê linhas de um pipe (stdout/stderr) e emite cada uma para a UI.
fn spawn_reader<R>(app: AppHandle, id: String, stream: &'static str, pipe: R)
where
    R: AsyncRead + Unpin + Send + 'static,
{
    tokio::spawn(async move {
        let mut lines = BufReader::new(pipe).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            let _ = app.emit(
                PROC_OUTPUT,
                OutPayload {
                    id: id.clone(),
                    line,
                    stream: stream.to_string(),
                },
            );
        }
    });
}

impl ProcRunner {
    pub fn new(handle: Handle) -> Self {
        Self {
            procs: PMutex::new(HashMap::new()),
            handle,
        }
    }

    pub fn list(&self) -> Vec<ProcInfo> {
        self.procs.lock().values().map(|p| p.info.clone()).collect()
    }

    /// Inicia um processo e faz streaming da saída. Retorna o id.
    pub fn start(
        &self,
        app: AppHandle,
        program: &str,
        args: &[String],
        cwd: &str,
        label: &str,
    ) -> Result<String> {
        let id = Uuid::new_v4().to_string();

        let mut std_cmd = build_command(program, args);
        if !cwd.is_empty() {
            std_cmd.current_dir(cwd);
        }
        std_cmd
            .stdin(Stdio::null())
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

        // Entra no contexto do runtime Tokio antes de spawnar.
        let _enter = self.handle.enter();

        let mut child = cmd
            .spawn()
            .map_err(|e| anyhow::anyhow!("Falha ao iniciar `{program}`: {e}"))?;

        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        let child = Arc::new(TokioMutex::new(child));

        // Leitores de stdout/stderr.
        if let Some(pipe) = stdout {
            spawn_reader(app.clone(), id.clone(), "stdout", pipe);
        }
        if let Some(pipe) = stderr {
            spawn_reader(app.clone(), id.clone(), "stderr", pipe);
        }

        // Espera o processo terminar e avisa a UI.
        {
            let app = app.clone();
            let id = id.clone();
            let child = child.clone();
            tokio::spawn(async move {
                let code = {
                    let mut c = child.lock().await;
                    c.wait().await.ok().and_then(|s| s.code())
                };
                let _ = app.emit(PROC_EXIT, ExitPayload { id: id.clone(), code });
                if let Some(state) = app.try_state::<Arc<ProcRunner>>() {
                    state.procs.lock().remove(&id);
                }
            });
        }

        self.procs.lock().insert(
            id.clone(),
            RunningProc {
                child,
                info: ProcInfo {
                    id: id.clone(),
                    label: label.to_string(),
                    cwd: cwd.to_string(),
                },
            },
        );
        Ok(id)
    }

    pub fn stop(&self, id: &str) {
        if let Some(p) = self.procs.lock().remove(id) {
            let child = p.child.clone();
            let _enter = self.handle.enter();
            tokio::spawn(async move {
                let mut c = child.lock().await;
                let _ = c.start_kill();
            });
        }
    }
}

// ─────────────────── Reverter turno (checkpoint via git) ───────────────────

/// Resultado do "reverter turno": o que voltou e o que não deu.
#[derive(Serialize, Clone)]
pub struct RevertOutcome {
    pub reverted: Vec<String>,
    pub failed: Vec<String>,
}

/// Roda um `git` no diretório indicado, sem janela de console.
fn git(cwd: &str, args: &[&str]) -> std::io::Result<std::process::Output> {
    let mut c = std::process::Command::new("git");
    c.arg("-C").arg(cwd).args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        c.creation_flags(CREATE_NO_WINDOW);
    }
    c.output()
}

/// Caminho está dentro da pasta de trabalho? (comparação normalizada — no
/// Windows, sem diferenciar maiúsculas e barras)
fn inside_dir(file: &str, dir: &str) -> bool {
    let norm = |s: &str| s.replace('\\', "/").to_lowercase();
    let f = norm(file);
    let mut d = norm(dir);
    if !d.ends_with('/') {
        d.push('/');
    }
    f.starts_with(&d)
}

/// Desfaz as alterações de arquivos de um turno: arquivo rastreado pelo git
/// volta ao estado do HEAD (`git checkout --`); arquivo NOVO (não rastreado,
/// criado pelo turno) é apagado — mas só se estiver dentro da pasta de
/// trabalho, nunca fora dela.
pub fn git_revert_files(cwd: &str, files: &[String]) -> Result<RevertOutcome> {
    let repo = git(cwd, &["rev-parse", "--is-inside-work-tree"])
        .map_err(|e| anyhow::anyhow!("não consegui executar o git: {e}"))?;
    if !repo.status.success() {
        anyhow::bail!(
            "A pasta de trabalho não é um repositório git — não há checkpoint para reverter."
        );
    }
    let mut reverted = vec![];
    let mut failed = vec![];
    for f in files {
        let tracked = git(cwd, &["ls-files", "--error-unmatch", f])
            .map(|o| o.status.success())
            .unwrap_or(false);
        let ok = if tracked {
            git(cwd, &["checkout", "--", f])
                .map(|o| o.status.success())
                .unwrap_or(false)
        } else if inside_dir(f, cwd) {
            // Arquivo novo criado pelo turno: apagar É a reversão.
            std::fs::remove_file(std::path::Path::new(f)).is_ok()
        } else {
            // Fora da pasta de trabalho: não tocamos por segurança.
            false
        };
        if ok {
            reverted.push(f.clone());
        } else {
            failed.push(f.clone());
        }
    }
    Ok(RevertOutcome { reverted, failed })
}

/// Abre um terminal no diretório indicado, opcionalmente retomando a sessão do
/// Claude. Usa o Windows Terminal se disponível, com fallback para o `cmd`.
pub fn open_in_terminal(cwd: &str, resume_session: Option<&str>) -> Result<()> {
    let claude_cmd = match resume_session {
        Some(sid) if !sid.is_empty() => format!("claude --resume {sid}"),
        _ => "claude".to_string(),
    };

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NEW_CONSOLE: u32 = 0x0000_0010;
        const DETACHED: u32 = 0x0000_0008;

        // Tenta o Windows Terminal primeiro.
        let wt = std::process::Command::new("wt.exe")
            .args(["-d", cwd, "cmd", "/K", &claude_cmd])
            .creation_flags(DETACHED)
            .spawn();
        if wt.is_ok() {
            return Ok(());
        }
        // Fallback: cmd clássico numa nova janela.
        std::process::Command::new("cmd")
            .args(["/K", &format!("cd /d \"{cwd}\" && {claude_cmd}")])
            .creation_flags(CREATE_NEW_CONSOLE)
            .spawn()
            .map_err(|e| anyhow::anyhow!("Não consegui abrir o terminal: {e}"))?;
        Ok(())
    }

    #[cfg(not(windows))]
    {
        let _ = (cwd, claude_cmd);
        anyhow::bail!("Abrir no terminal só está implementado no Windows nesta fase.");
    }
}
