//! Conectores MCP e extensões.
//!
//! Duas fontes:
//!  1. **Conectores herdados** — servidores MCP que o próprio CLI `claude` já
//!     conhece (configurados via `claude mcp add`, claude.ai, etc.). O Mega Brain
//!     não passa `--strict-mcp-config`, então eles já valem em toda conversa.
//!     Aqui apenas os listamos (read-only) via `claude mcp list`.
//!  2. **Extensões do Claude Desktop** — bundles em
//!     `%APPDATA%/Claude/Claude Extensions/<id>/manifest.json`. Cada uma é um
//!     servidor MCP local (normalmente Node). Convertemos os manifestos em um
//!     arquivo `--mcp-config` que passamos ao `claude`, importando os conectores
//!     do Desktop para dentro do Mega Brain.

use anyhow::Result;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::Command as StdCommand;

use crate::store;

/// Um campo de configuração que a extensão pede ao usuário (ex.: pastas
/// permitidas). Espelha o `user_config` do manifesto DXT.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct UserConfigField {
    pub key: String,
    pub title: String,
    pub description: String,
    pub field_type: String, // "string" | "directory" | "file" | "number" | ...
    pub required: bool,
    pub multiple: bool,
    /// Valor atual escolhido no Mega Brain (vazio = não preenchido).
    pub value: String,
}

/// Uma extensão do Claude Desktop, com o estado no Mega Brain.
#[derive(Debug, Clone, Serialize)]
pub struct DesktopExtension {
    pub id: String,
    pub name: String,
    pub display_name: String,
    pub version: String,
    pub description: String,
    /// Está habilitada no Claude Desktop?
    pub desktop_enabled: bool,
    /// Está habilitada DENTRO do Mega Brain (passada via --mcp-config)?
    pub mega_enabled: bool,
    /// Comando que seria executado (pré-visualização).
    pub command_preview: String,
    pub config_fields: Vec<UserConfigField>,
}

/// Um conector MCP já conhecido pelo CLI `claude`.
#[derive(Debug, Clone, Serialize)]
pub struct Connector {
    pub name: String,
    pub detail: String,
    pub status: String, // "connected" | "needs_auth" | "failed" | "unknown"
}

// --- Capacidades nativas (servidores MCP curados, ligáveis direto) ---
//
// Diferente das extensões do Claude Desktop, estes são servidores MCP públicos
// e conhecidos que o Mega Brain liga sozinho (via npx) e injeta no
// `--mcp-config`. Dão ao Claude capacidades reais na máquina do usuário —
// SEMPRE pilotando o CLI oficial (cliente autorizado), nunca mexendo no token
// de assinatura.

/// Uma capacidade nativa do catálogo.
#[derive(Debug, Clone, Serialize)]
pub struct NativeCapability {
    pub id: String,
    pub name: String,
    pub description: String,
    pub category: String, // "arquivos" | "navegador" | "raciocinio" | "memoria"
    pub package: String,  // pacote npm executado via npx
    pub scoped_to_dir: bool, // usa o diretório de trabalho como escopo?
    pub enabled: bool,
    pub note: String, // aviso de segurança/uso, quando houver
}

struct NativeSpec {
    id: &'static str,
    name: &'static str,
    description: &'static str,
    category: &'static str,
    package: &'static str,
    args: &'static [&'static str],
    scoped_to_dir: bool,
    note: &'static str,
}

/// Catálogo curado de capacidades nativas (servidores MCP públicos via npx).
const NATIVE_CATALOG: &[NativeSpec] = &[
    NativeSpec {
        id: "filesystem",
        name: "Arquivos",
        description: "Ler e escrever arquivos do seu PC, dentro do escopo do diretório de trabalho.",
        category: "arquivos",
        package: "@modelcontextprotocol/server-filesystem",
        args: &[],
        scoped_to_dir: true,
        note: "Escopo limitado ao diretório de trabalho definido nas Configurações.",
    },
    NativeSpec {
        id: "playwright",
        name: "Navegador (Playwright)",
        description: "Abrir e operar um navegador real para ler/verificar sites sem API.",
        category: "navegador",
        package: "@playwright/mcp@latest",
        args: &[],
        scoped_to_dir: false,
        note: "Respeite os Termos de cada site; priorize leitura/verificação pontual.",
    },
    NativeSpec {
        id: "memory",
        name: "Memória (grafo)",
        description: "Um grafo de conhecimento persistente que o Claude pode consultar e atualizar.",
        category: "memoria",
        package: "@modelcontextprotocol/server-memory",
        args: &[],
        scoped_to_dir: false,
        note: "",
    },
    NativeSpec {
        id: "sequential-thinking",
        name: "Raciocínio sequencial",
        description: "Ferramenta de planejamento passo a passo para tarefas complexas.",
        category: "raciocinio",
        package: "@modelcontextprotocol/server-sequential-thinking",
        args: &[],
        scoped_to_dir: false,
        note: "",
    },
];

fn native_enabled_ids(conn: &Connection) -> Vec<String> {
    store::get_setting(conn, "mcpnative_enabled")
        .ok()
        .flatten()
        .and_then(|s| serde_json::from_str::<Vec<String>>(&s).ok())
        .unwrap_or_default()
}

/// Diretórios extras de escopo para o servidor de arquivos (um por linha).
/// Vazio = usa apenas o diretório de trabalho.
fn native_fs_dirs(conn: &Connection, cwd: Option<&str>) -> Vec<String> {
    let mut dirs: Vec<String> = store::get_setting(conn, "mcpnative_fs_dirs")
        .ok()
        .flatten()
        .map(|s| {
            s.split(['\n', '\r'])
                .map(|p| p.trim().to_string())
                .filter(|p| !p.is_empty())
                .collect()
        })
        .unwrap_or_default();
    if let Some(c) = cwd.filter(|c| !c.trim().is_empty()) {
        if !dirs.iter().any(|d| d == c) {
            dirs.insert(0, c.to_string());
        }
    }
    dirs
}

/// Lista o catálogo de capacidades nativas com o estado (ligada/desligada).
pub fn list_native_capabilities(conn: &Connection) -> Vec<NativeCapability> {
    let enabled = native_enabled_ids(conn);
    NATIVE_CATALOG
        .iter()
        .map(|s| NativeCapability {
            id: s.id.to_string(),
            name: s.name.to_string(),
            description: s.description.to_string(),
            category: s.category.to_string(),
            package: s.package.to_string(),
            scoped_to_dir: s.scoped_to_dir,
            enabled: enabled.contains(&s.id.to_string()),
            note: s.note.to_string(),
        })
        .collect()
}

/// Liga/desliga uma capacidade nativa.
pub fn set_native_enabled(conn: &Connection, id: &str, enabled: bool) -> Result<()> {
    if !NATIVE_CATALOG.iter().any(|s| s.id == id) {
        anyhow::bail!("Capacidade nativa desconhecida: {id}");
    }
    let mut ids = native_enabled_ids(conn);
    ids.retain(|x| x != id);
    if enabled {
        ids.push(id.to_string());
    }
    store::set_setting(conn, "mcpnative_enabled", &serde_json::to_string(&ids)?)?;
    Ok(())
}

/// Monta a entrada `mcpServers` para uma capacidade nativa habilitada.
fn build_native_entry(spec: &NativeSpec, conn: &Connection, cwd: Option<&str>) -> Option<serde_json::Value> {
    let mut args: Vec<String> = vec!["-y".to_string(), spec.package.to_string()];
    for a in spec.args {
        args.push(a.to_string());
    }
    if spec.scoped_to_dir {
        let dirs = native_fs_dirs(conn, cwd);
        if dirs.is_empty() {
            // Sem escopo definido: não habilita (evita expor o PC inteiro).
            return None;
        }
        args.extend(dirs);
    }
    Some(serde_json::json!({
        "command": "npx",
        "args": args,
        "env": serde_json::Map::new(),
    }))
}

fn appdata_roaming() -> Option<PathBuf> {
    std::env::var("APPDATA").ok().map(PathBuf::from)
}

fn home_dir() -> String {
    std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .unwrap_or_default()
}

fn extensions_dir() -> Option<PathBuf> {
    appdata_roaming().map(|p| p.join("Claude").join("Claude Extensions"))
}

fn extensions_settings_dir() -> Option<PathBuf> {
    appdata_roaming().map(|p| p.join("Claude").join("Claude Extensions Settings"))
}

/// Lê o `isEnabled` que o Claude Desktop guarda para a extensão.
fn desktop_enabled(id: &str) -> bool {
    let Some(dir) = extensions_settings_dir() else {
        return false;
    };
    let path = dir.join(format!("{id}.json"));
    let Ok(text) = std::fs::read_to_string(path) else {
        return false;
    };
    serde_json::from_str::<serde_json::Value>(&text)
        .ok()
        .and_then(|v| v.get("isEnabled").and_then(|x| x.as_bool()))
        .unwrap_or(false)
}

// --- Estado do Mega Brain (na tabela settings) ---

fn mega_enabled_ids(conn: &Connection) -> Vec<String> {
    store::get_setting(conn, "mcpext_enabled")
        .ok()
        .flatten()
        .and_then(|s| serde_json::from_str::<Vec<String>>(&s).ok())
        .unwrap_or_default()
}

fn ext_config(conn: &Connection, id: &str) -> BTreeMap<String, String> {
    store::get_setting(conn, &format!("mcpext_cfg_{id}"))
        .ok()
        .flatten()
        .and_then(|s| serde_json::from_str::<BTreeMap<String, String>>(&s).ok())
        .unwrap_or_default()
}

/// Substitui os placeholders do manifesto DXT numa string simples.
fn resolve(s: &str, dirname: &str, cfg: &BTreeMap<String, String>) -> String {
    let mut out = s.replace("${__dirname}", dirname);
    out = out.replace("${HOME}", &home_dir());
    // ${user_config.KEY} — com teto de iterações: um valor de config que
    // contenha o próprio placeholder travaria o loop (e o app) para sempre.
    let mut guard = 0;
    while let Some(start) = out.find("${user_config.") {
        guard += 1;
        if guard > 32 {
            break;
        }
        let Some(end) = out[start..].find('}') else { break };
        let end = start + end;
        let key = &out[start + "${user_config.".len()..end];
        let val = cfg.get(key).cloned().unwrap_or_default();
        out.replace_range(start..=end, &val);
    }
    out
}

/// Lê o `user_config` do manifesto e cruza com os valores salvos no Mega Brain.
fn parse_config_fields(
    manifest: &serde_json::Value,
    cfg: &BTreeMap<String, String>,
) -> Vec<UserConfigField> {
    let mut fields = vec![];
    if let Some(uc) = manifest.get("user_config").and_then(|v| v.as_object()) {
        for (key, spec) in uc {
            fields.push(UserConfigField {
                key: key.clone(),
                title: spec
                    .get("title")
                    .and_then(|x| x.as_str())
                    .unwrap_or(key)
                    .to_string(),
                description: spec
                    .get("description")
                    .and_then(|x| x.as_str())
                    .unwrap_or("")
                    .to_string(),
                field_type: spec
                    .get("type")
                    .and_then(|x| x.as_str())
                    .unwrap_or("string")
                    .to_string(),
                required: spec
                    .get("required")
                    .and_then(|x| x.as_bool())
                    .unwrap_or(false),
                multiple: spec
                    .get("multiple")
                    .and_then(|x| x.as_bool())
                    .unwrap_or(false),
                value: cfg.get(key).cloned().unwrap_or_default(),
            });
        }
    }
    fields
}

struct ParsedManifest {
    name: String,
    display_name: String,
    version: String,
    description: String,
    command: String,
    args: Vec<serde_json::Value>,
    env: serde_json::Map<String, serde_json::Value>,
    raw: serde_json::Value,
}

fn read_manifest(ext_dir: &Path) -> Option<ParsedManifest> {
    let text = std::fs::read_to_string(ext_dir.join("manifest.json")).ok()?;
    let m: serde_json::Value = serde_json::from_str(&text).ok()?;
    let server = m.get("server").cloned().unwrap_or(serde_json::Value::Null);
    let mcp = server.get("mcp_config").cloned().unwrap_or(serde_json::Value::Null);
    let name = m
        .get("name")
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string();
    Some(ParsedManifest {
        display_name: m
            .get("display_name")
            .and_then(|x| x.as_str())
            .unwrap_or(&name)
            .to_string(),
        version: m
            .get("version")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string(),
        description: m
            .get("description")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string(),
        command: mcp
            .get("command")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string(),
        args: mcp
            .get("args")
            .and_then(|x| x.as_array())
            .cloned()
            .unwrap_or_default(),
        env: mcp
            .get("env")
            .and_then(|x| x.as_object())
            .cloned()
            .unwrap_or_default(),
        name,
        raw: m,
    })
}

/// Lista as extensões do Claude Desktop com o estado no Mega Brain.
pub fn list_desktop_extensions(conn: &Connection) -> Vec<DesktopExtension> {
    let Some(dir) = extensions_dir() else {
        return vec![];
    };
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return vec![];
    };
    let enabled = mega_enabled_ids(conn);
    let mut out = vec![];
    for entry in entries.flatten() {
        if !entry.path().is_dir() {
            continue;
        }
        let id = entry.file_name().to_string_lossy().into_owned();
        let Some(mf) = read_manifest(&entry.path()) else {
            continue;
        };
        let cfg = ext_config(conn, &id);
        let dirname = entry.path().to_string_lossy().into_owned();
        let preview_args: Vec<String> = mf
            .args
            .iter()
            .map(|a| resolve(a.as_str().unwrap_or(""), &dirname, &cfg))
            .collect();
        out.push(DesktopExtension {
            id: id.clone(),
            name: mf.name.clone(),
            display_name: mf.display_name.clone(),
            version: mf.version.clone(),
            description: mf.description.clone(),
            desktop_enabled: desktop_enabled(&id),
            mega_enabled: enabled.contains(&id),
            command_preview: format!("{} {}", mf.command, preview_args.join(" ")),
            config_fields: parse_config_fields(&mf.raw, &cfg),
        });
    }
    out.sort_by_key(|e| e.display_name.to_lowercase());
    out
}

/// Habilita/desabilita uma extensão dentro do Mega Brain.
pub fn set_enabled(conn: &Connection, id: &str, enabled: bool) -> Result<()> {
    let mut ids = mega_enabled_ids(conn);
    ids.retain(|x| x != id);
    if enabled {
        ids.push(id.to_string());
    }
    store::set_setting(conn, "mcpext_enabled", &serde_json::to_string(&ids)?)?;
    Ok(())
}

/// Salva os valores de configuração (user_config) de uma extensão.
pub fn set_config(conn: &Connection, id: &str, values: BTreeMap<String, String>) -> Result<()> {
    store::set_setting(
        conn,
        &format!("mcpext_cfg_{id}"),
        &serde_json::to_string(&values)?,
    )?;
    Ok(())
}

/// Monta a entrada `mcpServers` resolvida para uma extensão.
fn build_server_entry(ext_dir: &Path, cfg: &BTreeMap<String, String>) -> Option<serde_json::Value> {
    let mf = read_manifest(ext_dir)?;
    if mf.command.is_empty() {
        return None;
    }
    let dirname = ext_dir.to_string_lossy().into_owned();

    // Args: se um arg for exatamente ${user_config.KEY} e o valor tiver várias
    // entradas (uma por linha), expande em vários args.
    let mut args: Vec<String> = vec![];
    for a in &mf.args {
        let s = a.as_str().unwrap_or("");
        if let Some(key) = s
            .strip_prefix("${user_config.")
            .and_then(|r| r.strip_suffix("}"))
        {
            let val = cfg.get(key).cloned().unwrap_or_default();
            for part in val.split(['\n', '\r']).map(|p| p.trim()).filter(|p| !p.is_empty()) {
                args.push(part.to_string());
            }
        } else {
            args.push(resolve(s, &dirname, cfg));
        }
    }

    let mut env = serde_json::Map::new();
    for (k, v) in &mf.env {
        env.insert(
            k.clone(),
            serde_json::Value::String(resolve(v.as_str().unwrap_or(""), &dirname, cfg)),
        );
    }

    Some(serde_json::json!({
        "command": mf.command,
        "args": args,
        "env": env,
    }))
}

/// Regenera o arquivo `--mcp-config` a partir das extensões do Desktop E das
/// capacidades nativas habilitadas, e retorna o caminho. `None` se nenhuma.
pub fn active_config_path(conn: &Connection, data_dir: &Path, cwd: Option<&str>) -> Option<String> {
    let mut servers = serde_json::Map::new();

    // 1) Extensões do Claude Desktop habilitadas.
    if let Some(dir) = extensions_dir() {
        for id in &mega_enabled_ids(conn) {
            let ext_dir = dir.join(id);
            if !ext_dir.is_dir() {
                continue;
            }
            let cfg = ext_config(conn, id);
            if let Some(entry) = build_server_entry(&ext_dir, &cfg) {
                let key = read_manifest(&ext_dir)
                    .map(|m| m.name)
                    .filter(|n| !n.is_empty())
                    .unwrap_or_else(|| id.clone());
                servers.insert(key, entry);
            }
        }
    }

    // 2) Capacidades nativas habilitadas (catálogo curado via npx).
    let native_on = native_enabled_ids(conn);
    for spec in NATIVE_CATALOG {
        if native_on.contains(&spec.id.to_string()) {
            if let Some(entry) = build_native_entry(spec, conn, cwd) {
                servers.insert(format!("megabrain-{}", spec.id), entry);
            }
        }
    }

    if servers.is_empty() {
        return None;
    }
    let mcp_dir = data_dir.join("mcp");
    std::fs::create_dir_all(&mcp_dir).ok()?;
    let path = mcp_dir.join("megabrain-mcp.json");
    let body = serde_json::json!({ "mcpServers": servers });
    std::fs::write(&path, serde_json::to_string_pretty(&body).ok()?).ok()?;
    Some(path.to_string_lossy().into_owned())
}

/// Lista os conectores MCP que o CLI `claude` já conhece, via `claude mcp list`.
pub fn list_connectors(executable: &str) -> Vec<Connector> {
    let mut cmd = StdCommand::new(executable);
    cmd.arg("mcp").arg("list");
    // Evita o flash de janela de console no Windows (e a latência associada).
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let output = cmd.output();
    let Ok(out) = output else {
        return vec![];
    };
    let text = String::from_utf8_lossy(&out.stdout);
    let mut connectors = vec![];
    for line in text.lines() {
        let line = line.trim();
        // Formato: "Nome: detalhe - <status>"
        let Some((name, rest)) = line.split_once(": ") else {
            continue;
        };
        if name.is_empty() {
            continue;
        }
        let (detail, status_raw) = match rest.rsplit_once(" - ") {
            Some((d, s)) => (d.trim().to_string(), s.trim()),
            None => (rest.trim().to_string(), ""),
        };
        let status = if status_raw.contains("Connected") || status_raw.contains('✔') {
            "connected"
        } else if status_raw.contains("authentication") || status_raw.contains('!') {
            "needs_auth"
        } else if status_raw.contains("Failed") || status_raw.contains('✗') {
            "failed"
        } else {
            "unknown"
        };
        connectors.push(Connector {
            name: name.to_string(),
            detail,
            status: status.to_string(),
        });
    }
    connectors
}
