//! Gestão de **subagentes** (especialistas) e **skills** do Claude Code.
//!
//! Não reinventamos framework de agentes: usamos os primitivos nativos.
//! - Subagentes vivem em `~/.claude/agents/<nome>.md` (frontmatter + system prompt).
//! - Skills vivem em `~/.claude/skills/<nome>/SKILL.md` (frontmatter + corpo).
//!
//! Por serem globais, ficam disponíveis em qualquer diretório de trabalho. O
//! orquestrador do Claude delega aos subagentes conforme a `description`, e
//! dispara skills automaticamente quando a `description` casa com a tarefa.

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

fn claude_home() -> PathBuf {
    let base = std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .unwrap_or_default();
    PathBuf::from(base).join(".claude")
}

fn agents_dir() -> PathBuf {
    claude_home().join("agents")
}

fn skills_dir() -> PathBuf {
    claude_home().join("skills")
}

/// Slug seguro para nome de arquivo/pasta.
fn slugify(s: &str) -> String {
    let mut out = String::new();
    for ch in s.chars() {
        if ch.is_alphanumeric() {
            out.extend(ch.to_lowercase());
        } else if (ch == ' ' || ch == '-' || ch == '_') && !out.ends_with('-') {
            out.push('-');
        }
    }
    let slug = out.trim_matches('-').to_string();
    if slug.is_empty() {
        "item".to_string()
    } else {
        slug
    }
}

/// Separa o frontmatter YAML simples do corpo. Retorna (pares, corpo).
fn split_frontmatter(content: &str) -> (Vec<(String, String)>, String) {
    let trimmed = content.trim_start_matches('\u{feff}');
    if let Some(rest) = trimmed.strip_prefix("---") {
        // Procura o fechamento "---" em uma linha.
        if let Some(end) = rest.find("\n---") {
            let fm = &rest[..end];
            let body_start = end + "\n---".len();
            let body = rest[body_start..]
                .trim_start_matches('\n')
                .trim_start_matches('\r')
                .to_string();
            let mut pairs = Vec::new();
            for line in fm.lines() {
                let line = line.trim();
                if line.is_empty() {
                    continue;
                }
                if let Some((k, v)) = line.split_once(':') {
                    pairs.push((k.trim().to_string(), v.trim().trim_matches('"').to_string()));
                }
            }
            return (pairs, body.trim().to_string());
        }
    }
    (Vec::new(), content.trim().to_string())
}

fn get_field<'a>(pairs: &'a [(String, String)], key: &str) -> Option<&'a str> {
    pairs
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(key))
        .map(|(_, v)| v.as_str())
}

// ---------------------------------------------------------------------------
// Subagentes (especialistas)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Agent {
    pub name: String,
    pub description: String,
    #[serde(default)]
    pub tools: String,
    #[serde(default)]
    pub model: String,
    pub prompt: String,
    #[serde(default)]
    pub path: String,
    /// true se é um dos especialistas padrão semeados pelo app.
    #[serde(default)]
    pub builtin: bool,
}

pub fn list_agents() -> Result<Vec<Agent>> {
    let dir = agents_dir();
    let mut agents = Vec::new();
    if !dir.exists() {
        return Ok(agents);
    }
    for entry in fs::read_dir(&dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("md") {
            continue;
        }
        let content = fs::read_to_string(&path).unwrap_or_default();
        let (pairs, body) = split_frontmatter(&content);
        let name = get_field(&pairs, "name")
            .map(|s| s.to_string())
            .unwrap_or_else(|| {
                path.file_stem().unwrap_or_default().to_string_lossy().into_owned()
            });
        agents.push(Agent {
            name,
            description: get_field(&pairs, "description").unwrap_or("").to_string(),
            tools: get_field(&pairs, "tools").unwrap_or("").to_string(),
            model: get_field(&pairs, "model").unwrap_or("").to_string(),
            prompt: body,
            path: path.to_string_lossy().into_owned(),
            builtin: DEFAULT_AGENTS.iter().any(|d| d.0 == get_field(&pairs, "name").unwrap_or("")),
        });
    }
    agents.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(agents)
}

pub fn save_agent(agent: &Agent) -> Result<String> {
    let dir = agents_dir();
    fs::create_dir_all(&dir).context("não consegui criar ~/.claude/agents")?;
    let file = dir.join(format!("{}.md", slugify(&agent.name)));

    let mut md = String::from("---\n");
    md.push_str(&format!("name: {}\n", slugify(&agent.name)));
    md.push_str(&format!("description: {}\n", agent.description.replace('\n', " ")));
    if !agent.tools.trim().is_empty() {
        md.push_str(&format!("tools: {}\n", agent.tools.trim()));
    }
    if !agent.model.trim().is_empty() {
        md.push_str(&format!("model: {}\n", agent.model.trim()));
    }
    md.push_str("---\n\n");
    md.push_str(agent.prompt.trim());
    md.push('\n');

    fs::write(&file, md).context("não consegui gravar o subagente")?;
    Ok(file.to_string_lossy().into_owned())
}

pub fn delete_agent(name: &str) -> Result<()> {
    let file = agents_dir().join(format!("{}.md", slugify(name)));
    if file.exists() {
        fs::remove_file(file)?;
    }
    Ok(())
}

/// Cria os especialistas padrão que ainda não existem. Retorna quantos criou.
pub fn seed_default_agents() -> Result<usize> {
    let dir = agents_dir();
    fs::create_dir_all(&dir).context("não consegui criar ~/.claude/agents")?;
    let mut created = 0;
    for (name, desc, tools, prompt) in DEFAULT_AGENTS {
        let file = dir.join(format!("{}.md", name));
        if file.exists() {
            continue;
        }
        let agent = Agent {
            name: name.to_string(),
            description: desc.to_string(),
            tools: tools.to_string(),
            model: String::new(),
            prompt: prompt.to_string(),
            path: String::new(),
            builtin: true,
        };
        save_agent(&agent)?;
        created += 1;
    }
    Ok(created)
}

// ---------------------------------------------------------------------------
// Skills
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Skill {
    pub name: String,
    pub description: String,
    pub body: String,
    #[serde(default)]
    pub path: String,
    #[serde(default)]
    pub builtin: bool,
}

pub fn list_skills() -> Result<Vec<Skill>> {
    let dir = skills_dir();
    let mut skills = Vec::new();
    if !dir.exists() {
        return Ok(skills);
    }
    for entry in fs::read_dir(&dir)? {
        let entry = entry?;
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let skill_file = path.join("SKILL.md");
        if !skill_file.exists() {
            continue;
        }
        let content = fs::read_to_string(&skill_file).unwrap_or_default();
        let (pairs, body) = split_frontmatter(&content);
        let folder = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
        let name = get_field(&pairs, "name").map(|s| s.to_string()).unwrap_or(folder);
        skills.push(Skill {
            name: name.clone(),
            description: get_field(&pairs, "description").unwrap_or("").to_string(),
            body,
            path: skill_file.to_string_lossy().into_owned(),
            builtin: DEFAULT_SKILLS.iter().any(|d| d.0 == name),
        });
    }
    skills.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(skills)
}

pub fn save_skill(skill: &Skill) -> Result<String> {
    let slug = slugify(&skill.name);
    let dir = skills_dir().join(&slug);
    fs::create_dir_all(&dir).context("não consegui criar a pasta da skill")?;
    let file = dir.join("SKILL.md");

    let mut md = String::from("---\n");
    md.push_str(&format!("name: {}\n", slug));
    md.push_str(&format!("description: {}\n", skill.description.replace('\n', " ")));
    md.push_str("---\n\n");
    md.push_str(skill.body.trim());
    md.push('\n');

    fs::write(&file, md).context("não consegui gravar a skill")?;
    Ok(file.to_string_lossy().into_owned())
}

pub fn delete_skill(name: &str) -> Result<()> {
    let dir = skills_dir().join(slugify(name));
    if dir.exists() {
        fs::remove_dir_all(dir)?;
    }
    Ok(())
}

pub fn seed_default_skills() -> Result<usize> {
    let mut created = 0;
    for (name, desc, body) in DEFAULT_SKILLS {
        let dir = skills_dir().join(name);
        let file = dir.join("SKILL.md");
        if file.exists() {
            continue;
        }
        let skill = Skill {
            name: name.to_string(),
            description: desc.to_string(),
            body: body.to_string(),
            path: String::new(),
            builtin: true,
        };
        save_skill(&skill)?;
        created += 1;
    }
    Ok(created)
}

include!("agents_seed.rs");
