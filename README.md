# 🌹 Rose of 117 Languages

**22,186 ways to say "I love you". One rose. Pure code.**

🌐 **Live demo:** https://harsh2010cyber.github.io/rose-of-117-languages/  
*(Upstream project by [Rohit · CodeSmash](https://github.com/RohitN22595/rose-of-117-languages) — MIT licensed)*

A 3D rose where every petal, leaf and stem is made of text: "I love you" written 22,186 times in 117 languages, from Tamil and Hindi to Korean, Arabic and French. The words fly in from every direction, pack into a glowing bud, grow a stem, and bloom. Then the camera dives into the petals to read individual languages up close.

![Rose of 117 Languages](docs/preview.jpg)

> *Love has no language, yet every language knows how to express it.*

---

## ✨ What's enhanced in this edition

Built on top of the original Three.js + GLSL visualization with practical productivity, sharing, and exploration tools:

- **117-Language Directory Drawer (`L` or `☰ 117`)**: Browse and filter every language by script family (`Latin`, `Indic`, `East Asian`, `Arabic & RTL`, `Cyrillic`, `SE Asian`, `Other Scripts`), jump directly to any word on the rose, copy or pronounce phrases right from the list.
- **One-Click Dataset Export**: Download all 117 languages (with script group, RTL flag, and BCP-47 speech tag) as **JSON** or **CSV** straight from the directory drawer.
- **Spotlight Actions**: When focused on a language, use the inline action bar to step **Prev / Next** (`←` / `→`), pick a **Random** language (`R`), **Pronounce** via Web Speech API (`🔊`), **Copy** the phrase (`📋`), or **Share** a direct deep link (`🔗`).
- **Personalized Dedication Links (`✎ dedicate`)**: Customize a recipient (`to`), sender (`from`), note (`msg`), and optional starting language — then copy a shareable URL that opens right to that dedication.
- **Interactive Timeline Scrubber & Pause (`P`)**: Click or drag the progress bar (or use arrow keys while focused on it) to inspect any exact frame of the 35-second animation.
- **Auto-Orbit (`O`), Layout Toggle (`9:16` ↔ `full`), & PNG Capture (`S`)**: Save clean snapshots directly from WebGL without paying a continuous `preserveDrawingBuffer` overhead.
- **Smarter Search & Bug Fixes**:
  - Ranked matching (exact name > prefix > substring > phrase > script group / RTL / ID).
  - Properly HTML-escaped search results and dedication text.
  - Fixed keyboard conflict where typing `f` in explore mode toggled fullscreen instead of searching (e.g. `french`).
  - Cross-platform `render.mjs` with Chrome/Chromium/Edge auto-detection (`CHROME_PATH`), Linux/macOS/Windows GPU args, and working `--nobloom`, `--fps`, `--scale`, `--out` flags.
  - Keyboard shortcuts modal (`?`), WebGL context-loss handling, and safe fullscreen handling.

---

## 🎬 Animation phases

| Phase | What you see |
| --- | --- |
| **bud** | Thousands of phrases stream in from space and pack into a hot-pink bud |
| **stem** | A green stem, sepals and veined leaves grow word by word |
| **bloom** | The petals unfurl from outer to inner, then the camera glides across the petal text |
| **read** | The camera zooms onto real words on the petals: Tamil, Hindi, Korean, Arabic, French |
| **love** | Pull back to the full rose, then the quote (or dedication) fades in |
| **explore** | Your turn: orbit, zoom, search, browse, pronounce, copy, share & capture |

## 🚀 Run locally

Requires [Node.js](https://nodejs.org) 18+ and an internet connection (for Google Noto fonts).

```bash
git clone https://github.com/Harsh2010cyber/rose-of-117-languages.git
cd rose-of-117-languages
npm install
npm run dev
```

Open http://localhost:5173.

## 🔗 URL parameters

| Parameter | Example | Effect |
| --- | --- | --- |
| `?reel` | `?reel=1` | 9:16 vertical reel layout (720×1280) with live terminal log |
| `?explore` | `?explore=1` | Skip intro and start straight in interactive explore mode |
| `?lang=` | `?lang=tamil` | Open directly zoomed onto a specific language (slug, name, or ID `1–117`) |
| `?to=`, `?from=`, `?msg=` | `?to=Maya&from=Harsh&lang=french` | Display a personalized dedication quote |
| `?render` | `?render` | Clean headless mode used by `render.mjs` (hides all interactive controls) |

## ⌨️ Keyboard shortcuts

| Key | Action |
| --- | --- |
| `/` or start typing | Search any of the 117 languages by name, phrase, script group, or `rtl` |
| `L` | Toggle the 117-language directory drawer |
| `←` / `→` | Previous / next language (in explore mode) |
| `R` | Jump to a random language (in explore mode) |
| `O` | Toggle auto-orbit (in explore mode) |
| `P` | Pause / resume the intro animation |
| `S` | Save a PNG screenshot |
| `F` | Toggle fullscreen (during intro) |
| `Space` | Replay the intro animation |
| `Esc` | Close modal/drawer, or fly back to overview |
| `?` | Open/close keyboard shortcuts guide |

## 🎥 Export the reel as MP4

Requires Chrome/Chromium/Edge and [ffmpeg](https://ffmpeg.org):

```bash
npm run render                                     # → out/rose-117-languages.mp4 (1080×1920, 30 fps)
npm run stills                                     # → out/still_<t>.png
node render.mjs --fps 60 --scale 1.5 --out hi.mp4  # custom framerate / output
node render.mjs --nobloom                          # render without bloom pass
CHROME_PATH=/usr/bin/chromium node render.mjs      # explicit browser path
```

## 📁 Project structure

```
index.html            app layout, toolbar, drawer, modals
src/main.js           scene, camera, spotlight, explore mode, shortcuts, URL state
src/ui.js             counters, phase chips, quote/dedication, terminal log
src/utils.js          search ranking, escaping, script groups, speech tags, share URLs, JSON/CSV export
src/style.css         dark glassmorphic styling + responsive layout
src/rose/             rose geometry, GLSL shaders, glyph atlas, timeline, language data
render.mjs            cross-platform frame-by-frame MP4 / PNG exporter
```

---

## 🙏 Credits & License

- Original **Rose of 117 Languages** by **Rohit · CodeSmash** ([RohitN22595/rose-of-117-languages](https://github.com/RohitN22595/rose-of-117-languages)).
- Rose geometry, shaders, atlas & data under `src/rose/` by **Rishi Sharma** (see [src/rose/LICENSE](src/rose/LICENSE)).
- Released under the [MIT License](LICENSE).
