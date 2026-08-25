//! Segredos guardados no **cofre de credenciais do SO** (Windows Credential
//! Manager / Keychain / Secret Service) — nunca em texto puro no banco.
//!
//! Usado para a chave de API própria (Anthropic), quando o usuário escolhe o
//! backend "minha API" em vez de pilotar o Claude Code. A chave de assinatura do
//! Claude Code NUNCA passa por aqui — o app jamais a extrai ou reutiliza.

use anyhow::Result;
use keyring::Entry;

const SERVICE: &str = "com.megabrain.app";
const API_KEY_USER: &str = "anthropic_api_key";
const PLACES_KEY_USER: &str = "google_places_api_key";

fn entry() -> Result<Entry> {
    Ok(Entry::new(SERVICE, API_KEY_USER)?)
}

fn entry_for(user: &str) -> Result<Entry> {
    Ok(Entry::new(SERVICE, user)?)
}

pub fn set_api_key(key: &str) -> Result<()> {
    entry()?.set_password(key)?;
    Ok(())
}

pub fn get_api_key() -> Option<String> {
    entry().ok().and_then(|e| e.get_password().ok())
}

pub fn clear_api_key() -> Result<()> {
    if let Ok(e) = entry() {
        // Ignora "não encontrado": o objetivo (não haver chave) já está atingido.
        let _ = e.delete_credential();
    }
    Ok(())
}

// --- Chave da Google Places API (prospecção) ---

pub fn set_places_key(key: &str) -> Result<()> {
    entry_for(PLACES_KEY_USER)?.set_password(key)?;
    Ok(())
}

pub fn get_places_key() -> Option<String> {
    entry_for(PLACES_KEY_USER).ok().and_then(|e| e.get_password().ok())
}

pub fn clear_places_key() -> Result<()> {
    if let Ok(e) = entry_for(PLACES_KEY_USER) {
        let _ = e.delete_credential();
    }
    Ok(())
}
