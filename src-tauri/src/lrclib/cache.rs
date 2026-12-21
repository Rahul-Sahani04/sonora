//! Offline-first JSON cache: records by track id, per-track offsets, manual
//! candidate overrides and recent misses. All IO is local and synchronous but
//! kept in short, lock-protected sections.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::RwLock;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::models::LyricRecord;

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CachedEntry {
    record: LyricRecord,
    cached_at_ms: u64,
    #[serde(default)]
    refresh_at_ms: u64,
    #[serde(default)]
    spotify_id: Option<String>,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct CacheFile {
    #[serde(default)]
    entries: HashMap<String, CachedEntry>,
    #[serde(default)]
    offsets: HashMap<String, i64>,
    #[serde(default)]
    overrides: HashMap<String, u64>,
    #[serde(default)]
    not_found: HashMap<String, u64>,
}

pub struct LyricsCache {
    path: PathBuf,
    data: RwLock<CacheFile>,
}

impl LyricsCache {
    /// Open the cache file, tolerating a missing or corrupted file.
    pub fn open(path: impl AsRef<Path>) -> std::io::Result<Self> {
        let path = path.as_ref().to_path_buf();
        let data = if path.exists() {
            match fs::File::open(&path).and_then(|file| serde_json::from_reader(file).map_err(Into::into)) {
                Ok(data) => data,
                Err(_) => CacheFile::default(),
            }
        } else {
            CacheFile::default()
        };
        Ok(Self { path, data: RwLock::new(data) })
    }

    pub fn get(&self, track_id: &str) -> Option<LyricRecord> {
        self.data
            .read()
            .expect("cache lock poisoned")
            .entries
            .get(track_id)
            .map(|entry| entry.record.clone())
    }

    pub fn get_by_id(&self, id: u64) -> Option<LyricRecord> {
        self.data
            .read()
            .expect("cache lock poisoned")
            .entries
            .values()
            .find(|entry| entry.record.id == id)
            .map(|entry| entry.record.clone())
    }

    pub fn put(&self, track_id: &str, record: LyricRecord) {
        let mut data = self.data.write().expect("cache lock poisoned");
        data.entries.insert(
            track_id.to_string(),
            CachedEntry {
                record,
                cached_at_ms: now_ms(),
                refresh_at_ms: 0,
                spotify_id: None,
            },
        );
        let _ = self.write_disk(&data);
    }

    pub fn for_recording(&self, key: &str, spotify_id: Option<&str>) -> Option<LyricRecord> {
        let data = self.data.read().expect("cache lock poisoned");
        let entry = data.entries.get(key)?;
        if let (Some(saved), Some(current)) = (entry.spotify_id.as_deref(), spotify_id) {
            if saved != current { return None; }
        }
        Some(entry.record.clone())
    }

    pub fn recent_scan(&self, key: &str, spotify_id: Option<&str>) -> bool {
        let data = self.data.read().expect("cache lock poisoned");
        data.entries.get(key).is_some_and(|entry|
            entry.refresh_at_ms > now_ms() && entry.spotify_id.as_deref() == spotify_id)
    }

    pub fn put_scanned(&self, key: &str, record: LyricRecord, spotify_id: Option<String>, ttl: u64) {
        let mut data = self.data.write().expect("cache lock poisoned");
        if data.overrides.contains_key(key) { return; }
        let cached_at_ms = now_ms();
        data.not_found.remove(key);
        data.entries.insert(key.to_owned(), CachedEntry {
            record, spotify_id, cached_at_ms, refresh_at_ms: cached_at_ms + ttl * 1000,
        });
        let _ = self.write_disk(&data);
    }

    pub fn get_offset(&self, track_id: &str) -> i64 {
        self.data
            .read()
            .expect("cache lock poisoned")
            .offsets
            .get(track_id)
            .copied()
            .unwrap_or(0)
    }

    pub fn set_offset(&self, track_id: &str, offset_ms: i64) -> std::io::Result<()> {
        let mut data = self.data.write().expect("cache lock poisoned");
        let previous = if offset_ms == 0 {
            data.offsets.remove(track_id)
        } else {
            data.offsets.insert(track_id.to_string(), offset_ms)
        };
        if let Err(error) = self.write_disk(&data) {
            if let Some(offset) = previous {
                data.offsets.insert(track_id.to_string(), offset);
            } else {
                data.offsets.remove(track_id);
            }
            return Err(error);
        }
        Ok(())
    }

    pub fn get_override(&self, track_id: &str) -> Option<u64> {
        self.data
            .read()
            .expect("cache lock poisoned")
            .overrides
            .get(track_id)
            .copied()
    }

    pub fn set_override(&self, track_id: &str, record_id: u64) {
        let mut data = self.data.write().expect("cache lock poisoned");
        data.overrides.insert(track_id.to_string(), record_id);
        let _ = self.write_disk(&data);
    }

    /// Record a 404 so repeated failed lookups don't hammer LRCLIB.
    pub fn mark_not_found(&self, track_id: &str) {
        let mut data = self.data.write().expect("cache lock poisoned");
        data.not_found.insert(track_id.to_string(), now_ms());
        let _ = self.write_disk(&data);
    }

    /// True when a recent 404 was cached within `ttl`.
    pub fn is_recent_not_found(&self, track_id: &str, ttl_ms: u64) -> bool {
        self.data
            .read()
            .expect("cache lock poisoned")
            .not_found
            .get(track_id)
            .map(|at| now_ms().saturating_sub(*at) < ttl_ms)
            .unwrap_or(false)
    }

    pub fn clear(&self) {
        let mut data = self.data.write().expect("cache lock poisoned");
        *data = CacheFile::default();
        let _ = self.write_disk(&data);
    }

    fn write_disk(&self, data: &CacheFile) -> std::io::Result<()> {
        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent)?;
        }
        let temp = self.path.with_extension("json.tmp");
        let file = fs::File::create(&temp)?;
        serde_json::to_writer_pretty(file, data)
            .map_err(|err| std::io::Error::new(std::io::ErrorKind::InvalidData, err))?;
        fs::rename(temp, &self.path)
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

#[cfg(test)]
mod tests {
    use super::*;

    fn record(id: u64) -> LyricRecord {
        LyricRecord {
            id,
            name: None,
            track_name: "Satellite Heart".into(),
            artist_name: "Mira Sol".into(),
            album_name: Some("Soft Signals".into()),
            duration: 194.0,
            instrumental: false,
            has_word_sync: false,
            plain_lyrics: Some("plain".into()),
            synced_lyrics: None,
            lyricsfile: None,
            liriqo_lines: None,
            provider: None,
        }
    }

    #[test]
    fn cache_hit_miss_and_persistence() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("cache.json");
        let cache = LyricsCache::open(&path).unwrap();

        assert!(cache.get("t1").is_none(), "expected a miss");
        cache.put("t1", record(42));
        assert_eq!(cache.get("t1").unwrap().id, 42);
        assert_eq!(cache.get_by_id(42).unwrap().id, 42);
        assert!(cache.get_by_id(99).is_none());

        // Reopen from disk: hits survive a restart.
        let reopened = LyricsCache::open(&path).unwrap();
        assert_eq!(reopened.get("t1").unwrap().id, 42);
    }

    #[test]
    fn offsets_and_overrides_round_trip() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("cache.json");
        let cache = LyricsCache::open(&path).unwrap();

        assert_eq!(cache.get_offset("t1"), 0);
        cache.set_offset("t1", -1200).unwrap();
        cache.set_override("t1", 777);
        let reopened = LyricsCache::open(&path).unwrap();
        assert_eq!(reopened.get_offset("t1"), -1200);
        assert_eq!(reopened.get_override("t1"), Some(777));
        assert_eq!(reopened.get_offset("other"), 0);
        reopened.set_offset("t1", 0).unwrap();
        assert_eq!(LyricsCache::open(&path).unwrap().get_offset("t1"), 0);
    }

    #[test]
    fn failed_offset_save_preserves_previous_value() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("cache.json");
        let cache = LyricsCache::open(&path).unwrap();
        cache.set_offset("t1", 150).unwrap();
        fs::create_dir(path.with_extension("json.tmp")).unwrap();
        assert!(cache.set_offset("t1", 200).is_err());
        assert_eq!(cache.get_offset("t1"), 150);
    }

    #[test]
    fn recent_not_found_is_remembered_but_expires() {
        let cache = LyricsCache::open(tempfile::tempdir().unwrap().path().join("c.json")).unwrap();
        assert!(!cache.is_recent_not_found("t1", 60_000));
        cache.mark_not_found("t1");
        assert!(cache.is_recent_not_found("t1", 60_000));
        assert!(!cache.is_recent_not_found("t1", 0));
    }

    #[test]
    fn corrupt_file_recovers_to_empty_cache() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("cache.json");
        std::fs::write(&path, "not json").unwrap();
        let cache = LyricsCache::open(&path).unwrap();
        assert!(cache.get("anything").is_none());
    }
}
