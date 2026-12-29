use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Window};
use url::Url;

use crate::{ai_translate, storage};

const ANDROID_USER_AGENT: &str = "com.google.android.youtube/20.10.38 (Linux; U; Android 14)";
const PLAYER_ENDPOINT: &str = "https://www.youtube.com/youtubei/v1/player?prettyPrint=false";
const HTTP_CONNECT_TIMEOUT_SECS: u64 = 10;
const HTTP_REQUEST_TIMEOUT_SECS: u64 = 30;
const MAX_PLAYER_RESPONSE_BYTES: usize = 10 * 1024 * 1024;
const MAX_CAPTION_RESPONSE_BYTES: usize = 5 * 1024 * 1024;
const NO_CAPTIONS_ERROR: &str = "This YouTube video has no English or Chinese subtitles/captions available. Choose a video with captions (CC) or add an .srt file manually.";
static YT_IMPORT_IN_FLIGHT: AtomicBool = AtomicBool::new(false);

struct ImportInFlightGuard;

impl ImportInFlightGuard {
    fn acquire() -> Result<Self, String> {
        if YT_IMPORT_IN_FLIGHT
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return Err("Another YouTube import is already in progress. Please wait for it to finish.".to_string());
        }
        Ok(Self)
    }
}

impl Drop for ImportInFlightGuard {
    fn drop(&mut self) {
        YT_IMPORT_IN_FLIGHT.store(false, Ordering::SeqCst);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct YoutubeImportResult {
    pub id: String,
    pub video_id: String,
    pub url_youtube: String,
    pub title: String,
    pub subtitle_file: String,
    pub language: String,
    pub translated_language: Option<String>,
    pub translation_source: Option<String>,
    pub translation_warning: Option<String>,
    pub subtitle_source: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct SelectedTrack {
    base_url: String,
    lang_code: String,
    is_auto: bool,
    dictation_language: String,
}

pub(crate) fn validate_vault_folder_name(name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Vault name cannot be empty.".to_string());
    }
    if trimmed == "." || trimmed == ".." {
        return Err("Vault name cannot be \".\" or \"..\".".to_string());
    }
    if trimmed.chars().count() > 80 {
        return Err("Vault name must be 80 characters or fewer.".to_string());
    }
    if trimmed.ends_with('.') || trimmed.ends_with(' ') {
        return Err("Vault name cannot end with a period or space.".to_string());
    }
    let stem = trimmed
        .split('.')
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();
    if matches!(
        stem.as_str(),
        "con"
            | "prn"
            | "aux"
            | "nul"
            | "com1"
            | "com2"
            | "com3"
            | "com4"
            | "com5"
            | "com6"
            | "com7"
            | "com8"
            | "com9"
            | "lpt1"
            | "lpt2"
            | "lpt3"
            | "lpt4"
            | "lpt5"
            | "lpt6"
            | "lpt7"
            | "lpt8"
            | "lpt9"
    ) {
        return Err("Vault name cannot use a reserved system filename.".to_string());
    }
    if trimmed.chars().any(|ch| {
        ch.is_control() || matches!(ch, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|')
    }) {
        return Err("Vault name contains characters that are not allowed in folder names.".to_string());
    }
    Ok(trimmed.to_string())
}

pub(crate) fn is_valid_video_id(id: &str) -> bool {
    id.len() == 11
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

pub(crate) fn extract_youtube_video_id(url: &str) -> Option<String> {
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

pub(crate) fn is_safe_youtube_url(url: &str) -> bool {
    let trimmed = url.trim();
    if trimmed.is_empty()
        || trimmed
            .chars()
            .any(|ch| ch.is_whitespace() || ch.is_control())
    {
        return false;
    }
    let Ok(parsed) = Url::parse(trimmed) else {
        return false;
    };
    if (parsed.scheme() != "https" && parsed.scheme() != "http")
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.port().is_some()
    {
        return false;
    }
    let Some(host) = parsed.host_str() else {
        return false;
    };
    let host = host.to_ascii_lowercase();
    let host = host.strip_prefix("www.").unwrap_or(&host);
    if !matches!(host, "youtube.com" | "m.youtube.com" | "youtu.be") {
        return false;
    }
    if extract_youtube_video_id(trimmed).is_some() {
        return true;
    }
    let has_list = parsed
        .query_pairs()
        .any(|(key, value)| key == "list" && !value.is_empty());
    has_list && matches!(parsed.path(), "/playlist" | "/watch")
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

fn is_auto_track(track: &Value) -> bool {
    track.get("kind").and_then(Value::as_str) == Some("asr")
}

fn language_codes(language: &str) -> &'static [&'static str] {
    match language {
        "zh" => &["zh-Hans", "zh-CN", "zh", "zh-Hant", "zh-TW"],
        "vi" => &["vi", "vi-VN"],
        _ => &["en", "en-US", "en-GB", "en-orig"],
    }
}

fn track_language_rank(code: &str, language: &str) -> Option<usize> {
    let codes = language_codes(language);
    if let Some(index) = codes
        .iter()
        .position(|candidate| candidate.eq_ignore_ascii_case(code))
    {
        return Some(index);
    }
    let lowered = code.to_ascii_lowercase();
    let matches_prefix = if language == "zh" {
        lowered.starts_with("zh")
    } else {
        lowered.starts_with(&format!("{language}-"))
    };
    matches_prefix.then_some(codes.len())
}

fn normalize_translate_lang(value: &str) -> Option<&'static str> {
    match value.trim().to_ascii_lowercase().as_str() {
        "vi" => Some("vi"),
        "en" => Some("en"),
        "zh" => Some("zh"),
        _ => None,
    }
}

fn pick_track(tracks: &[Value], language: &str, auto: bool) -> Option<SelectedTrack> {
    tracks
        .iter()
        .filter(|track| is_auto_track(track) == auto)
        .filter_map(|track| {
            let code = track.get("languageCode").and_then(Value::as_str)?;
            let base_url = track
                .get("baseUrl")
                .and_then(Value::as_str)
                .filter(|url| !url.is_empty())?;
            let rank = track_language_rank(code, language)?;
            Some((
                rank,
                SelectedTrack {
                    base_url: base_url.to_string(),
                    lang_code: code.to_string(),
                    is_auto: auto,
                    dictation_language: if language == "zh" {
                        "chinese"
                    } else {
                        "english"
                    }
                    .to_string(),
                },
            ))
        })
        .min_by_key(|(rank, _)| *rank)
        .map(|(_, selected)| selected)
}

fn normalize_language_preference(value: &str) -> Option<&'static str> {
    let lowered = value.trim().to_ascii_lowercase();
    if lowered.starts_with("zh") {
        Some("zh")
    } else if lowered.starts_with("en") {
        Some("en")
    } else {
        None
    }
}

fn select_caption_track(
    tracks: &[Value],
    lang_pref: &str,
    default_lang: Option<&str>,
) -> Option<SelectedTrack> {
    let pref = lang_pref.trim().to_ascii_lowercase();
    if pref == "en" || pref == "zh" {
        return pick_track(tracks, &pref, false).or_else(|| pick_track(tracks, &pref, true));
    }

    let inferred_default = default_lang
        .and_then(normalize_language_preference)
        .or_else(|| {
            tracks
                .iter()
                .find(|track| !is_auto_track(track))
                .and_then(|track| {
                    track
                        .get("languageCode")
                        .and_then(Value::as_str)
                        .and_then(normalize_language_preference)
                })
        });

    if let Some(language) = inferred_default {
        if let Some(selected) = pick_track(tracks, language, false) {
            return Some(selected);
        }
    }
    for language in ["en", "zh"] {
        if let Some(selected) = pick_track(tracks, language, false) {
            return Some(selected);
        }
    }
    if let Some(language) = inferred_default {
        if let Some(selected) = pick_track(tracks, language, true) {
            return Some(selected);
        }
    }
    for language in ["en", "zh"] {
        if let Some(selected) = pick_track(tracks, language, true) {
            return Some(selected);
        }
    }
    None
}

fn decode_entity(entity: &str) -> Option<String> {
    let value = match entity {
        "amp" => "&".to_string(),
        "lt" => "<".to_string(),
        "gt" => ">".to_string(),
        "quot" => "\"".to_string(),
        "apos" => "'".to_string(),
        "nbsp" => " ".to_string(),
        _ => {
            let numeric = entity.strip_prefix('#')?;
            let code = if let Some(hex) = numeric
                .strip_prefix('x')
                .or_else(|| numeric.strip_prefix('X'))
            {
                u32::from_str_radix(hex, 16).ok()?
            } else {
                numeric.parse::<u32>().ok()?
            };
            char::from_u32(code)?.to_string()
        }
    };
    Some(value)
}

fn decode_entities(input: &str) -> String {
    let mut output = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(amp) = rest.find('&') {
        output.push_str(&rest[..amp]);
        let after = &rest[amp + 1..];
        if let Some(semi) = after.find(';') {
            if let Some(decoded) = decode_entity(&after[..semi]) {
                output.push_str(&decoded);
                rest = &after[semi + 1..];
                continue;
            }
        }
        output.push('&');
        rest = after;
    }
    output.push_str(rest);
    output
}

fn extract_cue_text(content: &str) -> String {
    let mut raw_text = String::with_capacity(content.len());
    let mut rest = content;
    while let Some(lt) = rest.find('<') {
        raw_text.push_str(&rest[..lt]);
        let after = &rest[lt..];
        if let Some(gt) = after.find('>') {
            let tag = after[1..gt].trim().trim_start_matches('/').to_ascii_lowercase();
            if tag == "br" || tag == "br/" {
                raw_text.push(' ');
            }
            rest = &after[gt + 1..];
        } else {
            raw_text.push_str(after);
            rest = "";
        }
    }
    raw_text.push_str(rest);
    decode_entities(&raw_text)
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn parse_tag_attributes(tag: &str) -> Vec<(String, String)> {
    let mut attributes = Vec::new();
    let mut chars = tag.chars().peekable();

    while matches!(chars.peek(), Some(ch) if !ch.is_whitespace() && *ch != '>') {
        chars.next();
    }

    loop {
        while matches!(chars.peek(), Some(ch) if ch.is_whitespace()) {
            chars.next();
        }
        match chars.peek() {
            None | Some('/') | Some('>') => break,
            _ => {}
        }

        let mut name = String::new();
        while let Some(&ch) = chars.peek() {
            if ch.is_whitespace() || ch == '=' || ch == '/' || ch == '>' {
                break;
            }
            name.push(ch);
            chars.next();
        }
        while matches!(chars.peek(), Some(ch) if ch.is_whitespace()) {
            chars.next();
        }

        if chars.peek() == Some(&'=') {
            chars.next();
            while matches!(chars.peek(), Some(ch) if ch.is_whitespace()) {
                chars.next();
            }
            let quote = chars.peek().copied();
            let value = if quote == Some('"') || quote == Some('\'') {
                chars.next();
                let delimiter = quote.unwrap();
                let mut buf = String::new();
                while let Some(ch) = chars.next() {
                    if ch == delimiter {
                        break;
                    }
                    buf.push(ch);
                }
                buf
            } else {
                let mut buf = String::new();
                while let Some(&ch) = chars.peek() {
                    if ch.is_whitespace() || ch == '/' || ch == '>' {
                        break;
                    }
                    buf.push(ch);
                    chars.next();
                }
                buf
            };
            if !name.is_empty() {
                attributes.push((name.to_ascii_lowercase(), decode_entities(&value)));
            }
        } else if !name.is_empty() {
            attributes.push((name.to_ascii_lowercase(), String::new()));
        } else {
            chars.next();
        }
    }

    attributes
}

fn parse_millis(value: &str) -> Option<u64> {
    let parsed = value.trim().parse::<f64>().ok()?;
    if !parsed.is_finite() || parsed < 0.0 {
        return None;
    }
    Some(parsed.round() as u64)
}

fn parse_seconds_to_millis(value: &str) -> Option<u64> {
    let parsed = value.trim().parse::<f64>().ok()?;
    if !parsed.is_finite() || parsed < 0.0 {
        return None;
    }
    Some((parsed * 1000.0).round() as u64)
}

struct XmlCue {
    start_ms: u64,
    end_ms: Option<u64>,
    text: String,
}

fn find_closing_tag(haystack: &str, lowercase_marker: &str) -> Option<usize> {
    haystack.to_ascii_lowercase().find(lowercase_marker)
}

fn timedtext_xml_to_clean_cues(raw: &str) -> Result<Vec<RawCleanCue>, String> {
    let mut xml_cues: Vec<XmlCue> = Vec::new();
    let mut rest = raw;

    while let Some(lt) = rest.find('<') {
        let after_lt = &rest[lt + 1..];
        let Some(gt) = after_lt.find('>') else {
            break;
        };
        let tag_content = &after_lt[..gt];
        let tag_trimmed = tag_content.trim();
        let lower = tag_trimmed.to_ascii_lowercase();

        let tag_name = lower
            .split(|ch: char| ch.is_whitespace() || ch == '/')
            .next()
            .unwrap_or("");
        let is_p = tag_name == "p" && !lower.starts_with('/');
        let is_text = tag_name == "text" && !lower.starts_with('/');

        if is_p || is_text {
            let attributes = parse_tag_attributes(tag_trimmed);
            let attr = |key: &str| {
                attributes
                    .iter()
                    .find(|(name, _)| name == key)
                    .map(|(_, value)| value.as_str())
            };
            let content_start = &after_lt[gt + 1..];
            let closing_marker = if is_p { "</p>" } else { "</text>" };
            if let Some(close_index) = find_closing_tag(content_start, closing_marker) {
                let content = &content_start[..close_index];
                let text = extract_cue_text(content);
                if !text.is_empty() {
                    let start_ms = if is_p {
                        attr("t").and_then(parse_millis)
                    } else {
                        attr("start").and_then(parse_seconds_to_millis)
                    };
                    if let Some(start_ms) = start_ms {
                        let duration_ms = if is_p {
                            attr("d").and_then(parse_millis)
                        } else {
                            attr("dur").and_then(parse_seconds_to_millis)
                        };
                        xml_cues.push(XmlCue {
                            start_ms,
                            end_ms: duration_ms.map(|duration| start_ms.saturating_add(duration)),
                            text,
                        });
                    }
                }
                rest = &content_start[close_index + closing_marker.len()..];
                continue;
            }
        }

        rest = &after_lt[gt + 1..];
    }

    if xml_cues.is_empty() {
        return Err("No valid subtitle cues found in the subtitle file.".to_string());
    }

    let mut cues: Vec<RawCleanCue> = Vec::new();
    for index in 0..xml_cues.len() {
        let cue = &xml_cues[index];
        let mut end = cue.end_ms.unwrap_or(0);
        if end <= cue.start_ms {
            end = xml_cues
                .get(index + 1)
                .map(|next| next.start_ms)
                .filter(|next_start| *next_start > cue.start_ms)
                .unwrap_or(cue.start_ms + 2000);
        }

        if let Some(last) = cues.last_mut() {
            if last.lines.len() == 1 && last.lines[0] == cue.text {
                last.end = last.end.max(end);
                continue;
            }
        }
        cues.push(RawCleanCue {
            start: cue.start_ms,
            end,
            lines: vec![cue.text.clone()],
        });
    }

    Ok(cues)
}

fn caption_body_to_cues(raw: &str) -> Result<Vec<RawCleanCue>, String> {
    let trimmed = raw.trim_start_matches('\u{feff}').trim_start();
    if trimmed.starts_with("WEBVTT") {
        vtt_to_clean_cues(raw)
    } else {
        timedtext_xml_to_clean_cues(trimmed)
    }
}

#[cfg(test)]
fn caption_body_to_clean_srt(raw: &str) -> Result<String, String> {
    format_cues_to_srt(&caption_body_to_cues(raw)?)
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

    decode_entities(&stripped)
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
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
        [h, m, s] => (
            h.parse::<u64>().ok()?,
            m.parse::<u64>().ok()?,
            s.parse::<u64>().ok()?,
        ),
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

fn format_srt_time(ms: u64) -> String {
    let hours = ms / 3_600_000;
    let minutes = (ms / 60_000) % 60;
    let seconds = (ms / 1000) % 60;
    let millis = ms % 1000;
    format!("{hours:02}:{minutes:02}:{seconds:02},{millis:03}")
}

fn format_cues_to_srt(cues: &[RawCleanCue]) -> Result<String, String> {
    if cues.is_empty() {
        return Err("No valid subtitle cues found in the subtitle file.".to_string());
    }
    let mut output = String::new();
    for (index, cue) in cues.iter().enumerate() {
        output.push_str(&format!(
            "{}\n{} --> {}\n{}\n\n",
            index + 1,
            format_srt_time(cue.start),
            format_srt_time(cue.end),
            cue.lines.join("\n")
        ));
    }
    Ok(output)
}

fn vtt_to_clean_cues(raw: &str) -> Result<Vec<RawCleanCue>, String> {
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
    Ok(cleaned
        .into_iter()
        .map(|cue| RawCleanCue {
            start: cue.start,
            end: cue.end,
            lines: vec![cue.lines.join(" ")],
        })
        .collect())
}

#[cfg(test)]
fn vtt_to_clean_srt(raw: &str) -> Result<String, String> {
    format_cues_to_srt(&vtt_to_clean_cues(raw)?)
}

fn merge_translated_cues(
    primary: &[RawCleanCue],
    translated: &[RawCleanCue],
) -> Vec<RawCleanCue> {
    primary
        .iter()
        .map(|p| {
            let primary_text = p.lines.join(" ");
            let mut matched: Vec<&RawCleanCue> = translated
                .iter()
                .filter(|t| {
                    let overlap = p.end.min(t.end).saturating_sub(p.start.max(t.start));
                    if overlap == 0 {
                        return false;
                    }
                    let duration = t.end.saturating_sub(t.start);
                    duration == 0 || overlap * 10 >= duration * 3
                })
                .collect();

            if matched.is_empty() {
                if let Some(best) = translated
                    .iter()
                    .filter(|t| p.end.min(t.end).saturating_sub(p.start.max(t.start)) > 0)
                    .max_by_key(|t| p.end.min(t.end).saturating_sub(p.start.max(t.start)))
                {
                    matched.push(best);
                } else if let Some(nearest) = translated
                    .iter()
                    .filter(|t| t.start.abs_diff(p.start) <= 500)
                    .min_by_key(|t| t.start.abs_diff(p.start))
                {
                    matched.push(nearest);
                }
            }

            let mut parts: Vec<String> = Vec::new();
            for t in matched {
                let text = t.lines.join(" ");
                if !text.is_empty() && !parts.contains(&text) {
                    parts.push(text);
                }
            }
            let trans_text = parts.join(" ");
            let mut lines = vec![primary_text.clone()];
            if !trans_text.is_empty() && trans_text != primary_text {
                lines.push(trans_text);
            }
            RawCleanCue {
                start: p.start,
                end: p.end,
                lines,
            }
        })
        .collect()
}

fn emit_progress(window: &Window, stage: &str, message: impl Into<String>) {
    let _ = window.emit(
        "youtube://progress",
        json!({ "stage": stage, "message": message.into() }),
    );
}

fn is_allowed_youtube_caption_url(raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().any(char::is_control) {
        return false;
    }
    let Ok(parsed) = Url::parse(trimmed) else {
        return false;
    };
    if parsed.scheme() != "https" || !parsed.username().is_empty() || parsed.password().is_some() {
        return false;
    }
    if parsed.port().is_some_and(|port| port != 443) {
        return false;
    }
    let Some(host) = parsed.host_str() else {
        return false;
    };
    let host = host.to_ascii_lowercase();
    host == "youtube.com"
        || host.ends_with(".youtube.com")
        || host == "googlevideo.com"
        || host.ends_with(".googlevideo.com")
}

async fn read_response_text_limited(
    mut response: reqwest::Response,
    max_bytes: usize,
    label: &str,
) -> Result<String, String> {
    if let Some(len) = response.content_length() {
        if len > max_bytes as u64 {
            return Err(format!("{label} exceeded maximum allowed response size."));
        }
    }
    let mut buf = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| format!("Failed to read {label}: {e}"))?
    {
        if buf.len().saturating_add(chunk.len()) > max_bytes {
            return Err(format!("{label} exceeded maximum allowed response size."));
        }
        buf.extend_from_slice(&chunk);
    }
    String::from_utf8(buf).map_err(|e| format!("{label} was not valid UTF-8: {e}"))
}

#[tauri::command]
pub async fn import_youtube_to_vault(
    app: AppHandle,
    window: Window,
    url: String,
    vault_dir: String,
    lang_pref: String,
    translate_lang: Option<String>,
) -> Result<YoutubeImportResult, String> {
    let _in_flight = ImportInFlightGuard::acquire()?;
    let video_id = extract_youtube_video_id(&url).ok_or_else(|| {
        "Invalid YouTube video URL. Please paste a single YouTube video link.".to_string()
    })?;

    let vault_path = storage::ensure_managed_vault_dir(&app, &PathBuf::from(&vault_dir))?;

    emit_progress(&window, "fetching_info", "Fetching video information...");
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(HTTP_CONNECT_TIMEOUT_SECS))
        .redirect(reqwest::redirect::Policy::limited(5))
        .build()
        .map_err(|e| format!("Failed to build HTTP client: {e}"))?;

    let payload = json!({
        "videoId": video_id,
        "context": {
            "client": {
                "clientName": "ANDROID",
                "clientVersion": "20.10.38",
                "hl": "en",
                "gl": "US"
            }
        }
    });

    let player_response = client
        .post(PLAYER_ENDPOINT)
        .timeout(Duration::from_secs(HTTP_REQUEST_TIMEOUT_SECS))
        .header("User-Agent", ANDROID_USER_AGENT)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Failed to fetch YouTube video information: {e}"))?;
    if !player_response.status().is_success() {
        return Err(format!(
            "Failed to fetch YouTube video information (HTTP {}).",
            player_response.status()
        ));
    }
    let player_text = read_response_text_limited(
        player_response,
        MAX_PLAYER_RESPONSE_BYTES,
        "YouTube video information",
    )
    .await?;
    let player: Value = serde_json::from_str(&player_text)
        .map_err(|e| format!("Failed to parse YouTube video information: {e}"))?;

    if let Some(status) = player
        .pointer("/playabilityStatus/status")
        .and_then(Value::as_str)
    {
        if status != "OK" {
            let reason = player
                .pointer("/playabilityStatus/reason")
                .and_then(Value::as_str)
                .unwrap_or(status);
            return Err(format!("YouTube video is not playable: {reason}"));
        }
    }

    let title = player
        .pointer("/videoDetails/title")
        .and_then(Value::as_str)
        .filter(|title| !title.trim().is_empty())
        .unwrap_or("YouTube Video")
        .to_string();

    let tracks = player
        .pointer("/captions/playerCaptionsTracklistRenderer/captionTracks")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let default_lang = player
        .pointer("/videoDetails/defaultAudioLanguage")
        .and_then(Value::as_str)
        .or_else(|| {
            player
                .pointer("/videoDetails/defaultLanguage")
                .and_then(Value::as_str)
        })
        .or_else(|| {
            player
                .pointer("/videoDetails/language")
                .and_then(Value::as_str)
        });

    let selected =
        select_caption_track(tracks, &lang_pref, default_lang).ok_or_else(|| NO_CAPTIONS_ERROR.to_string())?;
    if !is_allowed_youtube_caption_url(&selected.base_url) {
        return Err("Refused to fetch subtitles from an untrusted caption URL.".to_string());
    }

    emit_progress(&window, "downloading_subtitles", "Downloading subtitles...");
    let caption_response = client
        .get(&selected.base_url)
        .timeout(Duration::from_secs(HTTP_REQUEST_TIMEOUT_SECS))
        .header("User-Agent", ANDROID_USER_AGENT)
        .send()
        .await
        .map_err(|e| format!("Failed to download YouTube subtitles: {e}"))?;
    if !caption_response.status().is_success() {
        return Err(format!(
            "Failed to download YouTube subtitles (HTTP {}).",
            caption_response.status()
        ));
    }
    let raw_captions = read_response_text_limited(
        caption_response,
        MAX_CAPTION_RESPONSE_BYTES,
        "YouTube subtitles",
    )
    .await?;
    if raw_captions.trim().is_empty() {
        return Err("YouTube returned an empty subtitle file.".to_string());
    }

    emit_progress(&window, "normalizing_subtitles", "Normalizing subtitles...");
    let mut primary_cues = caption_body_to_cues(&raw_captions)?;
    let mut translated_language: Option<String> = None;
    let mut translation_source: Option<String> = None;
    let mut translation_warning: Option<String> = None;
    let requested_translation = translate_lang
        .as_deref()
        .and_then(normalize_translate_lang)
        .filter(|lang| {
            !(*lang == "en" && selected.dictation_language == "english"
                || *lang == "zh" && selected.dictation_language == "chinese")
        });

    if let Some(lang) = requested_translation {
        if let Some(track) = pick_track(tracks, lang, false).or_else(|| pick_track(tracks, lang, true))
        {
            if is_allowed_youtube_caption_url(&track.base_url) {
                if let Ok(response) = client
                    .get(&track.base_url)
                    .timeout(Duration::from_secs(HTTP_REQUEST_TIMEOUT_SECS))
                    .header("User-Agent", ANDROID_USER_AGENT)
                    .send()
                    .await
                {
                    if response.status().is_success() {
                        if let Ok(raw_translation) = read_response_text_limited(
                            response,
                            MAX_CAPTION_RESPONSE_BYTES,
                            "YouTube translated subtitles",
                        )
                        .await
                        {
                            if let Ok(translated_cues) = caption_body_to_cues(&raw_translation) {
                                let merged = merge_translated_cues(&primary_cues, &translated_cues);
                                if merged.iter().any(|cue| cue.lines.len() > 1) {
                                    primary_cues = merged;
                                    translated_language = Some(lang.to_string());
                                    translation_source = Some("youtube".to_string());
                                }
                            }
                        }
                    }
                }
            }
        }

        if translated_language.is_none() {
            let ai_config = ai_translate::load_stored_config(&app);
            if ai_translate::is_config_ready_for_fallback(&ai_config) {
                emit_progress(&window, "translating_subtitles", "Translating subtitles with AI...");
                let source_lines: Vec<String> = primary_cues
                    .iter()
                    .map(|cue| cue.lines.join(" "))
                    .collect();
                let outcome = ai_translate::translate_lines_with_ai(
                    &client,
                    &ai_config,
                    &source_lines,
                    lang,
                    |done, total, message| {
                        emit_progress(
                            &window,
                            "translating_subtitles",
                            message.unwrap_or_else(|| {
                                format!("Translating subtitles with AI... ({done}/{total})")
                            }),
                        );
                    },
                )
                .await;
                let mut any_translated = false;
                for (index, cue) in primary_cues.iter_mut().enumerate() {
                    if let Some(Some(translated_text)) = outcome.translations.get(index) {
                        let primary_text = cue.lines.join(" ");
                        if !translated_text.is_empty() && *translated_text != primary_text {
                            cue.lines.push(translated_text.clone());
                            any_translated = true;
                        }
                    }
                }
                if any_translated {
                    translated_language = Some(lang.to_string());
                    translation_source = Some("ai".to_string());
                }
                translation_warning = outcome.warning.or_else(|| {
                    if !any_translated {
                        Some("AI returned no usable subtitle translations.".to_string())
                    } else {
                        None
                    }
                });
            }
        }
    }

    let clean_srt = format_cues_to_srt(&primary_cues)?;
    let slug = sanitize_slug(&title, &video_id);
    let subtitle_file = format!("{slug}.srt");
    let subtitle_dest = vault_path.join(&subtitle_file);
    tokio::fs::write(&subtitle_dest, clean_srt.as_bytes())
        .await
        .map_err(|e| format!("Failed to write subtitle file: {e}"))?;

    emit_progress(
        &window,
        "done",
        format!("Imported \"{title}\" subtitles into vault."),
    );

    Ok(YoutubeImportResult {
        id: slug,
        video_id: video_id.clone(),
        url_youtube: format!("https://www.youtube.com/watch?v={video_id}"),
        title,
        subtitle_file,
        language: selected.dictation_language,
        translated_language,
        translation_source,
        translation_warning,
        subtitle_source: if selected.is_auto { "auto" } else { "manual" }.to_string(),
    })
}

fn validate_relative_filename(name: &str) -> Result<&str, String> {
    if name.is_empty()
        || name == "."
        || name == ".."
        || name == "meta_vault.json"
        || name.contains('/')
        || name.contains('\\')
        || name.contains(':')
        || name.chars().any(char::is_control)
        || !(storage::is_subtitle_file(name) || storage::is_audio_file(name))
    {
        return Err(format!("Invalid filename: {name}"));
    }
    Ok(name)
}

#[tauri::command]
pub async fn delete_vault_item_files(
    app: AppHandle,
    vault_dir: String,
    filenames: Vec<String>,
) -> Result<Vec<String>, String> {
    let vault_path = storage::ensure_managed_vault_dir(&app, &PathBuf::from(&vault_dir))?;
    tokio::task::spawn_blocking(move || {
        let mut deleted = Vec::new();
        for name in filenames {
            let clean = validate_relative_filename(&name)?;
            let path = vault_path.join(clean);
            let meta = match std::fs::symlink_metadata(&path) {
                Ok(meta) => meta,
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
                Err(error) => return Err(format!("Failed to inspect {clean}: {error}")),
            };
            if meta.file_type().is_symlink() {
                return Err(format!("Refused to delete symbolic link: {clean}"));
            }
            if meta.is_file() {
                match std::fs::remove_file(&path) {
                    Ok(()) => deleted.push(clean.to_string()),
                    Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                    Err(error) => return Err(format!("Failed to delete {clean}: {error}")),
                }
            }
        }
        Ok(deleted)
    })
    .await
    .map_err(|e| format!("Failed to delete vault item files: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn track(url: &str, lang: &str, auto: bool) -> Value {
        let mut value = json!({ "baseUrl": url, "languageCode": lang });
        if auto {
            value["kind"] = json!("asr");
        }
        value
    }

    #[test]
    fn validates_vault_folder_names() {
        assert_eq!(
            validate_vault_folder_name("  English Listening  ").unwrap(),
            "English Listening"
        );
        assert_eq!(
            validate_vault_folder_name("BBC 6 Minute - English").unwrap(),
            "BBC 6 Minute - English"
        );
        assert_eq!(
            validate_vault_folder_name("Luyện nghe tiếng Việt").unwrap(),
            "Luyện nghe tiếng Việt"
        );
        for invalid in ["", "   ", ".", "..", "a/b", "a\\b", "foo:bar", "trailing."] {
            assert!(
                validate_vault_folder_name(invalid).is_err(),
                "expected invalid vault name: {invalid:?}"
            );
        }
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
        assert_eq!(
            extract_youtube_video_id("https://evil.example/watch?v=dQw4w9WgXcQ"),
            None
        );
        assert_eq!(extract_youtube_video_id("https://www.youtube.com/watch?v=short"), None);
    }

    #[test]
    fn validates_safe_youtube_urls() {
        assert!(is_safe_youtube_url("https://www.youtube.com/watch?v=dQw4w9WgXcQ"));
        assert!(is_safe_youtube_url("https://youtu.be/dQw4w9WgXcQ"));
        assert!(is_safe_youtube_url("https://www.youtube.com/playlist?list=PL123"));
        assert!(is_safe_youtube_url(
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123"
        ));
        assert!(!is_safe_youtube_url("javascript:alert(1)"));
        assert!(!is_safe_youtube_url("file:///etc/passwd"));
        assert!(!is_safe_youtube_url("https://evil.example/watch?v=dQw4w9WgXcQ"));
        assert!(!is_safe_youtube_url("https://user:pass@youtube.com/watch?v=dQw4w9WgXcQ"));
        assert!(!is_safe_youtube_url("https://www.youtube.com/watch?v=dQw4w9WgXcQ --exec id"));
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
        assert!(long
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'));
        assert_eq!(sanitize_slug("你好", "dQw4w9WgXcQ"), "video_dQw4w9WgXcQ");
    }

    #[test]
    fn selects_caption_tracks_by_language_and_priority() {
        let mixed = vec![
            track("https://example.com/en-auto", "en", true),
            track("https://example.com/en-gb", "en-GB", false),
            track("https://example.com/zh-hans", "zh-Hans", false),
            track("https://example.com/zh-auto", "zh-CN", true),
        ];

        assert_eq!(
            select_caption_track(&mixed, "en", None),
            Some(SelectedTrack {
                base_url: "https://example.com/en-gb".to_string(),
                lang_code: "en-GB".to_string(),
                is_auto: false,
                dictation_language: "english".to_string(),
            })
        );
        assert_eq!(
            select_caption_track(&mixed, "zh", None),
            Some(SelectedTrack {
                base_url: "https://example.com/zh-hans".to_string(),
                lang_code: "zh-Hans".to_string(),
                is_auto: false,
                dictation_language: "chinese".to_string(),
            })
        );
        assert_eq!(
            select_caption_track(&mixed, "auto", None).map(|selected| selected.base_url),
            Some("https://example.com/en-gb".to_string())
        );
        assert_eq!(
            select_caption_track(&mixed, "auto", Some("zh-CN")).map(|selected| selected.base_url),
            Some("https://example.com/zh-hans".to_string())
        );

        let auto_only = vec![
            track("https://example.com/en-auto", "en", true),
            track("https://example.com/zh-auto", "zh-CN", true),
        ];
        assert_eq!(
            select_caption_track(&auto_only, "en", None).map(|selected| selected.base_url),
            Some("https://example.com/en-auto".to_string())
        );
        assert_eq!(
            select_caption_track(&auto_only, "zh", None).map(|selected| selected.base_url),
            Some("https://example.com/zh-auto".to_string())
        );
        assert_eq!(
            select_caption_track(&auto_only, "auto", Some("zh")).map(|selected| selected.base_url),
            Some("https://example.com/zh-auto".to_string())
        );
        assert_eq!(
            select_caption_track(&auto_only, "auto", None).map(|selected| selected.base_url),
            Some("https://example.com/en-auto".to_string())
        );

        let manual_wins = vec![
            track("https://example.com/en-auto", "en", true),
            track("https://example.com/zh-hans", "zh-Hans", false),
        ];
        let selected = select_caption_track(&manual_wins, "auto", None).unwrap();
        assert_eq!(selected.base_url, "https://example.com/zh-hans");
        assert_eq!(selected.dictation_language, "chinese");
        assert!(!selected.is_auto);

        let empty: Vec<Value> = Vec::new();
        assert_eq!(select_caption_track(&empty, "auto", None), None);
        assert_eq!(select_caption_track(&empty, "en", None), None);
        assert_eq!(select_caption_track(&empty, "zh", None), None);
    }

    #[test]
    fn converts_timedtext_format3_xml_to_clean_srt() {
        let xml = r#"<?xml version="1.0" encoding="utf-8" ?><transcript>
<p t="500" d="1500">Hello &amp; welcome</p>
<p t="2000" d="2000"><s>Second</s> <s>line</s> &lt;ok&gt; &#39;quoted&#39; &#x4F60;</p>
<p t="4000" d="1500">你好，世界！</p>
<p t="5500" d="1000">你好，世界！</p>
<p t="6500" d="1200">   </p>
<p t="7000">Fallback</p>
</transcript>"#;

        let srt = caption_body_to_clean_srt(xml).unwrap();
        assert_eq!(
            srt,
            "1\n00:00:00,500 --> 00:00:02,000\nHello & welcome\n\n2\n00:00:02,000 --> 00:00:04,000\nSecond line <ok> 'quoted' 你\n\n3\n00:00:04,000 --> 00:00:06,500\n你好，世界！\n\n4\n00:00:07,000 --> 00:00:09,000\nFallback\n\n"
        );
    }

    #[test]
    fn converts_legacy_text_xml_to_clean_srt() {
        let xml = r#"<transcript><text start="1.5" dur="2.25">Hello &amp; welcome</text><text start="4" dur="1">你好</text></transcript>"#;
        let srt = caption_body_to_clean_srt(xml).unwrap();
        assert_eq!(
            srt,
            "1\n00:00:01,500 --> 00:00:03,750\nHello & welcome\n\n2\n00:00:04,000 --> 00:00:05,000\n你好\n\n"
        );
    }

    #[test]
    fn converts_standard_vtt_to_clean_srt() {
        let vtt = "\u{feff}WEBVTT\nKind: captions\nLanguage: en\n\nNOTE a comment\n\n1\n00:00:01.000 --> 00:00:03.500 align:start position:0%\n<v Speaker>Hello &amp; welcome</v>\n\n00:00:04.000 --> 00:00:06.000\n<00:00:05.000>Second line\n";
        let srt = caption_body_to_clean_srt(vtt).unwrap();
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
        let srt = caption_body_to_clean_srt(vtt).unwrap();
        assert_eq!(
            srt,
            "1\n00:00:00,000 --> 00:00:02,000\nhello world\n\n2\n00:00:02,000 --> 00:00:04,000\nthis is\n\n3\n00:00:04,000 --> 00:00:09,000\na test\n\n"
        );
    }

    #[test]
    fn merges_translated_cues_into_two_line_blocks() {
        let english = vec![
            RawCleanCue {
                start: 0,
                end: 2000,
                lines: vec!["Hello".to_string()],
            },
            RawCleanCue {
                start: 2000,
                end: 4000,
                lines: vec!["World".to_string()],
            },
        ];
        let vietnamese = vec![
            RawCleanCue {
                start: 0,
                end: 2000,
                lines: vec!["Xin chào".to_string()],
            },
            RawCleanCue {
                start: 2000,
                end: 4000,
                lines: vec!["Thế giới".to_string()],
            },
        ];
        let merged = merge_translated_cues(&english, &vietnamese);
        assert_eq!(
            format_cues_to_srt(&merged).unwrap(),
            "1\n00:00:00,000 --> 00:00:02,000\nHello\nXin chào\n\n2\n00:00:02,000 --> 00:00:04,000\nWorld\nThế giới\n\n"
        );

        let chinese = vec![RawCleanCue {
            start: 0,
            end: 2000,
            lines: vec!["你好".to_string()],
        }];
        let english_translation = vec![RawCleanCue {
            start: 0,
            end: 2000,
            lines: vec!["Hello".to_string()],
        }];
        assert_eq!(
            format_cues_to_srt(&merge_translated_cues(&chinese, &english_translation)).unwrap(),
            "1\n00:00:00,000 --> 00:00:02,000\n你好\nHello\n\n"
        );

        let fallback = merge_translated_cues(&english, &[]);
        assert!(fallback.iter().all(|cue| cue.lines.len() == 1));
        assert_eq!(
            format_cues_to_srt(&fallback).unwrap(),
            "1\n00:00:00,000 --> 00:00:02,000\nHello\n\n2\n00:00:02,000 --> 00:00:04,000\nWorld\n\n"
        );
    }

    #[test]
    fn validates_relative_filenames() {
        assert_eq!(validate_relative_filename("lesson-01.srt").unwrap(), "lesson-01.srt");
        assert_eq!(validate_relative_filename("01-01.mp3").unwrap(), "01-01.mp3");
        for invalid in [
            "",
            ".",
            "..",
            "../secret",
            "sub/file.srt",
            "meta_vault.json",
            "a\\b",
            "notes.txt",
            "payload.exe",
            "C:lesson.srt",
        ] {
            assert!(
                validate_relative_filename(invalid).is_err(),
                "expected invalid filename: {invalid:?}"
            );
        }
    }

    #[test]
    fn validates_youtube_caption_urls() {
        assert!(is_allowed_youtube_caption_url(
            "https://www.youtube.com/api/timedtext?v=dQw4w9WgXcQ&lang=en"
        ));
        assert!(is_allowed_youtube_caption_url(
            "https://rr1---sn.googlevideo.com/timedtext?id=1"
        ));
        for blocked in [
            "http://www.youtube.com/api/timedtext",
            "https://evil.com/api/timedtext",
            "https://youtube.com.evil.com/timedtext",
            "https://user:pass@www.youtube.com/api/timedtext",
            "https://www.youtube.com:8443/api/timedtext",
            "file:///etc/passwd",
        ] {
            assert!(
                !is_allowed_youtube_caption_url(blocked),
                "expected blocked caption URL: {blocked:?}"
            );
        }
    }

    #[test]
    fn converts_chinese_vtt_and_passes_through_srt() {
        let vtt = "WEBVTT\n\n00:00:01.000 --> 00:00:02.500\n你好，世界！\n";
        let srt = caption_body_to_clean_srt(vtt).unwrap();
        assert_eq!(srt, "1\n00:00:01,000 --> 00:00:02,500\n你好，世界！\n\n");

        let input_srt = "1\n00:00:01,000 --> 00:00:02,500\nHello there\n\n2\n00:00:03,000 --> 00:00:04,000\nGeneral Kenobi\n";
        assert_eq!(
            vtt_to_clean_srt(input_srt).unwrap(),
            "1\n00:00:01,000 --> 00:00:02,500\nHello there\n\n2\n00:00:03,000 --> 00:00:04,000\nGeneral Kenobi\n\n"
        );
    }
}
