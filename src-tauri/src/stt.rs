//! STT por nuvem (Groq / OpenAI Whisper) via `curl` — caminho confiável no
//! Windows, sem depender do sidecar Python (o WebView2 não tem SpeechRecognition).
//! Reutiliza a chave já configurada pelo usuário (settings ou variável de
//! ambiente, a mesma do plugin `watch`).

use anyhow::{anyhow, Result};
use base64::{engine::general_purpose, Engine as _};
use std::process::Command;
use uuid::Uuid;

/// Evita o flash de console ao chamar `curl` no Windows.
fn no_window(cmd: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let _ = cmd;
}

/// Uma chave parece real (não é vazia nem um placeholder tipo `<gsk_...>`)?
fn key_ok(k: &str) -> bool {
    let k = k.trim();
    !k.is_empty()
        && !k.contains('<')
        && !k.contains('>')
        && !k.chars().any(|c| c.is_whitespace())
}

/// Resolve (endpoint, modelo, chave) conforme a chave disponível.
/// Preferência: chave nas settings → GROQ_API_KEY → OPENAI_API_KEY.
/// Ignora placeholders (ex.: a var de ambiente vir como `<gsk_...>`).
fn resolve_provider(setting_key: Option<&str>) -> Option<(&'static str, &'static str, String)> {
    let groq = (
        "https://api.groq.com/openai/v1/audio/transcriptions",
        "whisper-large-v3",
    );
    let openai = (
        "https://api.openai.com/v1/audio/transcriptions",
        "whisper-1",
    );

    if let Some(k) = setting_key {
        if key_ok(k) {
            let k = k.trim().to_string();
            // Chaves Groq começam com "gsk_"; o resto tratamos como OpenAI.
            return Some(if k.starts_with("gsk_") {
                (groq.0, groq.1, k)
            } else {
                (openai.0, openai.1, k)
            });
        }
    }
    if let Ok(k) = std::env::var("GROQ_API_KEY") {
        if key_ok(&k) && k.trim().starts_with("gsk_") {
            return Some((groq.0, groq.1, k.trim().to_string()));
        }
    }
    if let Ok(k) = std::env::var("OPENAI_API_KEY") {
        if key_ok(&k) && k.trim().starts_with("sk-") {
            return Some((openai.0, openai.1, k.trim().to_string()));
        }
    }
    None
}

/// Há alguma chave de transcrição disponível?
pub fn has_key(setting_key: Option<&str>) -> bool {
    resolve_provider(setting_key).is_some()
}

/// Transcreve um áudio (base64) para texto, em pt-BR. `format` é a extensão do
/// container (ex.: "wav"). Devolve o texto reconhecido.
pub fn transcribe(audio_b64: &str, format: &str, setting_key: Option<&str>) -> Result<String> {
    let (endpoint, model, key) = resolve_provider(setting_key).ok_or_else(|| {
        anyhow!("Sem chave de transcrição. Configure uma chave Groq nas Configurações de voz (ou defina GROQ_API_KEY).")
    })?;

    let bytes = general_purpose::STANDARD
        .decode(audio_b64.trim())
        .map_err(|e| anyhow!("áudio inválido (base64): {e}"))?;
    if bytes.is_empty() {
        return Err(anyhow!("áudio vazio"));
    }

    let ext = if format.trim().is_empty() { "wav" } else { format.trim() };
    let id = Uuid::new_v4().to_string();
    let tmp = std::env::temp_dir();
    let audio_path = tmp.join(format!("mb_stt_{id}.{ext}"));
    let auth_path = tmp.join(format!("mb_stt_auth_{id}.tmp"));

    std::fs::write(&audio_path, &bytes)?;
    // A chave vai num arquivo de header para não aparecer na lista de processos.
    std::fs::write(&auth_path, format!("Authorization: Bearer {key}"))?;

    let file_arg = format!("file=@{};type=audio/{ext}", audio_path.display());
    let auth_arg = format!("@{}", auth_path.display());

    let mut cmd = Command::new("curl");
    cmd.args([
        "-s",
        "--max-time",
        "60",
        "-X",
        "POST",
        endpoint,
        "-H",
        &auth_arg,
        "-F",
        &format!("model={model}"),
        "-F",
        "language=pt",
        "-F",
        "response_format=text",
        "-F",
        &file_arg,
    ]);
    no_window(&mut cmd);

    let result = (|| -> Result<String> {
        let output = cmd
            .output()
            .map_err(|e| anyhow!("falha ao executar curl: {e}"))?;
        let stdout = String::from_utf8_lossy(&output.stdout).to_string();
        let stderr = String::from_utf8_lossy(&output.stderr);
        if !output.status.success() {
            return Err(anyhow!("curl falhou: {}", stderr.trim()));
        }
        let trimmed = stdout.trim().to_string();
        // Com response_format=text, sucesso é texto puro; erro vem como JSON.
        if trimmed.starts_with('{') && trimmed.contains("\"error\"") {
            return Err(anyhow!("API de transcrição: {trimmed}"));
        }
        Ok(trimmed)
    })();

    let _ = std::fs::remove_file(&audio_path);
    let _ = std::fs::remove_file(&auth_path);
    result
}
