//! Optional live smoke check with a temporary cache. Never writes to the user's library.
use sonora_lib::{
    adapter::{stub::StubAdapter, to_snapshot, AdapterSample},
    liriqo::{LiriqoClient, LiriqoConfig},
    lrclib::{self, cache::LyricsCache, LrclibClient, LrclibConfig},
    models::{AppState, LyricStateKind},
    playback::PlaybackManager,
};
use std::sync::Arc;

fn fixture() -> (tempfile::TempDir, AppState) {
    let temp = tempfile::tempdir().unwrap();
    let state = AppState {
        diagnostics: Arc::new(sonora_lib::diagnostics::Diagnostics::open(temp.path().join("log.json"))),
        playback: Arc::new(PlaybackManager::new(Arc::new(StubAdapter))),
        cache: Arc::new(LyricsCache::open(temp.path().join("lyrics.json")).unwrap()),
        lrclib: Arc::new(LrclibClient::new(LrclibConfig::default()).unwrap()),
        liriqo: Arc::new(LiriqoClient::new(LiriqoConfig::default()).unwrap()),
        timed_http: reqwest::Client::builder()
            .user_agent(lrclib::DEFAULT_USER_AGENT)
            .build()
            .unwrap(),
    };
    (temp, state)
}

#[tokio::test]
#[ignore = "requires live lyric providers"]
async fn night_changes() {
    let (_temp, state) = fixture();
    let track = to_snapshot(
        AdapterSample {
            title: "Night Changes".into(),
            artist: "One Direction".into(),
            album: Some("FOUR (Deluxe)".into()),
            duration_ms: 226_874,
            found: true,
            ..Default::default()
        },
        0,
    );
    let result = lrclib::resolve(&state, &track, |p| {
        println!("First result: {:?}, {} lines", p.provider, p.lines.len());
    })
    .await;
    println!(
        "Final: {:?} {:?}, {} lines, {} timed cues",
        result.state,
        result.provider,
        result.lines.len(),
        result
            .lines
            .iter()
            .filter_map(|l| l.words.as_ref())
            .map(Vec::len)
            .sum::<usize>()
    );
    assert_eq!(result.state, LyricStateKind::Synced);
    assert!(result.lines.len() > 10 && result.has_word_sync);
    let cached = lrclib::resolve(&state, &track, |_| {}).await;
    assert_eq!(cached.source, "cache");
    assert_eq!(cached.lines, result.lines);
}

#[tokio::test]
#[ignore = "requires live LRCLIB"]
async fn chase_atlantic_search() {
    let (_temp, state) = fixture();
    let mut success = true;
    for (title, artist, duration) in [
        ("Drugs", "Chase Atlantic", 240),
        ("Consume", "Chase Atlantic", 268),
        (
            "Consume (feat. Goon Des Garcons)",
            "Chase Atlantic, Goon Des Garcons*",
            268,
        ),
    ] {
        let search = state.lrclib.search_v2(title, artist, None).await;
        println!("{title} search {:?}", search.as_ref().map(Vec::len));
        success &= search.is_ok_and(|list| {
            list.iter()
                .any(|s| s.has_synced_lyrics && (s.duration - duration as f64).abs() <= 2.0)
        });
        let track = to_snapshot(
            AdapterSample {
                title: title.into(),
                artist: artist.into(),
                duration_ms: duration * 1000,
                found: true,
                is_playing: true,
                ..Default::default()
            },
            0,
        );
        let result = lrclib::resolve(&state, &track, |_| {}).await;
        println!(
            "{title} {:?} {:?}, {} lines, word sync {}, {:?}",
            result.state,
            result.provider,
            result.lines.len(),
            result.has_word_sync,
            result.message
        );
        success &= result.state == LyricStateKind::Synced && result.lines.len() > 10;
    }
    assert!(success);
}

#[tokio::test]
#[ignore = "requires live lyric providers"]
async fn chase_atlantic_new_mix() {
    let (_temp, state) = fixture();
    let track = to_snapshot(
        AdapterSample {
            title: "Drugs & Money - New Mix".into(),
            artist: "Chase Atlantic".into(),
            album: Some("Chase Atlantic".into()),
            duration_ms: 235_922,
            found: true,
            is_playing: true,
            ..Default::default()
        },
        0,
    );
    let result = lrclib::resolve(&state, &track, |_| {}).await;
    let last_cue = result
        .lines
        .iter()
        .filter_map(|line| line.words.as_ref())
        .flatten()
        .map(|word| word.end_ms.unwrap_or(word.start_ms))
        .max();
    println!(
        "{:?} {:?} {:?} {} lines, word sync {}, last cue {:?}, {:?}",
        result.state,
        result.provider,
        result.record_id,
        result.lines.len(),
        result.has_word_sync,
        last_cue,
        result.source
    );
    assert!(last_cue.is_some_and(|ms| ms <= track.duration_ms));
    assert_eq!(result.state, LyricStateKind::Synced);
    assert!(result.lines.len() > 10);
}

#[tokio::test]
async fn cached_miss_logs_the_reason_without_recording_song_data() {
    let (temp, state) = fixture();
    let track = to_snapshot(
        AdapterSample {
            title: "Private title".into(),
            artist: "Private artist".into(),
            duration_ms: 186_000,
            found: true,
            ..Default::default()
        },
        0,
    );
    state.cache.mark_not_found(&track.track_id);
    let result = lrclib::resolve(&state, &track, |_| {}).await;
    assert_eq!(result.state, LyricStateKind::NotFound);
    let json = std::fs::read_to_string(temp.path().join("log.json")).unwrap();
    assert!(!json.contains("Private"));
    assert!(!json.contains(&track.track_id));
    let history: serde_json::Value = serde_json::from_str(&json).unwrap();
    assert_eq!(history[0]["outcome"], "NotFound (none)");
    assert_eq!(history[0]["attempts"][0]["result"], "cached miss");
}
