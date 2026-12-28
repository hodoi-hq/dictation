use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager, Window};
use tokio::process::Command;
use url::Url;

const YT_DLP_RELEASE_BASE: &str = "https://github.com/yt-dlp/yt-dlp/releases/latest/download";
const QUICKJS_RELEASE_BASE: &str = "https://github.com/quickjs-ng/quickjs/releases/download/v0.19.0";
const NO_CAPTIONS_ERROR: &str = "This YouTube video has no English or Chinese subtitles/captions available. Choose a video with captions (CC) or add an .srt file manually.";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct YtDlpStatus {
    pub installed: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    pub source: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct YoutubeImportResult {
    pub id: String,
    pub title: String,
    pub audio_file: String,
    pub subtitle_file: String,
    pub language: String,
    pub subtitle_source: String,
}

struct TempDirGuard(PathBuf);

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn platform_managed_binary_name() -> &'static str {
    #[cfg(target_os = "windows")]
    {
        "yt-dlp.exe"
    }
    #[cfg(target_os = "macos")]
    {
        "yt-dlp_macos"
    }
    #[cfg(all(target_os = "linux", target_arch = "aarch64"))]
    {
        "yt-dlp_linux_aarch64"
    }
    #[cfg(all(target_os = "linux", not(target_arch = "aarch64")))]
    {
        "yt-dlp"
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    {
        "yt-dlp"
    }
}

fn platform_release_asset_name() -> &'static str {
    #[cfg(target_os = "windows")]
    {
        "yt-dlp.exe"
    }
    #[cfg(target_os = "macos")]
    {
        "yt-dlp_macos"
    }
    #[cfg(all(target_os = "linux", target_arch = "aarch64"))]
    {
        "yt-dlp_linux_aarch64"
    }
    #[cfg(all(target_os = "linux", not(target_arch = "aarch64")))]
    {
        "yt-dlp_linux"
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    {
        "yt-dlp"
    }
}

fn platform_quickjs_asset() -> Option<(&'static str, &'static str, &'static str)> {
    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    {
        Some((
            "qjs.exe",
            "qjs-windows-x86_64.exe",
            "b1315b129faab4fd7fa466946289f33446917476e86cbb5ad523124318e6628c",
        ))
    }
    #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
    {
        Some((
            "qjs",
            "qjs-darwin-arm64",
            "7d5cb645b74e3c3f69b5b3b1c0467851d8d6e597c6edff12f60492a5af09e662",
        ))
    }
    #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
    {
        Some((
            "qjs",
            "qjs-darwin-x86_64",
            "e1238931b00aa6957cd47d87708d01004c316be42e35bc973e54b519f75ea0a1",
        ))
    }
    #[cfg(all(target_os = "linux", target_arch = "aarch64"))]
    {
        Some((
            "qjs",
            "qjs-linux-aarch64",
            "c2169b136a273bd2663285eced4f6a192ed2d1786bc29e3e24b723dbd4ddbf12",
        ))
    }
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    {
        Some((
            "qjs",
            "qjs-linux-x86_64",
            "a3ccc5e977de30b9441a9100fa07479f2e307330d9df6cd62dec0ea7e14393cb",
        ))
    }
    #[cfg(not(any(
        all(target_os = "windows", target_arch = "x86_64"),
        all(target_os = "macos", target_arch = "aarch64"),
        all(target_os = "macos", target_arch = "x86_64"),
        all(target_os = "linux", target_arch = "aarch64"),
        all(target_os = "linux", target_arch = "x86_64"),
    )))]
    {
        None
    }
}

fn parse_node_major(version_output: &str) -> Option<u32> {
    let trimmed = version_output.trim().trim_start_matches('v');
    trimmed.split('.').next()?.parse::<u32>().ok()
}

async fn check_command_ok(program: &std::ffi::OsStr, arg: &str) -> Option<String> {
    let mut cmd = Command::new(program);
    cmd.arg(arg);
    manage_command(&mut cmd);
    let output = cmd.output().await.ok()?;
    if !output.status.success() {
        return None;
    }
    Some(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

async fn ensure_js_runtime(app: &AppHandle, window: &Window) -> Result<String, String> {
    let tools = tools_dir(app)?;
    if let Some((managed_name, _, _)) = platform_quickjs_asset() {
        let managed_qjs = tools.join(managed_name);
        if managed_qjs.exists() && check_command_ok(managed_qjs.as_os_str(), "--version").await.is_some() {
            return Ok(format!("quickjs:{}", managed_qjs.to_string_lossy()));
        }
    }

    if check_command_ok(std::ffi::OsStr::new("deno"), "--version").await.is_some() {
        return Ok("deno".to_string());
    }
    if let Some(ver) = check_command_ok(std::ffi::OsStr::new("node"), "-v").await {
        if parse_node_major(&ver).is_some_and(|major| major >= 22) {
            return Ok("node".to_string());
        }
    }
    if check_command_ok(std::ffi::OsStr::new("qjs"), "--version").await.is_some() {
        return Ok("quickjs".to_string());
    }

    let (managed_name, asset_name, expected_sha256) = platform_quickjs_asset().ok_or_else(|| {
        "No supported JavaScript runtime found for yt-dlp on this platform.".to_string()
    })?;

    emit_progress(
        window,
        "downloading_tool",
        "Downloading QuickJS runtime (verified with SHA-256)...",
    );

    tokio::fs::create_dir_all(&tools)
        .await
        .map_err(|e| format!("Failed to create tools directory: {e}"))?;

    let client = reqwest::Client::builder()
        .user_agent("hodoi-dictation/0.1")
        .build()
        .map_err(|e| format!("Failed to build HTTP client: {e}"))?;

    let asset_url = format!("{QUICKJS_RELEASE_BASE}/{asset_name}");
    let bytes = client
        .get(&asset_url)
        .send()
        .await
        .map_err(|e| format!("Failed to download QuickJS runtime: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Failed to download QuickJS runtime: {e}"))?
        .bytes()
        .await
        .map_err(|e| format!("Failed to read QuickJS download: {e}"))?;

    let actual = hex::encode(Sha256::digest(&bytes));
    if actual != expected_sha256 {
        return Err(format!(
            "QuickJS SHA-256 verification failed (expected {expected_sha256}, got {actual})"
        ));
    }

    let final_path = tools.join(managed_name);
    let unique = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let temp_path = tools.join(format!(".qjs-{}-{unique}.tmp", std::process::id()));

    if let Err(e) = tokio::fs::write(&temp_path, &bytes).await {
        let _ = tokio::fs::remove_file(&temp_path).await;
        return Err(format!("Failed to write QuickJS binary: {e}"));
    }

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Err(e) = std::fs::set_permissions(&temp_path, std::fs::Permissions::from_mode(0o755)) {
            let _ = tokio::fs::remove_file(&temp_path).await;
            return Err(format!("Failed to make QuickJS executable: {e}"));
        }
    }

    if final_path.exists() {
        let _ = tokio::fs::remove_file(&final_path).await;
    }
    if let Err(e) = tokio::fs::rename(&temp_path, &final_path).await {
        let _ = tokio::fs::remove_file(&temp_path).await;
        return Err(format!("Failed to install QuickJS runtime: {e}"));
    }

    if check_command_ok(final_path.as_os_str(), "--version").await.is_none() {
        let _ = tokio::fs::remove_file(&final_path).await;
        return Err("Installed QuickJS runtime failed health check.".to_string());
    }

    Ok(format!("quickjs:{}", final_path.to_string_lossy()))
}

fn manage_command(cmd: &mut Command) {
    #[cfg(windows)]
    {
        cmd.creation_flags(0x08000000);
    }
    #[cfg(not(windows))]
    {
        let _ = cmd;
    }
}

fn tools_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let data_dir = app
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("Failed to resolve app data directory: {e}"))?;
    Ok(data_dir.join("tools"))
}

fn managed_binary_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(tools_dir(app)?.join(platform_managed_binary_name()))
}

async fn run_version(program: &std::ffi::OsStr) -> Result<String, String> {
    let mut cmd = Command::new(program);
    cmd.arg("--version");
    manage_command(&mut cmd);
    let output = cmd
        .output()
        .await
        .map_err(|e| format!("Failed to run yt-dlp: {e}"))?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

async fn detect_yt_dlp(app: &AppHandle) -> Result<YtDlpStatus, String> {
    let managed_path = managed_binary_path(app)?;
    if managed_path.exists() {
        if let Ok(version) = run_version(managed_path.as_os_str()).await {
            return Ok(YtDlpStatus {
                installed: true,
                path: Some(managed_path.to_string_lossy().into_owned()),
                version: Some(version),
                source: Some("managed".to_string()),
            });
        }
    }

    match run_version(std::ffi::OsStr::new("yt-dlp")).await {
        Ok(version) => Ok(YtDlpStatus {
            installed: true,
            path: Some("yt-dlp".to_string()),
            version: Some(version),
            source: Some("system".to_string()),
        }),
        Err(_) => Ok(YtDlpStatus {
            installed: false,
            path: None,
            version: None,
            source: None,
        }),
    }
}

fn parse_checksum(sums: &str, asset_name: &str) -> Option<String> {
    for line in sums.lines() {
        let tokens: Vec<&str> = line.split_whitespace().collect();
        if tokens.len() < 2 {
            continue;
        }
        let matches_asset = tokens
            .iter()
            .any(|token| *token == asset_name || token.trim_start_matches('*') == asset_name);
        if !matches_asset {
            continue;
        }
        if let Some(hash) = tokens.iter().find(|token| {
            token.len() == 64 && token.chars().all(|c| c.is_ascii_hexdigit())
        }) {
            return Some(hash.to_ascii_lowercase());
        }
    }
    None
}

#[tauri::command]
pub fn ensure_default_vault(app: AppHandle) -> Result<String, String> {
    let data_dir = app
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("Failed to resolve app data directory: {e}"))?;
    let vault_dir = data_dir.join("vaults").join("default_vault");
    std::fs::create_dir_all(&vault_dir)
        .map_err(|e| format!("Failed to create default vault folder: {e}"))?;
    Ok(vault_dir.to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn yt_dlp_status(app: AppHandle) -> Result<YtDlpStatus, String> {
    detect_yt_dlp(&app).await
}

#[tauri::command]
pub async fn ensure_yt_dlp(app: AppHandle, force_update: bool) -> Result<YtDlpStatus, String> {
    let current = detect_yt_dlp(&app).await?;
    if current.installed && !force_update {
        return Ok(current);
    }

    let tools = tools_dir(&app)?;
    tokio::fs::create_dir_all(&tools)
        .await
        .map_err(|e| format!("Failed to create tools directory: {e}"))?;

    let asset_name = platform_release_asset_name();
    let checksum_url = format!("{YT_DLP_RELEASE_BASE}/SHA2-256SUMS");
    let asset_url = format!("{YT_DLP_RELEASE_BASE}/{asset_name}");

    let client = reqwest::Client::builder()
        .user_agent("hodoi-dictation/0.1")
        .build()
        .map_err(|e| format!("Failed to build HTTP client: {e}"))?;

    let sums = client
        .get(&checksum_url)
        .send()
        .await
        .map_err(|e| format!("Failed to download yt-dlp checksums: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Failed to download yt-dlp checksums: {e}"))?
        .text()
        .await
        .map_err(|e| format!("Failed to read yt-dlp checksums: {e}"))?;

    let expected = parse_checksum(&sums, asset_name).ok_or_else(|| {
        format!("SHA-256 checksum for {asset_name} was not found in SHA2-256SUMS")
    })?;

    let bytes = client
        .get(&asset_url)
        .send()
        .await
        .map_err(|e| format!("Failed to download yt-dlp: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Failed to download yt-dlp: {e}"))?
        .bytes()
        .await
        .map_err(|e| format!("Failed to read yt-dlp download: {e}"))?;

    let actual = hex::encode(Sha256::digest(&bytes));
    if actual.len() != 64 || expected.len() != 64 || actual != expected {
        return Err(format!(
            "yt-dlp SHA-256 verification failed (expected {expected}, got {actual})"
        ));
    }

    let final_path = tools.join(platform_managed_binary_name());
    let unique = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let temp_path = tools.join(format!(".yt-dlp-{}-{unique}.tmp", std::process::id()));

    if let Err(e) = tokio::fs::write(&temp_path, &bytes).await {
        let _ = tokio::fs::remove_file(&temp_path).await;
        return Err(format!("Failed to write yt-dlp binary: {e}"));
    }

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Err(e) = std::fs::set_permissions(&temp_path, std::fs::Permissions::from_mode(0o755)) {
            let _ = tokio::fs::remove_file(&temp_path).await;
            return Err(format!("Failed to make yt-dlp executable: {e}"));
        }
    }

    if final_path.exists() {
        let _ = tokio::fs::remove_file(&final_path).await;
    }

    if let Err(e) = tokio::fs::rename(&temp_path, &final_path).await {
        let _ = tokio::fs::remove_file(&temp_path).await;
        return Err(format!("Failed to install yt-dlp: {e}"));
    }

    let version = match run_version(final_path.as_os_str()).await {
        Ok(version) => version,
        Err(e) => {
            let _ = tokio::fs::remove_file(&final_path).await;
            return Err(format!("Installed yt-dlp failed to run: {e}"));
        }
    };

    Ok(YtDlpStatus {
        installed: true,
        path: Some(final_path.to_string_lossy().into_owned()),
        version: Some(version),
        source: Some("managed".to_string()),
    })
}

fn is_valid_video_id(id: &str) -> bool {
    id.len() == 11
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn extract_youtube_video_id(url: &str) -> Option<String> {
    let trimmed = url.trim();
    if trimmed.is_empty() || trimmed.chars().any(char::is_whitespace) {
        return None;
    }
    let candidate = if trimmed.contains("://") {
        trimmed.to_string()
    } else {
        format!("https://{trimmed}")
    };
    let parsed = Url::parse(&candidate).ok()?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return None;
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return None;
    }

    let host = parsed.host_str()?.to_ascii_lowercase();
    let host = host.strip_prefix("www.").unwrap_or(&host);
    let id = if host == "youtu.be" {
        let mut segments = parsed.path_segments()?;
        segments.next()?.to_string()
    } else if host == "youtube.com" || host == "m.youtube.com" {
        if parsed.path() == "/watch" {
            parsed
                .query_pairs()
                .find(|(key, _)| key == "v")
                .map(|(_, value)| value.into_owned())?
        } else {
            let mut segments = parsed.path_segments()?;
            match segments.next() {
                Some("shorts") | Some("embed") | Some("v") => segments.next()?.to_string(),
                _ => return None,
            }
        }
    } else {
        return None;
    };

    if is_valid_video_id(&id) {
        Some(id)
    } else {
        None
    }
}

fn sanitize_slug(title: &str, video_id: &str) -> String {
    let mut slug = String::new();
    let mut last_was_hyphen = false;
    for ch in title.chars() {
        if ch.is_ascii_alphanumeric() {
            if slug.len() >= 48 {
                break;
            }
            slug.push(ch.to_ascii_lowercase());
            last_was_hyphen = false;
        } else if !last_was_hyphen && !slug.is_empty() {
            if slug.len() >= 48 {
                break;
            }
            slug.push('-');
            last_was_hyphen = true;
        }
    }
    while slug.ends_with('-') {
        slug.pop();
    }
    if slug.is_empty() {
        slug.push_str("video");
    }
    format!("{slug}_{video_id}")
}

fn language_codes(language: &str) -> &'static [&'static str] {
    if language == "zh" {
        &["zh-Hans", "zh-CN", "zh", "zh-Hant", "zh-TW"]
    } else {
        &["en", "en-US", "en-GB", "en-orig"]
    }
}

fn has_track(map: &serde_json::Map<String, Value>, key: &str) -> bool {
    match map.get(key) {
        Some(Value::Null) | None => false,
        Some(Value::Array(items)) => !items.is_empty(),
        Some(_) => true,
    }
}

fn find_track(
    map: &serde_json::Map<String, Value>,
    language: &str,
) -> Option<String> {
    for code in language_codes(language) {
        if has_track(map, code) {
            return Some((*code).to_string());
        }
    }
    let prefix = format!("{language}-");
    let mut keys: Vec<String> = map
        .keys()
        .filter(|key| key.as_str() == language || key.starts_with(&prefix))
        .filter(|key| has_track(map, key.as_str()))
        .cloned()
        .collect();
    keys.sort();
    keys.into_iter().next()
}

fn select_subtitle_track(
    subtitles: &Value,
    auto_captions: &Value,
    lang_pref: &str,
) -> Option<(String, bool, String)> {
    let empty = serde_json::Map::new();
    let subs = subtitles.as_object().unwrap_or(&empty);
    let autos = auto_captions.as_object().unwrap_or(&empty);

    let pick_for_language = |language: &str| -> Option<(String, bool, String)> {
        let detected = if language == "zh" { "chinese" } else { "english" };
        if let Some(code) = find_track(subs, language) {
            return Some((code, false, detected.to_string()));
        }
        if let Some(code) = find_track(autos, language) {
            return Some((code, true, detected.to_string()));
        }
        None
    };

    match lang_pref {
        "en" => pick_for_language("en"),
        "zh" => pick_for_language("zh"),
        _ => {
            for language in ["en", "zh"] {
                if let Some(code) = find_track(subs, language) {
                    return Some((
                        code,
                        false,
                        if language == "zh" { "chinese" } else { "english" }.to_string(),
                    ));
                }
            }
            for language in ["en", "zh"] {
                if let Some(code) = find_track(autos, language) {
                    return Some((
                        code,
                        true,
                        if language == "zh" { "chinese" } else { "english" }.to_string(),
                    ));
                }
            }
            None
        }
    }
}

fn clean_subtitle_line(line: &str) -> String {
    let mut stripped = String::with_capacity(line.len());
    let mut in_angle = false;
    let mut in_brace = false;
    for ch in line.chars() {
        if in_angle {
            if ch == '>' {
                in_angle = false;
            }
            continue;
        }
        if in_brace {
            if ch == '}' {
                in_brace = false;
            }
            continue;
        }
        match ch {
            '<' => in_angle = true,
            '{' => in_brace = true,
            _ => stripped.push(ch),
        }
    }

    let decoded = stripped
        .replace("&nbsp;", " ")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&amp;", "&");

    decoded.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn parse_time_token(token: &str) -> Option<u64> {
    let cleaned = token.trim();
    if cleaned.is_empty() {
        return None;
    }
    let (main, millis_str) = match cleaned.rfind(|c| c == ',' || c == '.') {
        Some(index) => (&cleaned[..index], &cleaned[index + 1..]),
        None => (cleaned, "0"),
    };
    let millis = if millis_str.len() == 1 {
        millis_str.parse::<u64>().ok()? * 100
    } else if millis_str.len() == 2 {
        millis_str.parse::<u64>().ok()? * 10
    } else {
        millis_str[..millis_str.len().min(3)].parse::<u64>().ok()?
    };

    let parts: Vec<&str> = main.split(':').collect();
    let (hours, minutes, seconds) = match parts.as_slice() {
        [h, m, s] => (h.parse::<u64>().ok()?, m.parse::<u64>().ok()?, s.parse::<u64>().ok()?),
        [m, s] => (0, m.parse::<u64>().ok()?, s.parse::<u64>().ok()?),
        _ => return None,
    };
    Some(((hours * 3600 + minutes * 60 + seconds) * 1000) + millis)
}

fn parse_time_line(line: &str) -> Option<(u64, u64)> {
    let mut parts = line.split("-->");
    let start = parse_time_token(parts.next()?)?;
    let end_part = parts.next()?;
    let end_token = end_part.split_whitespace().next()?;
    let end = parse_time_token(end_token)?;
    Some((start, end.max(start)))
}

#[derive(Clone)]
struct RawCleanCue {
    start: u64,
    end: u64,
    lines: Vec<String>,
}

fn text_is_prefix(prefix_text: &str, full_text: &str) -> bool {
    if full_text.starts_with(prefix_text) {
        return true;
    }
    let compact_prefix: String = prefix_text.chars().filter(|c| !c.is_whitespace()).collect();
    let compact_full: String = full_text.chars().filter(|c| !c.is_whitespace()).collect();
    !compact_prefix.is_empty() && compact_full.starts_with(&compact_prefix)
}

fn vtt_to_clean_srt(raw: &str) -> Result<String, String> {
    let normalized = raw
        .trim_start_matches('\u{feff}')
        .replace("\r\n", "\n")
        .replace('\r', "\n");

    let mut blocks: Vec<Vec<&str>> = Vec::new();
    let mut current: Vec<&str> = Vec::new();
    for line in normalized.split('\n') {
        if line.trim().is_empty() {
            if !current.is_empty() {
                blocks.push(std::mem::take(&mut current));
            }
        } else {
            current.push(line);
        }
    }
    if !current.is_empty() {
        blocks.push(current);
    }

    let mut raw_cues: Vec<RawCleanCue> = Vec::new();
    for block in blocks {
        let trimmed_lines: Vec<&str> = block.iter().map(|line| line.trim()).collect();
        let first = match trimmed_lines.iter().find(|line| !line.is_empty()) {
            Some(line) => *line,
            None => continue,
        };
        let upper_first = first.to_ascii_uppercase();
        if upper_first.starts_with("WEBVTT")
            || upper_first.starts_with("NOTE")
            || upper_first.starts_with("STYLE")
            || upper_first.starts_with("REGION")
            || upper_first.starts_with("KIND:")
            || upper_first.starts_with("LANGUAGE:")
        {
            continue;
        }

        let time_index = match trimmed_lines.iter().position(|line| line.contains("-->")) {
            Some(index) => index,
            None => continue,
        };
        let (start, end) = match parse_time_line(trimmed_lines[time_index]) {
            Some(times) => times,
            None => continue,
        };

        let mut lines: Vec<String> = Vec::new();
        for line in trimmed_lines.iter().skip(time_index + 1) {
            let cleaned = clean_subtitle_line(line);
            if !cleaned.is_empty() {
                lines.push(cleaned);
            }
        }
        if lines.is_empty() {
            continue;
        }
        raw_cues.push(RawCleanCue { start, end, lines });
    }

    // Drop micro-cues whose text is a prefix of the immediately following cue.
    let mut filtered_raw: Vec<RawCleanCue> = Vec::new();
    for (index, cue) in raw_cues.iter().enumerate() {
        if cue.end.saturating_sub(cue.start) < 80 {
            if let Some(next) = raw_cues.get(index + 1) {
                let cue_text = cue.lines.join(" ");
                let next_text = next.lines.join(" ");
                if text_is_prefix(&cue_text, &next_text) {
                    continue;
                }
            }
        }
        filtered_raw.push(cue.clone());
    }

    let mut cleaned: Vec<RawCleanCue> = Vec::new();
    let mut previous_lines: Vec<String> = Vec::new();

    for cue in filtered_raw {
        if let Some(last) = cleaned.last_mut() {
            if last.lines == cue.lines {
                last.end = last.end.max(cue.end);
                continue;
            }
        }

        let mut lines = cue.lines;
        let max_overlap = previous_lines.len().min(lines.len());
        let mut overlap = 0;
        for k in (1..=max_overlap).rev() {
            if previous_lines[previous_lines.len() - k..] == lines[..k] {
                overlap = k;
                break;
            }
        }
        if overlap > 0 {
            lines.drain(0..overlap);
        }
        if lines.is_empty() {
            continue;
        }

        previous_lines = lines.clone();
        cleaned.push(RawCleanCue {
            start: cue.start,
            end: cue.end.max(cue.start),
            lines,
        });
    }

    if cleaned.is_empty() {
        return Err("No valid subtitle cues found in the subtitle file.".to_string());
    }

    fn format_time(ms: u64) -> String {
        let hours = ms / 3_600_000;
        let minutes = (ms / 60_000) % 60;
        let seconds = (ms / 1000) % 60;
        let millis = ms % 1000;
        format!("{hours:02}:{minutes:02}:{seconds:02},{millis:03}")
    }

    let mut output = String::new();
    for (index, cue) in cleaned.iter().enumerate() {
        output.push_str(&format!(
            "{}\n{} --> {}\n{}\n\n",
            index + 1,
            format_time(cue.start),
            format_time(cue.end),
            cue.lines.join(" ")
        ));
    }
    Ok(output)
}

fn emit_progress(window: &Window, stage: &str, message: impl Into<String>) {
    let _ = window.emit(
        "youtube://progress",
        serde_json::json!({ "stage": stage, "message": message.into() }),
    );
}

#[tauri::command]
pub async fn import_youtube_to_vault(
    app: AppHandle,
    window: Window,
    url: String,
    vault_dir: String,
    lang_pref: String,
) -> Result<YoutubeImportResult, String> {
    let video_id = extract_youtube_video_id(&url).ok_or_else(|| {
        "Invalid YouTube video URL. Please paste a single YouTube video link.".to_string()
    })?;
    let canonical_url = format!("https://www.youtube.com/watch?v={video_id}");

    let vault_path = PathBuf::from(&vault_dir);
    let vault_meta = tokio::fs::metadata(&vault_path)
        .await
        .map_err(|e| format!("Vault folder is not accessible: {e}"))?;
    if !vault_meta.is_dir() {
        return Err(format!("Vault path is not a directory: {vault_dir}"));
    }

    emit_progress(&window, "downloading_tool", "Checking yt-dlp...");
    let status = detect_yt_dlp(&app).await?;
    let yt_dlp_program = if status.installed {
        status
            .path
            .ok_or_else(|| "yt-dlp binary path is unavailable.".to_string())?
    } else {
        emit_progress(&window, "downloading_tool", "Downloading yt-dlp (verified with SHA-256)...");
        let installed = ensure_yt_dlp(app.clone(), false).await?;
        installed
            .path
            .ok_or_else(|| "yt-dlp installation did not produce a binary.".to_string())?
    };

    let js_runtime = ensure_js_runtime(&app, &window).await?;

    emit_progress(&window, "fetching_info", "Fetching video information...");
    let mut info_cmd = Command::new(&yt_dlp_program);
    info_cmd
        .arg("--dump-single-json")
        .arg("--no-playlist")
        .arg("--skip-download")
        .arg("--js-runtimes")
        .arg(&js_runtime)
        .arg("--")
        .arg(&canonical_url);
    manage_command(&mut info_cmd);
    let info_output = info_cmd
        .output()
        .await
        .map_err(|e| format!("Failed to run yt-dlp metadata fetch: {e}"))?;
    if !info_output.status.success() {
        return Err(format!(
            "yt-dlp could not fetch video info: {}",
            String::from_utf8_lossy(&info_output.stderr).trim()
        ));
    }

    let metadata: Value = serde_json::from_slice(&info_output.stdout)
        .map_err(|e| format!("Failed to parse yt-dlp metadata: {e}"))?;
    let title = metadata
        .get("title")
        .and_then(Value::as_str)
        .unwrap_or("YouTube video")
        .to_string();

    let subtitles = metadata.get("subtitles").cloned().unwrap_or(Value::Null);
    let auto_captions = metadata
        .get("automatic_captions")
        .cloned()
        .unwrap_or(Value::Null);

    let selected = if lang_pref == "auto" {
        let video_language = metadata
            .get("language")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_ascii_lowercase();
        let mut found = None;
        if video_language.starts_with("zh") {
            found = select_subtitle_track(&subtitles, &auto_captions, "zh");
        } else if video_language.starts_with("en") {
            found = select_subtitle_track(&subtitles, &auto_captions, "en");
        }
        found.or_else(|| select_subtitle_track(&subtitles, &auto_captions, "auto"))
    } else {
        select_subtitle_track(&subtitles, &auto_captions, &lang_pref)
    };

    let (yt_lang_code, is_auto, detected_language) = selected.ok_or_else(|| NO_CAPTIONS_ERROR.to_string())?;
    let slug = sanitize_slug(&title, &video_id);

    let tmp_dir = vault_path.join(format!(".hodoi_yt_{video_id}"));
    if tmp_dir.exists() {
        let _ = tokio::fs::remove_dir_all(&tmp_dir).await;
    }
    tokio::fs::create_dir_all(&tmp_dir)
        .await
        .map_err(|e| format!("Failed to create temporary import folder: {e}"))?;
    let _temp_guard = TempDirGuard(tmp_dir.clone());

    let audio_format_selector = if cfg!(target_os = "macos") {
        "bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio[ext=opus]/bestaudio"
    } else {
        "bestaudio[ext=webm]/bestaudio[ext=opus]/bestaudio[ext=m4a]/bestaudio"
    };

    emit_progress(&window, "downloading_media", format!("Downloading media for \"{title}\"..."));
    let output_pattern = tmp_dir.join(format!("{slug}.%(ext)s"));
    let mut download_cmd = Command::new(&yt_dlp_program);
    download_cmd
        .arg("--no-playlist")
        .arg("--no-warnings")
        .arg("--js-runtimes")
        .arg(&js_runtime)
        .arg("-f")
        .arg(audio_format_selector)
        .arg(if is_auto { "--write-auto-subs" } else { "--write-subs" })
        .arg("--sub-langs")
        .arg(&yt_lang_code)
        .arg("--sub-format")
        .arg("vtt/srt/best")
        .arg("-o")
        .arg(&output_pattern)
        .arg("--")
        .arg(&canonical_url);
    manage_command(&mut download_cmd);
    let download_output = download_cmd
        .output()
        .await
        .map_err(|e| format!("Failed to run yt-dlp download: {e}"))?;
    if !download_output.status.success() {
        return Err(format!(
            "yt-dlp download failed: {}",
            String::from_utf8_lossy(&download_output.stderr).trim()
        ));
    }

    let mut audio_candidates: Vec<PathBuf> = Vec::new();
    let mut subtitle_candidates: Vec<PathBuf> = Vec::new();
    let mut entries = tokio::fs::read_dir(&tmp_dir)
        .await
        .map_err(|e| format!("Failed to inspect temporary import folder: {e}"))?;
    while let Some(entry) = entries
        .next_entry()
        .await
        .map_err(|e| format!("Failed to inspect temporary import folder: {e}"))?
    {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let extension = path
            .extension()
            .and_then(|ext| ext.to_str())
            .map(|ext| ext.to_ascii_lowercase())
            .unwrap_or_default();
        if matches!(
            extension.as_str(),
            "m4a" | "webm" | "opus" | "mp3" | "ogg" | "mp4" | "aac" | "wav"
        ) {
            audio_candidates.push(path);
        } else if matches!(extension.as_str(), "vtt" | "srt") {
            subtitle_candidates.push(path);
        }
    }
    audio_candidates.sort();
    subtitle_candidates.sort();

    let audio_src = audio_candidates
        .into_iter()
        .next()
        .ok_or_else(|| "yt-dlp did not produce an audio file.".to_string())?;
    let subtitle_src = subtitle_candidates
        .into_iter()
        .next()
        .ok_or_else(|| "yt-dlp did not produce a subtitle file.".to_string())?;

    emit_progress(&window, "normalizing_subtitles", "Normalizing subtitles...");
    let raw_subtitles = tokio::fs::read_to_string(&subtitle_src)
        .await
        .map_err(|e| format!("Failed to read downloaded subtitles: {e}"))?;
    let clean_srt = vtt_to_clean_srt(&raw_subtitles)?;

    let audio_extension = audio_src
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_ascii_lowercase())
        .unwrap_or_else(|| "m4a".to_string());
    let audio_filename = format!("{slug}.{audio_extension}");
    let subtitle_filename = format!("{slug}.srt");
    let audio_dest = vault_path.join(&audio_filename);
    let subtitle_dest = vault_path.join(&subtitle_filename);

    if let Err(e) = tokio::fs::write(&subtitle_dest, clean_srt.as_bytes()).await {
        return Err(format!("Failed to write subtitle file: {e}"));
    }
    for old_ext in ["m4a", "webm", "opus", "mp3", "ogg", "mp4", "aac", "wav"] {
        let candidate = vault_path.join(format!("{slug}.{old_ext}"));
        if candidate.exists() {
            let _ = tokio::fs::remove_file(&candidate).await;
        }
    }
    if let Err(e) = tokio::fs::rename(&audio_src, &audio_dest).await {
        let _ = tokio::fs::remove_file(&subtitle_dest).await;
        return Err(format!("Failed to move audio file into vault: {e}"));
    }
    let _ = tokio::fs::remove_dir_all(&tmp_dir).await;

    emit_progress(&window, "done", format!("Imported \"{title}\" into vault."));

    Ok(YoutubeImportResult {
        id: slug,
        title,
        audio_file: audio_filename,
        subtitle_file: subtitle_filename,
        language: detected_language,
        subtitle_source: if is_auto { "auto" } else { "manual" }.to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_node_major_version() {
        assert_eq!(parse_node_major("v26.13.1\n"), Some(26));
        assert_eq!(parse_node_major("v22.0.0"), Some(22));
        assert_eq!(parse_node_major("v20.19.0"), Some(20));
        assert_eq!(parse_node_major("invalid"), None);
    }

    #[test]
    fn extracts_youtube_video_ids() {
        assert_eq!(
            extract_youtube_video_id("https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
            Some("dQw4w9WgXcQ".to_string())
        );
        assert_eq!(
            extract_youtube_video_id("https://youtu.be/dQw4w9WgXcQ"),
            Some("dQw4w9WgXcQ".to_string())
        );
        assert_eq!(
            extract_youtube_video_id("https://www.youtube.com/shorts/dQw4w9WgXcQ"),
            Some("dQw4w9WgXcQ".to_string())
        );
        assert_eq!(extract_youtube_video_id("https://vimeo.com/123456"), None);
        assert_eq!(
            extract_youtube_video_id("https://www.youtube.com/watch?v=dQw4w9WgXcQ --exec id"),
            None
        );
        assert_eq!(extract_youtube_video_id("javascript:alert(1)"), None);
        assert_eq!(extract_youtube_video_id("https://evil.example/watch?v=dQw4w9WgXcQ"), None);
        assert_eq!(extract_youtube_video_id("https://www.youtube.com/watch?v=short"), None);
    }

    #[test]
    fn sanitizes_title_slugs() {
        assert_eq!(
            sanitize_slug("Hello, World! / 你好", "dQw4w9WgXcQ"),
            "hello-world_dQw4w9WgXcQ"
        );
        let long = sanitize_slug(&"A".repeat(100), "dQw4w9WgXcQ");
        let title_part = long.strip_suffix("_dQw4w9WgXcQ").unwrap();
        assert_eq!(title_part.len(), 48);
        assert!(long.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'));
        assert_eq!(sanitize_slug("你好", "dQw4w9WgXcQ"), "video_dQw4w9WgXcQ");
    }

    #[test]
    fn selects_subtitle_tracks_by_language_and_priority() {
        let manual = json!({
            "en-GB": [{"ext": "vtt"}],
            "zh-Hans": [{"ext": "vtt"}]
        });
        let auto = json!({
            "en": [{"ext": "vtt"}],
            "zh-CN": [{"ext": "vtt"}]
        });

        assert_eq!(
            select_subtitle_track(&manual, &auto, "en"),
            Some(("en-GB".to_string(), false, "english".to_string()))
        );
        assert_eq!(
            select_subtitle_track(&manual, &auto, "zh"),
            Some(("zh-Hans".to_string(), false, "chinese".to_string()))
        );
        assert_eq!(
            select_subtitle_track(&manual, &auto, "auto"),
            Some(("en-GB".to_string(), false, "english".to_string()))
        );

        let empty = json!({});
        assert_eq!(
            select_subtitle_track(&empty, &auto, "auto"),
            Some(("en".to_string(), true, "english".to_string()))
        );
        assert_eq!(select_subtitle_track(&empty, &empty, "auto"), None);
        assert_eq!(select_subtitle_track(&empty, &empty, "en"), None);

        let zh_manual_only = json!({ "zh-CN": [{"ext": "vtt"}] });
        assert_eq!(
            select_subtitle_track(&zh_manual_only, &auto, "auto"),
            Some(("zh-CN".to_string(), false, "chinese".to_string()))
        );
    }

    #[test]
    fn converts_standard_vtt_to_clean_srt() {
        let vtt = "\u{feff}WEBVTT\nKind: captions\nLanguage: en\n\nNOTE a comment\n\n1\n00:00:01.000 --> 00:00:03.500 align:start position:0%\n<v Speaker>Hello &amp; welcome</v>\n\n00:00:04.000 --> 00:00:06.000\n<00:00:05.000>Second line\n";
        let srt = vtt_to_clean_srt(vtt).unwrap();
        assert_eq!(
            srt,
            "1\n00:00:01,000 --> 00:00:03,500\nHello & welcome\n\n2\n00:00:04,000 --> 00:00:06,000\nSecond line\n\n"
        );
    }

    #[test]
    fn deduplicates_youtube_rolling_auto_captions() {
        let vtt = "\
WEBVTT

00:00:00.000 --> 00:00:02.000
<c>hello</c> <00:00:01.000><c>world</c>

00:00:02.000 --> 00:00:04.000
hello world
this is

00:00:04.000 --> 00:00:06.000
this is
a test

00:00:06.000 --> 00:00:06.050
a

00:00:06.050 --> 00:00:08.000
a test

00:00:08.000 --> 00:00:09.000
a test
";
        let srt = vtt_to_clean_srt(vtt).unwrap();
        assert_eq!(
            srt,
            "1\n00:00:00,000 --> 00:00:02,000\nhello world\n\n2\n00:00:02,000 --> 00:00:04,000\nthis is\n\n3\n00:00:04,000 --> 00:00:09,000\na test\n\n"
        );
    }

    #[test]
    fn converts_chinese_vtt_and_passes_through_srt() {
        let vtt = "WEBVTT\n\n00:00:01.000 --> 00:00:02.500\n你好，世界！\n";
        let srt = vtt_to_clean_srt(vtt).unwrap();
        assert_eq!(srt, "1\n00:00:01,000 --> 00:00:02,500\n你好，世界！\n\n");

        let input_srt = "1\n00:00:01,000 --> 00:00:02,500\nHello there\n\n2\n00:00:03,000 --> 00:00:04,000\nGeneral Kenobi\n";
        assert_eq!(
            vtt_to_clean_srt(input_srt).unwrap(),
            "1\n00:00:01,000 --> 00:00:02,500\nHello there\n\n2\n00:00:03,000 --> 00:00:04,000\nGeneral Kenobi\n\n"
        );
    }
}
