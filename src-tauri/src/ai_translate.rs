use std::fs;
use std::path::PathBuf;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};
use url::Url;

const BATCH_SIZE: usize = 25;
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
    fs::write(&path, text).map_err(|e| format!("Failed to save AI translation config: {e}"))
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
                .map_err(|_| "Custom base URL must be a valid http:// or https:// URL.".to_string())?;
            if !matches!(parsed.scheme(), "http" | "https") || parsed.host_str().is_none() {
                return Err("Custom base URL must start with http:// or https://.".to_string());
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

fn parse_batch_translations(raw: &str, expected: usize) -> Vec<Option<String>> {
    let mut result: Vec<Option<String>> = vec![None; expected];
    let text = strip_code_fence(raw);

    let mut numbered_matches = 0usize;
    for line in text.lines() {
        let line = line.trim();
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
        let rest = line[digits_end..].trim_start();
        let Some(separator) = rest.chars().next() else {
            continue;
        };
        if !matches!(separator, '|' | '.' | ':') {
            continue;
        }
        if number == 0 || number > expected {
            continue;
        }
        let translated = rest[separator.len_utf8()..].trim();
        if translated.is_empty() {
            continue;
        }
        result[number - 1] = Some(translated.to_string());
        numbered_matches += 1;
    }
    if numbered_matches > 0 {
        return result;
    }

    if let Ok(items) = serde_json::from_str::<Vec<String>>(&text) {
        for (index, item) in items.into_iter().take(expected).enumerate() {
            let trimmed = item.trim();
            if !trimmed.is_empty() {
                result[index] = Some(trimmed.to_string());
            }
        }
    }
    result
}

async fn request_translation(
    client: &reqwest::Client,
    config: &AiTranslationStoredConfig,
    lines: &[String],
    target_lang: &str,
    timeout: Duration,
) -> Result<Vec<Option<String>>, String> {
    let provider = config.provider.trim().to_ascii_lowercase();
    let (endpoint, model) =
        resolve_provider_endpoint_and_model(&provider, &config.base_url, &config.model)?;
    if provider_requires_key(&provider) && config.api_key.trim().is_empty() {
        return Err("API key is required for this provider.".to_string());
    }

    let target_name = target_language_name(target_lang);
    let system_prompt = format!(
        "You are a subtitle translator. Translate each numbered line naturally into {target_name}. Preserve the exact numbering format 'N| translation' with one line per item and no extra commentary."
    );
    let user_prompt = lines
        .iter()
        .enumerate()
        .map(|(index, line)| format!("{}| {}", index + 1, line))
        .collect::<Vec<_>>()
        .join("\n");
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

    let response = request
        .send()
        .await
        .map_err(|e| format!("AI translation request failed: {e}"))?;
    let status = response.status();
    if !status.is_success() {
        return Err(format!("AI translation request failed (HTTP {status})."));
    }
    let text = response
        .text()
        .await
        .map_err(|e| format!("Failed to read AI translation response: {e}"))?;
    let payload: Value = serde_json::from_str(&text)
        .map_err(|e| format!("Failed to parse AI translation response: {e}"))?;
    let content = payload
        .pointer("/choices/0/message/content")
        .and_then(Value::as_str)
        .ok_or_else(|| "AI translation response did not include message content.".to_string())?;
    Ok(parse_batch_translations(content, lines.len()))
}

pub(crate) async fn translate_lines_with_ai<F>(
    client: &reqwest::Client,
    config: &AiTranslationStoredConfig,
    lines: &[String],
    target_lang: &str,
    mut on_progress: F,
) -> Result<Vec<Option<String>>, String>
where
    F: FnMut(usize, usize),
{
    let mut results: Vec<Option<String>> = vec![None; lines.len()];
    let total = lines.len();
    for (batch_index, chunk) in lines.chunks(BATCH_SIZE).enumerate() {
        let batch = request_translation(
            client,
            config,
            chunk,
            target_lang,
            Duration::from_secs(30),
        )
        .await?;
        let start = batch_index * BATCH_SIZE;
        for (offset, item) in batch.into_iter().enumerate() {
            results[start + offset] = item;
        }
        on_progress((start + chunk.len()).min(total), total);
    }
    Ok(results)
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
        .build()
        .map_err(|e| format!("Failed to build HTTP client: {e}"))?;
    let sample_lines = vec!["Hello, welcome to HODOI Dictation.".to_string()];
    let parsed = request_translation(
        &client,
        config,
        &sample_lines,
        "vi",
        Duration::from_secs(20),
    )
    .await?;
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
    fn parses_batch_translations() {
        assert_eq!(
            parse_batch_translations("1| Xin chào\n2| Tạm biệt", 2),
            vec![Some("Xin chào".to_string()), Some("Tạm biệt".to_string())]
        );
        assert_eq!(
            parse_batch_translations("1. Một\n2: Hai", 2),
            vec![Some("Một".to_string()), Some("Hai".to_string())]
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
            parse_batch_translations("[\"A\", \"B\"]", 3),
            vec![Some("A".to_string()), Some("B".to_string()), None]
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
