//! Candidate scoring for search fallback and manual selection.

use crate::models::{LyricCandidate, LyricSummary};
use crate::normalization::similarity;

/// Below this score a search result is considered a false positive.
pub const MIN_ACCEPT_SCORE: f64 = 0.62;

#[derive(Debug, Clone, Copy)]
pub struct TrackQuery<'a> {
    pub title: &'a str,
    pub artist: &'a str,
    pub album: Option<&'a str>,
    pub duration_ms: u64,
}

impl<'a> TrackQuery<'a> {
    pub fn new(title: &'a str, artist: &'a str, album: Option<&'a str>, duration_ms: u64) -> Self {
        Self { title, artist, album, duration_ms }
    }
}

/// Score a candidate summary in `[0.0, 1.0]`. Duration is weighted but not
/// dominant because Spotify durations can differ slightly from LRCLIB's.
pub fn score_summary(query: TrackQuery<'_>, summary: &LyricSummary) -> f64 {
    let title_sim = similarity(query.title, &summary.track_name);
    let artist_sim = similarity(query.artist, &summary.artist_name);

    let album_sim = match (query.album, summary.album_name.as_deref()) {
        (Some(a), Some(b)) if !a.is_empty() && !b.is_empty() => similarity(a, b),
        // Missing album data is neutral, not a penalty.
        _ => 0.5,
    };

    let candidate_duration_ms = (summary.duration * 1000.0).round() as u64;
    let delta_seconds = query.duration_ms.abs_diff(candidate_duration_ms) as f64 / 1000.0;
    let duration_score = if delta_seconds <= 2.0 {
        1.0
    } else if delta_seconds <= 30.0 {
        (1.0 - (delta_seconds - 2.0) / 28.0).max(0.0)
    } else {
        0.0
    };

    let mut score = title_sim * 0.42
        + artist_sim * 0.38
        + album_sim * 0.12
        + duration_score * 0.08;

    if summary.has_word_sync {
        score += 0.02;
    }
    if summary.has_synced_lyrics {
        score += 0.01;
    }
    score.clamp(0.0, 1.0)
}

/// Rank v2 summaries best-first and convert them to UI candidates.
pub fn rank(
    title: &str,
    artist: &str,
    album: Option<&str>,
    duration_ms: u64,
    summaries: Vec<LyricSummary>,
) -> Vec<LyricCandidate> {
    let query = TrackQuery::new(title, artist, album, duration_ms);
    let mut candidates: Vec<LyricCandidate> = summaries
        .into_iter()
        .map(|summary| {
            let score = score_summary(query, &summary);
            let candidate = crate::lrclib::summary_to_candidate(summary, score);
            candidate
        })
        .collect();
    candidates.sort_by(|a, b| {
        b.score
            .total_cmp(&a.score)
            .then_with(|| a.id.cmp(&b.id))
    });
    candidates.dedup_by_key(|candidate| candidate.id);
    candidates
}

#[cfg(test)]
mod tests {
    use super::*;

    fn summary(id: u64, title: &str, artist: &str, duration: f64) -> LyricSummary {
        LyricSummary {
            id,
            track_name: title.to_string(),
            artist_name: artist.to_string(),
            album_name: Some("Soft Signals".into()),
            duration,
            instrumental: false,
            has_word_sync: false,
            has_plain_lyrics: true,
            has_synced_lyrics: true,
            has_lyricsfile: true,
        }
    }

    #[test]
    fn exact_match_scores_highest() {
        let query = TrackQuery::new("Satellite Heart", "Mira Sol", Some("Soft Signals"), 194_000);
        let exact = score_summary(query, &summary(1, "Satellite Heart", "Mira Sol", 194.0));
        let wrong = score_summary(query, &summary(2, "Blue Hour", "Other Artist", 194.0));
        assert!(exact > 0.95, "exact score {exact}");
        assert!(wrong < MIN_ACCEPT_SCORE, "wrong score {wrong}");
    }

    #[test]
    fn tolerates_feat_and_duration_sensitivity() {
        let query = TrackQuery::new("Satellite Heart", "Mira Sol", None, 194_000);
        let feat = score_summary(query, &summary(1, "Satellite Heart (feat. Mira Sol)", "Mira Sol", 192.0));
        assert!(feat > MIN_ACCEPT_SCORE, "feat score {feat}");

        let far = score_summary(query, &summary(2, "Satellite Heart", "Mira Sol", 240.0));
        assert!(far < feat, "far duration {far} should rank below {feat}");
    }

    #[test]
    fn ranking_is_sorted_by_score() {
        let results = rank(
            "Satellite Heart",
            "Mira Sol",
            None,
            194_000,
            vec![
                summary(1, "Blue Hour", "Other", 180.0),
                summary(2, "Satellite Heart", "Mira Sol", 194.0),
            ],
        );
        assert_eq!(results[0].id, 2);
        assert!(results[0].score > results[1].score);
    }
}
