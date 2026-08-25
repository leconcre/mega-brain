//! Grafo do vault para a **Esfera de memória 3D**.
//!
//! Varre o vault Obsidian, parseia cada nota (.md) e monta um grafo:
//!   * nós   = notas (com título, pasta/cluster, tags, tamanho),
//!   * arestas = `[[wikilinks]]`/backlinks + similaridade por tags compartilhadas.
//!
//! O cluster (pasta de topo, ou 1ª tag) define a cor neon do nó na UI. Para
//! vaults grandes, limitamos os nós aos mais recentes (a UI avisa quando trunca).

use anyhow::Result;
use serde::Serialize;
use std::cmp::Reverse;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

#[derive(Serialize)]
pub struct GraphNode {
    pub id: String,
    pub label: String,
    pub path: String,
    pub cluster: String,
    pub tags: Vec<String>,
    pub size: u32,
    pub is_conversation: bool,
}

#[derive(Serialize)]
pub struct GraphLink {
    pub source: String,
    pub target: String,
    pub kind: String, // "link" | "similar"
}

#[derive(Serialize)]
pub struct ClusterInfo {
    pub key: String,
    pub count: usize,
}

#[derive(Serialize)]
pub struct VaultGraph {
    pub nodes: Vec<GraphNode>,
    pub links: Vec<GraphLink>,
    pub clusters: Vec<ClusterInfo>,
    pub total_notes: usize,
    pub truncated: bool,
}

/// Tags genéricas demais para gerar arestas de similaridade úteis.
const GENERIC_TAGS: &[&str] = &["mega-brain", "conversa", "nota", "notes"];

struct Parsed {
    id: String,
    label: String,
    path: String,
    cluster: String,
    tags: Vec<String>,
    links: Vec<String>, // alvos de wikilink (basename normalizado)
    size: u32,
    is_conversation: bool,
}

/// Coleta recursivamente os arquivos .md do vault (ignora pastas ocultas e lixo).
fn collect_md(dir: &Path, out: &mut Vec<PathBuf>, depth: usize) {
    if depth > 10 || out.len() > 20_000 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || name == "node_modules" {
            continue;
        }
        if path.is_dir() {
            collect_md(&path, out, depth + 1);
        } else if path.extension().and_then(|e| e.to_str()) == Some("md") {
            out.push(path);
        }
    }
}

/// Normaliza um alvo de link/título para casar wikilinks (basename, minúsculo).
fn norm_key(s: &str) -> String {
    s.trim().to_lowercase()
}

fn cluster_of(root: &Path, path: &Path, tags: &[String]) -> String {
    // Pasta de topo relativa ao vault.
    if let Ok(rel) = path.strip_prefix(root) {
        let mut comps = rel.components();
        if let Some(first) = comps.next() {
            // Só conta como cluster de pasta se houver pelo menos mais um nível
            // (ou seja, o arquivo está dentro de uma pasta).
            if comps.next().is_some() {
                return first.as_os_str().to_string_lossy().into_owned();
            }
        }
    }
    // Sem subpasta: usa a 1ª tag não-genérica, senão "Raiz".
    tags.iter()
        .find(|t| !GENERIC_TAGS.contains(&t.as_str()))
        .cloned()
        .unwrap_or_else(|| "Raiz".to_string())
}

/// Extrai tags do frontmatter (`tags: [a, b]` ou lista YAML) e tags inline `#tag`.
fn parse_tags(content: &str) -> Vec<String> {
    let mut tags: Vec<String> = Vec::new();
    let mut in_fm = false;
    let mut fm_list_key = false;
    for (i, line) in content.lines().enumerate() {
        let trimmed = line.trim();
        if i == 0 && trimmed == "---" {
            in_fm = true;
            continue;
        }
        if in_fm {
            if trimmed == "---" {
                in_fm = false;
                continue;
            }
            if let Some(rest) = trimmed.strip_prefix("tags:") {
                let rest = rest.trim();
                if rest.starts_with('[') {
                    for t in rest.trim_matches(|c| c == '[' || c == ']').split(',') {
                        push_tag(&mut tags, t);
                    }
                } else if rest.is_empty() {
                    fm_list_key = true; // lista YAML nas próximas linhas
                } else {
                    push_tag(&mut tags, rest);
                }
                continue;
            }
            if fm_list_key {
                if let Some(item) = trimmed.strip_prefix('-') {
                    push_tag(&mut tags, item);
                    continue;
                } else if !trimmed.is_empty() {
                    fm_list_key = false;
                }
            }
        }
    }
    // Tags inline #tag no corpo (exclui cabeçalhos "# " que têm espaço após #).
    let bytes = content.as_bytes();
    let mut idx = 0;
    while idx < bytes.len() {
        if bytes[idx] == b'#' {
            let prev_ok = idx == 0 || {
                let p = bytes[idx - 1];
                p == b' ' || p == b'\n' || p == b'\t' || p == b'('
            };
            let next = bytes.get(idx + 1).copied().unwrap_or(b' ');
            if prev_ok && (next.is_ascii_alphabetic() || next == b'_') {
                let start = idx + 1;
                let mut end = start;
                while end < bytes.len() {
                    let c = bytes[end];
                    if c.is_ascii_alphanumeric() || c == b'-' || c == b'_' || c == b'/' {
                        end += 1;
                    } else {
                        break;
                    }
                }
                if end > start {
                    if let Ok(tag) = std::str::from_utf8(&bytes[start..end]) {
                        push_tag(&mut tags, tag);
                    }
                }
                idx = end;
                continue;
            }
        }
        idx += 1;
    }
    tags.truncate(12);
    tags
}

fn push_tag(tags: &mut Vec<String>, raw: &str) {
    let t = raw.trim().trim_start_matches('#').trim().to_lowercase();
    if !t.is_empty() && t.len() <= 40 && !tags.contains(&t) {
        tags.push(t);
    }
}

/// Extrai os alvos de `[[wikilink]]` (parte antes de `#`/`|`), normalizados.
fn parse_links(content: &str) -> Vec<String> {
    let mut links = Vec::new();
    let mut rest = content;
    while let Some(start) = rest.find("[[") {
        rest = &rest[start + 2..];
        if let Some(end) = rest.find("]]") {
            let inner = &rest[..end];
            let target = inner
                .split(['#', '|'])
                .next()
                .unwrap_or(inner)
                .trim();
            // Usa só o basename (Obsidian linka por nome).
            let base = target.rsplit(['/', '\\']).next().unwrap_or(target);
            if !base.is_empty() {
                links.push(norm_key(base));
            }
            rest = &rest[end + 2..];
        } else {
            break;
        }
    }
    links.truncate(40);
    links
}

fn title_of(path: &Path, content: &str) -> String {
    // Preferência: frontmatter title -> 1º heading "# " -> nome do arquivo.
    if content.starts_with("---") {
        for line in content.lines().take(20) {
            if let Some(rest) = line.trim().strip_prefix("title:") {
                let t = rest.trim().trim_matches('"').trim();
                if !t.is_empty() {
                    return t.to_string();
                }
            }
        }
    }
    for line in content.lines().take(40) {
        if let Some(rest) = line.strip_prefix("# ") {
            let t = rest.trim();
            if !t.is_empty() {
                return t.to_string();
            }
        }
    }
    path.file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "nota".to_string())
}

/// Monta o grafo do vault. `max_nodes` limita os nós (mais recentes primeiro).
pub fn build_graph(vault: &Path, max_nodes: usize) -> Result<VaultGraph> {
    let mut files = Vec::new();
    collect_md(vault, &mut files, 0);
    let total_notes = files.len();

    // Ordena por modificação (mais recentes primeiro) e trunca.
    files.sort_by_key(|p| {
        Reverse(
            fs::metadata(p)
                .and_then(|m| m.modified())
                .unwrap_or(SystemTime::UNIX_EPOCH),
        )
    });
    let truncated = files.len() > max_nodes;
    files.truncate(max_nodes);

    let mut parsed: Vec<Parsed> = Vec::new();
    let mut by_key: HashMap<String, usize> = HashMap::new(); // basename norm -> índice

    for path in &files {
        let content = read_capped(path, 256 * 1024);
        let stem = path
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default();
        let id = path
            .strip_prefix(vault)
            .unwrap_or(path)
            .to_string_lossy()
            .replace('\\', "/");
        let tags = parse_tags(&content);
        let links = parse_links(&content);
        let cluster = cluster_of(vault, path, &tags);
        let is_conversation = id.starts_with("Mega Brain/");
        let size = (content.len() / 200).clamp(1, 40) as u32;

        let key = norm_key(&stem);
        by_key.entry(key).or_insert(parsed.len());
        parsed.push(Parsed {
            id,
            label: title_of(path, &content),
            path: path.to_string_lossy().into_owned(),
            cluster,
            tags,
            links,
            size,
            is_conversation,
        });
    }

    // Arestas de wikilink.
    let mut links_out: Vec<GraphLink> = Vec::new();
    let mut seen_pairs: std::collections::HashSet<(usize, usize)> = std::collections::HashSet::new();
    for (i, p) in parsed.iter().enumerate() {
        for target in &p.links {
            if let Some(&j) = by_key.get(target) {
                if i != j {
                    let pair = if i < j { (i, j) } else { (j, i) };
                    if seen_pairs.insert(pair) {
                        links_out.push(GraphLink {
                            source: parsed[i].id.clone(),
                            target: parsed[j].id.clone(),
                            kind: "link".to_string(),
                        });
                    }
                }
            }
        }
    }

    // Arestas de similaridade por tag (anel por tag, grau limitado), exceto genéricas.
    let mut tag_map: HashMap<&str, Vec<usize>> = HashMap::new();
    for (i, p) in parsed.iter().enumerate() {
        for t in &p.tags {
            if !GENERIC_TAGS.contains(&t.as_str()) {
                tag_map.entry(t.as_str()).or_default().push(i);
            }
        }
    }
    let mut sim_count = 0usize;
    for indices in tag_map.values() {
        if indices.len() < 2 {
            continue;
        }
        // Conecta em anel: cada nota a no máx. 2 vizinhas que compartilham a tag.
        for w in 0..indices.len() {
            if sim_count >= 4000 {
                break;
            }
            let i = indices[w];
            let j = indices[(w + 1) % indices.len()];
            if i == j {
                continue;
            }
            let pair = if i < j { (i, j) } else { (j, i) };
            if seen_pairs.insert(pair) {
                links_out.push(GraphLink {
                    source: parsed[i].id.clone(),
                    target: parsed[j].id.clone(),
                    kind: "similar".to_string(),
                });
                sim_count += 1;
            }
        }
    }

    // Arestas de cluster (anel por grupo): garante que notas do mesmo grupo
    // fiquem conectadas mesmo sem wikilinks nem tags compartilhadas — é o caso
    // comum de um vault só com conversas exportadas. Sem isto, a esfera vira
    // uma nuvem de pontos soltos.
    let mut cluster_groups: HashMap<&str, Vec<usize>> = HashMap::new();
    for (i, p) in parsed.iter().enumerate() {
        cluster_groups.entry(p.cluster.as_str()).or_default().push(i);
    }
    for indices in cluster_groups.values() {
        if indices.len() < 2 {
            continue;
        }
        for w in 0..indices.len() {
            let i = indices[w];
            let j = indices[(w + 1) % indices.len()];
            if i == j {
                continue;
            }
            let pair = if i < j { (i, j) } else { (j, i) };
            if seen_pairs.insert(pair) {
                links_out.push(GraphLink {
                    source: parsed[i].id.clone(),
                    target: parsed[j].id.clone(),
                    kind: "cluster".to_string(),
                });
            }
        }
    }

    // Contagem por cluster.
    let mut cluster_counts: HashMap<String, usize> = HashMap::new();
    for p in &parsed {
        *cluster_counts.entry(p.cluster.clone()).or_default() += 1;
    }
    let mut clusters: Vec<ClusterInfo> = cluster_counts
        .into_iter()
        .map(|(key, count)| ClusterInfo { key, count })
        .collect();
    clusters.sort_by(|a, b| b.count.cmp(&a.count).then(a.key.cmp(&b.key)));

    let nodes = parsed
        .into_iter()
        .map(|p| GraphNode {
            id: p.id,
            label: p.label,
            path: p.path,
            cluster: p.cluster,
            tags: p.tags,
            size: p.size,
            is_conversation: p.is_conversation,
        })
        .collect();

    Ok(VaultGraph {
        nodes,
        links: links_out,
        clusters,
        total_notes,
        truncated,
    })
}

fn read_capped(path: &Path, cap: usize) -> String {
    match fs::read(path) {
        Ok(bytes) => {
            let slice = if bytes.len() > cap { &bytes[..cap] } else { &bytes };
            String::from_utf8_lossy(slice).into_owned()
        }
        Err(_) => String::new(),
    }
}
