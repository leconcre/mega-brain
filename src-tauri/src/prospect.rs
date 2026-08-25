//! Prospecção: leads de empresas (potenciais clientes) para venda de sites.
//!
//! A busca real virá da **Google Places API** (quando a chave estiver
//! configurada — ver [`crate::secrets`]). Este módulo cuida do modelo de dados,
//! da persistência em SQLite e de uma semente de exemplos para testar o fluxo
//! sem a chave. O lead "quente" é a empresa **sem site** (`website == None`).

use anyhow::{anyhow, Result};
use chrono::Utc;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// Uma empresa encontrada (lead de prospecção).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Lead {
    pub id: String,
    /// Identificador estável (place_id do Google, ou uuid para entradas locais).
    pub place_id: String,
    pub name: String,
    pub category: Option<String>,
    pub address: Option<String>,
    pub phone: Option<String>,
    /// Link `wa.me` quando o contato é (ou provavelmente é) WhatsApp — número de
    /// celular brasileiro ou tag explícita no OSM. `None` = só telefone fixo.
    #[serde(default)]
    pub whatsapp: Option<String>,
    /// Ausência de site = lead quente para venda de sites.
    pub website: Option<String>,
    pub rating: Option<f64>,
    pub user_ratings: Option<i64>,
    pub maps_url: Option<String>,
    /// "novo" | "contatado" | "respondido" | "descartado".
    pub status: String,
    /// Mensagem de abordagem (preenchida pelo Claude, opcional).
    pub message: Option<String>,
    /// Consulta que originou o lead (nicho + local).
    pub search_query: Option<String>,
    pub created_at: String,
    /// Quando pedi a mensagem ao Claude (RFC3339). `None` = ainda não pedi/novo.
    /// É o sinal que separa a divisória da prospecção.
    #[serde(default)]
    pub requested_at: Option<String>,
}

fn now() -> String {
    Utc::now().to_rfc3339()
}

/// Aplica a flag do Windows que evita o flash de console ao chamar `curl`.
fn no_window(cmd: &mut std::process::Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let _ = cmd;
}

/// Insere/atualiza um lead pelo `place_id`. Em conflito, preserva o `status`, a
/// `message` e o `requested_at` (trabalho do usuário) e só atualiza os dados
/// vindos da fonte QUANDO ela realmente os traz — uma nova busca no OSM (que não
/// tem telefone/site) não pode apagar o WhatsApp já enriquecido pelo Claude.
pub fn upsert_lead(conn: &Connection, lead: &Lead) -> Result<()> {
    conn.execute(
        "INSERT INTO leads
            (id, place_id, name, category, address, phone, whatsapp, website, rating,
             user_ratings, maps_url, status, message, search_query, created_at,
             requested_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)
         ON CONFLICT(place_id) DO UPDATE SET
            name = excluded.name,
            category = COALESCE(NULLIF(excluded.category, ''), category),
            address = COALESCE(NULLIF(excluded.address, ''), address),
            phone = COALESCE(NULLIF(excluded.phone, ''), phone),
            whatsapp = COALESCE(NULLIF(excluded.whatsapp, ''), whatsapp),
            website = COALESCE(NULLIF(excluded.website, ''), website),
            rating = COALESCE(excluded.rating, rating),
            user_ratings = COALESCE(excluded.user_ratings, user_ratings),
            maps_url = COALESCE(NULLIF(excluded.maps_url, ''), maps_url),
            search_query = excluded.search_query",
        params![
            lead.id,
            lead.place_id,
            lead.name,
            lead.category,
            lead.address,
            lead.phone,
            lead.whatsapp,
            lead.website,
            lead.rating,
            lead.user_ratings,
            lead.maps_url,
            lead.status,
            lead.message,
            lead.search_query,
            lead.created_at,
            lead.requested_at,
        ],
    )?;
    Ok(())
}

pub fn list_leads(conn: &Connection) -> Result<Vec<Lead>> {
    let mut stmt = conn.prepare(
        "SELECT id, place_id, name, category, address, phone, whatsapp, website, rating,
                user_ratings, maps_url, status, message, search_query, created_at,
                requested_at
         FROM leads
         ORDER BY (website IS NULL OR website = '') DESC,
                  (whatsapp IS NOT NULL AND whatsapp != '') DESC,
                  COALESCE(user_ratings, -1) DESC,
                  created_at DESC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(Lead {
            id: r.get(0)?,
            place_id: r.get(1)?,
            name: r.get(2)?,
            category: r.get(3)?,
            address: r.get(4)?,
            phone: r.get(5)?,
            whatsapp: r.get(6)?,
            website: r.get(7)?,
            rating: r.get(8)?,
            user_ratings: r.get(9)?,
            maps_url: r.get(10)?,
            status: r.get(11)?,
            message: r.get(12)?,
            search_query: r.get(13)?,
            created_at: r.get(14)?,
            requested_at: r.get(15)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

pub fn update_status(conn: &Connection, id: &str, status: &str) -> Result<()> {
    conn.execute(
        "UPDATE leads SET status = ?2 WHERE id = ?1",
        params![id, status],
    )?;
    Ok(())
}

pub fn update_message(conn: &Connection, id: &str, message: &str) -> Result<()> {
    conn.execute(
        "UPDATE leads SET message = ?2 WHERE id = ?1",
        params![id, message],
    )?;
    Ok(())
}

/// Marca (ou desmarca) que já pedi a mensagem ao Claude para este lead. É o que
/// move o lead entre os dois lados da divisória na prospecção.
pub fn set_requested(conn: &Connection, id: &str, requested: bool) -> Result<()> {
    let ts = if requested { Some(now()) } else { None };
    conn.execute(
        "UPDATE leads SET requested_at = ?2 WHERE id = ?1",
        params![id, ts],
    )?;
    Ok(())
}

pub fn delete_lead(conn: &Connection, id: &str) -> Result<()> {
    conn.execute("DELETE FROM leads WHERE id = ?1", params![id])?;
    Ok(())
}

pub fn clear_leads(conn: &Connection) -> Result<()> {
    conn.execute("DELETE FROM leads", [])?;
    Ok(())
}

/// Busca empresas na **Google Places API (New) — Text Search** via `curl`
/// (mesmo padrão de `usage_api`). A chave vai num arquivo de header para não
/// aparecer na lista de processos. Persiste nada aqui — só devolve os leads
/// encontrados (o chamador faz o upsert).
pub fn search(key: &str, query: &str, location: &str) -> Result<Vec<Lead>> {
    let text_query = if location.trim().is_empty() {
        query.trim().to_string()
    } else {
        format!("{} em {}", query.trim(), location.trim())
    };

    let tmp = std::env::temp_dir();
    let header_file = tmp.join("mb_places_headers.tmp");
    let body_file = tmp.join("mb_places_body.tmp");
    let out_file = tmp.join("mb_places_out.tmp");

    // Field mask: pedimos SÓ os campos que usamos — controla o custo da chamada.
    let headers = format!(
        "X-Goog-Api-Key: {key}\n\
         X-Goog-FieldMask: places.id,places.displayName,places.formattedAddress,places.nationalPhoneNumber,places.websiteUri,places.rating,places.userRatingCount,places.primaryTypeDisplayName,places.googleMapsUri\n\
         Content-Type: application/json\n"
    );
    std::fs::write(&header_file, headers)?;
    let body = serde_json::json!({
        "textQuery": text_query,
        "languageCode": "pt-BR",
        "regionCode": "BR",
        "pageSize": 20,
    });
    std::fs::write(&body_file, serde_json::to_string(&body)?)?;

    let result = (|| -> Result<Vec<Lead>> {
        let mut cmd = std::process::Command::new("curl");
        cmd.args([
            "-s",
            "-S",
            "--max-time",
            "25",
            "-X",
            "POST",
            "-o",
            out_file.to_string_lossy().as_ref(),
            "https://places.googleapis.com/v1/places:searchText",
            "-H",
            &format!("@{}", header_file.to_string_lossy()),
            "-d",
            &format!("@{}", body_file.to_string_lossy()),
        ]);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        let output = cmd
            .output()
            .map_err(|e| anyhow!("falha ao executar curl: {e}"))?;
        if !output.status.success() {
            return Err(anyhow!(
                "curl falhou: {}",
                String::from_utf8_lossy(&output.stderr).trim()
            ));
        }

        let txt = std::fs::read_to_string(&out_file).unwrap_or_default();
        let v: serde_json::Value = serde_json::from_str(&txt).map_err(|_| {
            anyhow!(
                "resposta inválida da Places API: {}",
                txt.chars().take(200).collect::<String>()
            )
        })?;
        if let Some(err) = v.get("error") {
            let msg = err
                .get("message")
                .and_then(|m| m.as_str())
                .unwrap_or("erro desconhecido");
            return Err(anyhow!("Places API: {msg}"));
        }

        let places = v
            .get("places")
            .and_then(|p| p.as_array())
            .cloned()
            .unwrap_or_default();

        let str_field = |p: &serde_json::Value, k: &str| {
            p.get(k)
                .and_then(|s| s.as_str())
                .map(|s| s.to_string())
                .filter(|s| !s.is_empty())
        };
        let text_field = |p: &serde_json::Value, k: &str| {
            p.get(k)
                .and_then(|d| d.get("text"))
                .and_then(|t| t.as_str())
                .map(|s| s.to_string())
                .filter(|s| !s.is_empty())
        };

        let mut leads = vec![];
        for p in &places {
            let phone = str_field(p, "nationalPhoneNumber");
            let whatsapp = whatsapp_link(phone.as_deref(), None);
            leads.push(Lead {
                id: Uuid::new_v4().to_string(),
                place_id: str_field(p, "id")
                    .unwrap_or_else(|| format!("place-{}", Uuid::new_v4())),
                name: text_field(p, "displayName").unwrap_or_else(|| "(sem nome)".to_string()),
                category: text_field(p, "primaryTypeDisplayName"),
                address: str_field(p, "formattedAddress"),
                phone,
                whatsapp,
                website: str_field(p, "websiteUri"),
                rating: p.get("rating").and_then(|r| r.as_f64()),
                user_ratings: p.get("userRatingCount").and_then(|r| r.as_i64()),
                maps_url: str_field(p, "googleMapsUri"),
                status: "novo".to_string(),
                message: None,
                search_query: Some(text_query.clone()),
                created_at: now(),
                requested_at: None,
            });
        }
        Ok(leads)
    })();

    let _ = std::fs::remove_file(&header_file);
    let _ = std::fs::remove_file(&body_file);
    let _ = std::fs::remove_file(&out_file);
    result
}

// --- Provedor gratuito: OpenStreetMap (Nominatim + Overpass) ---

/// Geocodifica a cidade via Nominatim e devolve a bounding box (sul, oeste,
/// norte, leste) — formato esperado pelo Overpass.
fn nominatim_bbox(location: &str) -> Result<(f64, f64, f64, f64)> {
    let mut cmd = std::process::Command::new("curl");
    cmd.args([
        "-s",
        "-S",
        "--max-time",
        "20",
        "-A",
        "MegaBrain/1.0 (prospeccao)",
        "-G",
        "https://nominatim.openstreetmap.org/search",
        "--data-urlencode",
        &format!("q={location}, Brasil"),
        "--data",
        "format=jsonv2",
        "--data",
        "limit=1",
    ]);
    no_window(&mut cmd);
    let out = cmd
        .output()
        .map_err(|e| anyhow!("falha ao executar curl (Nominatim): {e}"))?;
    let txt = String::from_utf8_lossy(&out.stdout);
    let v: serde_json::Value =
        serde_json::from_str(&txt).map_err(|_| anyhow!("Nominatim: resposta inválida"))?;
    let first = v
        .as_array()
        .and_then(|a| a.first())
        .ok_or_else(|| anyhow!("Cidade \"{location}\" não encontrada no OpenStreetMap."))?;
    // boundingbox = [sul, norte, oeste, leste] (strings).
    let bb = first
        .get("boundingbox")
        .and_then(|b| b.as_array())
        .ok_or_else(|| anyhow!("sem bounding box para \"{location}\""))?;
    let p = |i: usize| {
        bb.get(i)
            .and_then(|x| x.as_str())
            .and_then(|s| s.parse::<f64>().ok())
    };
    match (p(0), p(1), p(2), p(3)) {
        (Some(s), Some(n), Some(w), Some(e)) => Ok((s, w, n, e)),
        _ => Err(anyhow!("bounding box inválida para \"{location}\"")),
    }
}

/// Tira acentos e baixa a caixa, para casar o que o usuário digita livremente
/// ("Atendimento Médico", "saúde", "PADARIAS") com os radicais das regras.
fn normalize(s: &str) -> String {
    s.to_lowercase()
        .chars()
        .map(|c| match c {
            'á' | 'à' | 'â' | 'ã' | 'ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' => 'i',
            'ó' | 'ò' | 'ô' | 'õ' | 'ö' => 'o',
            'ú' | 'ù' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            'ñ' => 'n',
            other => other,
        })
        .collect()
}

/// Uma `tag` com valor `Some(v)` casa `chave=valor`; com `None` casa qualquer
/// valor da chave (ex.: `("shop", None)` = qualquer loja — usado em guarda-chuvas
/// amplos como "varejo" ou "comércio").
type Tag = (&'static str, Option<&'static str>);

/// Regra de mapeamento nicho→OSM. `keywords` já estão sem acento. Regras
/// `broad` (varejo, empresas em geral) só entram quando NENHUMA regra específica
/// casou — senão "loja de roupas" viraria "qualquer loja".
struct Rule {
    keywords: &'static [&'static str],
    tags: &'static [Tag],
    broad: bool,
}

/// Casa uma keyword contra o texto digitado. Frases (com espaço) usam `contains`;
/// palavras curtas (<5) exigem palavra inteira (evita "bar" casar "barbearia");
/// radicais (>=5) casam por prefixo de palavra ("academ" → "academias").
fn keyword_matches(keyword: &str, text: &str, tokens: &[&str]) -> bool {
    if keyword.contains(' ') {
        text.contains(keyword)
    } else if keyword.len() < 5 {
        tokens.iter().any(|t| *t == keyword)
    } else {
        tokens.iter().any(|t| t.starts_with(keyword))
    }
}

/// Dicionário nicho→OSM. Cobre sinônimos, plurais e categorias amplas para que o
/// usuário não precise saber a "palavra mágica": "atendimento médico", "saúde",
/// "varejo", "alimentação", "pequenas empresas" etc. funcionam.
const RULES: &[Rule] = &[
    // --- Saúde / atendimento médico ---
    Rule { broad: false, keywords: &["medic", "saude", "consultorio", "ambulator", "pronto socorro", "pronto-socorro", "upa", "posto de saude"],
        tags: &[("amenity", Some("clinic")), ("amenity", Some("doctors")), ("amenity", Some("hospital")), ("healthcare", None)] },
    Rule { broad: false, keywords: &["clinic"], tags: &[("amenity", Some("clinic")), ("healthcare", Some("clinic"))] },
    Rule { broad: false, keywords: &["dent", "odonto"], tags: &[("amenity", Some("dentist")), ("healthcare", Some("dentist"))] },
    Rule { broad: false, keywords: &["farm", "drogaria", "manipula"], tags: &[("amenity", Some("pharmacy"))] },
    Rule { broad: false, keywords: &["fisio", "fisioterap"], tags: &[("healthcare", Some("physiotherapist"))] },
    Rule { broad: false, keywords: &["psico", "psicolog", "terapeut", "terapia"], tags: &[("healthcare", Some("psychotherapist")), ("amenity", Some("clinic"))] },
    Rule { broad: false, keywords: &["laborator", "exames"], tags: &[("healthcare", Some("laboratory"))] },
    Rule { broad: false, keywords: &["otic", "oftalm", "oculos"], tags: &[("shop", Some("optician"))] },
    // --- Beleza / estética ---
    Rule { broad: false, keywords: &["barbear", "barbeiro"], tags: &[("shop", Some("hairdresser"))] },
    Rule { broad: false, keywords: &["salao", "cabele", "manicure", "penteado"], tags: &[("shop", Some("hairdresser"))] },
    Rule { broad: false, keywords: &["belez", "estetic", "spa", "depilac", "sobrancelha", "maquiag"], tags: &[("shop", Some("beauty")), ("leisure", Some("spa"))] },
    Rule { broad: false, keywords: &["tatuagem", "tattoo"], tags: &[("shop", Some("tattoo"))] },
    // --- Fitness ---
    Rule { broad: false, keywords: &["academ", "fitness", "crossfit", "pilates", "musculac", "ginastic", "funcional"],
        tags: &[("leisure", Some("fitness_centre")), ("leisure", Some("sports_centre"))] },
    // --- Alimentação ---
    Rule { broad: false, keywords: &["restaur"], tags: &[("amenity", Some("restaurant"))] },
    Rule { broad: false, keywords: &["lanchonete", "lanche", "lanches", "hamburg", "burger", "burguer", "pastel", "pizza", "pizzar", "esfiha", "salgad"],
        tags: &[("amenity", Some("fast_food")), ("amenity", Some("restaurant"))] },
    Rule { broad: false, keywords: &["bar", "bares", "boteco", "pub", "choper", "cervej", "petisc"], tags: &[("amenity", Some("bar")), ("amenity", Some("pub"))] },
    Rule { broad: false, keywords: &["cafe", "cafes", "cafeteria", "coffee"], tags: &[("amenity", Some("cafe"))] },
    Rule { broad: false, keywords: &["padaria", "panific"], tags: &[("shop", Some("bakery"))] },
    Rule { broad: false, keywords: &["sorvet", "gelat", "acai"], tags: &[("amenity", Some("ice_cream")), ("shop", Some("ice_cream"))] },
    Rule { broad: false, keywords: &["doceria", "confeit", "bolo", "bolos", "doces"], tags: &[("shop", Some("confectionery")), ("shop", Some("pastry"))] },
    Rule { broad: true, keywords: &["aliment", "comida", "gastrono", "food"],
        tags: &[("amenity", Some("restaurant")), ("amenity", Some("fast_food")), ("amenity", Some("cafe")), ("amenity", Some("bar")), ("shop", Some("bakery"))] },
    // --- Mercado / hortifruti / açougue ---
    Rule { broad: false, keywords: &["mercado", "supermerc", "merceari", "minimercado", "conveni"], tags: &[("shop", Some("supermarket")), ("shop", Some("convenience"))] },
    Rule { broad: false, keywords: &["hortifrut", "sacolao", "quitanda", "frutas", "verdura"], tags: &[("shop", Some("greengrocer"))] },
    Rule { broad: false, keywords: &["acougue", "carnes", "frigorif"], tags: &[("shop", Some("butcher"))] },
    // --- Pet ---
    Rule { broad: false, keywords: &["pet", "pets", "petshop", "pet shop", "veterin", "animais"], tags: &[("shop", Some("pet")), ("amenity", Some("veterinary"))] },
    // --- Vestuário / moda / acessórios ---
    Rule { broad: false, keywords: &["roupa", "boutique", "moda", "modas", "vestuar", "confeccao", "lingerie"], tags: &[("shop", Some("clothes"))] },
    Rule { broad: false, keywords: &["calcad", "sapato", "tenis", "sapataria"], tags: &[("shop", Some("shoes"))] },
    Rule { broad: false, keywords: &["joia", "joias", "joalh", "semijoia", "bijuter"], tags: &[("shop", Some("jewelry"))] },
    Rule { broad: false, keywords: &["relojo", "relogi"], tags: &[("shop", Some("watches"))] },
    // --- Automotivo ---
    Rule { broad: false, keywords: &["oficina", "mecanic", "funilaria", "retifica"], tags: &[("shop", Some("car_repair"))] },
    Rule { broad: false, keywords: &["autopec", "auto pec"], tags: &[("shop", Some("car_parts"))] },
    Rule { broad: false, keywords: &["lava jato", "lavajato", "lava-jato", "lava rapido"], tags: &[("amenity", Some("car_wash"))] },
    Rule { broad: false, keywords: &["pneu", "pneus", "borracharia"], tags: &[("shop", Some("tyres"))] },
    Rule { broad: false, keywords: &["combustivel", "gasolina", "posto de gas"], tags: &[("amenity", Some("fuel"))] },
    Rule { broad: false, keywords: &["concessionar", "revenda de veic", "loja de carro"], tags: &[("shop", Some("car"))] },
    Rule { broad: true, keywords: &["automot", "veicul", "carros"],
        tags: &[("shop", Some("car")), ("shop", Some("car_repair")), ("shop", Some("car_parts")), ("shop", Some("tyres")), ("amenity", Some("fuel")), ("amenity", Some("car_wash"))] },
    // --- Hospedagem ---
    Rule { broad: false, keywords: &["hotel", "pousada", "hostel", "hospedagem", "motel"],
        tags: &[("tourism", Some("hotel")), ("tourism", Some("guest_house")), ("tourism", Some("hostel")), ("tourism", Some("motel"))] },
    // --- Serviços profissionais (escritórios) ---
    Rule { broad: false, keywords: &["advog", "advocac", "jurid"], tags: &[("office", Some("lawyer"))] },
    Rule { broad: false, keywords: &["contab", "contador"], tags: &[("office", Some("accountant"))] },
    Rule { broad: false, keywords: &["imobili", "imovel", "imoveis", "corretor de imov"], tags: &[("office", Some("estate_agent"))] },
    Rule { broad: false, keywords: &["seguro", "seguros", "corretora de seg"], tags: &[("office", Some("insurance"))] },
    Rule { broad: false, keywords: &["arquitet"], tags: &[("office", Some("architect"))] },
    Rule { broad: false, keywords: &["engenh"], tags: &[("office", Some("engineer"))] },
    Rule { broad: false, keywords: &["publicid", "marketing", "agencia digital", "design"], tags: &[("office", Some("advertising_agency"))] },
    // --- Educação ---
    Rule { broad: false, keywords: &["escola", "colegio", "ensino"], tags: &[("amenity", Some("school"))] },
    Rule { broad: false, keywords: &["faculdade", "universidade"], tags: &[("amenity", Some("college")), ("amenity", Some("university"))] },
    Rule { broad: false, keywords: &["idioma", "ingles", "espanhol"], tags: &[("amenity", Some("language_school"))] },
    Rule { broad: false, keywords: &["creche", "bercario", "infantil"], tags: &[("amenity", Some("kindergarten"))] },
    Rule { broad: false, keywords: &["autoescola", "auto escola", "habilitac"], tags: &[("amenity", Some("driving_school"))] },
    Rule { broad: false, keywords: &["curso", "cursos", "treinament", "capacitac"], tags: &[("amenity", Some("college"))] },
    Rule { broad: true, keywords: &["educa", "educac"],
        tags: &[("amenity", Some("school")), ("amenity", Some("college")), ("amenity", Some("university")), ("amenity", Some("language_school")), ("amenity", Some("kindergarten"))] },
    // --- Casa / construção / reformas ---
    Rule { broad: false, keywords: &["construc", "constru", "material de constru", "reforma"], tags: &[("shop", Some("doityourself")), ("shop", Some("hardware")), ("shop", Some("trade"))] },
    Rule { broad: false, keywords: &["movel", "moveis", "marcenaria", "marceneiro"], tags: &[("shop", Some("furniture")), ("craft", Some("carpenter"))] },
    Rule { broad: false, keywords: &["eletricista"], tags: &[("craft", Some("electrician"))] },
    Rule { broad: false, keywords: &["encanador", "hidraul"], tags: &[("craft", Some("plumber"))] },
    Rule { broad: false, keywords: &["pintor", "pintura"], tags: &[("craft", Some("painter"))] },
    Rule { broad: false, keywords: &["serralher", "metalurg"], tags: &[("craft", Some("metal_construction"))] },
    Rule { broad: false, keywords: &["vidrac", "vidros"], tags: &[("craft", Some("glaziery"))] },
    // --- Tecnologia / eletrônicos ---
    Rule { broad: false, keywords: &["informatic", "computador", "assistencia tecnic"], tags: &[("shop", Some("computer"))] },
    Rule { broad: false, keywords: &["celular", "celulares", "smartphone", "telefonia"], tags: &[("shop", Some("mobile_phone"))] },
    Rule { broad: false, keywords: &["eletronic", "eletrodomest"], tags: &[("shop", Some("electronics"))] },
    // --- Outros varejos comuns ---
    Rule { broad: false, keywords: &["flor", "flores", "floricult"], tags: &[("shop", Some("florist"))] },
    Rule { broad: false, keywords: &["foto", "fotos", "fotograf"], tags: &[("shop", Some("photo")), ("craft", Some("photographer"))] },
    Rule { broad: false, keywords: &["papelaria", "papelar"], tags: &[("shop", Some("stationery"))] },
    Rule { broad: false, keywords: &["livraria", "livros"], tags: &[("shop", Some("books"))] },
    Rule { broad: false, keywords: &["presente", "presentes", "variedad", "utilidad"], tags: &[("shop", Some("gift")), ("shop", Some("variety_store"))] },
    Rule { broad: false, keywords: &["brinquedo"], tags: &[("shop", Some("toys"))] },
    Rule { broad: false, keywords: &["artigos esportiv", "material esportiv", "loja de esporte"], tags: &[("shop", Some("sports"))] },
    // --- Guarda-chuvas amplos (só se nada específico casar) ---
    Rule { broad: true, keywords: &["varejo", "comercio", "loja", "lojas", "store", "atacado"], tags: &[("shop", None)] },
    Rule { broad: true, keywords: &["escritorio", "consultoria", "servico", "servicos", "prestador"], tags: &[("office", None)] },
    Rule { broad: true, keywords: &["empresa", "empresas", "negocio", "negocios", "empreend", "pme", "mei", "microempresa", "pequeno negoc", "pequena empresa", "comercio local"],
        tags: &[("shop", None), ("office", None), ("craft", None), ("amenity", Some("restaurant")), ("amenity", Some("fast_food")), ("amenity", Some("cafe")), ("amenity", Some("bar")), ("leisure", Some("fitness_centre"))] },
];

/// Par chave/valor já com posse (usado tanto pelo dicionário quanto pela camada
/// de IA, que produz strings dinâmicas).
type OwnedTag = (String, Option<String>);

/// Aplica o dicionário de regras a um nicho. Devolve as tags OSM correspondentes,
/// ou um vetor vazio quando nada casou (sinal para tentar a IA / busca por nome).
fn niche_to_tags(niche: &str) -> Vec<OwnedTag> {
    let n = normalize(niche);
    let tokens: Vec<&str> = n
        .split(|c: char| !c.is_alphanumeric())
        .filter(|t| !t.is_empty())
        .collect();

    let mut specific: Vec<Tag> = vec![];
    let mut broad: Vec<Tag> = vec![];
    for rule in RULES {
        if rule.keywords.iter().any(|k| keyword_matches(k, &n, &tokens)) {
            if rule.broad {
                broad.extend_from_slice(rule.tags);
            } else {
                specific.extend_from_slice(rule.tags);
            }
        }
    }
    let mut tags = if specific.is_empty() { broad } else { specific };
    tags.sort();
    tags.dedup();
    tags.into_iter()
        .map(|(k, v)| (k.to_string(), v.map(|s| s.to_string())))
        .collect()
}

/// Constrói os filtros Overpass (node + way) a partir de pares chave/valor.
/// Valor `None` casa qualquer valor da chave (guarda-chuva amplo).
fn tags_to_filters(tags: &[OwnedTag]) -> Vec<String> {
    let mut out = vec![];
    for (k, v) in tags {
        // Sanitiza: chave/valor OSM só têm letras, números e `_`/`:`.
        let safe = |s: &str| -> String {
            s.chars()
                .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == ':')
                .collect()
        };
        let k = safe(k);
        if k.is_empty() {
            continue;
        }
        match v {
            Some(v) => {
                let v = safe(v);
                if v.is_empty() {
                    continue;
                }
                out.push(format!("node[\"{k}\"=\"{v}\"]"));
                out.push(format!("way[\"{k}\"=\"{v}\"]"));
            }
            None => {
                out.push(format!("node[\"{k}\"]"));
                out.push(format!("way[\"{k}\"]"));
            }
        }
    }
    out
}

/// Fallback final: busca por nome (regex, case-insensitive) quando não houve
/// como mapear o nicho para categorias.
fn name_regex_filters(niche: &str) -> Vec<String> {
    let safe: String = niche
        .chars()
        .filter(|c| c.is_alphanumeric() || *c == ' ')
        .collect();
    vec![
        format!("node[\"name\"~\"{safe}\",i]"),
        format!("way[\"name\"~\"{safe}\",i]"),
    ]
}

/// Mapeia um nicho (texto livre, em português) para filtros de tag do OSM,
/// caindo para busca por nome quando o dicionário não cobre. Hoje só os testes
/// usam essa composição direta — o [`search_osm`] chama as partes separadas para
/// poder encaixar a camada de IA antes do fallback por nome.
#[cfg(test)]
fn osm_filters(niche: &str) -> Vec<String> {
    let tags = niche_to_tags(niche);
    if tags.is_empty() {
        name_regex_filters(niche)
    } else {
        tags_to_filters(&tags)
    }
}

/// Só dígitos de uma string (descarta espaços, parênteses, traços, `+`).
fn digits_only(s: &str) -> String {
    s.chars().filter(|c| c.is_ascii_digit()).collect()
}

/// Infere um link `wa.me` quando o número é (ou provavelmente é) WhatsApp.
///
/// Regra para o Brasil: celular tem 11 dígitos (DDD + 9 dígitos começando em 9);
/// fixo tem 10 (DDD + 8). Só celulares têm WhatsApp, então só eles viram link.
/// Aceita e remove o código de país `55`. Tags explícitas do OSM
/// (`contact:whatsapp` / `whatsapp`) têm prioridade.
fn whatsapp_link(phone: Option<&str>, explicit: Option<&str>) -> Option<String> {
    // 1) Tag explícita de WhatsApp no OSM — confia mesmo se for fixo.
    if let Some(w) = explicit {
        let mut d = digits_only(w);
        if !d.is_empty() {
            if d.len() <= 11 {
                d = format!("55{d}");
            }
            return Some(format!("https://wa.me/{d}"));
        }
    }
    // 2) Inferência pelo número: precisa ser celular brasileiro.
    let raw = phone?;
    let mut d = digits_only(raw);
    if d.starts_with("55") && d.len() > 11 {
        d = d[2..].to_string(); // remove o código do país
    }
    // DDD (2) + 9 dígitos, o primeiro do número sendo 9 = celular.
    let is_mobile = d.len() == 11 && d.as_bytes().get(2) == Some(&b'9');
    if is_mobile {
        Some(format!("https://wa.me/55{d}"))
    } else {
        None
    }
}

/// Roda o `claude` em modo headless (`-p`) e devolve o ARRAY JSON da resposta
/// final do modelo. Best-effort: qualquer falha vira `None`.
///
/// `max_turns` limita o número de passos (use "1" para tarefas só de texto;
/// algo maior quando o Claude precisa pesquisar na web). `bypassPermissions`
/// permite que ele use ferramentas (ex.: WebSearch) sem travar esperando
/// aprovação — não há quem responda num subprocesso.
fn claude_json_array(
    claude_path: &str,
    prompt: &str,
    model: &str,
    max_turns: &str,
) -> Option<Vec<serde_json::Value>> {
    let mut cmd = std::process::Command::new(claude_path);
    cmd.args([
        "-p",
        prompt,
        "--output-format",
        "json",
        "--model",
        model,
        "--max-turns",
        max_turns,
        "--permission-mode",
        "bypassPermissions",
    ]);
    no_window(&mut cmd);
    let out = cmd.output().ok()?;
    if !out.status.success() {
        return None;
    }
    let txt = String::from_utf8_lossy(&out.stdout);
    // O modo `json` embrulha tudo num objeto com o campo `result` (string).
    let outer: serde_json::Value = serde_json::from_str(&txt).ok()?;
    let body: &str = outer
        .get("result")
        .and_then(|r| r.as_str())
        .unwrap_or(txt.as_ref());
    // Extrai o primeiro array JSON do texto (tolera cercas ```json e texto solto).
    let start = body.find('[')?;
    let end = body.rfind(']')?;
    if end < start {
        return None;
    }
    let arr: serde_json::Value = serde_json::from_str(&body[start..=end]).ok()?;
    arr.as_array().cloned()
}

/// Lê um campo de um objeto JSON como string não-vazia, descartando "null"/"n/a".
/// Aceita tanto string quanto número — o modelo às vezes devolve o telefone/
/// WhatsApp como número JSON (ex.: `62999998888`), e antes isso era perdido.
fn json_str(v: &serde_json::Value, key: &str) -> Option<String> {
    let raw = match v.get(key)? {
        serde_json::Value::String(s) => s.trim().to_string(),
        serde_json::Value::Number(n) => n.to_string(),
        _ => return None, // null, bool, array, objeto → ignora
    };
    let l = raw.to_lowercase();
    if raw.is_empty()
        || l == "null"
        || l == "n/a"
        || l == "na"
        || l == "nao encontrado"
        || l == "não encontrado"
        || l == "desconhecido"
    {
        None
    } else {
        Some(raw)
    }
}

/// Usa o Claude Code (headless) para interpretar um nicho que o dicionário NÃO
/// cobriu, devolvendo tags OSM. Best-effort: qualquer falha → `None` (o chamador
/// cai na busca por nome). Roda só quando necessário e com modelo rápido/barato.
fn claude_niche_to_tags(claude_path: &str, niche: &str) -> Option<Vec<OwnedTag>> {
    let prompt = format!(
        "Você converte um nicho de negócio (em português) em tags do OpenStreetMap \
         para localizar empresas. Responda APENAS com um array JSON, sem texto extra, \
         de objetos {{\"key\":\"...\",\"value\":\"...\"}}. Use \"value\":null para casar \
         qualquer valor da chave. Vocabulário recomendado:\n\
         - amenity: restaurant, fast_food, cafe, bar, pub, ice_cream, pharmacy, clinic, \
         doctors, hospital, dentist, veterinary, school, college, university, language_school, \
         kindergarten, driving_school, fuel, car_wash\n\
         - shop: bakery, supermarket, convenience, greengrocer, butcher, clothes, shoes, \
         jewelry, hairdresser, beauty, optician, pet, car, car_repair, car_parts, tyres, \
         furniture, computer, mobile_phone, electronics, florist, photo, stationery, books, \
         hardware, doityourself, sports, toys, confectionery (ou null = qualquer loja)\n\
         - leisure: fitness_centre, sports_centre, spa\n\
         - tourism: hotel, guest_house, hostel, motel\n\
         - office: lawyer, accountant, estate_agent, insurance, architect, engineer, \
         advertising_agency (ou null = qualquer escritório)\n\
         - healthcare: null (qualquer serviço de saúde)\n\
         - craft: null (qualquer prestador/ofício)\n\
         Escolha as tags que melhor representam o nicho (pode usar mais de uma). Se não for \
         um tipo de empresa local, responda []. Nicho: \"{}\"",
        niche.replace('"', "'")
    );

    // Tarefa só de texto: modelo rápido e um único passo.
    let items = claude_json_array(claude_path, &prompt, "haiku", "1")?;
    let mut tags: Vec<OwnedTag> = vec![];
    for it in &items {
        let key = match json_str(it, "key") {
            Some(k) => k,
            None => continue,
        };
        let value = json_str(it, "value");
        tags.push((key, value));
    }
    tags.sort();
    tags.dedup();
    if tags.is_empty() {
        None
    } else {
        Some(tags)
    }
}

/// Constrói um `Lead` a partir de um objeto JSON devolvido pelo Claude (busca
/// ou enriquecimento), normalizando WhatsApp e site.
fn lead_from_claude_json(it: &serde_json::Value, text_query: &str, location: &str) -> Option<Lead> {
    let name = json_str(it, "name")?;
    let phone = json_str(it, "phone");
    let wa = json_str(it, "whatsapp");
    let whatsapp = whatsapp_link(phone.as_deref(), wa.as_deref());
    // Só aceita site de verdade (http...), nunca rede social como "site".
    let website = json_str(it, "website").filter(|w| w.starts_with("http"));
    let maps_url = json_str(it, "maps_url").or_else(|| {
        Some(format!(
            "https://www.google.com/maps/search/?api=1&query={}",
            urlencoding_min(&format!("{name} {location}"))
        ))
    });
    // place_id estável por nome+cidade → buscas repetidas atualizam, não duplicam.
    let slug = normalize(&format!("{name}-{location}"))
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect::<String>();
    Some(Lead {
        id: Uuid::new_v4().to_string(),
        place_id: format!("claude-{slug}"),
        name,
        category: json_str(it, "category"),
        address: json_str(it, "address"),
        phone,
        whatsapp,
        website,
        rating: it.get("rating").and_then(|r| r.as_f64()),
        user_ratings: it.get("user_ratings").and_then(|r| r.as_i64()),
        maps_url,
        status: "novo".to_string(),
        message: None,
        search_query: Some(text_query.to_string()),
        created_at: now(),
        requested_at: None,
    })
}

/// Busca empresas usando o **Claude com pesquisa na web** — uma fonte a mais,
/// que ajuda onde o OSM é fraco (contatos, negócios não cadastrados). Mais lento
/// que OSM/Google (o Claude navega), porém traz telefone/WhatsApp/site já juntos.
pub fn search_claude(
    claude_path: &str,
    query: &str,
    location: &str,
    exclude_chains: bool,
) -> Result<Vec<Lead>> {
    if location.trim().is_empty() {
        return Err(anyhow!("Informe a cidade para a busca com o Claude."));
    }
    let chains_line = if exclude_chains {
        "Pule grandes redes e franquias nacionais — o foco são pequenos e médios negócios locais."
    } else {
        ""
    };
    let prompt = format!(
        "Você é um assistente de prospecção B2B. Use as ferramentas de busca na web (WebSearch/\
         WebFetch) e liste empresas reais do tipo \"{q}\" em {loc}, Brasil. {chains}\n\
         PRIORIZE empresas que NÃO têm site próprio (melhores leads para vender site).\n\n\
         ENCONTRAR O WHATSAPP É O MAIS IMPORTANTE. A maioria dos pequenos negócios brasileiros \
         atende por WhatsApp. Para cada empresa, procure ativamente o número nestas fontes (nesta \
         ordem): (1) links wa.me/ ou api.whatsapp.com/send?phone= em qualquer página — o número já \
         vem pronto ali; (2) botão \"WhatsApp\"/\"Fale conosco\"/\"Chamar no Whats\" do site; \
         (3) bio e botão de contato do Instagram e do Facebook; (4) Linktree/agregadores de link; \
         (5) perfil do Google Meu Negócio e guias locais (GuiaMais, Apontador, iLocal). \
         REGRA: se o telefone encontrado for um CELULAR (DDD + 9XXXX-XXXX, 11 dígitos), \
         considere-o WhatsApp e repita o mesmo número no campo \"whatsapp\". Extraia o número do \
         link wa.me quando existir. Só deixe \"whatsapp\" como null se realmente não houver nenhum \
         celular/WhatsApp. NUNCA invente números — só registre o que encontrou na fonte.\n\n\
         Devolva ATÉ 12 empresas. Sua resposta FINAL deve ser APENAS um array JSON (sem \
         comentários, sem markdown). Todos os valores como STRING (telefone/WhatsApp entre aspas). \
         Chaves de cada item: \"name\", \"category\" (em português), \"address\", \"phone\", \
         \"whatsapp\" (dígitos com DDD entre aspas, ou null), \"website\" (URL do site próprio, ou \
         null), \"instagram\" (@ ou URL, ou null), \"maps_url\". Se não encontrar nada, responda [].",
        q = query.trim().replace('"', "'"),
        loc = location.trim().replace('"', "'"),
        chains = chains_line,
    );

    // Haiku resolve bem esta busca guiada e custa/roda muito menos que o Sonnet;
    // o teto de passos evita uma navegação sem fim consumindo a cota.
    let items = claude_json_array(claude_path, &prompt, "haiku", "30").ok_or_else(|| {
        anyhow!(
            "O Claude não retornou resultados. Verifique se o `claude` está instalado, \
             logado e com acesso à web."
        )
    })?;
    let text_query = format!("{} em {} (Claude)", query.trim(), location.trim());
    let leads = items
        .iter()
        .filter_map(|it| lead_from_claude_json(it, &text_query, location.trim()))
        .collect();
    Ok(leads)
}

/// Contatos descobertos pelo Claude para um lead já existente.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EnrichUpdate {
    pub id: String,
    pub phone: Option<String>,
    pub whatsapp: Option<String>,
    pub website: Option<String>,
    pub instagram: Option<String>,
}

/// Enriquece UM lote (até 6 leads) consultando o Claude. Best-effort: falha → vazio.
///
/// `whatsapp_only` faz uma varredura enxuta — só telefone/WhatsApp, com menos
/// passos — para quando o objetivo é apenas o número (mais rápido e barato).
fn enrich_chunk(claude_path: &str, chunk: &[Lead], whatsapp_only: bool) -> Vec<EnrichUpdate> {
    let lines: String = chunk
        .iter()
        .map(|l| {
            let loc = l.address.clone().unwrap_or_default();
            let site = if l.website.as_deref().unwrap_or("").trim().is_empty() {
                "sem site conhecido"
            } else {
                "já tem site"
            };
            format!("- id={} | {} | {} | {}", l.id, l.name, loc, site)
        })
        .collect::<Vec<_>>()
        .join("\n");

    // Varredura focada só no WhatsApp: prompt curto, menos passos = mais barato.
    let (prompt, max_turns) = if whatsapp_only {
        (
            format!(
                "Você é um assistente de prospecção. Para CADA empresa abaixo, use a busca na web \
                 (WebSearch/WebFetch) e encontre APENAS o WhatsApp/celular dela.\n\n\
                 Procure nesta ordem: (1) links wa.me/ ou api.whatsapp.com/send?phone= (o número \
                 já vem pronto); (2) botão \"WhatsApp\"/\"Chamar no Whats\" do site; (3) bio/botão \
                 do Instagram e Facebook; (4) Linktree/agregadores; (5) Google Meu Negócio e guias \
                 (GuiaMais, Apontador, iLocal). Um celular brasileiro tem DDD + 9XXXX-XXXX (11 \
                 dígitos). Extraia o número do link wa.me quando houver. NUNCA invente números.\n\n\
                 Responda APENAS com um array JSON (sem markdown), um objeto por empresa, com as \
                 chaves: \"id\" (repita o id recebido), \"phone\" (telefone encontrado, ou null), \
                 \"whatsapp\" (só dígitos com DDD entre aspas, ou null). Sem outras chaves.\n\n\
                 Empresas:\n{lines}"
            ),
            "15",
        )
    } else {
        (
            format!(
                "Você é um assistente de prospecção. Para CADA empresa abaixo, use as ferramentas \
                 de busca na web (WebSearch/WebFetch) e encontre os contatos que faltam.\n\n\
                 O WHATSAPP É O MAIS IMPORTANTE. A maioria dos pequenos negócios brasileiros atende \
                 por WhatsApp. Procure o número nestas fontes (nesta ordem): (1) links wa.me/ ou \
                 api.whatsapp.com/send?phone= em qualquer página — o número já vem pronto ali; (2) \
                 botão \"WhatsApp\"/\"Fale conosco\"/\"Chamar no Whats\" do site; (3) bio e botão de \
                 contato do Instagram e do Facebook; (4) Linktree/agregadores; (5) Google Meu \
                 Negócio e guias locais (GuiaMais, Apontador, iLocal). REGRA: se o telefone for um \
                 CELULAR (DDD + 9XXXX-XXXX, 11 dígitos), considere-o WhatsApp e repita o número no \
                 campo \"whatsapp\". Extraia o número do link wa.me quando existir. Só use null se \
                 realmente não houver. NUNCA invente números.\n\n\
                 Responda APENAS com um array JSON (sem markdown), um objeto por empresa. Todos os \
                 valores como STRING (telefone/WhatsApp entre aspas). Chaves: \"id\" (repita o id \
                 recebido), \"phone\", \"whatsapp\" (dígitos com DDD entre aspas, ou null), \
                 \"website\" (URL do site PRÓPRIO — não rede social — ou null), \"instagram\" (@ ou \
                 URL, ou null).\n\nEmpresas:\n{lines}"
            ),
            "25",
        )
    };

    let mut out = vec![];
    // Haiku é rápido/barato o bastante para este preenchimento guiado; o teto de
    // passos dá folga para navegar sem deixar a navegação correr sem fim.
    if let Some(items) = claude_json_array(claude_path, &prompt, "haiku", max_turns) {
        for it in &items {
            let id = match json_str(it, "id") {
                Some(i) => i,
                None => continue,
            };
            let phone = json_str(it, "phone");
            let wa = json_str(it, "whatsapp");
            let whatsapp = whatsapp_link(phone.as_deref(), wa.as_deref());
            // No modo WhatsApp não tocamos em site/instagram.
            let website = if whatsapp_only {
                None
            } else {
                json_str(it, "website").filter(|w| w.starts_with("http"))
            };
            let instagram = if whatsapp_only {
                None
            } else {
                json_str(it, "instagram")
            };
            out.push(EnrichUpdate {
                id,
                phone,
                whatsapp,
                website,
                instagram,
            });
        }
    }
    out
}

/// Usa o **Claude com pesquisa na web** para preencher os contatos que faltam em
/// leads já encontrados (típico do OSM, que raramente traz telefone/site).
/// Processa em lotes de 6 para não estourar o prompt, rodando até
/// [`MAX_PARALLEL`] lotes ao mesmo tempo — assim uma seleção grande termina em
/// uma fração do tempo. `whatsapp_only` faz a varredura enxuta (só o número).
/// Best-effort por lote.
pub fn enrich_leads(
    claude_path: &str,
    leads: &[Lead],
    whatsapp_only: bool,
) -> Result<Vec<EnrichUpdate>> {
    /// Quantos processos `claude` rodam em paralelo. Equilibra velocidade e o
    /// limite de requisições concorrentes da conta.
    const MAX_PARALLEL: usize = 4;

    let chunks: Vec<&[Lead]> = leads.chunks(6).collect();
    let mut updates: Vec<EnrichUpdate> = vec![];
    // Dispara os lotes em ondas de MAX_PARALLEL threads com escopo (sem precisar
    // clonar dados — os leads vivem na pilha do chamador durante todo o scope).
    for wave in chunks.chunks(MAX_PARALLEL) {
        let results: Vec<Vec<EnrichUpdate>> = std::thread::scope(|s| {
            let handles: Vec<_> = wave
                .iter()
                .map(|chunk| s.spawn(move || enrich_chunk(claude_path, chunk, whatsapp_only)))
                .collect();
            handles
                .into_iter()
                .map(|h| h.join().unwrap_or_default())
                .collect()
        });
        for r in results {
            updates.extend(r);
        }
    }
    Ok(updates)
}

/// Atualiza os contatos de um lead com o que o Claude descobriu. Preenche o
/// telefone só quando estava vazio (não sobrescreve dado existente); WhatsApp e
/// site são gravados quando encontrados.
pub fn update_contacts(
    conn: &Connection,
    id: &str,
    phone: Option<&str>,
    whatsapp: Option<&str>,
    website: Option<&str>,
) -> Result<()> {
    if let Some(p) = phone {
        conn.execute(
            "UPDATE leads SET phone = ?2 WHERE id = ?1 AND (phone IS NULL OR phone = '')",
            params![id, p],
        )?;
    }
    if let Some(w) = whatsapp {
        conn.execute("UPDATE leads SET whatsapp = ?2 WHERE id = ?1", params![id, w])?;
    }
    if let Some(s) = website {
        conn.execute("UPDATE leads SET website = ?2 WHERE id = ?1", params![id, s])?;
    }
    Ok(())
}

/// Redes/franquias nacionais conhecidas (nome → site oficial). O foco do produto
/// são PEQUENAS e MÉDIAS empresas; estas redes já têm site e são filtradas.
const CHAINS: &[(&str, &str)] = &[
    ("smart fit", "https://www.smartfit.com.br"),
    ("smartfit", "https://www.smartfit.com.br"),
    ("selfit", "https://www.selfitacademias.com.br"),
    ("bluefit", "https://www.bluefit.com.br"),
    ("bodytech", "https://www.bodytech.com.br"),
    ("bio ritmo", "https://www.bioritmo.com.br"),
    ("bioritmo", "https://www.bioritmo.com.br"),
    ("mcdonald", "https://www.mcdonalds.com.br"),
    ("burger king", "https://www.burgerking.com.br"),
    ("subway", "https://www.subway.com"),
    ("bob's", "https://www.bobs.com.br"),
    ("bobs", "https://www.bobs.com.br"),
    ("habib", "https://www.habibs.com.br"),
    ("giraffas", "https://www.giraffas.com.br"),
    ("spoleto", "https://www.spoleto.com.br"),
    ("starbucks", "https://www.starbucks.com.br"),
    ("drogasil", "https://www.drogasil.com.br"),
    ("droga raia", "https://www.drogaraia.com.br"),
    ("drogaraia", "https://www.drogaraia.com.br"),
    ("pague menos", "https://www.paguemenos.com.br"),
    ("cobasi", "https://www.cobasi.com.br"),
    ("petz", "https://www.petz.com.br"),
    ("carrefour", "https://www.carrefour.com.br"),
    ("assaí", "https://www.assai.com.br"),
    ("assai", "https://www.assai.com.br"),
    ("atacadão", "https://www.atacadao.com.br"),
    ("atacadao", "https://www.atacadao.com.br"),
    ("pão de açúcar", "https://www.paodeacucar.com"),
];

/// Site oficial de uma rede conhecida, pelo nome.
fn chain_site(name: &str) -> Option<&'static str> {
    let n = name.to_lowercase();
    CHAINS.iter().find(|(k, _)| n.contains(k)).map(|(_, url)| *url)
}

/// É uma rede/franquia? (nome conhecido ou tag `brand` preenchida no OSM).
fn is_chain(tags: &serde_json::Value, name: &str) -> bool {
    chain_site(name).is_some()
        || tags
            .get("brand")
            .and_then(|b| b.as_str())
            .map(|s| !s.is_empty())
            .unwrap_or(false)
}

/// Resolve o site de um elemento OSM. Além das tags diretas, reconhece redes
/// conhecidas pelo nome — elas raramente têm a tag `website` no OSM, o que
/// gerava falso "sem site" para gigantes (ex.: Smart Fit).
fn resolve_website(tags: &serde_json::Value, name: &str) -> Option<String> {
    let direct = tags
        .get("website")
        .or_else(|| tags.get("contact:website"))
        .or_else(|| tags.get("brand:website"))
        .and_then(|x| x.as_str())
        .map(|s| s.to_string())
        .filter(|s| !s.is_empty());
    if direct.is_some() {
        return direct;
    }
    if let Some(url) = chain_site(name) {
        return Some(url.to_string());
    }
    if tags.get("brand").and_then(|b| b.as_str()).is_some() {
        return Some("https://www.google.com/search?q=".to_string() + &urlencoding_min(name));
    }
    None
}

/// Rótulo legível em PT para a categoria a partir das tags do OSM.
fn osm_category(tags: &serde_json::Value) -> Option<String> {
    let g = |k: &str| tags.get(k).and_then(|v| v.as_str());
    let label = match (g("amenity"), g("shop"), g("leisure"), g("tourism"), g("office")) {
        (Some("restaurant"), ..) => "Restaurante",
        (Some("fast_food"), ..) => "Lanchonete",
        (Some("bar"), ..) | (Some("pub"), ..) => "Bar",
        (Some("cafe"), ..) => "Cafeteria",
        (Some("ice_cream"), ..) => "Sorveteria",
        (Some("pharmacy"), ..) => "Farmácia",
        (Some("dentist"), ..) => "Dentista",
        (Some("clinic"), ..) => "Clínica",
        (Some("doctors"), ..) => "Consultório médico",
        (Some("hospital"), ..) => "Hospital",
        (Some("veterinary"), ..) => "Veterinária",
        (Some("school"), ..) => "Escola",
        (Some("college"), ..) | (Some("university"), ..) => "Faculdade",
        (Some("language_school"), ..) => "Escola de idiomas",
        (Some("kindergarten"), ..) => "Creche",
        (Some("driving_school"), ..) => "Autoescola",
        (Some("fuel"), ..) => "Posto de combustível",
        (Some("car_wash"), ..) => "Lava-jato",
        (_, Some("bakery"), ..) => "Padaria",
        (_, Some("confectionery"), ..) | (_, Some("pastry"), ..) => "Doceria",
        (_, Some("hairdresser"), ..) => "Salão / Barbearia",
        (_, Some("beauty"), ..) => "Estética / Beleza",
        (_, Some("optician"), ..) => "Ótica",
        (_, Some("pet"), ..) => "Petshop",
        (_, Some("supermarket"), ..) | (_, Some("convenience"), ..) => "Mercado",
        (_, Some("greengrocer"), ..) => "Hortifruti",
        (_, Some("butcher"), ..) => "Açougue",
        (_, Some("clothes"), ..) => "Loja de roupas",
        (_, Some("shoes"), ..) => "Calçados",
        (_, Some("jewelry"), ..) | (_, Some("watches"), ..) => "Joalheria",
        (_, Some("car_repair"), ..) => "Oficina",
        (_, Some("car_parts"), ..) => "Autopeças",
        (_, Some("car"), ..) => "Revenda de veículos",
        (_, Some("tyres"), ..) => "Pneus / Borracharia",
        (_, Some("furniture"), ..) => "Móveis",
        (_, Some("computer"), ..) => "Informática",
        (_, Some("mobile_phone"), ..) => "Celulares",
        (_, Some("electronics"), ..) => "Eletrônicos",
        (_, Some("florist"), ..) => "Floricultura",
        (_, Some("photo"), ..) => "Fotografia",
        (_, Some("stationery"), ..) => "Papelaria",
        (_, Some("books"), ..) => "Livraria",
        (_, Some("doityourself"), ..) | (_, Some("hardware"), ..) | (_, Some("trade"), ..) => "Material de construção",
        (_, Some("sports"), ..) => "Artigos esportivos",
        (_, Some("tattoo"), ..) => "Tatuagem",
        (_, _, Some("fitness_centre"), ..) | (_, _, Some("sports_centre"), ..) => "Academia",
        (_, _, Some("spa"), ..) => "Spa / Estética",
        (_, _, _, Some("hotel"), _) | (_, _, _, Some("guest_house"), _) => "Hotel / Pousada",
        (_, _, _, Some("hostel"), _) | (_, _, _, Some("motel"), _) => "Hospedagem",
        (.., Some("lawyer")) => "Advocacia",
        (.., Some("estate_agent")) => "Imobiliária",
        (.., Some("accountant")) => "Contabilidade",
        (.., Some("insurance")) => "Seguros",
        (.., Some("architect")) => "Arquitetura",
        (.., Some("engineer")) => "Engenharia",
        (.., Some("advertising_agency")) => "Agência de marketing",
        _ => {
            // Categorias de saúde/ofício pegas por guarda-chuva amplo (healthcare/craft).
            return g("amenity")
                .or(g("shop"))
                .or(g("leisure"))
                .or(g("office"))
                .or(g("tourism"))
                .or(g("healthcare"))
                .or(g("craft"))
                .map(|s| s.to_string());
        }
    };
    Some(label.to_string())
}

fn osm_address(tags: &serde_json::Value) -> Option<String> {
    let g = |k: &str| tags.get(k).and_then(|v| v.as_str());
    let mut parts = vec![];
    if let Some(street) = g("addr:street") {
        if let Some(num) = g("addr:housenumber") {
            parts.push(format!("{street}, {num}"));
        } else {
            parts.push(street.to_string());
        }
    }
    if let Some(s) = g("addr:suburb").or_else(|| g("addr:neighbourhood")) {
        parts.push(s.to_string());
    }
    if let Some(c) = g("addr:city") {
        parts.push(c.to_string());
    }
    if parts.is_empty() {
        None
    } else {
        Some(parts.join(" - "))
    }
}

/// Busca empresas no OpenStreetMap (Overpass), filtrando por uma bounding box
/// obtida do Nominatim. Gratuito, sem chave. Cobertura de telefone/site é menor
/// que a do Google — o sinal "sem site" é o que mais aproveitamos.
pub fn search_osm(
    query: &str,
    location: &str,
    exclude_chains: bool,
    use_ai: bool,
) -> Result<Vec<Lead>> {
    if location.trim().is_empty() {
        return Err(anyhow!("Informe a cidade para a busca gratuita (OpenStreetMap)."));
    }
    let (s, w, n, e) = nominatim_bbox(location.trim())?;
    let bbox = format!("{s},{w},{n},{e}");

    // 1) Dicionário (instantâneo). 2) Se nada casou e a IA está ligada, pede ao
    // Claude para interpretar o nicho livre. 3) Último caso: busca por nome.
    let mut tags = niche_to_tags(query.trim());
    if tags.is_empty() && use_ai {
        if let Some(path) = crate::llm::claude_cli::resolve_claude_path() {
            if let Some(ai_tags) = claude_niche_to_tags(&path, query.trim()) {
                tags = ai_tags;
            }
        }
    }
    let filters = if tags.is_empty() {
        name_regex_filters(query.trim())
    } else {
        tags_to_filters(&tags)
    };
    let body: String = filters
        .iter()
        .map(|f| format!("  {f}({bbox});\n"))
        .collect();
    let ql = format!("[out:json][timeout:30];\n(\n{body});\nout center tags 80;");

    let mut cmd = std::process::Command::new("curl");
    cmd.args([
        "-s",
        "-S",
        "--max-time",
        "45",
        "-A",
        "MegaBrain/1.0 (prospeccao)",
        "-X",
        "POST",
        "https://overpass-api.de/api/interpreter",
        "--data-urlencode",
        &format!("data={ql}"),
    ]);
    no_window(&mut cmd);
    let out = cmd
        .output()
        .map_err(|e| anyhow!("falha ao executar curl (Overpass): {e}"))?;
    let txt = String::from_utf8_lossy(&out.stdout);
    let v: serde_json::Value = serde_json::from_str(&txt)
        .map_err(|_| anyhow!("Overpass: resposta inválida (servidor ocupado? tente de novo)"))?;
    let elements = v
        .get("elements")
        .and_then(|a| a.as_array())
        .cloned()
        .unwrap_or_default();

    let text_query = format!("{} em {}", query.trim(), location.trim());
    let mut leads = vec![];
    for el in &elements {
        let tags = match el.get("tags") {
            Some(t) => t,
            None => continue,
        };
        let name = match tags.get("name").and_then(|x| x.as_str()) {
            Some(s) if !s.is_empty() => s.to_string(),
            _ => continue, // sem nome não serve como lead
        };
        // Foco em PMEs: pula redes/franquias quando o filtro está ligado.
        if exclude_chains && is_chain(tags, &name) {
            continue;
        }
        let phone = tags
            .get("phone")
            .or_else(|| tags.get("contact:phone"))
            .or_else(|| tags.get("contact:mobile"))
            .or_else(|| tags.get("mobile"))
            .and_then(|x| x.as_str())
            .map(|s| s.to_string());
        // WhatsApp: a tag explícita do OSM tem prioridade. Na falta dela, uma tag
        // `mobile`/`contact:mobile` é, por definição, um celular — tratamos como
        // sinal forte de WhatsApp (cobre até o formato antigo de 10 dígitos, que a
        // inferência por número descartaria). Por último, infere do telefone.
        let wa_tag = tags
            .get("contact:whatsapp")
            .or_else(|| tags.get("whatsapp"))
            .or_else(|| tags.get("contact:mobile"))
            .or_else(|| tags.get("mobile"))
            .and_then(|x| x.as_str());
        let whatsapp = whatsapp_link(phone.as_deref(), wa_tag);
        let website = resolve_website(tags, &name);
        let el_type = el.get("type").and_then(|t| t.as_str()).unwrap_or("node");
        let el_id = el.get("id").and_then(|i| i.as_i64()).unwrap_or(0);
        // Link do Google Maps por nome+cidade — ajuda você a localizar/verificar.
        let maps_url = Some(format!(
            "https://www.google.com/maps/search/?api=1&query={}",
            urlencoding_min(&format!("{name} {}", location.trim()))
        ));
        leads.push(Lead {
            id: Uuid::new_v4().to_string(),
            place_id: format!("osm-{el_type}-{el_id}"),
            name,
            category: osm_category(tags),
            address: osm_address(tags),
            phone,
            whatsapp,
            website,
            rating: None,
            user_ratings: None,
            maps_url,
            status: "novo".to_string(),
            message: None,
            search_query: Some(text_query.clone()),
            created_at: now(),
            requested_at: None,
        });
    }
    Ok(leads)
}

/// Codificação de URL mínima (espaços e poucos caracteres) — suficiente para
/// montar a query de busca do Google Maps.
fn urlencoding_min(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b' ' => out.push_str("%20"),
            b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

/// Cria um lead local (origem não-Google), com `place_id` gerado.
fn local_lead(
    name: &str,
    category: &str,
    address: &str,
    phone: Option<&str>,
    website: Option<&str>,
    rating: f64,
    user_ratings: i64,
    query: &str,
) -> Lead {
    Lead {
        id: Uuid::new_v4().to_string(),
        place_id: format!("local-{}", Uuid::new_v4()),
        name: name.to_string(),
        category: Some(category.to_string()),
        address: Some(address.to_string()),
        phone: phone.map(|s| s.to_string()),
        whatsapp: whatsapp_link(phone, None),
        website: website.map(|s| s.to_string()),
        rating: Some(rating),
        user_ratings: Some(user_ratings),
        maps_url: None,
        status: "novo".to_string(),
        message: None,
        search_query: Some(query.to_string()),
        created_at: now(),
        requested_at: None,
    }
}

/// Semeia alguns leads de exemplo (alguns SEM site = quentes) para testar o
/// fluxo completo sem a chave da Places API. Retorna quantos foram inseridos.
pub fn seed_examples(conn: &Connection) -> Result<usize> {
    let q = "academias em Goiânia (exemplo)";
    let examples = vec![
        local_lead(
            "Academia Corpo & Forma",
            "Academia",
            "Av. T-9, 1234 - Setor Bueno, Goiânia",
            Some("(62) 99876-5432"),
            None, // SEM site — lead quente
            4.8,
            312,
            q,
        ),
        local_lead(
            "Studio Pilates Vida",
            "Studio de Pilates",
            "R. 90, 567 - Setor Sul, Goiânia",
            Some("(62) 98123-4567"),
            None, // SEM site — lead quente
            4.9,
            87,
            q,
        ),
        local_lead(
            "CrossFit Centro",
            "Box de CrossFit",
            "Av. 85, 890 - Setor Marista, Goiânia",
            Some("(62) 99111-2233"),
            Some("https://crossfitcentro.com.br"),
            4.6,
            145,
            q,
        ),
        local_lead(
            "Barbearia do Zé",
            "Barbearia",
            "R. 1012, 45 - Setor Oeste, Goiânia",
            Some("(62) 98555-7788"),
            None, // SEM site — lead quente
            4.7,
            203,
            q,
        ),
        local_lead(
            "Clínica Odonto Sorriso",
            "Clínica Odontológica",
            "Av. Anhanguera, 4500 - Centro, Goiânia",
            Some("(62) 3222-9090"),
            Some("https://odontosorriso.com"),
            4.5,
            64,
            q,
        ),
        local_lead(
            "Petshop Amigo Fiel",
            "Petshop",
            "R. C-105, 78 - Jardim América, Goiânia",
            Some("(62) 99344-1100"),
            None, // SEM site — lead quente
            4.8,
            156,
            q,
        ),
    ];
    let mut n = 0;
    for lead in &examples {
        upsert_lead(conn, lead)?;
        n += 1;
    }
    Ok(n)
}

#[cfg(test)]
mod tests {
    use super::osm_filters;

    fn has(filters: &[String], needle: &str) -> bool {
        filters.iter().any(|f| f.contains(needle))
    }

    #[test]
    fn termos_amplos_viram_categorias() {
        // "atendimento médico" (com acento e plural) entende saúde, não cai em regex de nome.
        let med = osm_filters("Atendimento médico");
        assert!(has(&med, "\"amenity\"=\"clinic\""));
        assert!(has(&med, "\"amenity\"=\"doctors\""));
        assert!(has(&med, "\"healthcare\""));
        assert!(!has(&med, "\"name\""));

        // "varejo" / "comércio" = qualquer loja (guarda-chuva amplo).
        assert!(has(&osm_filters("varejo"), "node[\"shop\"]"));
        assert!(has(&osm_filters("comércio"), "node[\"shop\"]"));

        // "alimentação" cobre restaurante + lanchonete + café.
        let food = osm_filters("alimentação");
        assert!(has(&food, "\"amenity\"=\"restaurant\""));
        assert!(has(&food, "\"amenity\"=\"fast_food\""));

        // "advocacia" e "contabilidade".
        assert!(has(&osm_filters("advocacia"), "\"office\"=\"lawyer\""));
        assert!(has(&osm_filters("contabilidade"), "\"office\"=\"accountant\""));

        // "pequenas empresas" abre o guarda-chuva geral (lojas + escritórios + ofícios).
        let pme = osm_filters("pequenas empresas");
        assert!(has(&pme, "node[\"shop\"]"));
        assert!(has(&pme, "node[\"office\"]"));
    }

    #[test]
    fn especifico_nao_vira_guarda_chuva() {
        // "loja de roupas" contém "loja", mas o específico (roupas) deve vencer:
        // só roupas, não TODA loja.
        let roupas = osm_filters("loja de roupas");
        assert!(has(&roupas, "\"shop\"=\"clothes\""));
        assert!(!has(&roupas, "node[\"shop\"]"));

        // "barbearia" não pode disparar a regra de "bar".
        let barb = osm_filters("barbearia");
        assert!(has(&barb, "\"shop\"=\"hairdresser\""));
        assert!(!has(&barb, "\"amenity\"=\"bar\""));

        // "academia" continua funcionando como antes.
        assert!(has(&osm_filters("academia"), "\"leisure\"=\"fitness_centre\""));
    }

    #[test]
    fn sem_correspondencia_cai_para_nome() {
        let f = osm_filters("xyzqualquercoisa");
        assert!(has(&f, "\"name\""));
    }

    #[test]
    fn whatsapp_so_para_celular() {
        use super::whatsapp_link;
        // Celular (DDD + 9 + 8 dígitos) → vira link wa.me com 55 na frente.
        assert_eq!(
            whatsapp_link(Some("(62) 99876-5432"), None).as_deref(),
            Some("https://wa.me/5562998765432")
        );
        // Fixo (8 dígitos) → sem WhatsApp.
        assert_eq!(whatsapp_link(Some("(62) 3222-9090"), None), None);
        // Já com código do país.
        assert_eq!(
            whatsapp_link(Some("+55 62 98123-4567"), None).as_deref(),
            Some("https://wa.me/5562981234567")
        );
        // Sem telefone.
        assert_eq!(whatsapp_link(None, None), None);
        // Tag explícita do OSM vence (mesmo formato curto).
        assert_eq!(
            whatsapp_link(Some("(62) 3222-9090"), Some("62 99999-0000")).as_deref(),
            Some("https://wa.me/5562999990000")
        );
    }

    #[test]
    fn json_str_aceita_numero() {
        use super::json_str;
        // O Claude às vezes devolve o WhatsApp/telefone como NÚMERO JSON — não pode sumir.
        let v: serde_json::Value =
            serde_json::json!({ "whatsapp": 62999998888i64, "phone": "(62) 3222-9090", "x": null });
        assert_eq!(json_str(&v, "whatsapp").as_deref(), Some("62999998888"));
        assert_eq!(json_str(&v, "phone").as_deref(), Some("(62) 3222-9090"));
        assert_eq!(json_str(&v, "x"), None); // null → None
        assert_eq!(json_str(&v, "ausente"), None);
    }

    #[test]
    fn lead_do_claude_infere_whatsapp_de_numero() {
        use super::lead_from_claude_json;
        // WhatsApp veio como número e telefone ausente → ainda assim vira link.
        let it: serde_json::Value = serde_json::json!({
            "name": "Pizzaria Teste",
            "whatsapp": 62998887777i64,
            "website": null,
        });
        let lead = lead_from_claude_json(&it, "pizzaria em Goiânia", "Goiânia").unwrap();
        assert_eq!(lead.whatsapp.as_deref(), Some("https://wa.me/5562998887777"));
    }
}
