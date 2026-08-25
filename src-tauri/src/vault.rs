//! Memória Obsidian (Fase 2) — salvamento das conversas como notas Markdown.
//!
//! Cada conversa vira UMA nota (atualizada a cada turno) dentro de uma subpasta
//! `Mega Brain/` do vault. A nota tem frontmatter (data, modelo, tags, resumo) e
//! o corpo com a conversa. O nome do arquivo é determinístico (derivado do id da
//! conversa), então re-exportar apenas atualiza a mesma nota.

use crate::store::{self, Conversation, Message};
use anyhow::{Context, Result};
use rusqlite::Connection;
use std::fs;
use std::path::{Path, PathBuf};

/// Subpasta dentro do vault onde as notas do app ficam.
const SUBFOLDER: &str = "Mega Brain";

/// Transforma um título em um slug seguro para nome de arquivo.
fn slugify(s: &str) -> String {
    let mut out = String::new();
    for ch in s.chars() {
        if ch.is_alphanumeric() {
            out.extend(ch.to_lowercase());
        } else if (ch == ' ' || ch == '-' || ch == '_') && !out.ends_with('-') {
            out.push('-');
        }
    }
    let trimmed = out.trim_matches('-');
    let slug: String = trimmed.chars().take(48).collect();
    if slug.is_empty() {
        "conversa".to_string()
    } else {
        slug.trim_matches('-').to_string()
    }
}

/// Caminho determinístico da nota de uma conversa.
fn note_path(vault: &Path, conv: &Conversation) -> PathBuf {
    let date = conv.created_at.chars().take(10).collect::<String>();
    let short = conv.id.chars().take(8).collect::<String>();
    let file = format!("{}-{}-{}.md", date, slugify(&conv.title), short);
    vault.join(SUBFOLDER).join(file)
}

fn escape_yaml(s: &str) -> String {
    // Quebras de linha dentro de um valor com aspas invalidariam o frontmatter
    // inteiro no Obsidian — viram espaço.
    s.replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace(['\r', '\n'], " ")
}

/// Monta o conteúdo Markdown da nota.
fn render_note(conv: &Conversation, messages: &[Message]) -> String {
    let mut md = String::new();
    md.push_str("---\n");
    md.push_str(&format!("title: \"{}\"\n", escape_yaml(&conv.title)));
    md.push_str(&format!("created: {}\n", conv.created_at));
    md.push_str(&format!("updated: {}\n", conv.updated_at));
    md.push_str(&format!(
        "model: {}\n",
        if conv.model.is_empty() { "padrão" } else { &conv.model }
    ));
    if let Some(sid) = &conv.session_id {
        md.push_str(&format!("session_id: {}\n", sid));
    }
    md.push_str("tags: [mega-brain, conversa]\n");
    md.push_str(&format!("summary: \"{}\"\n", escape_yaml(&conv.title)));
    md.push_str("---\n\n");
    md.push_str(&format!("# {}\n\n", conv.title));

    for m in messages {
        match m.role.as_str() {
            "user" => {
                md.push_str("## 🧑 Você\n\n");
                md.push_str(m.content.trim());
                md.push_str("\n\n");
            }
            "assistant" => {
                md.push_str("## 🤖 Claude\n\n");
                md.push_str(m.content.trim());
                md.push_str("\n\n");
            }
            "tool_use" => {
                // Resumo enxuto da ferramenta usada.
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(&m.content) {
                    let name = v.get("name").and_then(|x| x.as_str()).unwrap_or("ferramenta");
                    let input = v.get("input");
                    let detail = input
                        .and_then(|i| {
                            i.get("file_path")
                                .or_else(|| i.get("path"))
                                .or_else(|| i.get("command"))
                                .or_else(|| i.get("pattern"))
                                .or_else(|| i.get("query"))
                        })
                        .and_then(|x| x.as_str())
                        .unwrap_or("");
                    md.push_str(&format!("> 🔧 `{}` {}\n\n", name, detail));
                }
            }
            _ => {}
        }
    }

    md.push_str("\n---\n*Nota gerada automaticamente pelo Mega Brain.*\n");
    md
}

/// Lê do banco tudo que a nota precisa (conversa + mensagens). Separado da
/// escrita para o chamador poder soltar o lock do SQLite antes do IO de disco.
pub fn snapshot(conn: &Connection, conversation_id: &str) -> Result<(Conversation, Vec<Message>)> {
    let conv = store::get_conversation(conn, conversation_id)?
        .context("conversa não encontrada para exportar")?;
    let messages = store::get_messages(conn, conversation_id)?;
    Ok((conv, messages))
}

/// Escreve (cria/atualiza) a nota no vault a partir de um snapshot já lido.
pub fn write_note(conv: &Conversation, messages: &[Message], vault: &Path) -> Result<PathBuf> {
    let path = note_path(vault, conv);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).context("não consegui criar a pasta no vault")?;
    }
    let content = render_note(conv, messages);
    fs::write(&path, content).context("não consegui gravar a nota no vault")?;
    Ok(path)
}

/// Exporta (cria/atualiza) a nota de uma conversa no vault. Retorna o caminho.
pub fn export_conversation(conn: &Connection, conversation_id: &str, vault: &Path) -> Result<PathBuf> {
    let (conv, messages) = snapshot(conn, conversation_id)?;
    write_note(&conv, &messages, vault)
}

/// Resumo de uma nota para a UI.
#[derive(serde::Serialize)]
pub struct VaultNote {
    pub file_name: String,
    pub path: String,
    pub size_bytes: u64,
}

/// Lista as notas geradas pelo app no vault.
pub fn list_notes(vault: &Path) -> Result<Vec<VaultNote>> {
    let dir = vault.join(SUBFOLDER);
    let mut notes = Vec::new();
    if !dir.exists() {
        return Ok(notes);
    }
    for entry in fs::read_dir(&dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) == Some("md") {
            let meta = entry.metadata()?;
            notes.push(VaultNote {
                file_name: entry.file_name().to_string_lossy().into_owned(),
                path: path.to_string_lossy().into_owned(),
                size_bytes: meta.len(),
            });
        }
    }
    // Mais recentes primeiro (pelo nome, que começa com a data).
    notes.sort_by(|a, b| b.file_name.cmp(&a.file_name));
    Ok(notes)
}
