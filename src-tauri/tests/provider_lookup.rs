//! Optional live smoke check with a temporary cache. Never writes to the user's library.
use sonora_lib::{
    adapter::{stub::StubAdapter, to_snapshot, AdapterSample},
    liriqo::{LiriqoClient, LiriqoConfig},
    lrclib::{self, cache::LyricsCache, LrclibClient, LrclibConfig},
    models::{AppState, LyricStateKind},
    playback::PlaybackManager,
};
use std::sync::Arc;

#[tokio::test]
#[ignore = "requires live lyric providers"]
async fn night_changes() {
    let temp = tempfile::tempdir().unwrap();
    let state = AppState {
        playback: Arc::new(PlaybackManager::new(Arc::new(StubAdapter))),
        cache: Arc::new(LyricsCache::open(temp.path().join("lyrics.json")).unwrap()),
        lrclib: Arc::new(LrclibClient::new(LrclibConfig::default()).unwrap()),
        liriqo: Arc::new(LiriqoClient::new(LiriqoConfig::default()).unwrap()),
        timed_http: reqwest::Client::builder()
            .user_agent(lrclib::DEFAULT_USER_AGENT)
            .build()
            .unwrap(),
    };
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
