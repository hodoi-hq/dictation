use std::borrow::Cow;

use tauri::{Emitter, Window};
use tauri_plugin_oauth::OauthConfig;
use url::Url;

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
    tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_oauth::init())
        .invoke_handler(tauri::generate_handler![
            start_oauth_loopback,
            youtube::ensure_default_vault,
            youtube::yt_dlp_status,
            youtube::ensure_yt_dlp,
            youtube::import_youtube_to_vault,
        ])
        .run(tauri::generate_context!())
        .expect("error while running HODOI Dictation");
}
