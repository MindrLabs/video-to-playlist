[English](README.md) · [한국어](README.ko.md) · [中文](README.zh.md)

# Video Playlist

A model-compose workflow and browser editor that render a list of tracks into one continuous video. Each track is a link to any site yt-dlp supports, or an audio or video file you upload.

## Quick Start

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install model-compose pedalboard pyloudnorm
cd video-to-playlist
python -m pip install -r scripts/requirements.txt
python -m playwright install chromium
model-compose up
```

Run the commands in one virtual environment so the `python` that model-compose starts has the same packages, and on Windows activate it with `.venv\Scripts\activate`.

`model-compose up` checks for Node.js 22.18 or later, installs the editor's packages in `ui/` when `ui/package-lock.json` changed since the last install, and builds `ui/dist/` before it starts. A failed build prints an error and leaves the last good `ui/dist/` in place. The editor opens at http://localhost:8080 and the HTTP API at http://localhost:8080/api, and a hot-reloading copy of the editor runs at http://localhost:5173. See `Prerequisites` for what to install separately, such as Node.js, `ffmpeg`, Chrome and `deno`.

## Structure

| Path | Contents |
| :---: | --- |
| `model-compose.yml` | Workflows, components, the HTTP server (`8080`) that also serves the built editor, and the Vite dev server (`5173`) |
| `ui/index.html` | Editor page |
| `ui/src/` | Editor app in React and TypeScript for the track list, preview, color picking, running renders and the WebSocket client |
| `ui/src/shared/` | Screen ratios, band counts, color roles, cover usage and default colors that the editor and the templates both read |
| `ui/src/templates/` | Frame templates and the runtime they share |
| `ui/design/` | Design tokens and fonts of the editor (`tide`) and the `orbit` template |
| `ui/dist/` | Built editor and the single-file templates the render opens |
| `ui/.output/` | Uploaded files, covers and finished videos |
| `.output/` | Downloaded and intermediate audio |

## Overview

`render-playlist` takes a `tracks` list, prepares each track's audio, renders each track into a clip and joins the clips into one. The per-track work belongs to two private sub-workflows, `resolve-source` and `render-track`.

```text
tracks
  │
  ▼
resolve-sources        resolve-source per track, one at a time
  │
  ▼
attach-sources         drop tracks that could not be resolved, assign track_index
  │
  ▼
render-tracks          render-track per track, RENDER_CONCURRENCY at once, order kept
  │
  ▼
check-failed-tracks    drop clips that failed to render, fail if none is left
  │
  ▼
check-track-count ─┬─► merge ────────────┬─► publish
                   └─► use-single-clip ──┘
```

- `merge` → with two or more clips, join them through `video-mixer`
- `use-single-clip` → with one clip, use it as it is
- `publish` → store it at `ui/.output/<task_id>.mp4` through `result-store` and return `path` and `url`

### Track Render

```text
check-cover ─► process-cover | skip-cover ──────────────────┐
                                                            │
normalize-audio ─► encode-audio ─► fanout-audio             │
                                   ├─► extract-spectrum ────┤
                                   │                        ▼
                                   │                 compose-frames
                                   │                        │
                                   │                        ▼
                                   └─────────────────────► encode
```

| Job | What it does |
| :---: | --- |
| `normalize-audio` | Normalize loudness. |
| `encode-audio` | Encode to MP3 (`libmp3lame`, `192k`). |
| `fanout-audio` | Split the same audio into one copy for the spectrum and one for muxing. |
| `extract-spectrum` | Extract a per-frame spectrum with `band_count` bands on a log frequency scale. |
| `check-cover` | When `cover_image` is set, store the cover through `process-cover`, otherwise `skip-cover`. |
| `compose-frames` | Run `scripts/compose_track.py`, which captures the background once, captures the progress bar once per distinct state (pixel width and clock text) and reuses it, captures a few frames for calibration, reads the spectrum canvas back in batches (changed tiles only), composites everything in Python and encodes a video-only H.264 MP4. |
| `encode` | Mux that clip with the audio into an MP4 without re-encoding the video (`codec: copy`). |

## Editor

The editor fills in defaults through three workflows without downloading a link. Rendering then refers to the server paths they return, so no file is uploaded twice.

| Workflow | Input | What it does |
| :---: | :---: | --- |
| `resolve-link-defaults` | `url` | Read the title, artist and cover from a link. |
| `resolve-file-defaults` | `file`, `format` | Keep the file in `ui/.output/` and read the title and artist from its tags. |
| `resolve-cover-defaults` | `cover_image` | Store the cover and return the paths the preview and the render use. |

## Sign-in

Links are downloaded one at a time so that only one sign-in can be pending at once.

- Download without a browser first
- An error message with words such as `sign in`, `--cookies` or `members only` → the link needs a signed-in session
- When it does, a Chrome window opens on that link and the run pauses
- Sign in there and press `Resume` → download again with only the cookies for that link and the page the sign-in ended on
- Any other error → one more try, and a track that still fails is left out

## Templates

The templates in [`ui/src/templates/`](./ui/src/templates/) are the single source of truth for how a frame looks. The workflow hands them the cover art, the palette and the spectrum, and does no pixel processing of its own. Each template is a folder named after the `style` value that selects it, and `npm run build` inlines it into one self-contained page at `ui/dist/templates/<style>.html`, which is what the render opens.

| File | Role |
| :---: | --- |
| `<style>/index.html` | Markup |
| `<style>/<style>.css` | Styles |
| `<style>/<style>.ts` | Draw script that runs on every frame |

- Shipped `style` values → `minimal`, `refined`, `monochrome`, `stacked`, `orbit`
- Templates lay out against a logical stage in five aspect ratios (`16:9`, `4:3`, `1:1`, `3:4`, `9:16`) → the shared runtime scales it to the render's resolution
- The editor's preview runs the same code → it substitutes a synthetic spectrum since the real one is only extracted at render time
- Renders read the built pages → run `npm run build` in `ui/` or restart the service after editing a template

### Adding a Template

1. Copy a template folder under a new name and rename its `.css` and `.ts`
2. Point the copied `index.html` at its own `.css` and `.ts`
3. Rename the `STYLE_BAND_COUNTS.<old>` and `STYLE_COLOR_ROLES.<old>` references in the copied `.ts` to the new name
4. Register the name in both `style` options of `model-compose.yml`
5. Register the name in the per-style constants `STYLE_BAND_COUNTS`, `STYLE_COLOR_ROLES` and `STYLE_USES_COVER` in `ui/src/shared/constants.ts` → the build and the dev server read the style list from `STYLE_BAND_COUNTS`

## Colors

The palette (`primary`, `secondary`, `accent`, `text`) is a plain input that `model-compose.yml` never computes.

- Each `tracks[]` entry carries its own `colors` → the render forwards what it is given and falls back to the neutral default `DEFAULT_TRACK_COLORS` in `ui/src/shared/constants.ts`
- Deriving a palette from a cover happens entirely in the browser → the editor quantizes the cover's colors and proposes a palette you can accept or edit
- The values held at submit time are sent as they are ∴ the render computes no color of its own and cannot disagree with the preview
- From the CLI, run that extraction yourself and pass the result in as `colors`

## Loudness

Links and files come mastered at whatever loudness their source chose, so a playlist stitched from different sources jumps in volume at every boundary. Normalization is the stock `loudness-normalizer` component, and the mode matters more than the number. The current settings are `mode: lufs`, `level: -14.0` and `true_peak_ceiling: -1.0`.

| Mode | Measures | Extra packages | Limit |
| :---: | --- | :---: | --- |
| `lufs` | Integrated loudness (ITU-R BS.1770) rather than amplitude, with the gain held under a true-peak ceiling | `pedalboard`, `pyloudnorm` | ✗. |
| `rms` with a peak limit | Amplitude | ✗, numpy only | Won't match how loud two tracks actually sound. |

## Preparation

### Prerequisites

- model-compose 0.4.127 or later
- Node.js 22.18 or later with `npm` in your `PATH`, for building and serving the editor
- `ffmpeg` and `ffprobe` in your `PATH`
- Playwright Chromium → `python -m playwright install chromium`
- Google Chrome, for links that need you to sign in
- A JS runtime such as `deno` in your `PATH` for YouTube links
- `pedalboard` and `pyloudnorm` → `python -m pip install pedalboard pyloudnorm`, needed only for `lufs` mode, see `Loudness` for the alternative
- `playwright`, `numpy` and `pillow` → `python -m pip install -r scripts/requirements.txt`, needed by `scripts/compose_track.py`, and `pytest` and `psutil` in `scripts/requirements-dev.txt` are only for the tests and the validation harness in `scripts/`

### Environment Configuration

| Variable | Default | Description |
| :---: | :---: | --- |
| `RENDER_CONCURRENCY` | `2` | How many tracks render at once, and since the frame compose of one track takes about 1.2 GB to 5.6 GB of RAM depending on resolution and style (1080p `stacked` and `orbit` take 5.1 GB to 5.6 GB), extra concurrency runs out of RAM before CPU, and two 720p tracks (`stacked` and `orbit`) at once peaked at about 6.5 GB while two 1080p tracks at once are unmeasured. |
| `COMPOSE_CANVAS_WORKERS` | `2` | Browser pages that render the spectrum canvas for one track, and each extra page adds memory. |
| `COMPOSE_PATCH_WORKERS` | `4` | Browser pages that capture the progress bar and clock text for one track, and each extra page adds memory. |
| `COMPOSE_TIMEOUT` | `2h` | How long one track may spend in the frame compose before model-compose stops it. |
| `BROWSER_CHANNEL` | `chrome` | Browser opened for sign-in (`chrome`, `msedge` and so on). |
| `BROWSER_PROFILE` | ✗ | Absolute path of a browser profile that keeps you signed in, and when empty the sign-in is lost when the service stops. |

## How to Run

1. Start the service

   ```bash
   model-compose up
   ```

2. Open the editor → http://localhost:8080

   - Add a track → paste a link, or choose an audio or video file
   - The title, artist, cover and palette fill themselves in where the source has them
   - Adjust what you want → pick the style and output settings in the top bar → press `영상 만들기` (Make video)
   - Working on the editor or a template → open http://localhost:5173 instead, where Vite serves `ui/` with hot reload and forwards `/api` and `/.output` to port `8080`
   - Building without the service → run `npm ci` and `npm run build` in `ui/`

3. Or trigger a render over HTTP

   `render-track` is private, so `render-playlist` is the one public render workflow and a single track is sent as a one-entry `tracks` list.

   ```bash
   curl -X POST http://localhost:8080/api/workflows/runs \
     -H 'Content-Type: application/json' \
     -d '{"workflow_id":"render-playlist","wait_for_completion":true,"output_only":true,
          "input":{"fps":30,"width":1080,"height":1920,
                   "tracks":[{"url":"https://www.youtube.com/watch?v=...",
                              "title":"Track Title","artist":"Artist Name"},
                             {"audio_path":"/path/to/track.mp3"}]}}'
   ```

   | Field | Location | Description |
   | :---: | :---: | --- |
   | `url` | `tracks[]` | Link to a site yt-dlp supports, required when there is no `audio_path`. |
   | `audio_path` | `tracks[]` | Path of an audio or video file the server opens directly. |
   | `title`, `artist` | `tracks[]` | Optional, defaults `Untitled` and `Unknown Artist`. |
   | `cover_image` | `tracks[]` | Optional, a filesystem path rather than a URL, and the frame renders without cover art when omitted. |
   | `colors` | `tracks[]` | Optional, that track's palette. |
   | `style` | `input` | Optional, one of `minimal`, `refined`, `monochrome`, `stacked` and `orbit`, default `minimal`. |
   | `fps` | `input` | Optional, one of `24`, `30` and `60`, default `30`. |
   | `width`, `height` | `input` | Optional, defaults `1280` and `720`. |
   | `band_count` | `input` | Optional, the number of spectrum bands, default `18`. |

   - Response → the finished video's `path` and the `url` it is served at
   - A link that needs a signed-in session → the task pauses, so run it with `wait_for_completion` off, sign in, then resume it by sending `{}` or `{"answer":{"<interrupt id>":...}}` to `POST /api/tasks/<task_id>/resume`

## Notes

- Respect each site's terms of use and only use audio, video and covers you have the rights to
- Uploaded files, covers and videos land in `ui/.output/` so the editor can serve them over HTTP, and downloaded and intermediate audio in `.output/`
- The contents of `ui/.output/` and `.output/` are listed in `.gitignore`, and `ui/.output/.gitkeep` keeps the served folder in a fresh clone
