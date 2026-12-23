//! Public, read-only TTML sources. Both feed the same native cue representation.
use crate::models::{LyricLine, LyricRecord, PlaybackSnapshot, WordCue};
use reqwest::{Client, StatusCode};
use roxmltree::{Document, Node};

pub fn valid_id(id: &str) -> bool {
    id.len() == 22 && id.bytes().all(|b| b.is_ascii_alphanumeric())
}

pub async fn fetch(
    client: &Client,
    track: &PlaybackSnapshot,
    amll: bool,
) -> Result<Option<LyricRecord>, String> {
    let (request, provider) = if amll {
        let Some(id) = track.spotify_id.as_deref().filter(|id| valid_id(id)) else {
            return Ok(None);
        };
        (client.get(format!("https://raw.githubusercontent.com/amll-dev/amll-ttml-db/main/spotify-lyrics/{id}.ttml")), "AMLL")
    } else {
        let duration = crate::lrclib::duration_secs(track.duration_ms)
            .ok_or("invalid duration")?
            .to_string();
        let params = [
            ("s", track.title.as_str()),
            ("a", track.artist.as_str()),
            ("al", track.album.as_deref().unwrap_or_default()),
            ("d", duration.as_str()),
        ];
        (
            client
                .get("https://api.betterlyrics.org/getLyrics")
                .query(&params),
            "Better Lyrics",
        )
    };
    let mut response = request
        .send()
        .await
        .map_err(crate::lrclib::network_failure)?;
    if response.status() == StatusCode::NOT_FOUND
        || (!amll && response.status() == StatusCode::UNAUTHORIZED)
    {
        return Ok(None);
    }
    if !response.status().is_success() {
        return Err(format!("HTTP {}", response.status().as_u16()));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(crate::lrclib::network_failure)?
    {
        if bytes.len() + chunk.len() > 2_000_000 {
            return Err("response too large".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    #[derive(serde::Deserialize)]
    struct Response {
        ttml: String,
    }
    let xml = if amll {
        String::from_utf8(bytes).map_err(|_| "invalid response")?
    } else {
        serde_json::from_slice::<Response>(&bytes)
            .map_err(|_| "invalid response")?
            .ttml
    };
    let lines = parse(&xml).ok_or("invalid timing data")?;
    if lines.is_empty() {
        return Ok(None);
    }
    Ok(Some(LyricRecord {
        id: 0,
        name: None,
        track_name: track.title.clone(),
        artist_name: track.artist.clone(),
        album_name: track.album.clone(),
        duration: track.duration_ms as f64 / 1000.,
        instrumental: false,
        has_word_sync: lines.iter().any(|l| l.words.is_some()),
        plain_lyrics: None,
        synced_lyrics: None,
        lyricsfile: None,
        liriqo_lines: Some(lines),
        provider: Some(provider.into()),
    }))
}

fn ms(value: &str) -> Option<u64> {
    let value = value.trim();
    let millis = if let Some(number) = value.strip_suffix("ms") {
        number.parse::<f64>().ok()?
    } else {
        let mut seconds = 0.;
        for part in value.trim_end_matches('s').split(':') {
            let number = part.parse::<f64>().ok()?;
            if number < 0. {
                return None;
            }
            seconds = seconds * 60. + number;
        }
        seconds * 1000.
    };
    (0.0..=86_400_000.)
        .contains(&millis)
        .then(|| millis.round() as u64)
}

fn auxiliary(node: Node<'_, '_>) -> bool {
    node.attributes().any(|a| {
        a.name() == "role"
            && matches!(
                a.value(),
                "x-bg"
                    | "x-translation"
                    | "x-roman"
                    | "x-romanization"
                    | "translation"
                    | "romanization"
            )
    })
}

fn parse(xml: &str) -> Option<Vec<LyricLine>> {
    let doc = Document::parse_with_options(
        xml,
        roxmltree::ParsingOptions {
            nodes_limit: 80_000,
            ..Default::default()
        },
    )
    .ok()?;
    let body = doc.descendants().find(|n| n.has_tag_name("body"))?;
    let mut lines = Vec::new();
    for p in body
        .descendants()
        .filter(|n| n.has_tag_name("p") && !n.ancestors().any(auxiliary))
    {
        let mut text = String::new();
        let mut words: Vec<WordCue> = Vec::new();
        for node in p.descendants().filter(|n| n.is_text()) {
            let raw = node.text()?;
            let mut parents = node.ancestors().take_while(|n| *n != p);
            if parents.clone().any(auxiliary) {
                continue;
            }
            if raw.trim().is_empty() && raw.contains('\n') {
                continue;
            }
            text.push_str(raw);
            if let Some(span) = parents.find(|n| n.has_tag_name("span") && n.has_attribute("begin"))
            {
                if let Some(start_ms) = span.attribute("begin").and_then(ms) {
                    let end_ms = span
                        .attribute("end")
                        .and_then(ms)
                        .or_else(|| span.attribute("dur").and_then(ms).map(|d| start_ms + d))
                        .filter(|end| *end > start_ms);
                    if let Some(last) = words.last_mut().filter(|w| w.start_ms == start_ms) {
                        last.text.push_str(raw);
                    } else if !raw.trim().is_empty() {
                        words.push(WordCue {
                            text: raw.to_owned(),
                            start_ms,
                            end_ms,
                        });
                    }
                }
            } else if let Some(last) = words.last_mut() {
                // Keep separators between spans and punctuation outside timed spans.
                last.text.push_str(raw);
            }
        }
        let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
        if text.is_empty() {
            continue;
        }
        let Some(time_ms) = p
            .attribute("begin")
            .and_then(ms)
            .or_else(|| words.first().map(|w| w.start_ms))
        else {
            continue;
        };
        lines.push(LyricLine {
            time_ms,
            text,
            words: (!words.is_empty()).then_some(words),
        });
    }
    lines.sort_by_key(|line| line.time_ms);
    Some(lines)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_clocks_and_ignores_background_and_translations() {
        let lines = parse(r#"<tt xmlns:ttm="urn:metadata"><body>
          <p begin="00:01.100"><span begin="1.1" end="1.6">Bright</span> <span begin="1600ms" dur="0.75s">sky</span><span ttm:role="x-bg">echo</span></p>
          <p begin="00:00:04.020">Daylight<span ttm:role="x-translation">translation</span></p>
        </body></tt>"#).unwrap();
        assert_eq!(lines[0].text, "Bright sky");
        let words = lines[0].words.as_ref().unwrap();
        assert_eq!(words[0].start_ms, 1100);
        assert_eq!(words[1].end_ms, Some(2350));
        assert_eq!(lines[1].time_ms, 4020);
        assert_eq!(lines[1].text, "Daylight");
        assert!(lines[1].words.is_none());
    }
}
