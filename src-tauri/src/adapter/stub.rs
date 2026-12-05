//! Fallback adapter for Linux/browser builds and tests. Compiles everywhere.

use async_trait::async_trait;

use super::{AdapterSample, PlaybackAdapter};

#[derive(Debug, Default)]
pub struct StubAdapter;

#[async_trait]
impl PlaybackAdapter for StubAdapter {
    async fn sample(&self) -> AdapterSample {
        AdapterSample::not_found(None::<String>)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn stub_reports_not_found() {
        let sample = StubAdapter.sample().await;
        assert!(!sample.found);
    }
}
