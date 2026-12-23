//! Compete on verified cue quality, independent of provider response order.
use super::{duration_secs, error_payload, lrc, matching, payload_from, LrclibError};
use crate::models::{AppState, LyricPayload, LyricRecord, LyricStateKind, PlaybackSnapshot};
use crate::normalization::similarity;
use crate::diagnostics::Report;
use std::time::{Duration, Instant};
use tokio::task::JoinSet;

type Quality = (u8, usize, bool, u8, usize, u64);

fn version(title: &str) -> Vec<&'static str> {
    let lower = title.to_lowercase();
    [
        "live",
        "remix",
        "acoustic",
        "slowed",
        "instrumental",
        "karaoke",
        "sped up",
        "demo",
    ]
    .into_iter()
    .filter(|tag| {
        lower
            .split(|c: char| !c.is_alphanumeric())
            .any(|w| w == *tag)
            || (*tag == "sped up" && lower.contains("sped up"))
    })
    .collect()
}

fn quality(track: &PlaybackSnapshot, record: &LyricRecord) -> Option<Quality> {
    let title = similarity(&track.title, &record.track_name);
    let artist = similarity(&track.artist, &record.artist_name);
    let duration = (record.duration * 1000.).round() as u64;
    if title < 0.65
        || artist < 0.5
        || version(&track.title) != version(&record.track_name)
        || (duration > 0 && track.duration_ms.abs_diff(duration) > 5000)
    {
        return None;
    }
    let album = track
        .album
        .as_ref()
        .zip(record.album_name.as_ref())
        .map_or(0., |(a, b)| similarity(a, b));
    let confidence = ((title * 45. + artist * 45. + album * 10.).round()) as u8;
    let (state, lines) = lrc::build_lines(record);
    let exact = record.provider.as_deref() == Some("AMLL");
    let mut timed = 0;
    let mut total = 0;
    let mut syllables = 0;
    let limit = track.duration_ms.saturating_add(1500);
    let tier = match state {
        LyricStateKind::Synced => {
            if lines.windows(2).any(|w| w[0].time_ms > w[1].time_ms)
                || lines.iter().any(|l| l.time_ms > limit)
            {
                return None;
            }
            for line in &lines {
                let count = line.text.split_whitespace().count().max(1);
                total += count;
                let Some(words) = &line.words else {
                    continue;
                };
                if words.windows(2).any(|w| w[0].start_ms > w[1].start_ms)
                    || words.iter().any(|w| {
                        w.start_ms > limit || w.end_ms.is_some_and(|e| e < w.start_ms || e > limit)
                    })
                {
                    return None;
                }
                let distinct = words
                    .iter()
                    .filter(|w| !w.text.trim().is_empty())
                    .map(|w| w.start_ms)
                    .collect::<std::collections::BTreeSet<_>>()
                    .len();
                if distinct > 1 || count == 1 {
                    timed += distinct.min(count);
                    if distinct > count {
                        syllables += 1;
                    }
                }
            }
            if timed == 0 && lines.len() > 1 && lines.first()?.time_ms == lines.last()?.time_ms {
                return None;
            }
            // A short fragment should not displace a complete synced song.
            if lines.len() < 3 && track.duration_ms > 90_000 && total < 15 {
                2
            } else if timed * 5 >= total * 4 && timed > 0 {
                if syllables * 5 >= lines.len() {
                    5
                } else {
                    4
                }
            } else if timed * 2 >= total && timed > 0 {
                3
            } else {
                2
            }
        }
        LyricStateKind::Instrumental | LyricStateKind::Unsynced => 1,
        _ => return None,
    };
    Some((
        tier,
        timed * 100 / total.max(1),
        exact,
        confidence,
        lines.len(),
        record.id,
    ))
}

// Keep provider diagnostics short and never expose request URLs or credentials.
fn lrclib_failure(error: LrclibError) -> String {
    match error {
        LrclibError::Http { status, .. } => format!("HTTP {status}"),
        LrclibError::NonJson { status, .. } => format!("unexpected response (HTTP {status})"),
        LrclibError::Json(_) => "invalid response".into(),
        LrclibError::Timeout => "timed out".into(),
        LrclibError::Network(e) => network_failure(e),
        LrclibError::Config(_) => "configuration error".into(),
        LrclibError::NotFound => "no match".into(),
    }
}

pub(crate) fn network_failure(e: reqwest::Error) -> String {
    if e.is_timeout() {
        return "timed out".into();
    }
    // Classify the error chain locally. Never return the underlying text,
    // which can contain the complete request URL or machine-specific data.
    let mut cause = std::error::Error::source(&e);
    while let Some(error) = cause {
        let text = error.to_string().to_ascii_lowercase();
        if ["dns", "failed to lookup", "no such host", "11001"].iter().any(|v| text.contains(v)) {
            return "DNS failure".into();
        }
        if ["certificate", "tls", "unknownissuer"].iter().any(|v| text.contains(v)) {
            return "TLS failure".into();
        }
        cause = error.source();
    }
    if e.is_connect() {
        "connection failed"
    } else {
        "network error"
    }
    .into()
}

type ResultSet = Result<Option<LyricRecord>, String>;
type Jobs = JoinSet<(&'static str, ResultSet, u64)>;

fn job(
    jobs: &mut Jobs,
    source: &'static str,
    future: impl std::future::Future<Output = ResultSet> + Send + 'static,
) {
    jobs.spawn(async move {
        let start = Instant::now();
        (
            source,
            tokio::time::timeout(Duration::from_secs(8), future)
                .await
                .unwrap_or_else(|_| Err("timed out".into())),
            start.elapsed().as_millis() as u64,
        )
    });
}

fn search(
    jobs: &mut Jobs,
    state: &AppState,
    track: PlaybackSnapshot,
    skip: Option<u64>,
    words_only: bool,
) {
    let client = state.lrclib.clone();
    job(jobs, "api:search", async move {
        let album = track.album.as_deref();
        let list = match client.search_v2(&track.title, &track.artist, None).await {
            Ok(list) => list,
            Err(LrclibError::NotFound) => return Ok(None),
            Err(e) => return Err(lrclib_failure(e)),
        };
        let mut candidates =
            matching::rank(&track.title, &track.artist, album, track.duration_ms, list);
        candidates.retain(|c| {
            Some(c.id) != skip
                && !c.instrumental
                && c.score >= matching::MIN_ACCEPT_SCORE
                && (!words_only || c.has_word_sync)
                && c.duration_ms.abs_diff(track.duration_ms) <= 5000
                && version(&track.title) == version(&c.track_name)
        });
        candidates.sort_by_key(|c| (!c.has_word_sync, !c.has_synced_lyrics.unwrap_or(false)));
        let mut best = None;
        let mut failure = None;
        for c in candidates.into_iter().take(2) {
            match client.get_by_id(c.id).await {
                Ok(record) => {
                    if let Some(q) = quality(&track, &record) {
                        if best.as_ref().map_or(true, |(prev, _)| q > *prev) {
                            best = Some((q, record));
                        }
                    }
                }
                Err(LrclibError::NotFound) => continue,
                Err(e) => failure = Some(lrclib_failure(e)),
            }
        }
        if best.is_none() {
            if let Some(error) = failure {
                return Err(error);
            }
        }
        Ok(best.map(|(_, record)| record))
    });
}

// Windows often supplies multiple artist credits but no Spotify ID. Relax
// only the query. Always validate results against the original recording.
fn fallback_query(track: &PlaybackSnapshot) -> (&str, &str) {
    let title = track
        .title
        .split(['(', '['])
        .next()
        .unwrap_or_default()
        .trim();
    let artist = track
        .artist
        .split([',', ';', '/'])
        .next()
        .unwrap_or_default()
        .trim();
    (
        if title.is_empty() {
            &track.title
        } else {
            title
        },
        if artist.is_empty() {
            &track.artist
        } else {
            artist
        },
    )
}

fn search_full(jobs: &mut Jobs, state: &AppState, track: PlaybackSnapshot) {
    let client = state.lrclib.clone();
    job(jobs, "api:full", async move {
        let (title, artist) = fallback_query(&track);
        let rows = match client.search_records(title, artist).await {
            Ok(rows) => rows,
            Err(LrclibError::NotFound) => return Ok(None),
            Err(e) => return Err(lrclib_failure(e)),
        };
        Ok(rows
            .into_iter()
            .filter(|r| !r.instrumental && r.duration > 0.)
            .filter_map(|r| quality(&track, &r).map(|q| (q, r)))
            .max_by_key(|(q, _)| *q)
            .map(|(_, r)| r))
    });
}

pub async fn resolve(
    state: &AppState,
    track: &PlaybackSnapshot,
    publish: impl Fn(&LyricPayload),
) -> LyricPayload {
    let mut report = Report::new();
    let payload = lookup(state, track, publish, &mut report).await;
    report.finish(&payload.state, &payload.source);
    state.diagnostics.save(report).await;
    payload
}

async fn lookup(
    state: &AppState,
    track: &PlaybackSnapshot,
    publish: impl Fn(&LyricPayload),
    report: &mut Report,
) -> LyricPayload {
    let cache = &state.cache;
    let key = &track.track_id;
    if let Some(id) = cache.get_override(key) {
        let start = Instant::now();
        let record = match cache.get_by_id(id) {
            Some(r) => {
                report.record("manual", "cache hit", 0);
                r
            }
            None => match state.lrclib.get_by_id(id).await {
                Ok(r) => {
                    report.record("LRCLIB manual", "match", start.elapsed().as_millis() as u64);
                    cache.put(key, r.clone());
                    r
                }
                Err(e) => {
                    let payload = error_payload(key, &e);
                    report.record("LRCLIB manual", &lrclib_failure(e), start.elapsed().as_millis() as u64);
                    return payload;
                }
            },
        };
        return payload_from(key, &record, cache, "manual");
    }

    let mut best = cache
        .for_recording(key, track.spotify_id.as_deref())
        .and_then(|r| quality(track, &r).map(|q| (q, r, "cache")));
    let mut displayed = false;
    if let Some((_, record, _)) = &best {
        let payload = payload_from(key, record, cache, "cache");
        if cache.recent_scan(key, track.spotify_id.as_deref()) {
            report.record("cache", "cache hit", 0);
            return payload;
        }
        report.record("cache", "refreshing", 0);
        publish(&payload);
        displayed = true;
    } else if cache.is_recent_not_found(key, 600_000) {
        report.record("cache", "cached miss", 0);
        return LyricPayload::for_state(key, LyricStateKind::NotFound, None);
    }

    let mut jobs = Jobs::new();
    for (source, amll) in [("amll", true), ("better", false)] {
        if amll && !track.spotify_id.as_deref().is_some_and(crate::timed::valid_id) {
            report.record("amll", "no Spotify ID", 0);
            continue;
        }
        let http = state.timed_http.clone();
        let t = track.clone();
        job(&mut jobs, source, async move {
            crate::timed::fetch(&http, &t, amll).await
        });
    }
    let client = state.liriqo.clone();
    let t = track.clone();
    job(&mut jobs, "liriqo", async move {
        client
            .get_lyrics(
                &t.title,
                &t.artist,
                t.album.as_deref(),
                duration_secs(t.duration_ms),
            )
            .await
            .map_err(|e| {
                use crate::liriqo::LiriqoError::*;
                match e {
                    Http { status } => format!("HTTP {status}"),
                    Network(err) => network_failure(err),
                    Timeout => "timed out".into(),
                    Json(_) => "invalid response".into(),
                    Config(_) => "configuration error".into(),
                }
            })
    });
    let client = state.lrclib.clone();
    let t = track.clone();
    job(&mut jobs, "api:get", async move {
        match client
            .get_by_signature(
                &t.title,
                &t.artist,
                t.album.as_deref(),
                duration_secs(t.duration_ms),
            )
            .await
        {
            Ok(r) => Ok(Some(r)),
            Err(LrclibError::NotFound) => Ok(None),
            Err(e) => Err(lrclib_failure(e)),
        }
    });

    let mut failures = std::collections::BTreeSet::new();
    let mut answered = false;
    while let Some(result) = jobs.join_next().await {
        let Ok((source, result, ms)) = result else {
            report.record("lookup", "interrupted", 0);
            failures.insert("Lookup interrupted".to_string());
            continue;
        };
        let candidate = match result {
            Ok(record) => {
                answered = true;
                let found = record.is_some();
                let candidate = record.and_then(|r| quality(track, &r).map(|q| (q, r)));
                let outcome = if candidate.is_some() {
                    "match"
                } else if found {
                    "rejected by matching or timing checks"
                } else {
                    "no match"
                };
                report.record(source, outcome, ms);
                candidate
            }
            Err(reason) => {
                report.record(source, &reason, ms);
                let provider = match source {
                    "better" => "Better Lyrics",
                    "amll" => "AMLL",
                    "liriqo" => "LiriQo",
                    _ => "LRCLIB",
                };
                failures.insert(format!("{provider} {reason}"));
                None
            }
        };
        if source == "api:get" {
            let tier = candidate.as_ref().map_or(0, |(q, _)| q.0);
            if tier < 4 {
                search(
                    &mut jobs,
                    state,
                    track.clone(),
                    candidate.as_ref().map(|(_, r)| r.id),
                    tier >= 2,
                );
            }
        }
        if source == "api:search"
            && candidate.as_ref().map_or(true, |(q, _)| q.0 < 2)
            && best.as_ref().map_or(true, |(q, _, _)| q.0 < 2)
        {
            search_full(&mut jobs, state, track.clone());
        }
        let Some((rank, record)) = candidate else {
            continue;
        };
        if let Some((current, _, _)) = &best {
            if rank <= *current {
                continue;
            }
        }
        if !displayed && rank.0 >= 2 {
            publish(&payload_from(key, &record, cache, source));
            displayed = true;
        }
        best = Some((rank, record, source));
    }
    if let Some((rank, record, source)) = best {
        let ttl = if !failures.is_empty() {
            600
        } else if rank.0 >= 4 {
            604800
        } else {
            21600
        };
        cache.put_scanned(key, record.clone(), track.spotify_id.clone(), ttl);
        return payload_from(key, &record, cache, source);
    }
    if !failures.is_empty() {
        let state = if answered {
            LyricStateKind::Error
        } else {
            LyricStateKind::Offline
        };
        return LyricPayload::for_state(
            key,
            state,
            Some(format!(
                "{}. Retrying in 60 seconds.",
                failures.into_iter().collect::<Vec<_>>().join(" · ")
            )),
        );
    }
    cache.mark_not_found(key);
    LyricPayload::for_state(key, LyricStateKind::NotFound, None)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ranks_actual_timing_and_rejects_wrong_versions() {
        let track = crate::adapter::to_snapshot(
            crate::adapter::AdapterSample {
                title: "Dawn".into(),
                artist: "Skies".into(),
                duration_ms: 60_000,
                found: true,
                ..Default::default()
            },
            0,
        );
        let mut record: LyricRecord = serde_json::from_str(r#"{"id":2,"trackName":"Dawn","artistName":"Skies","duration":60,"plainLyrics":"Hello world","hasWordSync":true}"#).unwrap();
        let plain = quality(&track, &record).unwrap();
        record.synced_lyrics = Some("[00:02]Hello world".into());
        let line = quality(&track, &record).unwrap();
        record.synced_lyrics = Some("[00:02]<00:02.10>Hello <00:02.85>world".into());
        assert!(quality(&track, &record).unwrap() > line && line > plain);
        record.track_name = "Dawn (Live)".into();
        assert!(quality(&track, &record).is_none());
    }
}
