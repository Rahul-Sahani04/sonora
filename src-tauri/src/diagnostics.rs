//! One small report per completed lookup. No raw URLs, request/response bodies,
//! OS error strings, recording identifiers or track metadata enter the report.
use crate::models::{AppState, LyricStateKind};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::{
    collections::VecDeque,
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::Instant,
};
use tauri::{Manager, State};

const LIMIT: usize = 100;
const PROVIDERS: [(&str, &str); 4] = [
    ("LRCLIB", "https://lrclib.net/api/get"),
    ("LiriQo", "https://api.liriqo-alfarrizi.my.id/v1/lyrics"),
    ("Better Lyrics", "https://api.betterlyrics.org/getLyrics"),
    (
        "AMLL",
        "https://raw.githubusercontent.com/amll-dev/amll-ttml-db/main/README.md",
    ),
];

#[derive(Serialize, Deserialize, Clone)]
pub struct Report {
    at: String,
    version: String,
    platform: String,
    pub outcome: String,
    pub attempts: Vec<Attempt>,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Attempt {
    provider: String,
    result: String,
    ms: u64,
}

impl Report {
    pub fn new() -> Self {
        Self {
            at: Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
            version: env!("CARGO_PKG_VERSION").into(),
            platform: format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH),
            outcome: String::new(),
            attempts: vec![],
        }
    }

    pub fn record(&mut self, source: &'static str, result: &str, ms: u64) {
        let provider = match source {
            "api:get" => "LRCLIB exact",
            "api:search" => "LRCLIB search",
            "api:full" => "LRCLIB fallback",
            "better" => "Better Lyrics",
            "amll" => "AMLL",
            "liriqo" => "LiriQo",
            _ => source,
        };
        self.attempts.push(Attempt {
            provider: provider.into(),
            result: safe_result(result),
            ms,
        });
    }

    pub fn finish(&mut self, state: &LyricStateKind, source: &str) {
        self.outcome = format!("{state:?} ({source})");
    }
}

fn safe_result(value: &str) -> String {
    match value {
        "match"
        | "no match"
        | "rejected by matching or timing checks"
        | "no Spotify ID"
        | "connection failed"
        | "DNS failure"
        | "TLS failure"
        | "network error"
        | "timed out"
        | "invalid response"
        | "invalid timing data"
        | "invalid duration"
        | "response too large"
        | "configuration error"
        | "interrupted"
        | "cache hit"
        | "cached miss"
        | "refreshing" => value.into(),
        _ => {
            for (prefix, suffix) in [("HTTP ", ""), ("unexpected response (HTTP ", ")")] {
                if let Some(code) = value
                    .strip_prefix(prefix)
                    .and_then(|s| s.strip_suffix(suffix))
                    .and_then(|s| s.parse::<u16>().ok())
                    .filter(|n| (100..600).contains(n))
                {
                    return format!("{prefix}{code}{suffix}");
                }
            }
            "unknown failure".into()
        }
    }
}

pub struct Diagnostics {
    path: PathBuf,
    history: Mutex<VecDeque<Report>>,
}

impl Diagnostics {
    pub fn open(path: PathBuf) -> Self {
        let mut history: VecDeque<Report> = fs::read(&path)
            .ok()
            .and_then(|data| serde_json::from_slice(&data).ok())
            .unwrap_or_default();
        history.truncate(LIMIT);
        Self {
            path,
            history: Mutex::new(history),
        }
    }

    fn append(&self, report: Report) -> std::io::Result<()> {
        let mut history = self.history.lock().unwrap();
        history.push_front(report);
        history.truncate(LIMIT);
        let tmp = self.path.with_extension("tmp");
        fs::write(&tmp, serde_json::to_vec(&*history)?)?;
        fs::rename(tmp, &self.path)
    }

    pub async fn save(self: &Arc<Self>, report: Report) {
        let log = self.clone();
        let _ = tokio::task::spawn_blocking(move || {
            if log.append(report).is_err() {
                log::warn!("Could not persist lyric diagnostics");
            }
        })
        .await;
    }

    fn export(&self, dir: &Path) -> Result<String, String> {
        let history = self.history.lock().unwrap();
        if history.is_empty() {
            return Err("Play a song or check providers first.".into());
        }
        let file = format!(
            "Sonora-diagnostics-{}-{:04x}.json",
            Utc::now().format("%Y%m%d-%H%M%S"),
            rand::random::<u16>()
        );
        let bytes =
            serde_json::to_vec_pretty(&*history).map_err(|_| "Could not encode diagnostics.")?;
        fs::File::create_new(dir.join(&file))
            .and_then(|mut f| f.write_all(&bytes))
            .map_err(|_| "Could not save to Downloads. Check permissions and free space.")?;
        Ok(file)
    }
}

#[tauri::command]
pub async fn export_diagnostics(
    app: tauri::AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<String, String> {
    let dir = app
        .path()
        .download_dir()
        .map_err(|_| "Downloads folder unavailable.")?;
    let log = state.diagnostics.clone();
    tokio::task::spawn_blocking(move || log.export(&dir))
        .await
        .map_err(|_| "Export interrupted.")?
}

#[tauri::command]
pub fn clear_diagnostics(state: State<'_, Arc<AppState>>) -> Result<(), String> {
    let log = &state.diagnostics;
    let mut history = log.history.lock().unwrap();
    for path in [log.path.clone(), log.path.with_extension("tmp")] {
        if let Err(err) = fs::remove_file(path) {
            if err.kind() != std::io::ErrorKind::NotFound {
                return Err("Could not clear the local report.".into());
            }
        }
    }
    history.clear();
    Ok(())
}

// HEAD requests carry no track data. A 4xx proves an HTTP response was
// received, not that an authenticated lookup or a song match would succeed.
#[tauri::command]
pub async fn check_providers(state: State<'_, Arc<AppState>>) -> Result<Vec<Attempt>, String> {
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(crate::lrclib::DEFAULT_USER_AGENT)
        .timeout(std::time::Duration::from_secs(8))
        .build()
        .map_err(|_| "Could not start the provider check.")?;
    let mut jobs = tokio::task::JoinSet::new();
    for (name, url) in PROVIDERS {
        let client = client.clone();
        jobs.spawn(async move {
            let start = Instant::now();
            let result = match client.head(url).send().await {
                Ok(response) => format!("HTTP {}", response.status().as_u16()),
                Err(err) => crate::lrclib::network_failure(err),
            };
            (name, result, start.elapsed().as_millis() as u64)
        });
    }
    let mut report = Report::new();
    report.outcome = "HTTPS check (HEAD, no song data)".into();
    while let Some(job) = jobs.join_next().await {
        let (name, result, ms) = job.map_err(|_| "Provider check interrupted.")?;
        report.record(name, &result, ms);
    }
    let results = report.attempts.clone();
    state.diagnostics.save(report).await;
    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reports_are_bounded_redacted_and_survive_restart() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("history.json");
        let log = Diagnostics::open(path.clone());
        for _ in 0..=LIMIT {
            let mut report = Report::new();
            report.record("api:get", "HTTP 403 https://example.net/?song=private", 10);
            report.record("better", "HTTP 429", 5);
            log.append(report).unwrap();
        }
        let restored = Diagnostics::open(path);
        let filename = restored.export(dir.path()).unwrap();
        let raw = fs::read_to_string(dir.path().join(filename)).unwrap();
        assert!(!raw.contains("private"));
        assert!(raw.contains("HTTP 429"));
        assert_eq!(
            serde_json::from_str::<Vec<Report>>(&raw).unwrap().len(),
            LIMIT
        );
    }
}
