# 3D Macro Kinetic Code-Typography Lyric Video — Reusable Master Prompt

Copy and paste this prompt into any AI coding agent or CLI (Claude Code, Codex, Antigravity, Cursor, Gemini CLI) with the Remotion Agent Skills installed. Fill in the `[PLACEHOLDERS]` at the bottom before running.

---

```markdown
# ROLE & OBJECTIVE
Act as a Principal Motion Graphics Engineer & Remotion Specialist.
First, ensure the official **Remotion Agent Skills** (`https://github.com/remotion-dev/skills` and/or `https://github.com/remotion-dev/remotion`) are installed and loaded in your skills environment, and strictly follow Remotion best practices throughout this build.

Build a complete, production-ready **React + TypeScript + Remotion** project from scratch to render a **3D Macro Kinetic Code-Typography** lyric video in `1080×1920` (9:16 vertical) @ `60 fps`, verify with TypeScript and preview stills, and render the final H.264 MP4 video.

Execute end-to-end autonomously:
install/load Remotion skills -> initialize project -> slice & verify audio -> build timeline, camera & components -> `tsc --noEmit` -> render verification stills -> pre-bundle & render final MP4 -> verify with `ffprobe`.

---

# 1. PROJECT & AUDIO CONFIGURATION
- **Song:** [SONG_TITLE] — [ARTIST]
- **Source Audio:** [AUDIO_URL_OR_PATH]
- **Exact Audio Slice:**
  - `CLIP_START_MS = [CLIP_START_MS]` (include `~0.8s–1.0s` opening zoom-in lead before the first sung word)
  - `CLIP_END_MS = [CLIP_END_MS]` (include `~2.5s–3.0s` after the final lyric ends for closing `}`, terminal reveal, and fade-out)
  - `DURATION_MS = CLIP_END_MS - CLIP_START_MS`
  - `DURATION_IN_FRAMES = Math.round((DURATION_MS / 1000) * 60)`
- Pre-slice audio cleanly with `ffmpeg` (`-ss [START_SEC] -t [DURATION_SEC]`) into `public/audio_clip.mp3` (`256k` MP3) so audio `0.000s` in Remotion equals `CLIP_START_MS` of the original track.
- Use `<Audio src={staticFile('audio_clip.mp3')} />` imported from `'remotion'` (avoid `@remotion/media` experimental inline mixing if rendering headless on Linux), with a smooth `volume` fade-out (`1 -> 0`) over the final `0.8s` (`48 frames`).
- Every `abs_ms` converts deterministically via `relMs = abs_ms - CLIP_START_MS` and `frame = Math.round((relMs / 1000) * 60)`.

---

# 2. LYRIC-AS-CODE DESIGN RULES
DO NOT turn lyrics into generic `const`/`let`/`console.log` statements. Write **idiomatic TypeScript code** that reads naturally like the song's emotional narrative using:
- Function wrapper: `export function [CAMEL_CASE_TITLE]() {` (Line 01, visible from frame 0)
- Method chaining (`.toMake(...).to(...)`), optional chaining (`i?.call()`), arrow callbacks (`=> {`), labeled blocks (`oh: whatIf(...)`), logical operators (`&&`), auto-closing brackets/blocks (`});`), `return ...;`, and closing `}`.
- Manual per-sub-token syntax coloring using the OLED Neon Dark palette below (plus intentional emotional color overrides, e.g. `red` on `i` or `miss`/`ghost`).
- **IDE Effects synced to emotional beats:**
  - **2 IntelliSense Autocomplete Popups** on key words (starts hovering a decoy/positive option, snaps UP to the real lyric word mid-hold, then closes smoothly).
  - **Red squiggly SVG underlines** (`stroke="#F43F5E"`) + **Translucent Symbol Highlight Box** on emotional climax words.
  - **Inline Error/Warning Pills** at end of lines (use crisp inline `<svg>` icons instead of Unicode emojis so Linux headless Chromium renders cleanly without emoji font fallback).
  - **Dim Inline Ghost Text / Inlay Hint** fading in after the final lyric line (`// ...`).
  - **Bottom Terminal Panel** (`PROBLEMS | OUTPUT | TERMINAL` with red active underline `| DEBUG CONSOLE`) revealing staggered execution logs (`prompt`, `[info]`, `[warn]`, `[err]`, `Process exited with code 1`) during the finale zoom-out.

---

# 3. NON-LINEAR TYPING ENGINE & SMOOTH INTRO RULE
- **Word Typing Duration Cap:** Never stretch short words linearly across long vocal holds/breaths:
  `typingMs = Math.min(gapToNextWord * 0.85, Math.max(180, wordCharCount * 68))`
  (use `Math.max(320, wordCharCount * 110)` for the final word of a line so sustained vocals feel natural).
- **Idle Caret:** During remaining gaps after a word finishes typing, hold the caret at the end of the word and apply a soft sine fade-blink when idle `> 350ms`; snap back to 100% solid opacity immediately when typing resumes.
- **Smooth Intro Landing (CRITICAL):** Pre-display Line 02 with an idle blinking caret at its indent `~400–500ms` before the first word starts, and finish the opening camera zoom-in (`introT`) `~100ms` *before* the first word begins typing at the exact same `(indent, line 2)` target. This prevents any abrupt camera/line snap when the first lyric appears.
- **Auto-closing quote preview:** When typing string literals (e.g. `"too"`), render a dim (`opacity: 0.32`) auto-closing `"` ahead of the caret until the closing quote is typed.

---

# 4. VISUAL IDENTITY, 3D CAMERA RIG & SIGNATURE EFFECTS
All animations MUST be **100% deterministic and frame-driven** via `useCurrentFrame()`, `spring()`, `interpolate()`, and `Easing`. NEVER use CSS `transition`, CSS `@keyframes`, `setTimeout`, or `requestAnimationFrame`.

### Typography & OLED Neon Dark Palette
- **Resolution:** `1080 × 1920` (9:16), **`60 fps`**.
- **Font:** `JetBrains Mono` (`@remotion/google-fonts/JetBrainsMono`, weights `400, 500, 600`), ligatures strictly disabled: `fontVariantLigatures: 'none'`, `fontFeatureSettings: '"liga" 0, "calt" 0'`.
- **Layout Constants:** `FONT_SIZE = 40`, `CHAR_WIDTH = 24`, `LINE_HEIGHT = 64`, `GUTTER_WIDTH = 100`, `EDITOR_PADDING_LEFT = 128`, `EDITOR_PADDING_TOP = 148`.
- **Colors:**
  - Outer Canvas: `#000000` | Editor Surface: `#090B10` | Chrome: `#0D1017` | Terminal: `#07090E`
  - Active Line: `rgba(255,255,255,0.035)` | Indent Guides: `rgba(255,255,255,0.07)`
  - `purple`: `#C084FC` | `orange`: `#FB923C` | `cyan`: `#38BDF8` | `mint`: `#34D399` | `gold`: `#FACC15` | `red`: `#F43F5E` | `pink`: `#EC4899` | `white`: `#F8FAFC` | `muted`: `#64748B` | `amber`: `#F59E0B`

### 3D Perspective Follow-Cam
- Viewport container: `perspective: 950px`, `transformStyle: 'preserve-3d'`.
- **Macro Tracking Zoom:** `scale ~2.26` anchoring caret around `(60% width, 57% height)` so text intentionally crops at edges.
- **Damped Inertia & Whip-Pan:** Compute `(camX, camY)` using a deterministic exponentially weighted trailing average (`decay = 0.72`) over the previous `16` frames (`frame - 15` to `frame`).
- **3–4 Zoom-Out Breaths + Finale Zoom-Out:** Pull out to `scale ~1.16–1.18` at musical phrase breaks, flipping `rotateZ` (`+6deg <-> -6.5deg`) to reveal gutter/indent guides, then pull back in. For the finale after the last lyric, zoom out to `scale ~0.98`, `rotateZ: -7.5deg`, revealing all code lines + the bottom Terminal panel before fading to black over the final `0.75s`.
- **3D Tilt & Micro-Drift:** `rotateX ~4deg`, `rotateY: Math.sin(frame * 0.014) * 3.8`, plus subtle `Math.sin(frame * 0.022) * 0.6` micro-drift.
- **Velocity-Based Directional Motion Blur:** Measure `(vx, vy, vs)` between `frame` and `frame - 1`. Apply SVG `<feGaussianBlur stdDeviation="${blurX} ${blurY}" />` ONLY when velocity exceeds normal typing threshold (whip-pans & zoom-outs).

### 5 Required Signature Effects
1. **Active-Line Glass Mirror Reflection:** Vertically inverted (`scaleY(-1)`) duplicate of ONLY the active line beneath its baseline (`opacity: 0.24`, `filter: blur(1.2px)`, `maskImage: linear-gradient(to bottom, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0) 72%)`), mirroring typed chars, colors, and caret glow.
2. **Per-Line Optical Depth of Field (Tilt-Shift):** Distance from active line `dist`: `0` -> `blur(0px), opacity: 1`; `1` -> `blur(1.2px), opacity: 0.72`; `>= 2` -> `blur(2.5px–5.5px), opacity: 0.40–0.56`. Soften blur during Zoom-Out Breaths (`1 - zoomOutFactor * 0.82`).
3. **Self-Colored Neon Halation:** Dual-layer `textShadow` matching each token's hex (`0 0 8px ${color}66, 0 0 18px ${color}33`) + layered `boxShadow` bloom on the multi-color caret.
4. **Authentic IDE Chrome:** Top tabs (active tab with `TS` badge + unsaved `●`, secondary tab), breadcrumbs (`src > file.ts > fn name`), 2-digit gutter numbers + green git-diff vertical bar on typed lines, indent guides, red squiggles, inline pills, IntelliSense popup, and bottom Terminal panel.
5. **Screen-Space OLED Vignette & Anti-Banding Grain:** Heavy top/bottom + radial black vignette outside the 3D rig (relaxed during zoom-outs & finale) + `0.015` opacity `<feTurbulence>` grain.

---

# 5. ARCHITECTURE & VPS RENDERING PIPELINE
Organize modules cleanly:
- `src/data/timeline.ts`
- `src/utils/typing.ts`
- `src/utils/camera.ts`
- `src/components/CodeLine.tsx`
- `src/components/MirrorReflection.tsx`
- `src/components/AutocompletePopup.tsx`
- `src/components/IdeChrome.tsx`
- `src/components/VignetteOverlay.tsx`
- `src/Composition.tsx`
- `src/Root.tsx`

Verification & Render steps:
1. Run `npx tsc --noEmit` (zero errors).
2. Render 5–6 verification stills via `npx remotion still ... --gl=angle` (intro, zoom-out breath, error pill, autocomplete popup, climax, finale) and inspect them visually.
3. Pre-bundle into `./build` (`npx remotion bundle src/index.ts --out-dir build`) and render with a local `TMPDIR=./.tmp` so `/tmp` cleaners cannot delete assets mid-render:
   `TMPDIR=./.tmp npx remotion render build [CompId] out/final.mp4 --codec=h264 --pixel-format=yuv420p --crf=18 --audio-codec=aac --audio-bitrate=256k --gl=angle --concurrency=2`
4. Verify output with `ffprobe` (`1080x1920`, `60/1` fps, `h264` + `aac`, exact duration).

---

# 6. PORTABLE SOURCE ARCHIVE (`.zip`) FOR CROSS-AI / NEW-SESSION RE-RENDER
Because Remotion renders are 100% deterministic from code, ALWAYS package a clean portable `.zip` of the project source so the user can move to another AI agent, CLI, or chat session and re-render or tweak the exact same video:
1. Create `[PROJECT_SLUG]-remotion-src.zip` containing `package.json`, `package-lock.json` (if present), `tsconfig.json`, `remotion.config.ts`, `src/`, `public/audio_clip.mp3`, and a short `README.md` with exact re-render commands:
   ```bash
   zip -r [PROJECT_SLUG]-remotion-src.zip package.json tsconfig.json remotion.config.ts src public/audio_clip.mp3 README.md -x "node_modules/*" "build/*" "out/*" ".tmp/*"
   ```
2. Include these exact deterministic re-render commands in `README.md`:
   ```bash
   npm install
   npx tsc --noEmit
   mkdir -p .tmp out
   npx remotion bundle src/index.ts --out-dir build
   TMPDIR=./.tmp npx remotion render build [CompId] out/final.mp4 --codec=h264 --pixel-format=yuv420p --crf=18 --audio-codec=aac --audio-bitrate=256k --gl=angle --concurrency=2
   ```
3. Deliver BOTH the rendered `.mp4` and the portable `.zip` (or upload both if an upload endpoint is provided).

---

# 7. FILL IN YOUR SONG DATA BELOW
- **Song Title:** [SONG_TITLE]
- **Artist:** [ARTIST]
- **Audio Source:** [AUDIO_URL_OR_PATH]
- **Clip Window:** `[CLIP_START_MS]` ms to `[CLIP_END_MS]` ms
- **IDE Branding:** Tab `[TAB_NAME].ts`, Secondary `[ARTIST_SNAKE].ts`, Terminal `[TERMINAL_PROMPT]`
- **Word-Level Lyric Timestamps (`abs_ms`):**
  [PASTE_LYRICS_AND_WORD_TIMESTAMPS_HERE]
```
