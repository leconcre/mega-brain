//! Mega Brain — backend Tauri. Sobe o banco local, registra os comandos e
//! gerencia o estado global da aplicação.

mod agents;
mod commands;
mod graph;
mod llm;
mod mcp;
mod prospect;
mod runner;
mod secrets;
mod session;
mod stt;
mod store;
mod usage_api;
mod vault;
mod voice;

use commands::AppState;
use std::sync::Arc;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            // Banco local em %APPDATA%/com.megabrain.app/megabrain.db
            let dir = app
                .path()
                .app_data_dir()
                .expect("não consegui resolver o diretório de dados do app");
            std::fs::create_dir_all(&dir).ok();
            let conn = rusqlite::Connection::open(dir.join("megabrain.db"))
                .expect("não consegui abrir o banco de dados");
            store::init(&conn).expect("não consegui inicializar o banco de dados");

            let state = AppState::new(conn);
            // Gerencia SessionManager e ProcRunner separadamente para as tasks
            // poderem removê-los do estado quando terminam.
            app.manage::<Arc<session::SessionManager>>(state.sessions.clone());
            app.manage::<Arc<runner::ProcRunner>>(state.runner.clone());
            app.manage::<Arc<voice::VoiceManager>>(state.voice.clone());
            app.manage(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::check_claude,
            commands::list_conversations,
            commands::get_conversation,
            commands::create_conversation,
            commands::delete_conversation,
            commands::rename_conversation,
            commands::send_message,
            commands::stop_turn,
            commands::approve_continue,
            commands::respond_permission,
            commands::is_turn_running,
            commands::search_messages,
            commands::list_turn_changes,
            commands::revert_last_turn,
            commands::usage_summary,
            commands::usage_windows,
            commands::fetch_official_usage,
            commands::get_settings,
            commands::set_setting,
            commands::export_conversation_now,
            commands::save_text_file,
            commands::list_vault_notes,
            commands::list_agents,
            commands::save_agent,
            commands::delete_agent,
            commands::seed_default_agents,
            commands::list_skills,
            commands::save_skill,
            commands::delete_skill,
            commands::seed_default_skills,
            commands::start_process,
            commands::stop_process,
            commands::list_processes,
            commands::open_in_terminal,
            commands::open_path,
            commands::list_desktop_extensions,
            commands::set_extension_enabled,
            commands::set_extension_config,
            commands::list_mcp_connectors,
            commands::list_native_capabilities,
            commands::set_native_capability,
            commands::list_audit_log,
            commands::clear_audit_log,
            commands::set_api_key,
            commands::api_key_status,
            commands::clear_api_key,
            commands::voice_start,
            commands::voice_send,
            commands::voice_stop,
            commands::transcribe_audio,
            commands::stt_key_status,
            commands::voice_running,
            commands::vault_graph,
            commands::list_leads,
            commands::update_lead_status,
            commands::update_lead_message,
            commands::update_lead_requested,
            commands::delete_lead,
            commands::clear_leads,
            commands::seed_example_leads,
            commands::search_places,
            commands::enrich_leads_ai,
            commands::set_places_key,
            commands::places_key_status,
            commands::clear_places_key,
        ])
        .run(tauri::generate_context!())
        .expect("erro fatal ao iniciar o Mega Brain");
}
