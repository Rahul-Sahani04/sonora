//! Deterministic metadata normalization used for cache keys, scoring and
//! candidate selection. Kept pure so it is unit-testable without Tauri or IO.

use sha2::{Digest, Sha256};
use unicode_normalization::UnicodeNormalization;

/// Lowercase, strip diacritics, drop parenthetical/bracketed noise, drop
/// featured/remaster tags, strip punctuation and collapse whitespace.
pub fn normalize_core(input: &str) -> String {
    let lower = input.to_lowercase();
    let deaccented: String = lower
        .nfd()
        .filter(|c| !('\u{0300}'..='\u{036f}').contains(c))
        .collect();

    // Remove bracketed segments: "(Remastered 2011)", "[Live]", etc.
    let mut without_groups = String::with_capacity(deaccented.len());
    let mut depth = 0u8;
    for ch in deaccented.chars() {
        match ch {
            '(' | '[' | '{' => depth = depth.saturating_add(1),
            ')' | ']' | '}' => depth = depth.saturating_sub(1),
            _ if depth == 0 => without_groups.push(ch),
            _ => {}
        }
    }

    let tokens = without_groups
        .replace([',', ';', '/', '|'], " ")
        .replace('&', " and ")
        .split_whitespace()
        .filter(|token| !is_noise_token(token))
        .map(|token| {
            token
                .chars()
                .filter(|c| c.is_alphanumeric() || c.is_whitespace())
                .collect::<String>()
        })
        .filter(|token| !token.is_empty())
        .collect::<Vec<_>>();

    tokens.join(" ")
}

/// A "full" normalization that keeps parenthetical information. Useful when
/// a candidate's core form is ambiguous.
pub fn normalize_full(input: &str) -> String {
    let deaccented: String = input
        .to_lowercase()
        .nfd()
        .filter(|c| !('\u{0300}'..='\u{036f}').contains(c))
        .collect();
    deaccented
        .split_whitespace()
        .map(|token| {
            token
                .chars()
                .filter(|c| c.is_alphanumeric() || c.is_whitespace())
                .collect::<String>()
        })
        .filter(|token| !token.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

fn is_noise_token(token: &str) -> bool {
    let t = token.trim_matches(|c: char| !c.is_alphanumeric());
    if t.is_empty() {
        return false;
    }
    if t.len() == 4 && t.chars().all(|c| c.is_ascii_digit()) {
        return true; // bare year, e.g. "2025"
    }
    [
        "feat", "feat.", "ft", "ft.", "featuring", "remaster", "remastered",
        "remix", "explicit", "radio", "karaoke", "instrumental",
    ]
    .iter()
    .any(|tag| t.starts_with(tag))
}

/// Stable 64-bit cache key from title, artist and duration.
/// Duration is rounded to seconds to mirror LRCLIB's ±2s matching window.
pub fn compute_track_id(title: &str, artist: &str, duration_ms: u64) -> String {
    let signature = format!(
        "{}|{}|{}",
        normalize_core(title),
        normalize_core(artist),
        duration_ms / 1000
    );
    let digest = Sha256::digest(signature.as_bytes());
    digest[..8].iter().map(|b| format!("{b:02x}")).collect()
}

/// Simple token-similarity (Jaccard + containment) in `[0.0, 1.0]`.
pub fn similarity(a: &str, b: &str) -> f64 {
    let a_norm = normalize_core(a);
    let b_norm = normalize_core(b);
    if a_norm == b_norm {
        return 1.0;
    }
    if a_norm.is_empty() || b_norm.is_empty() {
        return 0.0;
    }
    let a_tokens: Vec<&str> = a_norm.split_whitespace().collect();
    let b_tokens: Vec<&str> = b_norm.split_whitespace().collect();
    let mut shared = 0usize;
    for token in &a_tokens {
        if b_tokens.contains(token) {
            shared += 1;
        }
    }
    let union = a_tokens.len() + b_tokens.len() - shared;
    let jaccard = shared as f64 / union as f64;
    let containment = shared as f64 / a_tokens.len().min(b_tokens.len()) as f64;
    (jaccard * 0.6 + containment * 0.4).clamp(0.0, 1.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_parentheticals_tags_and_punctuation() {
        assert_eq!(
            normalize_core("Bohemian Rhapsody (Remastered 2011)"),
            "bohemian rhapsody"
        );
        assert_eq!(
            normalize_core("Get Lucky [feat. Pharrell Williams]"),
            "get lucky"
        );
        assert_eq!(normalize_core("A,B & C!"), "a b and c");
        assert_eq!(normalize_core("  Multiple   Spaces  "), "multiple spaces");
    }

    #[test]
    fn strips_diacritics_and_case() {
        assert_eq!(normalize_core("Désirée"), "desiree");
        assert_eq!(normalize_core("Björk"), "bjork");
    }

    #[test]
    fn keeps_meaningful_words() {
        assert_eq!(normalize_core("Live Forever"), "live forever");
        assert_eq!(normalize_core("I Want to Live"), "i want to live");
    }

    #[test]
    fn track_id_is_stable_and_normalized() {
        let a = compute_track_id("Satellite Heart (Remastered)", "Mira Sol", 194_400);
        let b = compute_track_id("satellite heart", "mira sol", 194_100);
        assert_eq!(a, b, "normalization and second rounding must converge");
        assert_eq!(a.len(), 16);
        let different = compute_track_id("Blue Hour", "Mira Sol", 181_000);
        assert_ne!(a, different);
    }

    #[test]
    fn similarity_handles_formatting_differences() {
        assert_eq!(similarity("Satellite Heart", "satellite heart"), 1.0);
        let score = similarity("Satellite Heart (Remastered)", "Satellite Heart");
        assert!(score > 0.8, "score was {score}");
        assert_eq!(similarity("Blue Hour", "Satellite Heart"), 0.0);
    }
}
