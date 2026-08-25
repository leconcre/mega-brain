//! Persistência local em SQLite (em `%APPDATA%/MegaBrain/megabrain.db`).
//!
//! Guarda conversas, mensagens e, principalmente, a telemetria de uso lida do
//! `stream-json` real — fonte do dashboard.

use crate::llm::Usage;
use anyhow::Result;
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Conversation {
    pub id: String,
    pub title: String,
    pub session_id: Option<String>,
    pub cwd: Option<String>,
    pub model: String,
    pub permission_level: String,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub message_count: i64,
    /// Custo total acumulado (US$) da conversa, somado de `usage_events`.
    #[serde(default)]
    pub cost_usd: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Message {
    pub id: String,
    pub conversation_id: String,
    pub role: String,
    pub content: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct DayPoint {
    pub day: String,
    pub input_tokens: i64,
    pub output_tokens: i64,
    /// Cache (criação + leitura) — costuma ser a maior fatia dos tokens.
    pub cache_tokens: i64,
    pub cost_usd: f64,
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct ToolCount {
    pub name: String,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct ModelPoint {
    pub model: String,
    pub input_tokens: i64,
    pub output_tokens: i64,
    pub cost_usd: f64,
}

/// Custo agregado por pasta de trabalho (cwd da conversa).
#[derive(Debug, Clone, Serialize, Default)]
pub struct ProjectPoint {
    pub cwd: String,
    pub input_tokens: i64,
    pub output_tokens: i64,
    pub cost_usd: f64,
    pub conversations: i64,
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct UsageSummary {
    pub total_input_tokens: i64,
    pub total_output_tokens: i64,
    pub total_cache_creation: i64,
    pub total_cache_read: i64,
    pub total_cost_usd: f64,
    pub total_messages: i64,
    pub total_conversations: i64,
    pub by_day: Vec<DayPoint>,
    pub top_tools: Vec<ToolCount>,
    pub by_model: Vec<ModelPoint>,
    pub by_cwd: Vec<ProjectPoint>,
}

/// Uso medido localmente numa janela móvel (estimativa, não o número oficial
/// da Anthropic — o CLI não expõe a porcentagem do limite).
#[derive(Debug, Clone, Serialize, Default)]
pub struct UsageWindow {
    pub tokens: i64,
    pub cost_usd: f64,
    pub messages: i64,
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct UsageWindows {
    pub five_hour: UsageWindow,
    pub seven_day: UsageWindow,
}

fn now() -> String {
    Utc::now().to_rfc3339()
}

/// Cria as tabelas se não existirem.
pub fn init(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        r#"
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;

        CREATE TABLE IF NOT EXISTS conversations (
            id               TEXT PRIMARY KEY,
            title            TEXT NOT NULL,
            session_id       TEXT,
            cwd              TEXT,
            model            TEXT NOT NULL,
            permission_level TEXT NOT NULL,
            created_at       TEXT NOT NULL,
            updated_at       TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS messages (
            id              TEXT PRIMARY KEY,
            conversation_id TEXT NOT NULL,
            role            TEXT NOT NULL,
            content         TEXT NOT NULL,
            created_at      TEXT NOT NULL,
            FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS usage_events (
            id              TEXT PRIMARY KEY,
            conversation_id TEXT NOT NULL,
            turn_id         TEXT NOT NULL,
            model           TEXT NOT NULL,
            input_tokens    INTEGER NOT NULL,
            output_tokens   INTEGER NOT NULL,
            cache_creation  INTEGER NOT NULL,
            cache_read      INTEGER NOT NULL,
            cost_usd        REAL NOT NULL,
            duration_ms     INTEGER NOT NULL,
            created_at      TEXT NOT NULL,
            FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS tool_events (
            id              TEXT PRIMARY KEY,
            conversation_id TEXT NOT NULL,
            turn_id         TEXT NOT NULL,
            tool_name       TEXT NOT NULL,
            created_at      TEXT NOT NULL,
            FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS settings (
            key   TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS audit_events (
            id               TEXT PRIMARY KEY,
            conversation_id  TEXT,
            turn_id          TEXT,
            tool_name        TEXT NOT NULL,
            detail           TEXT NOT NULL,
            permission_level TEXT NOT NULL,
            cwd              TEXT,
            created_at       TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS leads (
            id            TEXT PRIMARY KEY,
            place_id      TEXT NOT NULL UNIQUE,
            name          TEXT NOT NULL,
            category      TEXT,
            address       TEXT,
            phone         TEXT,
            whatsapp      TEXT,
            website       TEXT,
            rating        REAL,
            user_ratings  INTEGER,
            maps_url      TEXT,
            status        TEXT NOT NULL DEFAULT 'novo',
            message       TEXT,
            search_query  TEXT,
            created_at    TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id);
        CREATE INDEX IF NOT EXISTS idx_usage_conv ON usage_events(conversation_id);
        CREATE INDEX IF NOT EXISTS idx_tools_conv ON tool_events(conversation_id);
        CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_events(created_at);
        "#,
    )?;
    // Migração: marca quando pedi a mensagem ao Claude para um lead — é o que
    // separa a divisória da prospecção (pendentes vs. já solicitados). Ignora o
    // erro quando a coluna já existe (banco antigo já migrado).
    let _ = conn.execute("ALTER TABLE leads ADD COLUMN requested_at TEXT", []);
    // Migração: link wa.me quando o contato é WhatsApp (celular ou tag do OSM).
    let _ = conn.execute("ALTER TABLE leads ADD COLUMN whatsapp TEXT", []);

    // Busca global: índice FTS5 sobre o conteúdo das mensagens, mantido em dia
    // por triggers. `remove_diacritics 2` faz "prospecção" casar com
    // "prospeccao". Se este SQLite não tiver FTS5, seguimos sem o índice — a
    // busca cai automaticamente para LIKE (ver `search_messages`).
    let fts_ok = conn
        .execute_batch(
            r#"
            CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
                content,
                content='messages',
                content_rowid='rowid',
                tokenize='unicode61 remove_diacritics 2'
            );
            CREATE TRIGGER IF NOT EXISTS messages_fts_ai AFTER INSERT ON messages BEGIN
                INSERT INTO messages_fts(rowid, content) VALUES (new.rowid, new.content);
            END;
            CREATE TRIGGER IF NOT EXISTS messages_fts_ad AFTER DELETE ON messages BEGIN
                INSERT INTO messages_fts(messages_fts, rowid, content)
                VALUES ('delete', old.rowid, old.content);
            END;
            CREATE TRIGGER IF NOT EXISTS messages_fts_au AFTER UPDATE ON messages BEGIN
                INSERT INTO messages_fts(messages_fts, rowid, content)
                VALUES ('delete', old.rowid, old.content);
                INSERT INTO messages_fts(rowid, content) VALUES (new.rowid, new.content);
            END;
            "#,
        )
        .is_ok();
    // Reindexação única para bancos criados antes do índice existir.
    if fts_ok {
        let built = get_setting(conn, "fts_built").ok().flatten().unwrap_or_default();
        if built != "1"
            && conn
                .execute("INSERT INTO messages_fts(messages_fts) VALUES('rebuild')", [])
                .is_ok()
        {
            let _ = set_setting(conn, "fts_built", "1");
        }
    }
    Ok(())
}

pub fn create_conversation(
    conn: &Connection,
    title: &str,
    cwd: Option<&str>,
    model: &str,
    permission_level: &str,
) -> Result<Conversation> {
    let id = Uuid::new_v4().to_string();
    let ts = now();
    conn.execute(
        "INSERT INTO conversations (id, title, session_id, cwd, model, permission_level, created_at, updated_at)
         VALUES (?1, ?2, NULL, ?3, ?4, ?5, ?6, ?6)",
        params![id, title, cwd, model, permission_level, ts],
    )?;
    Ok(Conversation {
        id,
        title: title.to_string(),
        session_id: None,
        cwd: cwd.map(|s| s.to_string()),
        model: model.to_string(),
        permission_level: permission_level.to_string(),
        created_at: ts.clone(),
        updated_at: ts,
        message_count: 0,
        cost_usd: 0.0,
    })
}

pub fn list_conversations(conn: &Connection) -> Result<Vec<Conversation>> {
    let mut stmt = conn.prepare(
        "SELECT c.id, c.title, c.session_id, c.cwd, c.model, c.permission_level, c.created_at, c.updated_at,
                (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count,
                (SELECT COALESCE(SUM(u.cost_usd), 0) FROM usage_events u WHERE u.conversation_id = c.id) AS cost_usd
         FROM conversations c
         ORDER BY c.updated_at DESC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(Conversation {
            id: r.get(0)?,
            title: r.get(1)?,
            session_id: r.get(2)?,
            cwd: r.get(3)?,
            model: r.get(4)?,
            permission_level: r.get(5)?,
            created_at: r.get(6)?,
            updated_at: r.get(7)?,
            message_count: r.get(8)?,
            cost_usd: r.get(9)?,
        })
    })?;
    Ok(rows.filter_map(|r| r.ok()).collect())
}

pub fn get_conversation(conn: &Connection, id: &str) -> Result<Option<Conversation>> {
    let mut stmt = conn.prepare(
        "SELECT c.id, c.title, c.session_id, c.cwd, c.model, c.permission_level, c.created_at, c.updated_at,
                (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count,
                (SELECT COALESCE(SUM(u.cost_usd), 0) FROM usage_events u WHERE u.conversation_id = c.id) AS cost_usd
         FROM conversations c WHERE c.id = ?1",
    )?;
    let mut rows = stmt.query_map(params![id], |r| {
        Ok(Conversation {
            id: r.get(0)?,
            title: r.get(1)?,
            session_id: r.get(2)?,
            cwd: r.get(3)?,
            model: r.get(4)?,
            permission_level: r.get(5)?,
            created_at: r.get(6)?,
            updated_at: r.get(7)?,
            message_count: r.get(8)?,
            cost_usd: r.get(9)?,
        })
    })?;
    Ok(rows.next().transpose()?)
}

pub fn get_messages(conn: &Connection, conversation_id: &str) -> Result<Vec<Message>> {
    let mut stmt = conn.prepare(
        "SELECT id, conversation_id, role, content, created_at
         FROM messages WHERE conversation_id = ?1 ORDER BY created_at ASC, rowid ASC",
    )?;
    let rows = stmt.query_map(params![conversation_id], |r| {
        Ok(Message {
            id: r.get(0)?,
            conversation_id: r.get(1)?,
            role: r.get(2)?,
            content: r.get(3)?,
            created_at: r.get(4)?,
        })
    })?;
    Ok(rows.filter_map(|r| r.ok()).collect())
}

pub fn delete_conversation(conn: &Connection, id: &str) -> Result<()> {
    conn.execute("DELETE FROM conversations WHERE id = ?1", params![id])?;
    Ok(())
}

pub fn rename_conversation(conn: &Connection, id: &str, title: &str) -> Result<()> {
    conn.execute(
        "UPDATE conversations SET title = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, title, now()],
    )?;
    Ok(())
}

/// Atualiza o `session_id` (para `--resume`) e o modelo da conversa, marcando-a
/// como recém-usada.
pub fn touch_conversation(
    conn: &Connection,
    id: &str,
    session_id: Option<&str>,
    model: Option<&str>,
) -> Result<()> {
    conn.execute(
        "UPDATE conversations
         SET updated_at = ?2,
             session_id = COALESCE(?3, session_id),
             model = COALESCE(?4, model)
         WHERE id = ?1",
        params![id, now(), session_id, model],
    )?;
    Ok(())
}

pub fn insert_message(
    conn: &Connection,
    conversation_id: &str,
    role: &str,
    content: &str,
) -> Result<Message> {
    let id = Uuid::new_v4().to_string();
    let ts = now();
    conn.execute(
        "INSERT INTO messages (id, conversation_id, role, content, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![id, conversation_id, role, content, ts],
    )?;
    Ok(Message {
        id,
        conversation_id: conversation_id.to_string(),
        role: role.to_string(),
        content: content.to_string(),
        created_at: ts,
    })
}

pub fn record_usage(
    conn: &Connection,
    conversation_id: &str,
    turn_id: &str,
    model: &str,
    usage: &Usage,
    cost_usd: f64,
    duration_ms: u64,
) -> Result<()> {
    conn.execute(
        "INSERT INTO usage_events
            (id, conversation_id, turn_id, model, input_tokens, output_tokens, cache_creation, cache_read, cost_usd, duration_ms, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
        params![
            Uuid::new_v4().to_string(),
            conversation_id,
            turn_id,
            model,
            usage.input_tokens as i64,
            usage.output_tokens as i64,
            usage.cache_creation_input_tokens as i64,
            usage.cache_read_input_tokens as i64,
            cost_usd,
            duration_ms as i64,
            now()
        ],
    )?;
    Ok(())
}

pub fn record_tool(
    conn: &Connection,
    conversation_id: &str,
    turn_id: &str,
    tool_name: &str,
) -> Result<()> {
    conn.execute(
        "INSERT INTO tool_events (id, conversation_id, turn_id, tool_name, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![Uuid::new_v4().to_string(), conversation_id, turn_id, tool_name, now()],
    )?;
    Ok(())
}

/// Uma entrada do log auditável de ações executadas pelo Claude.
#[derive(Debug, Clone, Serialize, Default)]
pub struct AuditEntry {
    pub id: String,
    pub conversation_id: Option<String>,
    pub tool_name: String,
    pub detail: String,
    pub permission_level: String,
    pub cwd: Option<String>,
    pub created_at: String,
}

/// Registra uma ação no log auditável (o que rodou, em qual alvo, com qual nível).
pub fn record_audit(
    conn: &Connection,
    conversation_id: &str,
    turn_id: &str,
    tool_name: &str,
    detail: &str,
    permission_level: &str,
    cwd: Option<&str>,
) -> Result<()> {
    conn.execute(
        "INSERT INTO audit_events
            (id, conversation_id, turn_id, tool_name, detail, permission_level, cwd, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            Uuid::new_v4().to_string(),
            conversation_id,
            turn_id,
            tool_name,
            detail,
            permission_level,
            cwd,
            now()
        ],
    )?;
    Ok(())
}

/// Lista o log auditável (mais recentes primeiro).
pub fn list_audit(conn: &Connection, limit: i64) -> Result<Vec<AuditEntry>> {
    let mut stmt = conn.prepare(
        "SELECT id, conversation_id, tool_name, detail, permission_level, cwd, created_at
         FROM audit_events ORDER BY created_at DESC, rowid DESC LIMIT ?1",
    )?;
    let rows = stmt.query_map(params![limit], |r| {
        Ok(AuditEntry {
            id: r.get(0)?,
            conversation_id: r.get(1)?,
            tool_name: r.get(2)?,
            detail: r.get(3)?,
            permission_level: r.get(4)?,
            cwd: r.get(5)?,
            created_at: r.get(6)?,
        })
    })?;
    Ok(rows.filter_map(|r| r.ok()).collect())
}

/// Limpa o log auditável.
pub fn clear_audit(conn: &Connection) -> Result<()> {
    conn.execute("DELETE FROM audit_events", [])?;
    Ok(())
}

/// Soma o uso medido pelo app nas janelas móveis de 5h e 7 dias (a partir de
/// agora). Base para a barra "estimativa de uso" no dashboard.
pub fn usage_windows(conn: &Connection) -> Result<UsageWindows> {
    let now = Utc::now();
    let cut_5h = (now - chrono::Duration::hours(5)).to_rfc3339();
    let cut_7d = (now - chrono::Duration::days(7)).to_rfc3339();

    let window = |cut: &str| -> Result<UsageWindow> {
        let mut w = UsageWindow::default();
        conn.query_row(
            "SELECT
                COALESCE(SUM(input_tokens + output_tokens + cache_creation + cache_read),0),
                COALESCE(SUM(cost_usd),0),
                COUNT(*)
             FROM usage_events WHERE created_at >= ?1",
            params![cut],
            |r| {
                w.tokens = r.get(0)?;
                w.cost_usd = r.get(1)?;
                w.messages = r.get(2)?;
                Ok(())
            },
        )?;
        Ok(w)
    };

    Ok(UsageWindows {
        five_hour: window(&cut_5h)?,
        seven_day: window(&cut_7d)?,
    })
}

/// Agrega a telemetria para o dashboard. `since` é um filtro opcional (RFC3339).
pub fn usage_summary(conn: &Connection, since: Option<&str>) -> Result<UsageSummary> {
    let filter = since.unwrap_or("0000-01-01T00:00:00Z");

    let mut summary = UsageSummary::default();

    conn.query_row(
        "SELECT
            COALESCE(SUM(input_tokens),0), COALESCE(SUM(output_tokens),0),
            COALESCE(SUM(cache_creation),0), COALESCE(SUM(cache_read),0),
            COALESCE(SUM(cost_usd),0)
         FROM usage_events WHERE created_at >= ?1",
        params![filter],
        |r| {
            summary.total_input_tokens = r.get(0)?;
            summary.total_output_tokens = r.get(1)?;
            summary.total_cache_creation = r.get(2)?;
            summary.total_cache_read = r.get(3)?;
            summary.total_cost_usd = r.get(4)?;
            Ok(())
        },
    )?;

    // Só mensagens de verdade — registros `tool_use` inflavam o número.
    summary.total_messages = conn.query_row(
        "SELECT COUNT(*) FROM messages WHERE role IN ('user','assistant') AND created_at >= ?1",
        params![filter],
        |r| r.get(0),
    )?;
    summary.total_conversations =
        conn.query_row("SELECT COUNT(*) FROM conversations", [], |r| r.get(0))?;

    // Série por dia.
    let mut stmt = conn.prepare(
        "SELECT substr(created_at,1,10) AS day,
                COALESCE(SUM(input_tokens),0), COALESCE(SUM(output_tokens),0),
                COALESCE(SUM(cache_creation + cache_read),0), COALESCE(SUM(cost_usd),0)
         FROM usage_events WHERE created_at >= ?1
         GROUP BY day ORDER BY day ASC",
    )?;
    summary.by_day = stmt
        .query_map(params![filter], |r| {
            Ok(DayPoint {
                day: r.get(0)?,
                input_tokens: r.get(1)?,
                output_tokens: r.get(2)?,
                cache_tokens: r.get(3)?,
                cost_usd: r.get(4)?,
            })
        })?
        .filter_map(|r| r.ok())
        .collect();

    // Ferramentas mais usadas.
    let mut stmt = conn.prepare(
        "SELECT tool_name, COUNT(*) AS c FROM tool_events WHERE created_at >= ?1
         GROUP BY tool_name ORDER BY c DESC LIMIT 12",
    )?;
    summary.top_tools = stmt
        .query_map(params![filter], |r| {
            Ok(ToolCount {
                name: r.get(0)?,
                count: r.get(1)?,
            })
        })?
        .filter_map(|r| r.ok())
        .collect();

    // Por modelo.
    let mut stmt = conn.prepare(
        "SELECT model, COALESCE(SUM(input_tokens),0), COALESCE(SUM(output_tokens),0), COALESCE(SUM(cost_usd),0)
         FROM usage_events WHERE created_at >= ?1
         GROUP BY model ORDER BY SUM(cost_usd) DESC",
    )?;
    summary.by_model = stmt
        .query_map(params![filter], |r| {
            Ok(ModelPoint {
                model: r.get(0)?,
                input_tokens: r.get(1)?,
                output_tokens: r.get(2)?,
                cost_usd: r.get(3)?,
            })
        })?
        .filter_map(|r| r.ok())
        .collect();

    // Por pasta de trabalho (junta o custo dos eventos com o cwd da conversa).
    let mut stmt = conn.prepare(
        "SELECT COALESCE(NULLIF(c.cwd, ''), '(sem pasta)') AS proj,
                COALESCE(SUM(u.input_tokens),0), COALESCE(SUM(u.output_tokens),0),
                COALESCE(SUM(u.cost_usd),0), COUNT(DISTINCT u.conversation_id)
         FROM usage_events u JOIN conversations c ON c.id = u.conversation_id
         WHERE u.created_at >= ?1
         GROUP BY proj ORDER BY SUM(u.cost_usd) DESC LIMIT 20",
    )?;
    summary.by_cwd = stmt
        .query_map(params![filter], |r| {
            Ok(ProjectPoint {
                cwd: r.get(0)?,
                input_tokens: r.get(1)?,
                output_tokens: r.get(2)?,
                cost_usd: r.get(3)?,
                conversations: r.get(4)?,
            })
        })?
        .filter_map(|r| r.ok())
        .collect();

    Ok(summary)
}

// ───────────────────────── Busca global ─────────────────────────

/// Um resultado da busca global no conteúdo das mensagens.
#[derive(Debug, Clone, Serialize)]
pub struct SearchHit {
    pub conversation_id: String,
    pub conversation_title: String,
    pub message_id: String,
    pub role: String,
    /// Trecho com o termo destacado entre « e ».
    pub snippet: String,
    pub created_at: String,
}

/// Busca no conteúdo de todas as conversas. Usa o índice FTS5 (com busca por
/// prefixo); se o SQLite não tiver FTS5, cai para um LIKE simples.
pub fn search_messages(conn: &Connection, query: &str, limit: i64) -> Result<Vec<SearchHit>> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(vec![]);
    }
    // Cada termo vira "termo"* (prefixo), com aspas escapadas — o usuário nunca
    // fala a sintaxe do FTS5 diretamente.
    let fts_query = q
        .split_whitespace()
        .map(|t| format!("\"{}\"*", t.replace('"', "\"\"")))
        .collect::<Vec<_>>()
        .join(" ");
    if let Ok(hits) = search_fts(conn, &fts_query, limit) {
        return Ok(hits);
    }
    search_like(conn, q, limit)
}

fn search_fts(conn: &Connection, fts_query: &str, limit: i64) -> Result<Vec<SearchHit>> {
    let mut stmt = conn.prepare(
        "SELECT m.conversation_id, c.title, m.id, m.role,
                snippet(messages_fts, 0, '«', '»', ' … ', 12),
                m.created_at
         FROM messages_fts
         JOIN messages m ON m.rowid = messages_fts.rowid
         JOIN conversations c ON c.id = m.conversation_id
         WHERE messages_fts MATCH ?1 AND m.role IN ('user','assistant')
         ORDER BY rank
         LIMIT ?2",
    )?;
    let rows = stmt.query_map(params![fts_query, limit], |r| {
        Ok(SearchHit {
            conversation_id: r.get(0)?,
            conversation_title: r.get(1)?,
            message_id: r.get(2)?,
            role: r.get(3)?,
            snippet: r.get(4)?,
            created_at: r.get(5)?,
        })
    })?;
    Ok(rows.filter_map(|r| r.ok()).collect())
}

/// Fallback sem FTS5: LIKE com trecho recortado em Rust.
fn search_like(conn: &Connection, q: &str, limit: i64) -> Result<Vec<SearchHit>> {
    let pattern = format!(
        "%{}%",
        q.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_")
    );
    let mut stmt = conn.prepare(
        "SELECT m.conversation_id, c.title, m.id, m.role, m.content, m.created_at
         FROM messages m JOIN conversations c ON c.id = m.conversation_id
         WHERE m.role IN ('user','assistant') AND m.content LIKE ?1 ESCAPE '\\'
         ORDER BY m.created_at DESC LIMIT ?2",
    )?;
    let rows = stmt.query_map(params![pattern, limit], |r| {
        Ok(SearchHit {
            conversation_id: r.get(0)?,
            conversation_title: r.get(1)?,
            message_id: r.get(2)?,
            role: r.get(3)?,
            snippet: r.get::<_, String>(4)?,
            created_at: r.get(5)?,
        })
    })?;
    Ok(rows
        .filter_map(|r| r.ok())
        .map(|mut h| {
            h.snippet = make_snippet(&h.snippet, q);
            h
        })
        .collect())
}

/// Recorta ~120 chars ao redor da primeira ocorrência (respeitando UTF-8) e
/// marca o termo com « ».
fn make_snippet(content: &str, q: &str) -> String {
    let lower = content.to_lowercase();
    let needle = q.to_lowercase();
    let Some(pos) = lower.find(&needle) else {
        return content.chars().take(120).collect();
    };
    let chars: Vec<(usize, char)> = content.char_indices().collect();
    let hit_idx = chars.iter().position(|(i, _)| *i >= pos).unwrap_or(0);
    let start = hit_idx.saturating_sub(40);
    let end = (hit_idx + needle.chars().count() + 60).min(chars.len());
    let mut out = String::new();
    if start > 0 {
        out.push('…');
    }
    for (n, (_, ch)) in chars[start..end].iter().enumerate() {
        let abs = start + n;
        if abs == hit_idx {
            out.push('«');
        }
        if abs == hit_idx + needle.chars().count() {
            out.push('»');
        }
        out.push(*ch);
    }
    if hit_idx + needle.chars().count() >= end {
        out.push('»');
    }
    if end < chars.len() {
        out.push('…');
    }
    out
}

// ─────────────────── Arquivos do último turno ───────────────────

/// Arquivos tocados por Edit/Write/etc. no ÚLTIMO turno de uma conversa, a
/// partir do log auditável. Base do "Reverter turno".
pub fn last_turn_files(conn: &Connection, conversation_id: &str) -> Result<Vec<String>> {
    let turn_id: Option<String> = conn
        .query_row(
            "SELECT turn_id FROM audit_events WHERE conversation_id = ?1
             ORDER BY created_at DESC, rowid DESC LIMIT 1",
            params![conversation_id],
            |r| r.get(0),
        )
        .optional()?;
    let Some(turn_id) = turn_id else {
        return Ok(vec![]);
    };
    let mut stmt = conn.prepare(
        "SELECT DISTINCT detail FROM audit_events
         WHERE conversation_id = ?1 AND turn_id = ?2
           AND tool_name IN ('Edit','MultiEdit','Write','NotebookEdit')
           AND detail != ''",
    )?;
    let rows = stmt.query_map(params![conversation_id, turn_id], |r| r.get::<_, String>(0))?;
    Ok(rows.filter_map(|r| r.ok()).collect())
}

#[allow(dead_code)] // disponível para uso futuro (leitura pontual de settings)
pub fn get_setting(conn: &Connection, key: &str) -> Result<Option<String>> {
    let mut stmt = conn.prepare("SELECT value FROM settings WHERE key = ?1")?;
    let mut rows = stmt.query_map(params![key], |r| r.get::<_, String>(0))?;
    Ok(rows.next().transpose()?)
}

pub fn set_setting(conn: &Connection, key: &str, value: &str) -> Result<()> {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

pub fn all_settings(conn: &Connection) -> Result<std::collections::HashMap<String, String>> {
    let mut stmt = conn.prepare("SELECT key, value FROM settings")?;
    let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
    Ok(rows.filter_map(|r| r.ok()).collect())
}
