use std::borrow::Cow;

use tauri::{Emitter, Window};
use tauri_plugin_oauth::OauthConfig;
use url::Url;

mod ai_translate;
mod storage;
mod youtube;

const OAUTH_RESPONSE_HTML: &str = r#"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>HODOI Dictation Sign-in</title>
</head>
<body>
<p>You can close this window and return to HODOI Dictation.</p>
</body>
</html>"#;

#[tauri::command]
async fn start_oauth_loopback(window: Window) -> Result<u16, String> {
    let config = OauthConfig {
        response: Some(Cow::Borrowed(OAUTH_RESPONSE_HTML)),
        ..Default::default()
    };

    tauri_plugin_oauth::start_with_config(config, move |url| {
        let mut payload = serde_json::Map::new();
        if let Ok(parsed) = Url::parse(&url) {
            for (key, value) in parsed.query_pairs() {
                if matches!(&*key, "code" | "state" | "error") {
                    payload.insert(
                        key.into_owned(),
                        serde_json::Value::String(value.into_owned()),
                    );
                }
            }
        }
        let _ = window.emit("oauth://callback", serde_json::Value::Object(payload));
    })
    .map_err(|err| err.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_oauth::init())
        .plugin(tauri_plugin_process::init());

    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());

    builder
        .invoke_handler(tauri::generate_handler![
            start_oauth_loopback,
            ai_translate::get_ai_translation_config,
            ai_translate::save_ai_translation_config,
            ai_translate::test_ai_translation_config,
            youtube::import_youtube_to_vault,
            youtube::delete_vault_item_files,
            storage::get_storage_info,
            storage::list_managed_vaults,
            storage::create_managed_vault,
            storage::delete_managed_vault,
            storage::set_vaults_dir,
            storage::open_folder_in_file_manager,
            storage::export_vault_zip,
            storage::import_vault_zip,
        ])
        .run(tauri::generate_context!())
        .expect("error while running HODOI Dictation");
}
