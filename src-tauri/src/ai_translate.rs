use std::fs;
use std::path::PathBuf;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};
use url::Url;

const BATCH_SIZE: usize = 100;
const BATCH_TIMEOUT_SECS: u64 = 120;
const MAX_BATCH_RETRIES: usize = 3;
const CONTEXT_OVERLAP_LINES: usize = 3;
const ALLOWED_PROVIDERS: &[&str] = &[
    "none",
    "kilo",
    "gemini",
    "openai",
    "openrouter",
    "deepseek",
    "custom",
];
const CONFIG_FILE_NAME: &str = "ai_translation.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiTranslationStoredConfig {
    pub enabled: bool,
    pub provider: String,
    pub api_key: String,
    pub model: String,
    pub base_url: String,
    pub verified: bool,
    pub verified_at: Option<String>,
}

impl Default for AiTranslationStoredConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            provider: "none".to_string(),
            api_key: String::new(),
            model: String::new(),
            base_url: String::new(),
            verified: false,
            verified_at: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiTranslationConfigView {
    pub enabled: bool,
    pub provider: String,
    pub has_api_key: bool,
    pub api_key_masked: String,
    pub model: String,
    pub base_url: String,
    pub verified: bool,
    pub verified_at: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SaveAiTranslationInput {
    pub enabled: bool,
    pub provider: String,
    pub api_key: Option<String>,
    pub model: String,
    pub base_url: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct AiTranslationTestResult {
    pub ok: bool,
    pub sample_output: String,
    pub config: AiTranslationConfigView,
}

fn config_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_config_dir()
        .map(|dir| dir.join(CONFIG_FILE_NAME))
        .map_err(|e| format!("Failed to resolve app config directory: {e}"))
}

pub(crate) fn load_stored_config(app: &AppHandle) -> AiTranslationStoredConfig {
    config_path(app)
        .ok()
        .and_then(|path| fs::read_to_string(path).ok())
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

fn save_stored_config(app: &AppHandle, config: &AiTranslationStoredConfig) -> Result<(), String> {
    let path = config_path(app)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create config directory: {e}"))?;
    }
    let text = serde_json::to_string_pretty(config)
        .map_err(|e| format!("Failed to serialize AI translation config: {e}"))?;
    let tmp_path = path.with_file_name(format!(".{CONFIG_FILE_NAME}.tmp.{}", std::process::id()));
    fs::write(&tmp_path, text.as_bytes())
        .map_err(|e| format!("Failed to write temporary AI translation config: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&tmp_path, fs::Permissions::from_mode(0o600));
    }
    if let Err(err) = fs::rename(&tmp_path, &path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("Failed to save AI translation config: {err}"));
    }
    Ok(())
}

fn now_iso() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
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

pub(crate) fn mask_api_key(key: &str) -> String {
    let chars: Vec<char> = key.chars().collect();
    if chars.is_empty() {
        return String::new();
    }
    if chars.len() <= 8 {
        return "••••••••".to_string();
    }
    let prefix: String = chars[..4].iter().collect();
    let suffix: String = chars[chars.len() - 4..].iter().collect();
    format!("{prefix}••••{suffix}")
}

fn normalize_provider(provider: &str) -> String {
    let lowered = provider.trim().to_ascii_lowercase();
    if ALLOWED_PROVIDERS.contains(&lowered.as_str()) {
        lowered
    } else {
        "none".to_string()
    }
}

fn provider_requires_key(provider: &str) -> bool {
    matches!(provider, "gemini" | "openai" | "openrouter" | "deepseek")
}

fn provider_default_model(provider: &str) -> Option<&'static str> {
    match provider {
        "kilo" => Some("kilo-auto/free"),
        "gemini" => Some("gemini-2.5-flash-lite"),
        "openai" => Some("gpt-4o-mini"),
        "openrouter" => Some("google/gemini-2.5-flash-lite"),
        "deepseek" => Some("deepseek-chat"),
        _ => None,
    }
}

fn is_loopback_host(host: &str) -> bool {
    let lowered = host.to_ascii_lowercase();
    matches!(lowered.as_str(), "localhost" | "127.0.0.1" | "::1" | "[::1]")
}

fn resolve_provider_endpoint_and_model(
    provider: &str,
    base_url: &str,
    model: &str,
) -> Result<(String, String), String> {
    let provider = provider.trim().to_ascii_lowercase();
    let trimmed_model = model.trim();
    let fixed = |endpoint: &str, default_model: &str| {
        let resolved_model = if trimmed_model.is_empty() {
            default_model.to_string()
        } else {
            trimmed_model.to_string()
        };
        Ok((endpoint.to_string(), resolved_model))
    };
    match provider.as_str() {
        "kilo" => Ok((
            "https://api.kilo.ai/api/gateway/chat/completions".to_string(),
            "kilo-auto/free".to_string(),
        )),
        "gemini" => fixed(
            "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
            "gemini-2.5-flash-lite",
        ),
        "openai" => fixed("https://api.openai.com/v1/chat/completions", "gpt-4o-mini"),
        "openrouter" => fixed(
            "https://openrouter.ai/api/v1/chat/completions",
            "google/gemini-2.5-flash-lite",
        ),
        "deepseek" => fixed("https://api.deepseek.com/v1/chat/completions", "deepseek-chat"),
        "custom" => {
            let trimmed_url = base_url.trim().trim_end_matches('/');
            let parsed = Url::parse(trimmed_url)
                .map_err(|_| "Custom base URL must be a valid https:// URL (or http://localhost).".to_string())?;
            if !parsed.username().is_empty() || parsed.password().is_some() {
                return Err("Custom base URL cannot contain embedded credentials.".to_string());
            }
            let Some(host) = parsed.host_str() else {
                return Err("Custom base URL must include a valid host.".to_string());
            };
            match parsed.scheme() {
                "https" => {}
                "http" if is_loopback_host(host) => {}
                "http" => {
                    return Err(
                        "Custom base URL must use https:// for remote servers (http:// is allowed only for localhost)."
                            .to_string(),
                    );
                }
                _ => {
                    return Err("Custom base URL must start with https:// (or http://localhost).".to_string());
                }
            }
            if trimmed_model.is_empty() {
                return Err("Model is required for the custom provider.".to_string());
            }
            let endpoint = if trimmed_url.ends_with("/chat/completions") {
                trimmed_url.to_string()
            } else {
                format!("{trimmed_url}/chat/completions")
            };
            Ok((endpoint, trimmed_model.to_string()))
        }
        _ => Err(format!("Unsupported AI translation provider: {provider}")),
    }
}

pub(crate) fn is_config_ready_for_fallback(config: &AiTranslationStoredConfig) -> bool {
    if !config.enabled || !config.verified {
        return false;
    }
    let provider = config.provider.trim().to_ascii_lowercase();
    if provider == "none" || provider.is_empty() {
        return false;
    }
    if provider_requires_key(&provider) && config.api_key.trim().is_empty() {
        return false;
    }
    resolve_provider_endpoint_and_model(&provider, &config.base_url, &config.model).is_ok()
}

fn target_language_name(lang: &str) -> &'static str {
    match lang.trim().to_ascii_lowercase().as_str() {
        "vi" => "Vietnamese",
        "en" => "English",
        "zh" => "Simplified Chinese",
        _ => "English",
    }
}

fn strip_code_fence(raw: &str) -> String {
    let trimmed = raw.trim();
    if !trimmed.starts_with("```") {
        return trimmed.to_string();
    }
    let after_open = match trimmed.find('\n') {
        Some(index) => &trimmed[index + 1..],
        None => return trimmed.trim_matches('`').trim().to_string(),
    };
    let without_close = after_open
        .trim_end()
        .strip_suffix("```")
        .unwrap_or(after_open);
    without_close.trim().to_string()
}

fn strip_wrapping_quotes(value: &str) -> &str {
    let trimmed = value.trim();
    for quote in ['"', '\'', '`'] {
        if trimmed.len() >= 2 && trimmed.starts_with(quote) && trimmed.ends_with(quote) {
            return &trimmed[quote.len_utf8()..trimmed.len() - quote.len_utf8()];
        }
    }
    trimmed
}

fn fill_from_id_map(
    map: &serde_json::Map<String, Value>,
    expected: usize,
    result: &mut [Option<String>],
) -> usize {
    let mut filled = 0usize;
    for (key, value) in map {
        let Ok(index) = key.parse::<usize>() else {
            continue;
        };
        if index == 0 || index > expected {
            continue;
        }
        let Some(text) = value
            .as_str()
            .map(str::trim)
            .filter(|text| !text.is_empty())
        else {
            continue;
        };
        result[index - 1] = Some(text.to_string());
        filled += 1;
    }
    filled
}

fn fill_from_array(items: &[Value], expected: usize, result: &mut [Option<String>]) -> usize {
    let mut filled = 0usize;
    for (position, item) in items.iter().enumerate() {
        match item {
            Value::String(text) => {
                if position >= expected {
                    continue;
                }
                let trimmed = text.trim();
                if trimmed.is_empty() {
                    continue;
                }
                result[position] = Some(trimmed.to_string());
                filled += 1;
            }
            Value::Object(map) => {
                let Some(id) = map.get("id").and_then(|value| {
                    value.as_u64().map(|n| n as usize).or_else(|| {
                        value
                            .as_str()
                            .and_then(|text| text.trim().parse::<usize>().ok())
                    })
                }) else {
                    continue;
                };
                if id == 0 || id > expected {
                    continue;
                }
                let text = ["translation", "text", "value"]
                    .iter()
                    .find_map(|key| map.get(*key).and_then(Value::as_str))
                    .map(str::trim)
                    .unwrap_or("");
                if text.is_empty() {
                    continue;
                }
                result[id - 1] = Some(text.to_string());
                filled += 1;
            }
            _ => {}
        }
    }
    filled
}

fn parse_json_translations(candidate: &str, expected: usize) -> Option<Vec<Option<String>>> {
    let value: Value = serde_json::from_str(candidate).ok()?;
    let mut result = vec![None; expected];
    let filled = match value {
        Value::Object(map) => {
            let direct = fill_from_id_map(&map, expected, &mut result);
            if direct > 0 {
                direct
            } else {
                let mut nested_filled = 0;
                for key in ["translations", "items", "lines", "results", "data"] {
                    let Some(nested) = map.get(key) else {
                        continue;
                    };
                    nested_filled = match nested {
                        Value::Object(inner) => fill_from_id_map(inner, expected, &mut result),
                        Value::Array(items) => fill_from_array(items, expected, &mut result),
                        _ => 0,
                    };
                    if nested_filled > 0 {
                        break;
                    }
                }
                nested_filled
            }
        }
        Value::Array(items) => fill_from_array(&items, expected, &mut result),
        _ => 0,
    };
    if filled == 0 {
        None
    } else {
        Some(result)
    }
}

fn parse_numbered_lines(text: &str, expected: usize) -> Vec<Option<String>> {
    let mut result = vec![None; expected];
    for raw_line in text.lines() {
        let line = raw_line
            .trim()
            .trim_start_matches(|ch: char| matches!(ch, '*' | '-' | '[' | ' ' | '\t'));
        let digits_end = line
            .char_indices()
            .find(|(_, ch)| !ch.is_ascii_digit())
            .map(|(index, _)| index)
            .unwrap_or(line.len());
        if digits_end == 0 || digits_end == line.len() {
            continue;
        }
        let Ok(number) = line[..digits_end].parse::<usize>() else {
            continue;
        };
        if number == 0 || number > expected {
            continue;
        }
        let mut rest = line[digits_end..].trim_start();
        let mut closed_wrapper = false;
        if let Some(stripped) = rest.strip_prefix(']').or_else(|| rest.strip_prefix('*')) {
            rest = stripped.trim_start();
            closed_wrapper = true;
        }
        match rest.chars().next() {
            Some(ch) if matches!(ch, '|' | '.' | ':' | ')' | '-') => {
                rest = &rest[ch.len_utf8()..];
            }
            Some(_) if closed_wrapper => {}
            _ => continue,
        }
        let mut translated = rest.trim();
        if translated.starts_with("**") && translated.ends_with("**") && translated.len() >= 4 {
            translated = &translated[2..translated.len() - 2];
        }
        let translated = strip_wrapping_quotes(translated.trim().trim_start_matches('*').trim());
        if translated.is_empty() {
            continue;
        }
        result[number - 1] = Some(translated.to_string());
    }
    result
}

fn parse_batch_translations(raw: &str, expected: usize) -> Vec<Option<String>> {
    let text = strip_code_fence(raw);
    let mut candidates = vec![text.clone()];
    if let (Some(start), Some(end)) = (text.find('{'), text.rfind('}')) {
        if end > start {
            candidates.push(text[start..=end].to_string());
        }
    }
    if let (Some(start), Some(end)) = (text.find('['), text.rfind(']')) {
        if end > start {
            candidates.push(text[start..=end].to_string());
        }
    }
    for candidate in &candidates {
        if let Some(parsed) = parse_json_translations(candidate, expected) {
            return parsed;
        }
    }
    parse_numbered_lines(&text, expected)
}

#[derive(Debug, Clone)]
struct TranslationError {
    message: String,
    retryable: bool,
}

#[derive(Debug, Clone)]
pub(crate) struct AiBatchTranslationOutcome {
    pub translations: Vec<Option<String>>,
    pub warning: Option<String>,
}

fn is_retryable_status(status: u16) -> bool {
    matches!(status, 408 | 429 | 500..=599)
}

fn build_batch_prompts(
    lines: &[String],
    prev_context: &[String],
    target_lang: &str,
) -> (String, String) {
    let target_name = target_language_name(target_lang);
    let system_prompt = format!(
        "You are a subtitle translator. Translate every subtitle entry in the JSON map into {target_name}.\nReturn ONLY a valid JSON object mapping each exact string ID (\"1\"..\"N\") to its natural {target_name} translation.\nKeep every key 1-to-1, do not merge or omit any ID, and do not include explanations or markdown."
    );
    let mut items_map = serde_json::Map::new();
    for (index, line) in lines.iter().enumerate() {
        items_map.insert((index + 1).to_string(), Value::String(line.clone()));
    }
    let items_json =
        serde_json::to_string(&Value::Object(items_map)).unwrap_or_else(|_| "{}".to_string());
    let user_prompt = if prev_context.is_empty() {
        items_json
    } else {
        format!(
            "Previous context (for reference only, do NOT translate):\n{}\n\nTranslate this JSON map:\n{}",
            prev_context.join("\n"),
            items_json
        )
    };
    (system_prompt, user_prompt)
}

fn extract_message_content(payload: &Value) -> Option<String> {
    match payload.pointer("/choices/0/message/content")? {
        Value::String(text) => {
            if text.trim().is_empty() {
                None
            } else {
                Some(text.clone())
            }
        }
        Value::Array(parts) => {
            let joined = parts
                .iter()
                .filter_map(|part| part.get("text").and_then(Value::as_str))
                .collect::<Vec<_>>()
                .join("");
            if joined.trim().is_empty() {
                None
            } else {
                Some(joined)
            }
        }
        _ => None,
    }
}

async fn request_translation(
    client: &reqwest::Client,
    config: &AiTranslationStoredConfig,
    lines: &[String],
    prev_context: &[String],
    target_lang: &str,
    timeout: Duration,
) -> Result<Vec<Option<String>>, TranslationError> {
    let provider = config.provider.trim().to_ascii_lowercase();
    let (endpoint, model) =
        resolve_provider_endpoint_and_model(&provider, &config.base_url, &config.model).map_err(
            |message| TranslationError {
                message,
                retryable: false,
            },
        )?;
    if provider_requires_key(&provider) && config.api_key.trim().is_empty() {
        return Err(TranslationError {
            message: "API key is required for this provider.".to_string(),
            retryable: false,
        });
    }

    let (system_prompt, user_prompt) = build_batch_prompts(lines, prev_context, target_lang);
    let body = json!({
        "model": model,
        "temperature": 0.2,
        "messages": [
            { "role": "system", "content": system_prompt },
            { "role": "user", "content": user_prompt }
        ]
    });

    let mut request = client
        .post(&endpoint)
        .timeout(timeout)
        .header("Content-Type", "application/json")
        .json(&body);
    let api_key = config.api_key.trim();
    if !api_key.is_empty() {
        request = request.header("Authorization", format!("Bearer {api_key}"));
    }
    if provider == "openrouter" {
        request = request
            .header("HTTP-Referer", "https://hodoi.app")
            .header("X-Title", "HODOI Dictation");
    }

    const MAX_AI_RESPONSE_BYTES: usize = 5 * 1024 * 1024;
    let mut response = request.send().await.map_err(|e| TranslationError {
        message: format!("AI translation request failed: {e}"),
        retryable: true,
    })?;
    let status = response.status();
    if !status.is_success() {
        return Err(TranslationError {
            message: format!("AI translation request failed (HTTP {status})."),
            retryable: is_retryable_status(status.as_u16()),
        });
    }
    if let Some(len) = response.content_length() {
        if len > MAX_AI_RESPONSE_BYTES as u64 {
            return Err(TranslationError {
                message: "AI translation response exceeded maximum allowed size.".to_string(),
                retryable: false,
            });
        }
    }
    let mut body_bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|e| TranslationError {
        message: format!("Failed to read AI translation response: {e}"),
        retryable: true,
    })? {
        if body_bytes.len().saturating_add(chunk.len()) > MAX_AI_RESPONSE_BYTES {
            return Err(TranslationError {
                message: "AI translation response exceeded maximum allowed size.".to_string(),
                retryable: false,
            });
        }
        body_bytes.extend_from_slice(&chunk);
    }
    let text = String::from_utf8(body_bytes).map_err(|e| TranslationError {
        message: format!("AI translation response was not valid UTF-8: {e}"),
        retryable: true,
    })?;
    let payload: Value = serde_json::from_str(&text).map_err(|e| TranslationError {
        message: format!("Failed to parse AI translation response: {e}"),
        retryable: true,
    })?;
    let content = extract_message_content(&payload).ok_or_else(|| TranslationError {
        message: "AI translation response did not include message content.".to_string(),
        retryable: true,
    })?;
    let parsed = parse_batch_translations(&content, lines.len());
    if !parsed.iter().any(Option::is_some) {
        return Err(TranslationError {
            message: "AI returned no usable subtitle translations.".to_string(),
            retryable: true,
        });
    }
    Ok(parsed)
}

fn apply_batch_translations(
    results: &mut [Option<String>],
    start: usize,
    batch: &[Option<String>],
) -> bool {
    let mut applied = false;
    for (offset, item) in batch.iter().enumerate() {
        let Some(text) = item else {
            continue;
        };
        let Some(slot) = results.get_mut(start + offset) else {
            break;
        };
        *slot = Some(text.clone());
        applied = true;
    }
    applied
}

fn batch_failure_warning(
    batch_num: usize,
    total_batches: usize,
    error: &TranslationError,
) -> String {
    format!("Batch {batch_num}/{total_batches} failed: {}", error.message)
}

pub(crate) async fn translate_lines_with_ai<F>(
    client: &reqwest::Client,
    config: &AiTranslationStoredConfig,
    lines: &[String],
    target_lang: &str,
    mut on_progress: F,
) -> AiBatchTranslationOutcome
where
    F: FnMut(usize, usize, Option<String>),
{
    let mut results: Vec<Option<String>> = vec![None; lines.len()];
    let total = lines.len();
    let chunks: Vec<&[String]> = lines.chunks(BATCH_SIZE).collect();
    let total_batches = chunks.len();
    let mut warning: Option<String> = None;

    for (batch_index, chunk) in chunks.iter().enumerate() {
        let batch_num = batch_index + 1;
        let start = batch_index * BATCH_SIZE;
        let prev_context: Vec<String> = if batch_index == 0 {
            Vec::new()
        } else {
            let prev_chunk = chunks[batch_index - 1];
            let context_start = prev_chunk.len().saturating_sub(CONTEXT_OVERLAP_LINES);
            prev_chunk[context_start..].to_vec()
        };
        let mut last_error: Option<TranslationError> = None;
        let mut succeeded = false;
        for attempt in 0..=MAX_BATCH_RETRIES {
            if attempt > 0 {
                on_progress(
                    start,
                    total,
                    Some(format!(
                        "Retrying batch {batch_num}/{total_batches} ({attempt}/{MAX_BATCH_RETRIES})..."
                    )),
                );
                let backoff = Duration::from_secs((2u64 << (attempt - 1)).min(10));
                tokio::time::sleep(backoff).await;
            }
            let attempt_result = request_translation(
                client,
                config,
                chunk,
                &prev_context,
                target_lang,
                Duration::from_secs(BATCH_TIMEOUT_SECS),
            )
            .await;
            match attempt_result {
                Ok(batch) if apply_batch_translations(&mut results, start, &batch) => {
                    succeeded = true;
                    break;
                }
                Ok(_) => {
                    last_error = Some(TranslationError {
                        message: "AI returned no usable subtitle translations.".to_string(),
                        retryable: true,
                    });
                }
                Err(error) => {
                    let retryable = error.retryable;
                    last_error = Some(error);
                    if !retryable {
                        break;
                    }
                }
            }
        }
        if succeeded {
            on_progress((start + chunk.len()).min(total), total, None);
            continue;
        }
        let error = last_error.unwrap_or(TranslationError {
            message: "Unknown AI translation error.".to_string(),
            retryable: true,
        });
        warning = Some(batch_failure_warning(batch_num, total_batches, &error));
        break;
    }

    AiBatchTranslationOutcome {
        translations: results,
        warning,
    }
}

fn config_view(config: &AiTranslationStoredConfig) -> AiTranslationConfigView {
    AiTranslationConfigView {
        enabled: config.enabled,
        provider: config.provider.clone(),
        has_api_key: !config.api_key.trim().is_empty(),
        api_key_masked: mask_api_key(&config.api_key),
        model: config.model.clone(),
        base_url: config.base_url.clone(),
        verified: config.verified,
        verified_at: config.verified_at.clone(),
    }
}

#[tauri::command]
pub fn get_ai_translation_config(app: AppHandle) -> Result<AiTranslationConfigView, String> {
    Ok(config_view(&load_stored_config(&app)))
}

#[tauri::command]
pub fn save_ai_translation_config(
    app: AppHandle,
    input: SaveAiTranslationInput,
) -> Result<AiTranslationConfigView, String> {
    let existing = load_stored_config(&app);
    let provider = normalize_provider(&input.provider);
    let mut model = input.model.trim().to_string();
    let base_url = input.base_url.trim().to_string();
    let mut api_key = match input.api_key {
        None => existing.api_key.trim().to_string(),
        Some(key) => key.trim().to_string(),
    };
    if provider == "kilo" {
        model = "kilo-auto/free".to_string();
        api_key = String::new();
    } else if model.is_empty() {
        if let Some(default_model) = provider_default_model(&provider) {
            model = default_model.to_string();
        }
    }

    let changed = existing.provider != provider
        || existing.model != model
        || existing.base_url != base_url
        || existing.api_key != api_key;
    let saved = AiTranslationStoredConfig {
        enabled: input.enabled,
        provider,
        api_key,
        model,
        base_url,
        verified: if changed { false } else { existing.verified },
        verified_at: if changed { None } else { existing.verified_at },
    };
    save_stored_config(&app, &saved)?;
    Ok(config_view(&saved))
}

async fn test_config_inner(config: &AiTranslationStoredConfig) -> Result<String, String> {
    let provider = config.provider.trim().to_ascii_lowercase();
    if provider == "none" {
        return Err("Choose an AI translation provider first.".to_string());
    }
    if config.model.trim().is_empty() {
        return Err("Model is required.".to_string());
    }
    resolve_provider_endpoint_and_model(&provider, &config.base_url, &config.model)?;
    if provider_requires_key(&provider) && config.api_key.trim().is_empty() {
        return Err("API key is required for this provider.".to_string());
    }
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .redirect(reqwest::redirect::Policy::limited(5))
        .build()
        .map_err(|e| format!("Failed to build HTTP client: {e}"))?;
    let sample_lines = vec!["Hello, welcome to HODOI Dictation.".to_string()];
    let parsed = request_translation(
        &client,
        config,
        &sample_lines,
        &[],
        "vi",
        Duration::from_secs(20),
    )
    .await
    .map_err(|error| error.message)?;
    parsed
        .into_iter()
        .flatten()
        .next()
        .filter(|sample| !sample.trim().is_empty())
        .ok_or_else(|| "AI returned an empty translation.".to_string())
}

#[tauri::command]
pub async fn test_ai_translation_config(
    app: AppHandle,
) -> Result<AiTranslationTestResult, String> {
    let mut config = load_stored_config(&app);
    match test_config_inner(&config).await {
        Ok(sample_output) => {
            config.verified = true;
            config.verified_at = Some(now_iso());
            save_stored_config(&app, &config)?;
            Ok(AiTranslationTestResult {
                ok: true,
                sample_output,
                config: config_view(&config),
            })
        }
        Err(error) => {
            config.verified = false;
            config.verified_at = None;
            let _ = save_stored_config(&app, &config);
            Err(error)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_provider_endpoints_and_models() {
        let (endpoint, model) = resolve_provider_endpoint_and_model("kilo", "", "").unwrap();
        assert_eq!(endpoint, "https://api.kilo.ai/api/gateway/chat/completions");
        assert_eq!(model, "kilo-auto/free");

        let (endpoint, model) = resolve_provider_endpoint_and_model("gemini", "", "").unwrap();
        assert_eq!(
            endpoint,
            "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
        );
        assert_eq!(model, "gemini-2.5-flash-lite");

        let (endpoint, model) = resolve_provider_endpoint_and_model("openai", "", "").unwrap();
        assert_eq!(endpoint, "https://api.openai.com/v1/chat/completions");
        assert_eq!(model, "gpt-4o-mini");

        let (endpoint, model) = resolve_provider_endpoint_and_model("openrouter", "", "").unwrap();
        assert_eq!(endpoint, "https://openrouter.ai/api/v1/chat/completions");
        assert_eq!(model, "google/gemini-2.5-flash-lite");

        let (endpoint, model) = resolve_provider_endpoint_and_model("deepseek", "", "").unwrap();
        assert_eq!(endpoint, "https://api.deepseek.com/v1/chat/completions");
        assert_eq!(model, "deepseek-chat");

        let (endpoint, model) =
            resolve_provider_endpoint_and_model("custom", "https://example.com/v1/", "my-model")
                .unwrap();
        assert_eq!(endpoint, "https://example.com/v1/chat/completions");
        assert_eq!(model, "my-model");

        let (endpoint, model) = resolve_provider_endpoint_and_model(
            "custom",
            "http://localhost:8080/v1/chat/completions",
            "local-model",
        )
        .unwrap();
        assert_eq!(endpoint, "http://localhost:8080/v1/chat/completions");
        assert_eq!(model, "local-model");

        assert!(resolve_provider_endpoint_and_model("custom", "https://example.com/v1", "").is_err());
        assert!(resolve_provider_endpoint_and_model("custom", "http://example.com/v1", "m").is_err());
        assert!(resolve_provider_endpoint_and_model("custom", "https://user:pass@example.com/v1", "m").is_err());
        assert!(resolve_provider_endpoint_and_model("custom", "file:///tmp/model", "m").is_err());
        assert!(resolve_provider_endpoint_and_model("custom", "javascript:alert(1)", "m").is_err());
        assert!(resolve_provider_endpoint_and_model("none", "", "").is_err());
    }

    #[test]
    fn masks_api_keys_safely() {
        assert_eq!(mask_api_key(""), "");
        assert_eq!(mask_api_key("12345678"), "••••••••");
        assert_eq!(mask_api_key("123456789"), "1234••••6789");
        let unicode = "😀😀😀😀😀😀😀😀😀";
        assert_eq!(mask_api_key(unicode), "😀😀😀😀••••😀😀😀😀");
        assert_eq!(mask_api_key("😀😀😀😀😀😀😀😀"), "••••••••");
    }

    #[test]
    fn uses_expected_batch_constants() {
        assert_eq!(BATCH_SIZE, 100);
        assert_eq!(MAX_BATCH_RETRIES, 3);
    }

    #[test]
    fn builds_compact_json_map_prompts_with_context() {
        let lines = vec!["Hello".to_string(), "Goodbye".to_string()];
        let (system, user) = build_batch_prompts(&lines, &[], "vi");
        assert!(system.contains("Vietnamese"));
        assert!(system.contains("Return ONLY a valid JSON object"));
        assert_eq!(user, r#"{"1":"Hello","2":"Goodbye"}"#);

        let prev = vec![
            "one".to_string(),
            "two".to_string(),
            "three".to_string(),
        ];
        let (_, user_with_context) = build_batch_prompts(&lines, &prev, "vi");
        assert_eq!(
            user_with_context,
            "Previous context (for reference only, do NOT translate):\none\ntwo\nthree\n\nTranslate this JSON map:\n{\"1\":\"Hello\",\"2\":\"Goodbye\"}"
        );
    }

    #[test]
    fn parses_batch_translations() {
        assert_eq!(
            parse_batch_translations("1| Xin chào\n2| Tạm biệt", 2),
            vec![Some("Xin chào".to_string()), Some("Tạm biệt".to_string())]
        );
        assert_eq!(
            parse_batch_translations("1| Một\n4| Bốn", 3),
            vec![Some("Một".to_string()), None, None]
        );
        assert_eq!(
            parse_batch_translations("1| A\n2| B\n3| C", 2),
            vec![Some("A".to_string()), Some("B".to_string())]
        );
        assert_eq!(
            parse_batch_translations("```json\n[\"A\", \"B\"]\n```", 2),
            vec![Some("A".to_string()), Some("B".to_string())]
        );
        assert_eq!(
            parse_batch_translations("```\n1| A\n2| B\n```", 2),
            vec![Some("A".to_string()), Some("B".to_string())]
        );
        assert_eq!(
            parse_batch_translations("1| A\n2|   ", 2),
            vec![Some("A".to_string()), None]
        );
        assert_eq!(parse_batch_translations("", 2), vec![None, None]);
    }

    #[test]
    fn parses_json_map_and_array_formats() {
        assert_eq!(
            parse_batch_translations(
                r#"{"1": "Xin chào", "2": "Tạm biệt"}"#,
                2
            ),
            vec![Some("Xin chào".to_string()), Some("Tạm biệt".to_string())]
        );
        assert_eq!(
            parse_batch_translations(
                "Here is your translation:\n```json\n{\"1\":\"A\"}\n```",
                1
            ),
            vec![Some("A".to_string())]
        );
        assert_eq!(
            parse_batch_translations(r#"{"translations": ["A", "B"]}"#, 2),
            vec![Some("A".to_string()), Some("B".to_string())]
        );
        assert_eq!(
            parse_batch_translations(r#"{"translations": {"1": "A"}}"#, 1),
            vec![Some("A".to_string())]
        );
        assert_eq!(
            parse_batch_translations(
                r#"{"items": [{"id": 1, "translation": "A"}]}"#,
                2
            ),
            vec![Some("A".to_string()), None]
        );
        assert_eq!(
            parse_batch_translations(r#"["A", "B"]"#, 3),
            vec![Some("A".to_string()), Some("B".to_string()), None]
        );
        assert_eq!(
            parse_batch_translations(r#"[{"id": "2", "text": "B"}]"#, 2),
            vec![None, Some("B".to_string())]
        );
    }

    #[test]
    fn parses_numbered_line_formats() {
        assert_eq!(
            parse_batch_translations("1. A\n2: B", 2),
            vec![Some("A".to_string()), Some("B".to_string())]
        );
        assert_eq!(
            parse_batch_translations("1) A\n2- B", 2),
            vec![Some("A".to_string()), Some("B".to_string())]
        );
        assert_eq!(
            parse_batch_translations("[1] A", 1),
            vec![Some("A".to_string())]
        );
        assert_eq!(
            parse_batch_translations("**1.** A", 1),
            vec![Some("A".to_string())]
        );
        assert_eq!(
            parse_batch_translations("1| \"A\"", 1),
            vec![Some("A".to_string())]
        );
    }

    #[test]
    fn classifies_retryable_http_statuses() {
        for status in [408u16, 429, 500, 502, 503, 504] {
            assert!(is_retryable_status(status), "expected {status} retryable");
        }
        for status in [400u16, 401, 403, 404, 422] {
            assert!(
                !is_retryable_status(status),
                "expected {status} non-retryable"
            );
        }
    }

    #[test]
    fn partial_batch_retention_preserves_prior_batches() {
        let mut results: Vec<Option<String>> = vec![None; 4];
        assert!(apply_batch_translations(
            &mut results,
            0,
            &[Some("A".to_string()), Some("B".to_string())]
        ));
        let error = TranslationError {
            message: "AI translation request failed (HTTP 503).".to_string(),
            retryable: true,
        };
        let warning = batch_failure_warning(2, 2, &error);
        assert_eq!(
            results,
            vec![Some("A".to_string()), Some("B".to_string()), None, None]
        );
        assert_eq!(
            warning,
            "Batch 2/2 failed: AI translation request failed (HTTP 503)."
        );
        assert!(!apply_batch_translations(&mut results, 2, &[None, None]));
        assert_eq!(results[0], Some("A".to_string()));
    }

    #[test]
    fn requires_enabled_and_verified_for_fallback() {
        let mut config = AiTranslationStoredConfig {
            enabled: true,
            provider: "openai".to_string(),
            api_key: "sk-test".to_string(),
            model: "gpt-4o-mini".to_string(),
            ..Default::default()
        };
        assert!(!is_config_ready_for_fallback(&config));
        config.verified = true;
        assert!(is_config_ready_for_fallback(&config));
        config.api_key.clear();
        assert!(!is_config_ready_for_fallback(&config));

        let kilo = AiTranslationStoredConfig {
            enabled: true,
            verified: true,
            provider: "kilo".to_string(),
            ..Default::default()
        };
        assert!(is_config_ready_for_fallback(&kilo));

        let custom_invalid = AiTranslationStoredConfig {
            enabled: true,
            verified: true,
            provider: "custom".to_string(),
            base_url: "file:///tmp".to_string(),
            model: "m".to_string(),
            ..Default::default()
        };
        assert!(!is_config_ready_for_fallback(&custom_invalid));
    }
}
