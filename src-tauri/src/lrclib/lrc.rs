//! LRC and Lyricsfile parsing. Word-level cues are only ever taken from a
//! Lyricsfile with `hasWordSync`; line-level `syncedLyrics` never gains words.

use serde_yaml::Value;

use crate::models::{LyricLine, LyricRecord, LyricStateKind, WordCue};

/// Parse `[mm:ss.xx]` (and `[mm:ss]`) LRC lines, including multiple timestamps
/// on a single line. Non-timestamp metadata tags are ignored.
pub fn parse_lrc(text: &str) -> Vec<LyricLine> {
    let mut lines = Vec::new();

    for raw in text.lines() {
        let mut rest = raw.trim();
        let mut timestamps = Vec::new();

        while let Some(after_bracket) = rest.strip_prefix('[') {
            let Some(end) = after_bracket.find(']') else { break };
            let tag = &after_bracket[..end];
            let Some(ms) = parse_timestamp(tag) else { break };
            timestamps.push(ms);
            rest = after_bracket[end + 1..].trim_start();
        }

        if timestamps.is_empty() {
            continue;
        }
        let content = rest.trim();
        if content.is_empty() {
            continue;
        }
        for time_ms in timestamps {
            lines.push(LyricLine {
                time_ms,
                text: content.to_string(),
                words: None,
            });
        }
    }

    lines.sort_by_key(|line| line.time_ms);
    lines
}

/// Parse an LRC timestamp tag `[mm:ss.xx]` (the brackets are already removed).
pub fn parse_timestamp(tag: &str) -> Option<u64> {
    let mut parts = tag.split(':');
    let minutes = parts.next()?.trim().parse::<u64>().ok()?;
    let seconds = parts.next()?.trim().parse::<f64>().ok()?;
    if parts.next().is_some() || !seconds.is_finite() || seconds < 0.0 {
        return None;
    }
    Some(((minutes as f64 * 60.0 + seconds) * 1000.0).round() as u64)
}

/// Read word timings from Lyricsfile YAML. Returns empty when the record is
/// not word-synced or the YAML does not actually contain `lines[].words`.
pub fn parse_lyricsfile(yaml: &str, has_word_sync: bool) -> Vec<LyricLine> {
    if !has_word_sync || yaml.trim().is_empty() {
        return Vec::new();
    }
    let Ok(value) = serde_yaml::from_str::<Value>(yaml) else {
        return Vec::new();
    };

    let sequence = match &value {
        Value::Mapping(map) => map
            .get(Value::String("lines".to_string()))
            .and_then(|v| v.as_sequence()),
        Value::Sequence(seq) => Some(seq),
        _ => None,
    };
    let Some(sequence) = sequence else { return Vec::new() };

    let mut lines = Vec::new();
    for item in sequence {
        let time_ms = item
            .get("time")
            .or_else(|| item.get("startTime"))
            .and_then(value_to_ms)
            .unwrap_or(0);

        let words: Vec<WordCue> = item
            .get("words")
            .and_then(|v| v.as_sequence())
            .map(|seq| {
                seq.iter()
                    .filter_map(|word| {
                        let text = word.get("text").and_then(Value::as_str)?.to_string();
                        let start_ms = word
                            .get("time")
                            .or_else(|| word.get("startTime"))
                            .and_then(value_to_ms)
                            .unwrap_or(time_ms);
                        let end_ms = word
                            .get("endTime")
                            .or_else(|| word.get("end"))
                            .and_then(value_to_ms)
                            .or_else(|| {
                                word.get("duration")
                                    .and_then(value_to_ms)
                                    .map(|duration| start_ms + duration)
                            });
                        Some(WordCue { text, start_ms, end_ms })
                    })
                    .collect()
            })
            .unwrap_or_default();

        let text = item
            .get("text")
            .and_then(Value::as_str)
            .map(str::to_string)
            .unwrap_or_else(|| {
                words
                    .iter()
                    .map(|word| word.text.as_str())
                    .collect::<Vec<_>>()
                    .join("")
            });

        if text.is_empty() && words.is_empty() {
            continue;
        }
        // A line with no words still gets `None`, never fabricated cues.
        lines.push(LyricLine {
            time_ms,
            text,
            words: (!words.is_empty()).then_some(words),
        });
    }
    lines
}

fn value_to_ms(value: &Value) -> Option<u64> {
    match value {
        Value::Number(number) => number.as_u64().or_else(|| number.as_f64().map(|n| n as u64)),
        Value::String(text) => text.trim().parse::<f64>().ok().map(|n| n.max(0.0) as u64),
        _ => None,
    }
}

/// Choose the best available representation and normalize the UI state.
pub fn build_lines(record: &LyricRecord) -> (LyricStateKind, Vec<LyricLine>) {
    if record.instrumental {
        return (LyricStateKind::Instrumental, Vec::new());
    }

    if let Some(liriqo_lines) = record.liriqo_lines.as_ref().filter(|l| !l.is_empty()) {
        return (LyricStateKind::Synced, liriqo_lines.clone());
    }

    let mut lines = record
        .lyricsfile
        .as_deref()
        .map(|yaml| parse_lyricsfile(yaml, record.has_word_sync))
        .unwrap_or_default();

    if lines.is_empty() {
        lines = record
            .synced_lyrics
            .as_deref()
            .map(parse_lrc)
            .unwrap_or_default();
    }

    if !lines.is_empty() {
        return (LyricStateKind::Synced, lines);
    }

    if let Some(plain) = record.plain_lyrics.as_deref().filter(|p| !p.trim().is_empty()) {
        let lines = plain
            .lines()
            .filter(|line| !line.trim().is_empty())
            .map(|line| LyricLine {
                time_ms: 0,
                text: line.trim().to_string(),
                words: None,
            })
            .collect();
        return (LyricStateKind::Unsynced, lines);
    }

    (LyricStateKind::NotFound, Vec::new())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_lrc_timestamps() {
        let lines = parse_lrc("[00:12.34]Hello world\n[01:02.5]Second line\n[ar:Mira Sol]\nplain");
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[0].time_ms, 12_340);
        assert_eq!(lines[0].text, "Hello world");
        assert_eq!(lines[1].time_ms, 62_500);
        assert!(lines.iter().all(|line| line.words.is_none()));
    }

    #[test]
    fn parses_multiple_timestamps_per_line() {
        let lines = parse_lrc("[00:01.00][00:05.00]Refrain");
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[0].time_ms, 1000);
        assert_eq!(lines[1].time_ms, 5000);
    }

    #[test]
    fn rejects_bad_tags() {
        assert_eq!(parse_timestamp("00:12.34"), Some(12_340));
        assert_eq!(parse_timestamp("1:02"), Some(62_000));
        assert_eq!(parse_timestamp("ar:artist"), None);
        assert_eq!(parse_timestamp("00:aa"), None);
    }

    #[test]
    fn word_sync_only_when_declared() {
        let yaml = "lines:\n  - time: 1000\n    text: hello world\n    words:\n      - text: hello\n        time: 1000\n        endTime: 1400\n      - text: world\n        time: 1450\n";
        let with = parse_lyricsfile(yaml, true);
        assert_eq!(with.len(), 1);
        let words = with[0].words.as_ref().unwrap();
        assert_eq!(words.len(), 2);
        assert_eq!(words[0].start_ms, 1000);
        assert_eq!(words[0].end_ms, Some(1400));
        assert_eq!(words[1].end_ms, None);
        assert!(parse_lyricsfile(yaml, false).is_empty());
    }

    #[test]
    fn never_fabricates_words_from_line_lyrics() {
        let record = LyricRecord {
            id: 1,
            name: None,
            track_name: "t".into(),
            artist_name: "a".into(),
            album_name: None,
            duration: 10.0,
            instrumental: false,
            has_word_sync: false,
            plain_lyrics: None,
            synced_lyrics: Some("[00:01.00]hello world".into()),
            lyricsfile: None,
            liriqo_lines: None,
            provider: None,
        };
        let (state, lines) = build_lines(&record);
        assert_eq!(state, LyricStateKind::Synced);
        assert!(lines[0].words.is_none());
    }

    #[test]
    fn instrumental_and_unsynced_states() {
        let mut record = LyricRecord {
            id: 1,
            name: None,
            track_name: "t".into(),
            artist_name: "a".into(),
            album_name: None,
            duration: 10.0,
            instrumental: true,
            has_word_sync: false,
            plain_lyrics: None,
            synced_lyrics: None,
            lyricsfile: None,
            liriqo_lines: None,
            provider: None,
        };
        assert_eq!(build_lines(&record).0, LyricStateKind::Instrumental);

        record.instrumental = false;
        record.plain_lyrics = Some("one\ntwo".into());
        let (state, lines) = build_lines(&record);
        assert_eq!(state, LyricStateKind::Unsynced);
        assert_eq!(lines.len(), 2);
    }
}
