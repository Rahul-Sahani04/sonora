<p align="center">
  <img src="./src-tauri/icons/icon.png" width="96" height="96" alt="SONORA app icon">
</p>

<h1 align="center">SONORA</h1>

<p align="center">Lyrics in motion for Spotify on macOS and Windows.</p>

**[Download the latest release](https://github.com/Rahul-Sahani04/sonora/releases/latest)**

[Features](#features) · [Scene previews](#scene-previews) · [Use SONORA](#use-sonora) · [Develop locally](#develop-locally) · [Project layout](#project-layout) · [Troubleshooting](#troubleshooting)

SONORA is a desktop lyric visualizer that follows the track playing in the Spotify desktop app. Start a song in Spotify and SONORA displays the lyrics in sync as you play, pause, or seek. Spotify handles audio playback. SONORA reads the local playback session without a separate Spotify login or API key.

## Features

| Feature | What you can do |
| --- | --- |
| Eleven visualizers | Choose Star map, Messages, Kinetic type, Ink, Afterglow, Vinyl, Polaroid, Ocean, Aurora, Night Ride, or Koi Pond. |
| Synced lyrics | Follow the highlighted line in the Lyrics panel. The stage uses provider-supplied word timings when available and estimates them from line timings when needed. Plain lyrics remain readable in the panel. |
| Stage and typography controls | Adjust colors, particles, motion speed, frame rate, and lyric styling. Import a `.ttf`, `.otf`, or `.woff2` font and save typography presets on your device. |
| Timing adjustments | Nudge lyrics earlier or later for all songs or for the current track. SONORA remembers both offsets across sessions. |
| Cached lyrics | Reuse previously matched lyrics offline. New lookups use LRCLIB, LiriQo, Better Lyrics, and AMLL when a Spotify track ID is available. |

## Scene previews

These updates are available on `main`. Try them in the [browser preview](#browser-preview) before the next desktop release.

### Koi Pond

Choose **Day**, **Afternoon**, **Evening**, or **Night** from the toolbar or **Customize → Stage → Time of day**. The water, reflections, petals, and lyric highlights change together. SONORA remembers your choice separately from the accent color in other scenes.

![Koi Pond in daylight, golden afternoon light, coral evening light, and blue moonlight, from top left to bottom right](docs/koi-times.jpg)

### Polaroid

Photos develop as the lyrics change, with handwritten captions that fill in word by word. Under **Customize → Stage**, choose **Classic**, **Sunfade**, or **Mono** film and adjust the light leaks and dust.

Select **Choose photos** to use your own images. They stay on your device and clear when you reload. Select **Use originals** to switch back to the bundled photos at any time.

![Three instant prints on a wooden desk with the current lyric handwritten below a cabin lit by string lights](docs/polaroid.jpg)

## Use SONORA

Download SONORA v0.2.4 for your platform, or see [all GitHub releases](https://github.com/Rahul-Sahani04/sonora/releases).

| Platform | Download | Setup |
| --- | --- | --- |
| macOS (Apple silicon and Intel) | [Universal app ZIP](https://github.com/Rahul-Sahani04/sonora/releases/download/v0.2.4/SONORA-v0.2.4-macOS-universal.zip) | Extract the ZIP, open `SONORA.app`, and grant Automation permission for Spotify when prompted. |
| Windows (x64) | [Setup EXE](https://github.com/Rahul-Sahani04/sonora/releases/download/v0.2.4/SONORA-v0.2.4-Windows-x64-setup.exe) | Run the installer. SONORA uses Microsoft Edge WebView2 and reads Spotify’s Windows media session. |

1. Open the Spotify desktop app and play a song.
2. Open SONORA and pick a visualizer below the stage. Press <kbd>F</kbd> to toggle full screen.
3. Open **Lyrics** to read along. If you scroll ahead, select **Follow playback** to return to the current line.
4. Open **Customize → Stage** to adjust lyric sync. **All songs** applies globally. **This song only** adds a track-specific adjustment. Positive values show lyrics earlier.

> [!TIP]
> Press <kbd>Alt</kbd> + <kbd>[</kbd> to move lyrics 50 ms later or <kbd>Alt</kbd> + <kbd>]</kbd> to move them 50 ms earlier. On macOS, use <kbd>Option</kbd>.

## Develop locally

Use Node.js 24 and pnpm 12.3.4 to match the desktop build workflow.

```bash
git clone https://github.com/Rahul-Sahani04/sonora.git
cd sonora
pnpm install --frozen-lockfile
```

### Browser preview

Run `pnpm dev` and open [http://localhost:3000](http://localhost:3000). The browser plays a silent loop with bundled sample lyrics, so you can work on scenes and typography without Spotify or Rust. Enable **Customize → Stage → Developer → Motion tools** to scrub the preview or change its playback speed.

### Desktop development

Install stable Rust and the platform prerequisites for Tauri 2. On macOS, install the Xcode Command Line Tools. On Windows, install the C++ desktop build tools and ensure WebView2 is available. [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)

```bash
pnpm tauri:dev
```

Tauri starts the Next.js dev server and opens the desktop window. Keep Spotify playing to test live detection, lyric lookups, or timing offsets.

> [!NOTE]
> Live Spotify detection runs in the macOS and Windows desktop builds. Use the browser preview to work on the visualizer on other platforms.

### Test and build

| Command | Purpose |
| --- | --- |
| `pnpm test` | Run the frontend unit tests with Vitest. |
| `pnpm exec tsc --noEmit` | Check TypeScript types. |
| `pnpm test:rust --locked` | Run the default Rust test suite with the locked dependencies. |
| `pnpm build` | Export the frontend to `out/` for static hosting or desktop packaging. |
| `pnpm tauri:build --bundles app` | Build a macOS `.app` on macOS. |
| `pnpm tauri:build --bundles nsis` | Build the NSIS setup EXE on Windows. |

The desktop build exports and embeds the Next.js frontend. Local bundles go under `src-tauri/target/release/bundle/`. The [desktop workflow](.github/workflows/desktop.yml) also builds for both macOS architectures, packages the universal ZIP, and smoke-tests the Windows installer.

## Project layout

The Rust backend reads the local Spotify session, resolves and caches lyrics, and sends playback and lyric updates to the React UI through Tauri. The frontend clock interpolates playback between updates so the scenes can animate smoothly and resync after a seek.

| Path | Responsibility |
| --- | --- |
| [`app/`](app/) | Next.js App Router entry point and global styles. |
| [`components/sonora/`](components/sonora/) | Lyric studio, scenes, lyrics panel, typography, and stage controls. |
| [`lib/playback/`](lib/playback/) | Tauri bridge, playback clock, word cues, browser preview, and settings. |
| [`src-tauri/src/`](src-tauri/src/) | Apple Events and Windows media session adapters, lyric provider clients, disk cache, and diagnostics. |
| [`src-tauri/tests/`](src-tauri/tests/) | Rust integration tests for provider lookups. |
| [`public/`](public/) | Fonts, stickers, artwork, and other assets used by the visualizers. |

## Troubleshooting

| If you see… | Check |
| --- | --- |
| **Waiting for Spotify** | Start a song in the Spotify desktop app. On macOS, check **System Settings → Privacy & Security → Automation** and allow SONORA to control Spotify. |
| **No lyrics found** or **Lyrics providers unavailable** | Leave the affected track playing while lookups finish. Open **Customize → Stage → Lyrics diagnostics** to check provider connectivity or export a local report. [Diagnosing missing lyrics](docs/SONORA_TAURI.md#diagnosing-missing-lyrics) |
| Lyrics consistently early or late | Adjust **All songs** for a consistent delay or **This song only** for a single track. |
| `next/font` fails to download fonts | Next.js fetches Google Fonts when compiling the frontend. Check that the development or build environment can reach Google Fonts. |

For Windows upgrade behavior and installer options, see the [Windows update notes](docs/SONORA_TAURI.md#updating-sonora-on-windows).
