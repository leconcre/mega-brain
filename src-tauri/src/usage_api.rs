//! Uso oficial da conta (igual ao Claude Desktop) via o token de assinatura.
//!
//! ATENÇÃO: isto lê o token OAuth "Login with Claude" de `~/.claude/.credentials.json`
//! e chama a API com ele para ler os cabeçalhos `anthropic-ratelimit-unified-*`
//! (que trazem a % de utilização das janelas de 5h e 7 dias). O usuário autorizou
//! explicitamente, ciente de que este é o padrão que levou o OpenClaw ao
//! banimento e que há risco para a conta. Não logamos nem expomos o token.
//!
//! Implementação via `curl` (já presente no Windows) para evitar uma dependência
//! HTTP pesada — coerente com a filosofia do app de orquestrar binários.

use anyhow::{anyhow, Result};
use serde::Serialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::process::Command;
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// Uma janela do limite unificado (oficial).
#[derive(Debug, Clone, Serialize, Default)]
pub struct OfficialWindow {
    pub limit_type: String, // "five_hour" | "seven_day"
    pub status: String,     // "allowed" | "allowed_warning" | "rejected"...
    pub resets_at: i64,
    pub utilization: f64, // 0–1
}

fn creds_path() -> PathBuf {
    let base = std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .unwrap_or_default();
    PathBuf::from(base).join(".claude").join(".credentials.json")
}

/// Lê o accessToken atual do arquivo de credenciais do Claude Code. Lemos a cada
/// chamada para sempre pegar o token mais recente (o CLI o renova no arquivo).
/// Se o `expiresAt` indicar token vencido, o erro já diz como resolver.
fn read_token() -> Result<String> {
    let txt = std::fs::read_to_string(creds_path())
        .map_err(|_| anyhow!("não encontrei as credenciais do Claude (~/.claude/.credentials.json)"))?;
    let v: serde_json::Value = serde_json::from_str(&txt)?;
    let oauth = v
        .get("claudeAiOauth")
        .ok_or_else(|| anyhow!("token de assinatura não encontrado nas credenciais"))?;
    // expiresAt em milissegundos de época. Só o CLI sabe renovar o token — se
    // venceu, qualquer uso do `claude` (inclusive um turno aqui) o renova.
    if let Some(exp) = oauth.get("expiresAt").and_then(|x| x.as_i64()) {
        let now_ms = chrono::Utc::now().timestamp_millis();
        if exp > 0 && now_ms > exp {
            return Err(anyhow!(
                "o token de assinatura expirou — envie qualquer mensagem (ou use o Claude Code no terminal) para renová-lo automaticamente"
            ));
        }
    }
    oauth
        .get("accessToken")
        .and_then(|t| t.as_str())
        .map(|s| s.to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| anyhow!("token de assinatura não encontrado nas credenciais"))
}

/// Cache do último resultado bom + quando foi obtido. A UI chama isto ao fim de
/// TODO turno; sem cache, seria uma chamada OAuth real à API a cada resposta —
/// gasto e exposição desnecessários (esta é a chamada "arriscada" do app). A
/// janela de 5h/7d muda devagar, então segurar por 60s não perde precisão útil.
static USAGE_CACHE: Mutex<Option<(Instant, Vec<OfficialWindow>)>> = Mutex::new(None);
const USAGE_TTL: Duration = Duration::from_secs(60);

/// Versão com cache de [`fetch_official_usage_uncached`]: devolve o último valor
/// se ele tiver menos de [`USAGE_TTL`]; senão, busca de novo e atualiza o cache.
pub fn fetch_official_usage() -> Result<Vec<OfficialWindow>> {
    if let Ok(guard) = USAGE_CACHE.lock() {
        if let Some((at, windows)) = guard.as_ref() {
            if at.elapsed() < USAGE_TTL {
                return Ok(windows.clone());
            }
        }
    }
    let fresh = fetch_official_usage_uncached()?;
    if let Ok(mut guard) = USAGE_CACHE.lock() {
        *guard = Some((Instant::now(), fresh.clone()));
    }
    Ok(fresh)
}

/// Faz uma chamada mínima à API (1 token) e devolve as janelas de limite oficiais
/// a partir dos cabeçalhos de resposta. Custo: alguns tokens por chamada.
fn fetch_official_usage_uncached() -> Result<Vec<OfficialWindow>> {
    let token = read_token()?;

    // O header de auth vai pelo STDIN do curl (`-H @-`): o token nunca aparece na
    // linha de comando (lista de processos) nem toca o disco — antes ficava num
    // arquivo temporário que sobrevivia se o app morresse no meio.
    let result = (|| -> Result<Vec<OfficialWindow>> {
        #[cfg(windows)]
        const NULL_DEV: &str = "NUL";
        #[cfg(not(windows))]
        const NULL_DEV: &str = "/dev/null";

        let mut cmd = Command::new("curl");
        cmd.args([
            "-s",
            "-S",
            "--max-time",
            "20",
            "-o",
            NULL_DEV, // o corpo da resposta não interessa — só os cabeçalhos
            "-D",
            "-", // cabeçalhos para stdout
            "https://api.anthropic.com/v1/messages",
            "-H",
            "@-", // lê headers extras do stdin (o de autorização)
            "-H",
            "anthropic-version: 2023-06-01",
            "-H",
            "anthropic-beta: oauth-2025-04-20",
            "-H",
            "content-type: application/json",
            "-d",
            r#"{"model":"claude-haiku-4-5-20251001","max_tokens":1,"messages":[{"role":"user","content":"hi"}]}"#,
        ]);
        cmd.stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped());
        // Sem isto, o curl (app de console) abre um terminal preto que pisca a
        // cada chamada — e esta roda ao fim de TODO turno. CREATE_NO_WINDOW some.
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        let mut child = cmd
            .spawn()
            .map_err(|e| anyhow!("falha ao executar curl: {e}"))?;
        if let Some(mut stdin) = child.stdin.take() {
            use std::io::Write;
            let _ = stdin.write_all(format!("authorization: Bearer {token}\n").as_bytes());
            // Fecha o stdin (drop) para o curl parar de esperar headers.
        }
        let output = child
            .wait_with_output()
            .map_err(|e| anyhow!("falha ao aguardar o curl: {e}"))?;

        let headers = String::from_utf8_lossy(&output.stdout);

        // Coleta os cabeçalhos do limite unificado.
        let mut map: HashMap<String, String> = HashMap::new();
        for line in headers.lines() {
            if let Some((k, val)) = line.split_once(':') {
                let k = k.trim().to_lowercase();
                if k.starts_with("anthropic-ratelimit-unified-") {
                    map.insert(k, val.trim().to_string());
                }
            }
        }
        if map.is_empty() {
            return Err(anyhow!(
                "sem cabeçalhos de limite — token expirado, sem internet, ou curl ausente"
            ));
        }

        let window = |prefix: &str, lt: &str| -> Option<OfficialWindow> {
            let utilization = map
                .get(&format!("anthropic-ratelimit-unified-{prefix}-utilization"))?
                .parse::<f64>()
                .ok()?;
            let resets_at = map
                .get(&format!("anthropic-ratelimit-unified-{prefix}-reset"))
                .and_then(|s| s.parse::<i64>().ok())
                .unwrap_or(0);
            let status = map
                .get(&format!("anthropic-ratelimit-unified-{prefix}-status"))
                .cloned()
                .unwrap_or_else(|| "allowed".to_string());
            Some(OfficialWindow {
                limit_type: lt.to_string(),
                status,
                resets_at,
                utilization,
            })
        };

        let mut out = vec![];
        if let Some(w) = window("5h", "five_hour") {
            out.push(w);
        }
        if let Some(w) = window("7d", "seven_day") {
            out.push(w);
        }
        if out.is_empty() {
            return Err(anyhow!("cabeçalhos de utilização ausentes na resposta"));
        }
        Ok(out)
    })();

    result
}
