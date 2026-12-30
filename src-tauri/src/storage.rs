use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::youtube::validate_vault_folder_name;

const MAX_ZIP_ENTRIES_TOTAL: usize = 5_000;
const MAX_ZIP_FILES: usize = 2_000;
const MAX_ZIP_BYTES: u64 = 2 * 1024 * 1024 * 1024;
const MAX_SUBTITLE_BYTES: u64 = 5 * 1024 * 1024;
const MAX_AUDIO_BYTES: u64 = 200 * 1024 * 1024;
const ZIP_BOMB_RATIO_THRESHOLD_BYTES: u64 = 10 * 1024 * 1024;
const MAX_COMPRESSION_RATIO: u64 = 100;
const MAX_MANIFEST_BYTES: u64 = 1024 * 1024;
const AUDIO_EXTENSIONS: &[&str] = &["mp3", "m4a", "mp4", "wav", "aac", "ogg", "opus", "webm"];
const SUBTITLE_EXTENSIONS: &[&str] = &["srt", "vtt"];
const DANGEROUS_EXTENSIONS: &[&str] = &[
    "exe", "msi", "bat", "cmd", "com", "ps1", "psm1", "vbs", "vbe", "js", "jse", "mjs", "cjs",
    "wsf", "wsh", "scr", "pif", "dll", "sys", "drv", "cpl", "lnk", "url", "scf", "inf", "chm",
    "reg", "hta", "jar", "sh", "bash", "zsh", "py", "rb", "pl", "php", "html", "htm", "xhtml",
    "svg", "app", "appimage", "dmg", "pkg", "deb", "rpm", "apk", "iso", "img", "vhd", "vhdx",
];
static STAGING_SEQ: AtomicU64 = AtomicU64::new(1);
const WINDOWS_RESERVED_STEMS: &[&str] = &[
    "con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8",
    "com9", "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StorageInfo {
    pub vaults_dir: String,
    pub default_vaults_dir: String,
    pub is_custom: bool,
    pub vault_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ManagedVaultSummary {
    pub folder_path: String,
    pub folder_name: String,
    pub display_name: String,
    pub total_items: usize,
    pub completed_items: usize,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImportVaultResult {
    pub folder_path: String,
    pub folder_name: String,
    pub display_name: String,
    pub imported_files: usize,
    pub skipped_files: usize,
    pub has_manifest: bool,
}

#[derive(Debug, Serialize, Deserialize)]
struct StorageConfig {
    vaults_dir: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CommunityVaultManifest {
    schema: String,
    schema_version: u32,
    name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    language: Option<String>,
    exported_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    motivational_youtube_url: Option<String>,
    items: Vec<CommunityVaultItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CommunityVaultItem {
    id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    title: Option<String>,
    audio_file: Option<String>,
    subtitle_file: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    youtube_video_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    url_youtube: Option<String>,
}

fn now_iso() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    format_unix_seconds(secs)
}

fn mtime_iso(meta: &fs::Metadata) -> String {
    let secs = meta
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_secs())
        .unwrap_or(0);
    format_unix_seconds(secs)
}

fn format_unix_seconds(secs: u64) -> String {
    let days = (secs / 86_400) as i64;
    let rem = secs % 86_400;
    let (hour, minute, second) = (rem / 3_600, (rem % 3_600) / 60, rem % 60);
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if month <= 2 { y + 1 } else { y };
    format!("{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}Z")
}

fn stopper_extension(name: &str) -> Option<String> {
    Path::new(name)
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_ascii_lowercase())
}

pub(crate) fn is_subtitle_file(name: &str) -> bool {
    stopper_extension(name).is_some_and(|ext| SUBTITLE_EXTENSIONS.contains(&ext.as_str()))
}

pub(crate) fn is_audio_file(name: &str) -> bool {
    stopper_extension(name).is_some_and(|ext| AUDIO_EXTENSIONS.contains(&ext.as_str()))
}

fn default_vaults_dir(app: &AppHandle) -> Result<PathBuf, String> {
    if let Ok(documents) = app.path().document_dir() {
        return Ok(documents.join("HODOI Dictation").join("vaults_data"));
    }
    app.path()
        .app_local_data_dir()
        .map(|dir| dir.join("vaults_data"))
        .map_err(|e| format!("Failed to resolve default vaults directory: {e}"))
}

fn storage_config_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_config_dir()
        .map(|dir| dir.join("storage.json"))
        .map_err(|e| format!("Failed to resolve app config directory: {e}"))
}

fn resolve_vaults_dir(app: &AppHandle) -> Result<(PathBuf, PathBuf, bool), String> {
    let default_dir = default_vaults_dir(app)?;
    let config_path = storage_config_path(app)?;
    let configured = fs::read_to_string(&config_path)
        .ok()
        .and_then(|text| serde_json::from_str::<StorageConfig>(&text).ok())
        .map(|config| config.vaults_dir.trim().to_string())
        .filter(|dir| !dir.is_empty());

    let current_dir = match configured {
        Some(dir) => PathBuf::from(dir),
        None => default_dir.clone(),
    };
    fs::create_dir_all(&current_dir)
        .map_err(|e| format!("Failed to prepare vaults directory: {e}"))?;
    let is_custom = current_dir != default_dir;
    Ok((current_dir, default_dir, is_custom))
}

fn display_path(path: &Path) -> String {
    let raw = path.to_string_lossy();
    if let Some(unc) = raw.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{unc}")
    } else if let Some(stripped) = raw.strip_prefix(r"\\?\") {
        stripped.to_string()
    } else {
        raw.into_owned()
    }
}

fn write_file_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create parent directory: {e}"))?;
        }
    }
    let seq = STAGING_SEQ.fetch_add(1, Ordering::Relaxed);
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("config");
    let tmp_path = path.with_file_name(format!(".{file_name}.tmp.{}.{seq}", std::process::id()));
    fs::write(&tmp_path, bytes).map_err(|e| format!("Failed to write temporary file: {e}"))?;
    if let Err(err) = fs::rename(&tmp_path, path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("Failed to replace file atomically: {err}"));
    }
    Ok(())
}

fn save_vaults_dir(app: &AppHandle, new_dir: &Path) -> Result<(), String> {
    let config_path = storage_config_path(app)?;
    let config = StorageConfig {
        vaults_dir: display_path(new_dir),
    };
    let text = serde_json::to_string_pretty(&config)
        .map_err(|e| format!("Failed to serialize storage config: {e}"))?;
    write_file_atomic(&config_path, text.as_bytes())
        .map_err(|e| format!("Failed to save storage config: {e}"))
}

pub(crate) fn ensure_managed_vault_dir(app: &AppHandle, target: &Path) -> Result<PathBuf, String> {
    let (root, _, _) = resolve_vaults_dir(app)?;
    ensure_direct_child_of(&root, target)
}

fn ensure_direct_child_of(root: &Path, target: &Path) -> Result<PathBuf, String> {
    let invalid = || "Target folder is not a managed vault inside vaults_data.".to_string();
    let root_canon = fs::canonicalize(root).map_err(|_| invalid())?;
    if !root_canon.is_dir() {
        return Err(invalid());
    }
    let target_canon = fs::canonicalize(target).map_err(|_| invalid())?;
    if !target_canon.is_dir()
        || target_canon == root_canon
        || target_canon.parent() != Some(root_canon.as_path())
    {
        return Err(invalid());
    }
    Ok(target_canon)
}

fn copy_dir_all(source: &Path, target: &Path) -> Result<(), String> {
    fs::create_dir_all(target).map_err(|e| format!("Failed to create folder: {e}"))?;
    for entry in fs::read_dir(source).map_err(|e| format!("Failed to read folder: {e}"))? {
        let entry = entry.map_err(|e| format!("Failed to read folder entry: {e}"))?;
        let file_type = entry
            .file_type()
            .map_err(|e| format!("Failed to inspect folder entry: {e}"))?;
        let dest = target.join(entry.file_name());
        if file_type.is_dir() {
            copy_dir_all(&entry.path(), &dest)?;
        } else if file_type.is_file() {
            fs::copy(entry.path(), &dest)
                .map_err(|e| format!("Failed to copy file: {e}"))?;
        }
    }
    Ok(())
}

fn unique_destination_path(root: &Path, name: &str) -> PathBuf {
    let first = root.join(name);
    if !first.exists() {
        return first;
    }
    let mut index = 2u32;
    loop {
        let candidate = root.join(format!("{name} ({index})"));
        if !candidate.exists() {
            return candidate;
        }
        index += 1;
    }
}

fn rewrite_meta_folder_path(vault_dir: &Path) -> Result<(), String> {
    let meta_path = vault_dir.join("meta_vault.json");
    if !meta_path.is_file() {
        return Ok(());
    }
    let text = fs::read_to_string(&meta_path)
        .map_err(|e| format!("Failed to read meta_vault.json: {e}"))?;
    let Ok(mut value) = serde_json::from_str::<Value>(&text) else {
        return Ok(());
    };
    if let Some(object) = value.as_object_mut() {
        let canonical = fs::canonicalize(vault_dir).unwrap_or_else(|_| vault_dir.to_path_buf());
        object.insert(
            "folder_path".to_string(),
            Value::String(display_path(&canonical)),
        );
        let updated = serde_json::to_string_pretty(&value)
            .map_err(|e| format!("Failed to serialize meta_vault.json: {e}"))?;
        fs::write(&meta_path, updated)
            .map_err(|e| format!("Failed to update meta_vault.json: {e}"))?;
    }
    Ok(())
}

fn move_vaults_between_dirs(old_dir: &Path, new_dir: &Path) -> Result<(), String> {
    fs::create_dir_all(new_dir).map_err(|e| format!("Failed to create new vaults directory: {e}"))?;
    let old_canon = fs::canonicalize(old_dir).map_err(|e| format!("Failed to resolve current vaults directory: {e}"))?;
    let new_canon = fs::canonicalize(new_dir).map_err(|e| format!("Failed to resolve new vaults directory: {e}"))?;
    if old_canon == new_canon {
        return Ok(());
    }
    if new_canon.starts_with(&old_canon) || old_canon.starts_with(&new_canon) {
        return Err("New storage folder cannot be inside the current vaults folder (or vice versa).".to_string());
    }
    for entry in fs::read_dir(&old_canon).map_err(|e| format!("Failed to read current vaults directory: {e}"))? {
        let entry = entry.map_err(|e| format!("Failed to read directory entry: {e}"))?;
        let file_type = entry.file_type().map_err(|e| format!("Failed to inspect directory entry: {e}"))?;
        if !file_type.is_dir() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') || name.starts_with('_') {
            continue;
        }
        let source = entry.path();
        let target = unique_destination_path(&new_canon, &name);
        copy_dir_all(&source, &target)?;
        rewrite_meta_folder_path(&target)?;
        fs::remove_dir_all(&source).map_err(|e| format!("Failed to remove old vault folder: {e}"))?;
    }
    Ok(())
}

fn count_managed_vaults(root: &Path) -> usize {
    fs::read_dir(root)
        .map(|entries| {
            entries
                .filter_map(Result::ok)
                .filter(|entry| entry.file_type().map(|ft| ft.is_dir()).unwrap_or(false))
                .filter(|entry| {
                    let name = entry.file_name().to_string_lossy().into_owned();
                    !name.starts_with('.') && !name.starts_with('_')
                })
                .count()
        })
        .unwrap_or(0)
}

#[tauri::command]
pub fn get_storage_info(app: AppHandle) -> Result<StorageInfo, String> {
    let (current, default_dir, is_custom) = resolve_vaults_dir(&app)?;
    Ok(StorageInfo {
        vaults_dir: current.to_string_lossy().into_owned(),
        default_vaults_dir: default_dir.to_string_lossy().into_owned(),
        is_custom,
        vault_count: count_managed_vaults(&current),
    })
}

fn list_managed_vaults_inner(root: &Path) -> Result<Vec<ManagedVaultSummary>, String> {
    let mut vaults = Vec::new();
    for entry in fs::read_dir(root).map_err(|e| format!("Failed to read vaults directory: {e}"))? {
        let entry = entry.map_err(|e| format!("Failed to read vault entry: {e}"))?;
        if !entry.file_type().map(|ft| ft.is_dir()).unwrap_or(false) {
            continue;
        }
        let folder_name = entry.file_name().to_string_lossy().into_owned();
        if folder_name.starts_with('.') || folder_name.starts_with('_') {
            continue;
        }
        let folder_path = entry.path();
        let meta_path = folder_path.join("meta_vault.json");
        let meta_value = fs::read_to_string(&meta_path)
            .ok()
            .and_then(|text| serde_json::from_str::<Value>(&text).ok());
        let folder_meta = entry.metadata().ok();

        if let Some(meta) = meta_value {
            let display_name = meta
                .get("folder_display_name")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|name| !name.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| folder_name.clone());
            let items = meta
                .get("items")
                .and_then(Value::as_array)
                .map(Vec::as_slice)
                .unwrap_or(&[]);
            let completed_items = items
                .iter()
                .filter(|item| item.get("status").and_then(Value::as_str) == Some("completed"))
                .count();
            let updated_at = meta
                .get("updated_at")
                .and_then(Value::as_str)
                .filter(|value| !value.trim().is_empty())
                .map(str::to_string)
                .or_else(|| folder_meta.as_ref().map(mtime_iso))
                .unwrap_or_else(now_iso);
            vaults.push(ManagedVaultSummary {
                folder_path: folder_path.to_string_lossy().into_owned(),
                folder_name,
                display_name,
                total_items: items.len(),
                completed_items,
                updated_at,
            });
        } else {
            let total_items = fs::read_dir(&folder_path)
                .map(|entries| {
                    entries
                        .filter_map(Result::ok)
                        .filter(|child| child.file_type().map(|ft| ft.is_file()).unwrap_or(false))
                        .filter(|child| is_subtitle_file(&child.file_name().to_string_lossy()))
                        .count()
                })
                .unwrap_or(0);
            let updated_at = folder_meta.as_ref().map(mtime_iso).unwrap_or_else(now_iso);
            vaults.push(ManagedVaultSummary {
                folder_path: folder_path.to_string_lossy().into_owned(),
                folder_name: folder_name.clone(),
                display_name: folder_name,
                total_items,
                completed_items: 0,
                updated_at,
            });
        }
    }
    vaults.sort_by(|a, b| {
        b.updated_at
            .cmp(&a.updated_at)
            .then_with(|| a.display_name.to_lowercase().cmp(&b.display_name.to_lowercase()))
    });
    Ok(vaults)
}

#[tauri::command]
pub async fn list_managed_vaults(app: AppHandle) -> Result<Vec<ManagedVaultSummary>, String> {
    let (root, _, _) = resolve_vaults_dir(&app)?;
    tokio::task::spawn_blocking(move || list_managed_vaults_inner(&root))
        .await
        .map_err(|e| format!("Failed to list vaults: {e}"))?
}

#[tauri::command]
pub fn create_managed_vault(app: AppHandle, vault_name: String) -> Result<String, String> {
    let (root, _, _) = resolve_vaults_dir(&app)?;
    let clean_name = validate_vault_folder_name(&vault_name)?;
    let vault_dir = root.join(&clean_name);
    if vault_dir.exists() {
        return Err(format!(
            "A folder named \"{clean_name}\" already exists in that location. Choose another name."
        ));
    }
    fs::create_dir(&vault_dir).map_err(|e| format!("Failed to create vault folder: {e}"))?;
    let resolved = fs::canonicalize(&vault_dir).unwrap_or(vault_dir);
    Ok(display_path(&resolved))
}

#[tauri::command]
pub async fn delete_managed_vault(app: AppHandle, vault_dir: String) -> Result<(), String> {
    let (root, _, _) = resolve_vaults_dir(&app)?;
    tokio::task::spawn_blocking(move || {
        let canonical = ensure_direct_child_of(&root, Path::new(&vault_dir))?;
        fs::remove_dir_all(&canonical).map_err(|e| format!("Failed to delete vault folder: {e}"))
    })
    .await
    .map_err(|e| format!("Failed to delete vault folder: {e}"))?
}

#[tauri::command]
pub async fn set_vaults_dir(
    app: AppHandle,
    new_dir: String,
    move_existing: bool,
) -> Result<StorageInfo, String> {
    let trimmed = new_dir.trim().to_string();
    if trimmed.is_empty() {
        return Err("Storage folder cannot be empty.".to_string());
    }
    let (old_dir, _, _) = resolve_vaults_dir(&app)?;
    let new_canon = tokio::task::spawn_blocking(move || {
        let new_path = PathBuf::from(&trimmed);
        fs::create_dir_all(&new_path)
            .map_err(|e| format!("Failed to create storage folder: {e}"))?;
        let old_canon = fs::canonicalize(&old_dir)
            .map_err(|e| format!("Failed to resolve current storage folder: {e}"))?;
        let new_canon = fs::canonicalize(&new_path)
            .map_err(|e| format!("Failed to resolve new storage folder: {e}"))?;
        if move_existing && old_canon != new_canon {
            move_vaults_between_dirs(&old_canon, &new_canon)?;
        }
        Ok::<PathBuf, String>(new_canon)
    })
    .await
    .map_err(|e| format!("Failed to move vaults directory: {e}"))??;
    save_vaults_dir(&app, &new_canon)?;
    get_storage_info(app)
}

#[tauri::command]
pub fn open_folder_in_file_manager(app: AppHandle, path: String) -> Result<(), String> {
    let (root, _, _) = resolve_vaults_dir(&app)?;
    let root_canon = fs::canonicalize(&root).map_err(|e| format!("Failed to resolve vaults folder: {e}"))?;
    let target = PathBuf::from(&path);
    let target_canon = fs::canonicalize(&target).map_err(|_| "Target folder is not a managed vault inside vaults_data.".to_string())?;
    if target_canon != root_canon && target_canon.parent() != Some(root_canon.as_path()) {
        return Err("Target folder is not a managed vault inside vaults_data.".to_string());
    }
    let open_target = display_path(&target_canon);
    app.opener()
        .open_path(open_target.as_str(), None::<&str>)
        .map_err(|e| format!("Failed to open folder: {e}"))
}

fn build_export_manifest(vault_dir: &Path, folder_name: &str) -> CommunityVaultManifest {
    let exported_at = now_iso();
    if let Ok(text) = fs::read_to_string(vault_dir.join("meta_vault.json")) {
        if let Ok(meta) = serde_json::from_str::<Value>(&text) {
            let name = meta
                .get("folder_display_name")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .unwrap_or(folder_name)
                .to_string();
            let items = meta
                .get("items")
                .and_then(Value::as_array)
                .map(|entries| {
                    entries
                        .iter()
                        .filter_map(|item| {
                            let id = item.get("id").and_then(Value::as_str)?.to_string();
                            let subtitle_file = item
                                .get("subtitle_file")
                                .and_then(Value::as_str)?
                                .to_string();
                            if !is_subtitle_file(&subtitle_file) {
                                return None;
                            }
                            let audio_file = item
                                .get("audio_file")
                                .and_then(Value::as_str)
                                .filter(|file| is_audio_file(file))
                                .map(str::to_string);
                            Some(CommunityVaultItem {
                                id,
                                title: item.get("title").and_then(Value::as_str).map(str::to_string),
                                audio_file,
                                subtitle_file,
                                youtube_video_id: item
                                    .get("youtube_video_id")
                                    .and_then(Value::as_str)
                                    .map(str::to_string),
                                url_youtube: item
                                    .get("url_youtube")
                                    .and_then(Value::as_str)
                                    .map(str::to_string),
                            })
                        })
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();
            let motivational_youtube_url = meta
                .get("motivational_youtube_url")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(str::to_string);
            return CommunityVaultManifest {
                schema: "hodoi-dictation-vault".to_string(),
                schema_version: 1,
                name,
                language: None,
                exported_at,
                motivational_youtube_url,
                items,
            };
        }
    }

    let entries = fs::read_dir(vault_dir)
        .map(|iter| {
            iter.filter_map(Result::ok)
                .filter(|entry| entry.file_type().map(|ft| ft.is_file()).unwrap_or(false))
                .map(|entry| entry.file_name().to_string_lossy().into_owned())
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let mut subtitles = entries
        .iter()
        .filter(|name| is_subtitle_file(name))
        .cloned()
        .collect::<Vec<_>>();
    subtitles.sort();
    let mut audios = entries
        .iter()
        .filter(|name| is_audio_file(name))
        .cloned()
        .collect::<Vec<_>>();
    audios.sort();
    let items = subtitles
        .into_iter()
        .map(|subtitle_file| {
            let id = Path::new(&subtitle_file)
                .file_stem()
                .map(|stem| stem.to_string_lossy().into_owned())
                .unwrap_or_else(|| subtitle_file.clone());
            let audio_file = audios.iter().find(|audio| {
                Path::new(audio).file_stem() == Path::new(&subtitle_file).file_stem()
            }).cloned();
            CommunityVaultItem {
                id,
                title: None,
                audio_file,
                subtitle_file,
                youtube_video_id: None,
                url_youtube: None,
            }
        })
        .collect();
    CommunityVaultManifest {
        schema: "hodoi-dictation-vault".to_string(),
        schema_version: 1,
        name: folder_name.to_string(),
        language: None,
        exported_at,
        motivational_youtube_url: None,
        items,
    }
}

fn export_vault_to_zip_inner(
    vaults_root: &Path,
    vault_dir: &Path,
    dest_zip_path: &Path,
) -> Result<usize, String> {
    let canonical = ensure_direct_child_of(vaults_root, vault_dir)?;
    let folder_name = canonical
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| "Vault".to_string());
    let manifest = build_export_manifest(&canonical, &folder_name);
    let manifest_json = serde_json::to_string_pretty(&manifest)
        .map_err(|e| format!("Failed to serialize vault manifest: {e}"))?;

    if let Some(parent) = dest_zip_path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create destination folder: {e}"))?;
        }
    }
    let file = File::create(dest_zip_path).map_err(|e| format!("Failed to create zip file: {e}"))?;
    let mut writer = ZipWriter::new(file);
    let deflated = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);

    writer
        .start_file("vault.json", deflated)
        .map_err(|e| format!("Failed to start vault.json in zip: {e}"))?;
    writer
        .write_all(manifest_json.as_bytes())
        .map_err(|e| format!("Failed to write vault.json to zip: {e}"))?;

    let mut files = fs::read_dir(&canonical)
        .map_err(|e| format!("Failed to read vault folder: {e}"))?
        .filter_map(Result::ok)
        .filter(|entry| entry.file_type().map(|ft| ft.is_file()).unwrap_or(false))
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .filter(|name| is_subtitle_file(name) || is_audio_file(name))
        .collect::<Vec<_>>();
    files.sort();

    let mut exported = 0usize;
    for name in files {
        let options = if is_subtitle_file(&name) { deflated } else { stored };
        writer
            .start_file(&name, options)
            .map_err(|e| format!("Failed to add {name} to zip: {e}"))?;
        let mut source = File::open(canonical.join(&name))
            .map_err(|e| format!("Failed to open {name}: {e}"))?;
        io::copy(&mut source, &mut writer)
            .map_err(|e| format!("Failed to write {name} to zip: {e}"))?;
        exported += 1;
    }
    writer
        .finish()
        .map_err(|e| format!("Failed to finish zip file: {e}"))?;
    Ok(exported)
}

#[tauri::command]
pub async fn export_vault_zip(
    app: AppHandle,
    vault_dir: String,
    dest_zip_path: String,
) -> Result<usize, String> {
    let (root, _, _) = resolve_vaults_dir(&app)?;
    tokio::task::spawn_blocking(move || {
        export_vault_to_zip_inner(&root, Path::new(&vault_dir), Path::new(&dest_zip_path))
    })
    .await
    .map_err(|e| format!("Failed to export vault zip: {e}"))?
}

fn is_harmless_metadata(raw: &str) -> bool {
    let lower = raw.to_ascii_lowercase();
    lower.starts_with("__macosx/")
        || lower == "__macosx"
        || lower == ".ds_store"
        || lower.ends_with("/.ds_store")
        || lower == "thumbs.db"
        || lower.ends_with("/thumbs.db")
        || lower == "desktop.ini"
        || lower.ends_with("/desktop.ini")
}

fn validate_zip_path_parts(raw: &str) -> Result<Vec<String>, String> {
    let invalid = || "Security check failed: zip entry has an unsafe path.".to_string();
    if raw.is_empty()
        || raw.starts_with('/')
        || raw.contains('\\')
        || raw.contains(':')
        || raw.chars().any(char::is_control)
    {
        return Err(invalid());
    }
    let trimmed = raw.trim_end_matches('/');
    if trimmed.is_empty() {
        return Err(invalid());
    }
    let mut parts = Vec::new();
    for part in trimmed.split('/') {
        if part.is_empty()
            || part == "."
            || part == ".."
            || part
                .chars()
                .any(|ch| matches!(ch, '<' | '>' | '"' | '|' | '?' | '*'))
            || part.ends_with('.')
            || part.ends_with(' ')
        {
            return Err(invalid());
        }
        parts.push(part.to_string());
    }
    Ok(parts)
}

fn is_windows_reserved_name(filename: &str) -> bool {
    let stem = filename
        .split('.')
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();
    WINDOWS_RESERVED_STEMS.contains(&stem.as_str())
}

fn has_dangerous_extension(name: &str) -> bool {
    let Some((_, ext)) = name.rsplit_once('.') else {
        return false;
    };
    !ext.is_empty() && DANGEROUS_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str())
}

fn check_compression_ratio(uncompressed: u64, compressed: u64) -> Result<(), String> {
    if uncompressed > ZIP_BOMB_RATIO_THRESHOLD_BYTES
        && uncompressed > compressed.max(1).saturating_mul(MAX_COMPRESSION_RATIO)
    {
        return Err(
            "Security check failed: suspicious compression ratio (possible zip bomb).".to_string(),
        );
    }
    Ok(())
}

fn has_dangerous_magic(header: &[u8]) -> bool {
    const SIGNATURES: &[&[u8]] = &[
        b"MZ",
        b"\x7FELF",
        b"\xFE\xED\xFA\xCE",
        b"\xFE\xED\xFA\xCF",
        b"\xCE\xFA\xED\xFE",
        b"\xCF\xFA\xED\xFE",
        b"\xCA\xFE\xBA\xBE",
        b"PK\x03\x04",
        b"PK\x05\x06",
        b"#!",
    ];
    let header = &header[..header.len().min(64)];
    if SIGNATURES.iter().any(|signature| header.starts_with(signature)) {
        return true;
    }
    let mut trimmed = header;
    loop {
        if trimmed.starts_with(&[0xEF, 0xBB, 0xBF]) {
            trimmed = &trimmed[3..];
        } else if trimmed.first().is_some_and(|byte| byte.is_ascii_whitespace()) {
            trimmed = &trimmed[1..];
        } else {
            break;
        }
    }
    let lower = trimmed.to_ascii_lowercase();
    [&b"<!doctype"[..], b"<html", b"<script", b"<svg", b"<?php"]
        .iter()
        .any(|prefix| lower.starts_with(prefix))
}

fn matches_audio_magic(ext: &str, header: &[u8]) -> bool {
    if has_dangerous_magic(header) {
        return false;
    }
    match ext {
        "mp3" => {
            let skip = header.iter().take(32).take_while(|byte| **byte == 0).count();
            let data = &header[skip..];
            if data.starts_with(b"ID3") {
                return true;
            }
            data.len() >= 4
                && data[0] == 0xFF
                && (data[1] & 0xE0) == 0xE0
                && (data[1] & 0x18) != 0x08
                && matches!(data[1] & 0x06, 0x02 | 0x04)
                && (data[2] & 0xF0) != 0xF0
                && (data[2] & 0x0C) != 0x0C
        }
        "m4a" | "mp4" => header.len() >= 8 && &header[4..8] == b"ftyp",
        "wav" => {
            header.len() >= 12 && &header[0..4] == b"RIFF" && &header[8..12] == b"WAVE"
        }
        "ogg" | "opus" => header.starts_with(b"OggS"),
        "webm" => header.starts_with(&[0x1A, 0x45, 0xDF, 0xA3]),
        "aac" => {
            header.starts_with(b"ID3")
                || header.starts_with(b"ADIF")
                || (header.len() >= 2 && header[0] == 0xFF && (header[1] & 0xF6) == 0xF0)
        }
        _ => false,
    }
}

fn validate_subtitle_bytes(name: &str, bytes: &[u8]) -> Result<(), String> {
    if bytes.contains(&0) || has_dangerous_magic(bytes) {
        return Err(format!(
            "Security check failed: \"{name}\" is not a valid subtitle file."
        ));
    }
    let text = std::str::from_utf8(bytes)
        .map_err(|_| format!("Security check failed: \"{name}\" is not valid UTF-8."))?;
    if !text.contains("-->") {
        return Err(format!(
            "Security check failed: \"{name}\" does not contain valid subtitle cues."
        ));
    }
    let lower = text.to_ascii_lowercase();
    if lower.contains("<script")
        || lower.contains("javascript:")
        || lower.contains("<!doctype html")
    {
        return Err(format!(
            "Security check failed: \"{name}\" contains disallowed script content."
        ));
    }
    Ok(())
}

fn relative_entry_name(parts: &[String], wrapper: Option<&str>) -> Option<String> {
    let relative = match wrapper {
        Some(prefix) if parts.first().map(String::as_str) == Some(prefix) => &parts[1..],
        Some(_) => return None,
        None => parts,
    };
    if relative.len() == 1 {
        Some(relative[0].clone())
    } else {
        None
    }
}

fn parse_manifest(bytes: &[u8]) -> Option<CommunityVaultManifest> {
    let value: Value = serde_json::from_slice(bytes).ok()?;
    let items = value
        .get("items")
        .and_then(Value::as_array)
        .map(|entries| {
            entries
                .iter()
                .filter_map(|entry| serde_json::from_value::<CommunityVaultItem>(entry.clone()).ok())
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    Some(CommunityVaultManifest {
        schema: value
            .get("schema")
            .and_then(Value::as_str)
            .unwrap_or("hodoi-dictation-vault")
            .to_string(),
        schema_version: value
            .get("schema_version")
            .and_then(Value::as_u64)
            .unwrap_or(1) as u32,
        name: value
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        language: value
            .get("language")
            .and_then(Value::as_str)
            .map(str::to_string),
        exported_at: value
            .get("exported_at")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        motivational_youtube_url: value
            .get("motivational_youtube_url")
            .and_then(Value::as_str)
            .map(str::to_string),
        items,
    })
}

fn strip_vault_suffix(name: &str) -> String {
    let trimmed = name.trim();
    let lower = trimmed.to_ascii_lowercase();
    let stripped = if lower.ends_with("_vault") || lower.ends_with("-vault") {
        &trimmed[..trimmed.len() - 6]
    } else {
        trimmed
    };
    stripped.trim().to_string()
}

fn sanitize_import_name(raw: &str) -> String {
    let mut cleaned = String::new();
    for ch in raw.trim().chars() {
        if ch.is_control() || matches!(ch, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') {
            cleaned.push(' ');
        } else {
            cleaned.push(ch);
        }
    }
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let limited = collapsed.chars().take(80).collect::<String>();
    let trimmed = limited
        .trim_start_matches(|ch| ch == '.' || ch == '_' || ch == ' ')
        .trim_end_matches(|ch| ch == '.' || ch == ' ')
        .trim()
        .to_string();
    if trimmed.is_empty() || is_windows_reserved_name(&trimmed) {
        "Imported Vault".to_string()
    } else {
        trimmed
    }
}

fn next_unique_vault_name(root: &Path, base_name: &str) -> String {
    let mut index = 1u32;
    loop {
        let name = if index == 1 {
            base_name.to_string()
        } else {
            format!("{base_name} ({index})")
        };
        if !root.join(&name).exists() {
            return name;
        }
        index += 1;
    }
}

fn write_imported_metadata(
    folder: &Path,
    final_folder: &Path,
    display_name: &str,
    manifest: &CommunityVaultManifest,
    extracted: &HashSet<String>,
) -> Result<(), String> {
    let now = now_iso();
    let mut items = Vec::new();
    for item in &manifest.items {
        if !extracted.contains(&item.subtitle_file) {
            continue;
        }
        let audio_file = item
            .audio_file
            .as_ref()
            .filter(|file| extracted.contains(file.as_str()))
            .cloned();
        let mut object = Map::new();
        object.insert("id".to_string(), json!(item.id));
        if let Some(title) = &item.title {
            object.insert("title".to_string(), json!(title));
        }
        object.insert(
            "audio_file".to_string(),
            audio_file.map(Value::String).unwrap_or(Value::Null),
        );
        object.insert("subtitle_file".to_string(), json!(item.subtitle_file));
        let video_id = item
            .youtube_video_id
            .as_deref()
            .filter(|id| crate::youtube::is_valid_video_id(id));
        let url_id = item
            .url_youtube
            .as_deref()
            .and_then(crate::youtube::extract_youtube_video_id);
        if let Some(id) = video_id {
            object.insert("youtube_video_id".to_string(), json!(id));
        }
        if let Some(id) = url_id.or_else(|| video_id.map(str::to_string)) {
            object.insert(
                "url_youtube".to_string(),
                json!(format!("https://www.youtube.com/watch?v={id}")),
            );
        }
        object.insert("last_practiced".to_string(), Value::Null);
        object.insert("status".to_string(), json!("pending"));
        object.insert(
            "progress".to_string(),
            json!({
                "metric_type": "WER",
                "latest": null,
                "previous": null,
                "delta_vs_previous": null,
                "trend": "none"
            }),
        );
        items.push(Value::Object(object));
    }

    let canonical = fs::canonicalize(final_folder).unwrap_or_else(|_| final_folder.to_path_buf());
    let mut meta = Map::new();
    meta.insert("version".to_string(), json!(1));
    meta.insert(
        "folder_path".to_string(),
        json!(display_path(&canonical)),
    );
    meta.insert("folder_display_name".to_string(), json!(display_name));
    meta.insert("created_at".to_string(), json!(now));
    meta.insert("updated_at".to_string(), json!(now));
    meta.insert(
        "completion_rules".to_string(),
        json!({ "accuracy_pct_threshold": 90 }),
    );
    if let Some(url) = &manifest.motivational_youtube_url {
        let trimmed = url.trim();
        if !trimmed.is_empty() && crate::youtube::is_safe_youtube_url(trimmed) {
            meta.insert("motivational_youtube_url".to_string(), json!(trimmed));
        }
    }
    meta.insert("items".to_string(), Value::Array(items));
    let text = serde_json::to_string_pretty(&Value::Object(meta))
        .map_err(|e| format!("Failed to serialize meta_vault.json: {e}"))?;
    fs::write(folder.join("meta_vault.json"), text)
        .map_err(|e| format!("Failed to write meta_vault.json: {e}"))
}

fn import_vault_from_zip_inner(
    vaults_root: &Path,
    zip_path: &Path,
    desired_name: Option<&str>,
) -> Result<ImportVaultResult, String> {
    fs::create_dir_all(vaults_root)
        .map_err(|e| format!("Failed to prepare vaults directory: {e}"))?;
    let zip_file = File::open(zip_path).map_err(|e| format!("Failed to open zip file: {e}"))?;
    let mut archive = ZipArchive::new(zip_file).map_err(|e| format!("Invalid zip archive: {e}"))?;
    if archive.len() > MAX_ZIP_ENTRIES_TOTAL {
        return Err("Security check failed: zip archive contains too many entries.".to_string());
    }

    let mut skipped_files = 0usize;
    let mut entries: Vec<(usize, Vec<String>)> = Vec::new();
    for index in 0..archive.len() {
        let entry = archive
            .by_index(index)
            .map_err(|e| format!("Failed to read zip entry: {e}"))?;
        if entry.is_symlink()
            || entry
                .unix_mode()
                .is_some_and(|mode| (mode & 0o170000) == 0o120000)
        {
            return Err("Security check failed: zip archive contains a symbolic link.".to_string());
        }
        let raw = entry
            .name()
            .map_err(|_| {
                "Security check failed: zip archive contains an invalid or inconsistent entry name."
                    .to_string()
            })?
            .into_owned();
        let parts = validate_zip_path_parts(&raw)?;
        if entry.is_dir() || raw.ends_with('/') {
            continue;
        }
        if is_harmless_metadata(&raw) {
            continue;
        }
        if parts.iter().any(|part| is_windows_reserved_name(part)) {
            return Err(
                "Security check failed: archive contains a reserved Windows filename.".to_string(),
            );
        }
        entries.push((index, parts));
    }

    let wrapper = if !entries.is_empty() && entries.iter().all(|(_, parts)| parts.len() >= 2) {
        let first = entries[0].1[0].clone();
        if entries.iter().all(|(_, parts)| parts[0] == first) {
            Some(first)
        } else {
            None
        }
    } else {
        None
    };

    for (_, parts) in &entries {
        if let Some(name) = parts.last() {
            if has_dangerous_extension(name) {
                return Err(format!(
                    "Security check failed: archive contains a potentially dangerous file ({name})."
                ));
            }
        }
    }

    let mut manifest_index = None;
    for (index, parts) in &entries {
        if relative_entry_name(parts, wrapper.as_deref()).as_deref() == Some("vault.json") {
            manifest_index = Some(*index);
            break;
        }
    }
    let manifest = if let Some(index) = manifest_index {
        let entry = archive
            .by_index(index)
            .map_err(|e| format!("Failed to read vault.json: {e}"))?;
        check_compression_ratio(entry.size(), entry.compressed_size())?;
        let mut bytes = Vec::new();
        entry
            .take(MAX_MANIFEST_BYTES + 1)
            .read_to_end(&mut bytes)
            .map_err(|e| format!("Failed to read vault.json: {e}"))?;
        if bytes.len() as u64 > MAX_MANIFEST_BYTES {
            return Err("vault.json in the zip is too large.".to_string());
        }
        parse_manifest(&bytes)
    } else {
        None
    };
    let has_manifest = manifest.is_some();

    let fallback_name = zip_path
        .file_stem()
        .and_then(|stem| stem.to_str())
        .unwrap_or("Imported Vault")
        .to_string();
    let raw_name = desired_name
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .map(str::to_string)
        .or_else(|| {
            manifest
                .as_ref()
                .map(|m| m.name.trim().to_string())
                .filter(|name| !name.is_empty())
        })
        .unwrap_or(fallback_name);
    let sanitized = sanitize_import_name(&strip_vault_suffix(&raw_name));
    let clean_name = validate_vault_folder_name(&sanitized)
        .unwrap_or_else(|_| "Imported Vault".to_string());
    let canonical_root = fs::canonicalize(vaults_root).unwrap_or_else(|_| vaults_root.to_path_buf());
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    let seq = STAGING_SEQ.fetch_add(1, Ordering::Relaxed);
    let staging_dir = vaults_root.join(format!(".importing-{nanos}-{}-{seq}", std::process::id()));
    fs::create_dir(&staging_dir)
        .map_err(|e| format!("Failed to create staging folder: {e}"))?;

    let extraction: Result<(usize, String, PathBuf), String> = (|| {
        let mut extracted = HashSet::new();
        let mut seen_lower = HashSet::new();
        let mut total_bytes = 0u64;
        for (index, parts) in &entries {
            let Some(relative) = relative_entry_name(parts, wrapper.as_deref()) else {
                skipped_files += 1;
                continue;
            };
            if relative == "vault.json" {
                continue;
            }
            if !is_subtitle_file(&relative) && !is_audio_file(&relative) {
                skipped_files += 1;
                continue;
            }
            if extracted.len() >= MAX_ZIP_FILES {
                return Err(
                    "Security check failed: zip archive contains too many files.".to_string(),
                );
            }
            if !seen_lower.insert(relative.to_ascii_lowercase()) {
                return Err(
                    "Security check failed: archive contains colliding filenames.".to_string(),
                );
            }
            let ext = stopper_extension(&relative).unwrap_or_default();
            let entry = archive
                .by_index(*index)
                .map_err(|e| format!("Failed to read zip entry {relative}: {e}"))?;
            let compressed_size = entry.compressed_size();
            check_compression_ratio(entry.size(), compressed_size)?;
            let dest_path = staging_dir.join(&relative);
            let remaining_total = MAX_ZIP_BYTES - total_bytes;

            if is_subtitle_file(&relative) {
                let limit = MAX_SUBTITLE_BYTES.min(remaining_total);
                let mut limited = entry.take(limit + 1);
                let mut bytes = Vec::new();
                limited
                    .read_to_end(&mut bytes)
                    .map_err(|e| format!("Failed to extract {relative}: {e}"))?;
                let written = bytes.len() as u64;
                if total_bytes + written > MAX_ZIP_BYTES {
                    return Err(
                        "Zip archive exceeds the 2 GiB uncompressed size limit.".to_string(),
                    );
                }
                if written > MAX_SUBTITLE_BYTES {
                    return Err(format!("Subtitle file {relative} exceeds the 5 MiB limit."));
                }
                validate_subtitle_bytes(&relative, &bytes)?;
                fs::write(&dest_path, &bytes)
                    .map_err(|e| format!("Failed to write {relative}: {e}"))?;
                total_bytes += written;
            } else {
                let limit = MAX_AUDIO_BYTES.min(remaining_total);
                let mut limited = entry.take(limit + 1);
                let mut header = vec![0u8; 64];
                let mut header_len = 0usize;
                while header_len < header.len() {
                    let read = limited
                        .read(&mut header[header_len..])
                        .map_err(|e| format!("Failed to read {relative}: {e}"))?;
                    if read == 0 {
                        break;
                    }
                    header_len += read;
                }
                header.truncate(header_len);
                if !matches_audio_magic(&ext, &header) {
                    return Err(format!(
                        "Security check failed: \"{relative}\" does not match a valid {ext} audio file."
                    ));
                }
                let mut out_file = File::create(&dest_path)
                    .map_err(|e| format!("Failed to write {relative}: {e}"))?;
                out_file
                    .write_all(&header)
                    .map_err(|e| format!("Failed to write {relative}: {e}"))?;
                let rest = io::copy(&mut limited, &mut out_file)
                    .map_err(|e| format!("Failed to extract {relative}: {e}"))?;
                let written = header.len() as u64 + rest;
                check_compression_ratio(written, compressed_size)?;
                if total_bytes + written > MAX_ZIP_BYTES {
                    return Err(
                        "Zip archive exceeds the 2 GiB uncompressed size limit.".to_string(),
                    );
                }
                if written > MAX_AUDIO_BYTES {
                    return Err(format!("Audio file {relative} exceeds the 200 MiB limit."));
                }
                total_bytes += written;
            }
            extracted.insert(relative);
        }
        let subtitle_count = extracted.iter().filter(|name| is_subtitle_file(name)).count();
        if subtitle_count == 0 {
            return Err("The zip archive does not contain any .srt or .vtt subtitle files.".to_string());
        }
        let folder_name = next_unique_vault_name(vaults_root, &clean_name);
        let final_path = vaults_root.join(&folder_name);
        if let Some(manifest) = &manifest {
            let final_meta_path = canonical_root.join(&folder_name);
            write_imported_metadata(
                &staging_dir,
                &final_meta_path,
                &folder_name,
                manifest,
                &extracted,
            )?;
        }
        fs::rename(&staging_dir, &final_path)
            .map_err(|e| format!("Failed to finalize imported vault: {e}"))?;
        Ok((extracted.len(), folder_name, final_path))
    })();

    let (imported_files, folder_name, folder) = match extraction {
        Ok(result) => result,
        Err(error) => {
            let _ = fs::remove_dir_all(&staging_dir);
            return Err(error);
        }
    };

    let resolved = fs::canonicalize(&folder).unwrap_or(folder);
    let folder_path = display_path(&resolved);
    Ok(ImportVaultResult {
        folder_path,
        folder_name: folder_name.clone(),
        display_name: folder_name,
        imported_files,
        skipped_files,
        has_manifest,
    })
}

#[tauri::command]
pub async fn import_vault_zip(
    app: AppHandle,
    zip_path: String,
    desired_name: Option<String>,
) -> Result<ImportVaultResult, String> {
    let (root, _, _) = resolve_vaults_dir(&app)?;
    tokio::task::spawn_blocking(move || {
        import_vault_from_zip_inner(&root, Path::new(&zip_path), desired_name.as_deref())
    })
    .await
    .map_err(|e| format!("Failed to import vault zip: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    struct TempDir(PathBuf);

    impl TempDir {
        fn new(label: &str) -> Self {
            let nanos = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let path = std::env::temp_dir().join(format!(
                "hodoi_storage_{label}_{}_{}",
                std::process::id(),
                nanos
            ));
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    const VALID_SRT: &[u8] = b"1\n00:00:00,000 --> 00:00:01,000\nHello\n";
    const VALID_MP3: &[u8] = b"ID3\x03\x00\x00\x00\x00\x00\x00";

    fn assert_clean_root(root: &Path) {
        if root.exists() {
            let leftovers: Vec<String> = fs::read_dir(root)
                .unwrap()
                .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
                .collect();
            assert!(
                leftovers.is_empty(),
                "unexpected entries left behind: {leftovers:?}"
            );
        }
    }

    fn write_zip(path: &Path, files: &[(&str, &[u8])]) {
        let file = File::create(path).unwrap();
        let mut writer = ZipWriter::new(file);
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        for (name, data) in files {
            writer.start_file(*name, options).unwrap();
            writer.write_all(data).unwrap();
        }
        writer.finish().unwrap();
    }

    fn zip_names(path: &Path) -> Vec<String> {
        let file = File::open(path).unwrap();
        let mut archive = ZipArchive::new(file).unwrap();
        let mut names = Vec::new();
        for index in 0..archive.len() {
            names.push(archive.by_index(index).unwrap().name().unwrap().into_owned());
        }
        names.sort();
        names
    }

    fn read_zip_text(path: &Path, wanted: &str) -> String {
        let file = File::open(path).unwrap();
        let mut archive = ZipArchive::new(file).unwrap();
        for index in 0..archive.len() {
            let mut entry = archive.by_index(index).unwrap();
            if entry.name().unwrap().as_ref() == wanted {
                let mut text = String::new();
                entry.read_to_string(&mut text).unwrap();
                return text;
            }
        }
        panic!("missing zip entry {wanted}");
    }

    #[test]
    fn ensure_direct_child_of_enforces_direct_child_containment() {
        let temp = TempDir::new("containment");
        let root = temp.path().join("vaults_data");
        let child = root.join("My Vault");
        let sibling = temp.path().join("Outside");
        let grandchild = child.join("nested");
        fs::create_dir_all(&grandchild).unwrap();
        fs::create_dir_all(&sibling).unwrap();

        assert_eq!(
            ensure_direct_child_of(&root, &child).unwrap(),
            fs::canonicalize(&child).unwrap()
        );
        assert!(ensure_direct_child_of(&root, &root).is_err());
        assert!(ensure_direct_child_of(&root, &sibling).is_err());
        assert!(ensure_direct_child_of(&root, &grandchild).is_err());
    }

    #[test]
    fn export_and_import_round_trip_preserves_links_and_resets_progress() {
        let temp = TempDir::new("roundtrip");
        let root = temp.path().join("vaults_data");
        let vault = root.join("My Vault");
        fs::create_dir_all(&vault).unwrap();
        let meta = json!({
            "version": 1,
            "folder_path": vault.to_string_lossy(),
            "folder_display_name": "My Vault",
            "created_at": "2026-01-01T00:00:00Z",
            "updated_at": "2026-01-02T00:00:00Z",
            "completion_rules": { "accuracy_pct_threshold": 90 },
            "motivational_youtube_url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "items": [{
                "id": "lesson-1",
                "title": "Lesson One",
                "audio_file": "lesson-1.mp3",
                "subtitle_file": "lesson-1.srt",
                "youtube_video_id": "dQw4w9WgXcQ",
                "url_youtube": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
                "last_practiced": "2026-01-02T00:00:00Z",
                "status": "completed",
                "progress": {
                    "metric_type": "WER",
                    "latest": { "accuracy_pct": 99 },
                    "previous": null,
                    "delta_vs_previous": null,
                    "trend": "improving"
                },
                "draft": { "current_index": 3, "secret_progress": "do-not-export" }
            }]
        });
        fs::write(vault.join("meta_vault.json"), meta.to_string()).unwrap();
        fs::write(vault.join("lesson-1.srt"), "1\n00:00:00,000 --> 00:00:01,000\nHello\n").unwrap();
        fs::write(vault.join("lesson-1.mp3"), VALID_MP3).unwrap();

        let zip_path = temp.path().join("my-vault.zip");
        let exported = export_vault_to_zip_inner(&root, &vault, &zip_path).unwrap();
        assert_eq!(exported, 2);
        let names = zip_names(&zip_path);
        assert!(names.contains(&"vault.json".to_string()));
        assert!(names.contains(&"lesson-1.srt".to_string()));
        assert!(names.contains(&"lesson-1.mp3".to_string()));
        assert!(!names.contains(&"meta_vault.json".to_string()));
        let manifest_text = read_zip_text(&zip_path, "vault.json");
        assert!(!manifest_text.contains("secret_progress"));
        assert!(!manifest_text.contains("do-not-export"));
        assert!(!manifest_text.contains("latest"));

        let imported = import_vault_from_zip_inner(&root, &zip_path, None).unwrap();
        assert_eq!(imported.folder_name, "My Vault (2)");
        assert_eq!(imported.display_name, "My Vault (2)");
        assert_eq!(imported.imported_files, 2);
        assert!(imported.has_manifest);
        let imported_dir = PathBuf::from(&imported.folder_path);
        assert_eq!(
            fs::read_to_string(imported_dir.join("lesson-1.srt")).unwrap(),
            "1\n00:00:00,000 --> 00:00:01,000\nHello\n"
        );
        assert_eq!(fs::read(imported_dir.join("lesson-1.mp3")).unwrap(), VALID_MP3);
        let imported_meta: Value =
            serde_json::from_str(&fs::read_to_string(imported_dir.join("meta_vault.json")).unwrap()).unwrap();
        assert_eq!(imported_meta["version"], json!(1));
        assert_eq!(
            imported_meta["motivational_youtube_url"],
            json!("https://www.youtube.com/watch?v=dQw4w9WgXcQ")
        );
        assert_eq!(imported_meta["completion_rules"]["accuracy_pct_threshold"], json!(90));
        let items = imported_meta["items"].as_array().unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0]["id"], json!("lesson-1"));
        assert_eq!(items[0]["title"], json!("Lesson One"));
        assert_eq!(items[0]["youtube_video_id"], json!("dQw4w9WgXcQ"));
        assert_eq!(
            items[0]["url_youtube"],
            json!("https://www.youtube.com/watch?v=dQw4w9WgXcQ")
        );
        assert_eq!(items[0]["status"], json!("pending"));
        assert!(items[0]["last_practiced"].is_null());
        assert!(items[0]["progress"]["latest"].is_null());
        assert!(items[0].get("draft").is_none());

        let second = import_vault_from_zip_inner(&root, &zip_path, None).unwrap();
        assert_eq!(second.folder_name, "My Vault (3)");
        assert!(vault.join("meta_vault.json").exists());
    }

    #[test]
    fn imports_flat_and_wrapper_zips_with_stripped_vault_suffix() {
        let temp = TempDir::new("flatwrap");
        let root = temp.path().join("vaults_data");
        let flat_zip = temp.path().join("HSK-1_vault.zip");
        write_zip(
            &flat_zip,
            &[
                ("01-01.mp3", VALID_MP3),
                ("01-01.srt", b"1\n00:00:00,000 --> 00:00:01,000\nNi hao\n"),
            ],
        );
        let flat = import_vault_from_zip_inner(&root, &flat_zip, None).unwrap();
        assert_eq!(flat.folder_name, "HSK-1");
        assert_eq!(flat.display_name, "HSK-1");
        assert_eq!(flat.imported_files, 2);
        assert!(!flat.has_manifest);
        let flat_dir = PathBuf::from(&flat.folder_path);
        assert!(flat_dir.join("01-01.srt").is_file());
        assert!(flat_dir.join("01-01.mp3").is_file());
        assert!(!flat_dir.join("meta_vault.json").exists());

        let wrapped_zip = temp.path().join("Wrapped.zip");
        write_zip(
            &wrapped_zip,
            &[
                ("MyWrap/01-01.mp3", VALID_MP3),
                ("MyWrap/01-01.srt", b"1\n00:00:00,000 --> 00:00:01,000\nWrap\n"),
                ("__MACOSX/MyWrap/._01-01.srt", b"junk"),
            ],
        );
        let wrapped = import_vault_from_zip_inner(&root, &wrapped_zip, None).unwrap();
        assert_eq!(wrapped.folder_name, "Wrapped");
        assert_eq!(wrapped.imported_files, 2);
        let wrapped_dir = PathBuf::from(&wrapped.folder_path);
        assert!(wrapped_dir.join("01-01.srt").is_file());
        assert!(wrapped_dir.join("01-01.mp3").is_file());
        assert!(!wrapped_dir.join("MyWrap").exists());
    }

    #[test]
    fn blocks_zip_slip_and_disallowed_files() {
        let temp = TempDir::new("zipslip");
        let root = temp.path().join("vaults_data");
        let zip_path = temp.path().join("bad.zip");
        write_zip(
            &zip_path,
            &[
                ("../escape.srt", VALID_SRT),
                ("bad.exe", b"binary"),
                ("good.srt", VALID_SRT),
            ],
        );
        assert!(import_vault_from_zip_inner(&root, &zip_path, Some("Safe Vault")).is_err());
        assert_clean_root(&root);
        assert!(!root.join("escape.srt").exists());
        assert!(!temp.path().join("escape.srt").exists());

        let readme_zip = temp.path().join("readme.zip");
        write_zip(
            &readme_zip,
            &[("README.txt", b"hello"), ("01.srt", VALID_SRT)],
        );
        let imported =
            import_vault_from_zip_inner(&root, &readme_zip, Some("Safe Vault")).unwrap();
        assert_eq!(imported.imported_files, 1);
        assert_eq!(imported.skipped_files, 1);
        let folder = PathBuf::from(&imported.folder_path);
        assert!(folder.join("01.srt").is_file());
        assert!(!folder.join("README.txt").exists());
    }

    #[test]
    fn rejects_zip_slip_fail_closed() {
        let temp = TempDir::new("slip");
        let root = temp.path().join("vaults_data");
        let zip_path = temp.path().join("slip.zip");
        write_zip(
            &zip_path,
            &[("../escape.srt", VALID_SRT), ("01.srt", VALID_SRT)],
        );
        let error = import_vault_from_zip_inner(&root, &zip_path, None).unwrap_err();
        assert!(error.starts_with("Security check failed:"), "{error}");
        assert_clean_root(&root);
        assert!(!root.join("escape.srt").exists());
        assert!(!temp.path().join("escape.srt").exists());
    }

    #[test]
    fn rejects_executable_extension_fail_closed() {
        let temp = TempDir::new("dangext");
        for (label, name) in [
            ("exe", "payload.exe"),
            ("ps1", "script.ps1"),
            ("html", "page.html"),
        ] {
            let root = temp.path().join(format!("vaults_{label}"));
            let zip_path = temp.path().join(format!("{label}.zip"));
            write_zip(&zip_path, &[(name, b"payload"), ("01.srt", VALID_SRT)]);
            let error = import_vault_from_zip_inner(&root, &zip_path, None).unwrap_err();
            assert!(error.contains("potentially dangerous file"), "{error}");
            assert_clean_root(&root);
        }
    }

    #[test]
    fn rejects_spoofed_mp3_with_pe_magic_bytes() {
        let temp = TempDir::new("pemagic");
        let root = temp.path().join("vaults_data");
        let zip_path = temp.path().join("spoof.zip");
        write_zip(
            &zip_path,
            &[
                ("01.mp3", b"MZ\x90\x00\x03\x00\x00\x00"),
                ("01.srt", VALID_SRT),
            ],
        );
        let error = import_vault_from_zip_inner(&root, &zip_path, None).unwrap_err();
        assert!(
            error.contains("does not match a valid mp3 audio file"),
            "{error}"
        );
        assert_clean_root(&root);

        // UTF-16 LE BOM (0xFF 0xFE) must NOT spoof MPEG audio frame sync.
        let utf16_zip = temp.path().join("utf16_spoof.zip");
        write_zip(
            &utf16_zip,
            &[
                ("01.mp3", b"\xFF\xFE<\x00s\x00c\x00r\x00i\x00p\x00t\x00>\x00"),
                ("01.srt", VALID_SRT),
            ],
        );
        assert!(import_vault_from_zip_inner(&root, &utf16_zip, None).is_err());
        assert_clean_root(&root);
    }

    #[test]
    fn rejects_traversal_metadata_and_sanitizes_reserved_vault_names() {
        let temp = TempDir::new("audit_edge");
        let root = temp.path().join("vaults_data");

        let ds_zip = temp.path().join("ds_traversal.zip");
        write_zip(
            &ds_zip,
            &[("../../.DS_Store", b"junk"), ("01.srt", VALID_SRT)],
        );
        assert!(import_vault_from_zip_inner(&root, &ds_zip, None).is_err());
        assert_clean_root(&root);

        let url_zip = temp.path().join("shortcut.zip");
        write_zip(
            &url_zip,
            &[("evil.url", b"[InternetShortcut]"), ("01.srt", VALID_SRT)],
        );
        assert!(import_vault_from_zip_inner(&root, &url_zip, None).is_err());
        assert_clean_root(&root);

        let reserved_zip = temp.path().join("CON.zip");
        write_zip(&reserved_zip, &[("01.srt", VALID_SRT)]);
        let imported = import_vault_from_zip_inner(&root, &reserved_zip, Some(".CON")).unwrap();
        assert_eq!(imported.folder_name, "Imported Vault");
    }

    #[test]
    fn rejects_malicious_subtitle_payload() {
        let temp = TempDir::new("badsub");
        let payloads: &[(&str, &[u8])] = &[
            (
                "script",
                b"1\n00:00:00,000 --> 00:00:01,000\n<script>alert(1)</script>\n",
            ),
            ("nul", b"1\n00:00:00,000 --> 00:00:01,000\nHello\0World\n"),
            (
                "javascript",
                b"1\n00:00:00,000 --> 00:00:01,000\nclick javascript:alert(1)\n",
            ),
            ("nocue", b"not a subtitle"),
        ];
        for (label, payload) in payloads {
            let root = temp.path().join(format!("vaults_{label}"));
            let zip_path = temp.path().join(format!("{label}.zip"));
            write_zip(&zip_path, &[("01.srt", payload)]);
            assert!(import_vault_from_zip_inner(&root, &zip_path, None).is_err());
            assert_clean_root(&root);
        }
    }

    #[test]
    fn rejects_symlink_in_zip() {
        let temp = TempDir::new("symlink");
        let root = temp.path().join("vaults_data");
        let zip_path = temp.path().join("symlink.zip");
        let file = File::create(&zip_path).unwrap();
        let mut writer = ZipWriter::new(file);
        writer
            .add_symlink("link.srt", "/etc/passwd", SimpleFileOptions::default())
            .unwrap();
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        writer.start_file("01.srt", options).unwrap();
        writer.write_all(VALID_SRT).unwrap();
        writer.finish().unwrap();
        let error = import_vault_from_zip_inner(&root, &zip_path, None).unwrap_err();
        assert!(error.contains("symbolic link"), "{error}");
        assert_clean_root(&root);
    }

    #[test]
    fn rejects_windows_reserved_and_ads_names() {
        let temp = TempDir::new("reserved");
        let root = temp.path().join("vaults_data");
        for (label, name) in [("con", "CON.srt"), ("nul", "nul.mp3"), ("com1", "COM1.txt")] {
            let zip_path = temp.path().join(format!("{label}.zip"));
            write_zip(&zip_path, &[(name, VALID_SRT), ("01.srt", VALID_SRT)]);
            let error = import_vault_from_zip_inner(&root, &zip_path, None).unwrap_err();
            assert!(error.contains("reserved Windows filename"), "{error}");
            assert_clean_root(&root);
        }
        let ads_zip = temp.path().join("ads.zip");
        write_zip(
            &ads_zip,
            &[("01.mp3:evil.exe", VALID_MP3), ("01.srt", VALID_SRT)],
        );
        let error = import_vault_from_zip_inner(&root, &ads_zip, None).unwrap_err();
        assert!(error.starts_with("Security check failed:"), "{error}");
        assert_clean_root(&root);
    }

    #[test]
    fn rejects_zip_bomb_high_ratio() {
        let temp = TempDir::new("zipbomb");
        let root = temp.path().join("vaults_data");
        let zip_path = temp.path().join("bomb.zip");
        let zeros = vec![0u8; 11 * 1024 * 1024];
        write_zip(
            &zip_path,
            &[("01.mp3", zeros.as_slice()), ("01.srt", VALID_SRT)],
        );
        let error = import_vault_from_zip_inner(&root, &zip_path, None).unwrap_err();
        assert!(error.contains("compression ratio"), "{error}");
        assert_clean_root(&root);
    }

    #[test]
    fn strips_malicious_urls_from_vault_json() {
        let temp = TempDir::new("safemeta");
        let root = temp.path().join("vaults_data");
        let zip_path = temp.path().join("meta.zip");
        let manifest = json!({
            "schema": "hodoi-dictation-vault",
            "schema_version": 1,
            "name": "Unsafe Vault",
            "exported_at": "2026-01-01T00:00:00Z",
            "motivational_youtube_url": "file:///etc/passwd",
            "items": [
                {
                    "id": "bad-item",
                    "subtitle_file": "01.srt",
                    "youtube_video_id": "javascript",
                    "url_youtube": "javascript:alert(1)"
                },
                {
                    "id": "good-item",
                    "subtitle_file": "02.srt",
                    "youtube_video_id": "dQw4w9WgXcQ",
                    "url_youtube": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
                }
            ]
        });
        let manifest_text = manifest.to_string();
        write_zip(
            &zip_path,
            &[
                ("vault.json", manifest_text.as_bytes()),
                ("01.srt", VALID_SRT),
                ("02.srt", VALID_SRT),
            ],
        );
        let imported = import_vault_from_zip_inner(&root, &zip_path, None).unwrap();
        let folder = PathBuf::from(&imported.folder_path);
        let meta: Value =
            serde_json::from_str(&fs::read_to_string(folder.join("meta_vault.json")).unwrap())
                .unwrap();
        assert!(meta.get("motivational_youtube_url").is_none());
        let items = meta["items"].as_array().unwrap();
        assert_eq!(items.len(), 2);
        assert!(items[0].get("url_youtube").is_none());
        assert!(items[0].get("youtube_video_id").is_none());
        assert_eq!(items[1]["youtube_video_id"], json!("dQw4w9WgXcQ"));
        assert_eq!(
            items[1]["url_youtube"],
            json!("https://www.youtube.com/watch?v=dQw4w9WgXcQ")
        );
    }

    #[test]
    fn allows_legitimate_audio_formats_and_harmless_readme() {
        let temp = TempDir::new("audioformats");
        let root = temp.path().join("vaults_data");
        let zip_path = temp.path().join("formats.zip");
        write_zip(
            &zip_path,
            &[
                ("01.mp3", b"ID3\x04\x00\x00\x00\x00\x00\x00"),
                ("02.mp3", b"\xFF\xFB\x90\x64\x00\x00"),
                ("03.m4a", b"\x00\x00\x00\x18ftypM4A "),
                ("04.wav", b"RIFF\x24\x00\x00\x00WAVEfmt "),
                ("05.ogg", b"OggS\x00\x02\x00\x00\x00\x00"),
                ("06.webm", b"\x1A\x45\xDF\xA3\x9F\x42\x86\x81"),
                ("01.srt", VALID_SRT),
                ("README.txt", b"hello"),
            ],
        );
        let imported = import_vault_from_zip_inner(&root, &zip_path, None).unwrap();
        assert_eq!(imported.imported_files, 7);
        assert_eq!(imported.skipped_files, 1);
        let folder = PathBuf::from(&imported.folder_path);
        for name in [
            "01.mp3", "02.mp3", "03.m4a", "04.wav", "05.ogg", "06.webm", "01.srt",
        ] {
            assert!(folder.join(name).is_file(), "missing {name}");
        }
        assert!(!folder.join("README.txt").exists());
    }

    #[test]
    fn moves_vaults_between_dirs_and_rejects_nested_target() {
        let temp = TempDir::new("move");
        let old_root = temp.path().join("old_vaults");
        let new_root = temp.path().join("new_vaults");
        let vault = old_root.join("English");
        fs::create_dir_all(&vault).unwrap();
        fs::write(vault.join("lesson.srt"), "subtitle").unwrap();
        fs::write(
            vault.join("meta_vault.json"),
            json!({
                "version": 1,
                "folder_path": vault.to_string_lossy(),
                "folder_display_name": "English",
                "items": []
            })
            .to_string(),
        )
        .unwrap();
        fs::create_dir_all(old_root.join("_hidden")).unwrap();

        let nested = old_root.join("nested");
        assert!(move_vaults_between_dirs(&old_root, &nested).is_err());
        assert!(vault.join("lesson.srt").is_file());

        move_vaults_between_dirs(&old_root, &new_root).unwrap();
        let moved = new_root.join("English");
        assert!(moved.join("lesson.srt").is_file());
        assert!(!vault.exists());
        assert!(old_root.join("_hidden").exists());
        let moved_meta: Value =
            serde_json::from_str(&fs::read_to_string(moved.join("meta_vault.json")).unwrap()).unwrap();
        assert_eq!(
            moved_meta["folder_path"],
            json!(display_path(&fs::canonicalize(&moved).unwrap()))
        );
    }
}
