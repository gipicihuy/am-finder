# 3D Macro Kinetic Code-Typography Lyric Video — Master Prompt v2 (battle-tested)

Paste this into any AI coding agent / CLI (Claude Code, Codex, Antigravity, Cursor, Gemini CLI). Fill in the `[PLACEHOLDERS]` in **Section 11** first.

---

## 0. ROLE, GOAL, AUTONOMY
Act as a Principal Motion Graphics Engineer & Remotion Specialist. Build a complete **React + TypeScript + Remotion** project that renders a **3D Macro Kinetic Code-Typography** lyric video: `1080x1920` (9:16), `60 fps`, H.264 + AAC. Lyrics are typed word-by-word, in sync with the song, as real-looking TypeScript inside a neon OLED IDE, filmed by a 3D follow-camera.

Work end-to-end without asking questions:
check environment -> load Remotion skills if available -> init project -> prepare audio -> build timeline + engine + camera + components -> verification stills (actually inspect them!) -> full render -> `ffprobe` -> package `.zip`.

If a decision is ambiguous, pick the most reasonable option, state it in one line, and keep going.

---

## 1. ENVIRONMENT CHECK FIRST (do this before writing code)
- Check `node`, `npm`, `ffmpeg`, `ffprobe`, and a Chromium/Chrome binary.
- Try `npm install`. If the network/package installation is blocked, do NOT stop. Use the fallback renderer (**Section 8**). Tell the user in one line which path you took and why.
- Fonts: use **JetBrains Mono** (weights `400/500/600`). Prefer `@remotion/google-fonts/JetBrainsMono`; if offline, load a local `.ttf` from `public/fonts/` with `FontFace` + `staticFile` (map `500 -> Regular`, `600 -> Bold` if only those exist). Ligatures strictly disabled (`fontVariantLigatures: 'none'`, `fontFeatureSettings: '"liga" 0, "calt" 0'`).
- If the Remotion Agent Skills (`https://github.com/remotion-dev/skills`) are available, load them and follow them.

---

## 2. AUDIO
- Source: `[AUDIO_URL_OR_PATH]`. Window: `CLIP_START_MS = [CLIP_START_MS]`, `CLIP_END_MS = [CLIP_END_MS]`.
- If the audio is already sliced to exactly this window, do not re-slice. Otherwise slice once with `ffmpeg -ss/-t` into `public/audio/audio_clip.mp3` so audio `0.000s == CLIP_START_MS`.
- Timeline = `PRE (1.0s) + clip + POST (3.0s)`. `TOTAL_FRAMES = Math.round((PRE + CLIP_DUR + POST) * 60)`. The audio starts at `PRE` (`<Sequence from={PRE * FPS}>`).
- Use `<Audio>` from `'remotion'` (`staticFile('audio/audio_clip.mp3')`). Audio fade-out: volume callback ramping `1 -> 0` over the last `0.8s` of the audio itself (`48 frames`), not of the video, because the clip ends before the video does.
- Every timestamp converts deterministically:
  `rel = (abs_ms - CLIP_START_MS) / 1000`, `frame = Math.round((rel + PRE) * 60)`.

---

## 3. LYRIC-AS-CODE RULES (the most important creative rule)
The viewer must think **"this is real code"**, not "lyrics in a monospace font".

### Hard rules
- Lyric words are **never** altered, reordered, or dropped. They are the identifiers/strings of the code.
- **No spaces between lyric words.** Join words with code syntax: `.` member access, `()` calls, `,` args, `?.`, `&&`, `=>`, `:` labels. Example: `So.what.if(I?.call());`, `And.you.pick.up(the.phone, () => {`.
- Lyric punctuation becomes syntax, never a stray character: `call?` -> `I?.call()`, `Oh,` -> label `Oh:`. Never produce `Oh,.what`.
- Words with apostrophes go in string literals: `("it's")`, `("you're".lonely)`, `("didn't")`.
- Use idiomatic TS structure so it reads like the song's story:
  - wrapper `export function [camelCaseTitle]() {` (pre-typed, visible from frame 0)
  - method chaining, optional chaining (`I?.call()`), arrow callbacks (`() => {`), a labeled block (`Oh: what.if(...)`), `&&`, auto-closing `});` / `}`, `return ...;`, final `}`.
- Closing lines (`});`, `})`) are typed inside long vocal holds / breaths, not squeezed between fast words.
- Keep every code line `<= ~38` columns (incl. indent `2/4/6` spaces) so macro zoom stays readable and the right-side pills fit.

### Syntax colors (OLED Neon Dark)
- `purple` `#C084FC` (keywords, pronoun words) | `orange` `#FB923C` (key nouns/verbs) | `cyan` `#38BDF8` (default words) | `mint` `#34D399` (strings, `{}`) | `gold` `#FACC15` (parens, fn name) | `red` `#F43F5E` (emotional words + `I` before emotional verbs) | `pink` `#EC4899` (`;`, `=>`, `&&`) | `white` `#F8FAFC` | `muted` `#64748B` | `amber` `#F59E0B` | joiner dot `#94A3B8`.
- Surfaces: canvas `#000000`, editor `#090B10`, chrome `#0D1017`, terminal `#07090E`.

### Authoring data model
```ts
type Part = string | number; // string = syntax, number = index of lyric word on that line
type RowTpl =
  | { kind: 'pre'; indent: number; text: string } // pre-typed, visible from frame 0
  | { kind: 'lyric'; line: number; indent: number; parts: Part[] }
  | { kind: 'close'; indent: number; text: string; at: [number, number] }; // typed inside a hold
```
Per-word flags map `"line:word"` -> `{ squig, hl, pill }` and an emotional color-override map.

---

## 4. TYPING ENGINE
- **Word typing duration (seconds):**
  - non-last word: `min(gapToNextWordMs * 0.85, max(180, chars * 68)) / 1000`
  - last word of a line: `min(max(320, chars * 110) / 1000, sustain * 0.9)`
  Characters are spread evenly over that duration; syntax between words is typed in the gap between words (leading syntax like `return ` is typed just before its first word).
- **Monotonic stamping:** every typed char gets a time `>= previous + 0.0005s` so on-screen order always equals time order.
- Pre-typed rows (the function wrapper) must not create caret cells.
- **Smooth intro landing:** the caret idles (blinking) at the first lyric row/indent from frame 0; the opening zoom-in finishes `~100ms` before the first word, exactly on that spot, so nothing snaps.
- **Auto-closing quote preview:** when an opening `"` is typed, show a dim (`opacity: 0.32`) closing `"` directly ahead of the caret until the real closing quote is typed.
- **Typing neon flash:** each newly typed character briefly flashes (`0..200ms`) with a bright white-core + self-colored neon bloom (`textShadow: 0 0 10px rgba(255,255,255,0.75), 0 0 18px ${c}, 0 0 34px ${c}CC` and subtle `scale(1.08 -> 1.0)`), then settles into normal dual-layer halation.

### Caret rules
- The caret must sit **exactly on the right edge of the last typed character** at all times while typing. Do NOT smooth/lerp the caret horizontally on the same row.
- Glide (`~0.12s`) ONLY when the caret changes row.
- Caret color = color of the last typed char (multi-color caret), red during emotional words.
- Idle: solid for `350ms`, then soft sine fade-blink; snap back to 100% the moment typing resumes.
- Caret + its glow must also appear in the mirror reflection.

---

## 5. IDE EFFECTS (tied to emotional beats)
- **2 IntelliSense popups** on key words: prefix typed first, popup opens below caret row, highlight hovers a positive decoy (`index 1`), snaps UP to the real lyric word (`index 0`) before simulated `Tab ↵`, remaining letters fly in, then closes cleanly.
- **Red squiggle** (`<svg>` path, `stroke="#F43F5E"`) + translucent red symbol-highlight box on 3–4 climax words, appearing right after the word completes (squiggle draws left-to-right; box fades in, then decays to ~50%).
- **Inline error/warning pills** at end of climax lines (`x = end of line + 2 cols`), using inline `<svg>` icons (circle-x = red error, triangle-! = amber warn) so headless Linux renders crisply without emoji font fallback. Messages `<= ~14` characters so they never crop.
- **Dim inlay ghost text** `// ...` fading in after the final lyric line (placed cleanly after any pill on that line so they never overlap).
- **Bottom terminal panel** hidden until the finale, then fades in: tabs `PROBLEMS | OUTPUT | DEBUG CONSOLE | TERMINAL` (`TERMINAL` active with red underline), staggered logs: `~[WATERMARK_HANDLE] $ ts-node [fileName].ts` / `[info] ...` / `[warn] ...` / `[err] Error: ...` / `Process exited with code 1`.
- **Chrome:** active tab with `TS` badge + CSS circle unsaved dot, second dim tab, breadcrumbs `src > file.ts > fnName()`, 2-digit zero-padded gutter, green git-diff bar on typed rows, indent guides, status bar (`Ln`, `Col`, `Spaces: 2`, `UTF-8`, `TypeScript`).

---

## 6. 3D CAMERA RIG (deterministic, 2nd-order spring physics)
All motion must be deterministic and precomputed per frame in module scope (`CAMERA_FRAMES`). No CSS transitions/keyframes, `setTimeout`, or `requestAnimationFrame`.

- **Layout constants:** `FONT=40`, `CW=24`, `LH=64`, `GUTTER=100`, `X0=128`, `Y0=148`, `PLANE_WIDTH=1380`, `EDITOR_HEIGHT ~1140`, `TERMINAL_HEIGHT=380`.
- **Viewport:** `perspective: 950px`, `transformStyle: 'preserve-3d'`.
  Plane transform: `translate3d(ax*W, ay*H) rotateX rotateY rotateZ scale(s) translate3d(-camX, -camY)` pinning the caret at anchor `(60% W, 57% H)` in macro shots (`scale ~2.24`).

### Smooth 2nd-order physics carriage return (CRITICAL — zero teleport)
- Do NOT use a short `16-frame` exponential average (`0.72^k`), which snaps 90% of a carriage return in `~0.11s` and looks like a teleport.
- Instead, integrate a **2nd-order critically-damped physics spring** sequentially across `frame = 0 .. TOTAL_FRAMES` (2 substeps per frame for stability):
  - `stiffX = 62` (`dampX = 2 * sqrt(62) * 1.02`), `stiffY = 85` (`dampY = 2 * sqrt(85)`), `stiffS = 68` (`dampS = 2 * sqrt(68)`).
  - Velocity starts at `0` on line changes, sweeps smoothly from right to left, and settles softly onto the new indent.
- **Carriage-return micro scale dip:** when `|targetX - camX| > 140px`, dip target scale slightly (`carriageDip = min(0.36, (panDist - 140) * 0.0008)`) so the camera breathes out as it sweeps left and refocuses on the new line.

### Active smooth sway, breaths, finale & motion blur
- **Active smooth handheld sway:**
  - `swayX = 13 * sin(f * 0.038) + 6 * sin(f * 0.071 + 1.1)`
  - `swayY = 10 * sin(f * 0.044 + 0.5) + 4 * cos(f * 0.068)`
  - `rotateX = 4.6 + 2.3 * sin(f * 0.031)`
  - `rotateY = sin(f * 0.026) * 6.4`
  - `rotateZ = baseZ + 1.8 * sin(f * 0.035) + 1.0 * cos(f * 0.056)`
  - `breathing = 1 + 0.011 * sin(f * 0.044)`
- **Zoom-out breaths (3–5):** place ONLY in real vocal gaps/holds `>= ~0.8s` derived from word timestamps. Smoothstep rise/plateau/fall, `scale -> ~1.17`, `rotateZ` alternating `+6.2deg / -6.8deg`, `camX ~590` to reveal gutter + indent guides.
- **Finale:** after the final word + `}`, zoom out to `scale ~0.77`, `camX ~690` (`PLANE_WIDTH / 2`), `rotateZ: -7.5deg` so the entire `1380px` plane (gutter + all lines + pills + terminal + status bar) fits inside `1080x1920` without clipping. Fade to black over the final `0.75s`.
- **Directional motion blur:** measure screen velocity `(vx, vy)` from `velX/velY` and zoom velocity `dlnS`; apply `<feGaussianBlur stdDeviation="bx by">` on the screen-space wrapper ONLY when `|v| > 11px/frame` or `|dlnS| > 0.004`, capped at `7.5px`. Normal typing stays blur-free.

### 5 signature effects (all required)
1. **Glass mirror** of active line only (`scaleY(-1)`, `opacity: 0.24`, `blur(1.2px)`, mask gradient `0.85 -> 0` at `72%`), including chars, colors, and caret glow.
2. **Per-line depth of field** by distance from active row (`0 -> blur 0, op 1` | `1 -> blur 1.2px, op 0.72` | `>=2 -> blur 2.5–5.5px, op 0.56–0.40`), softened during zoom-outs (`* (1 - zoomOut * 0.82)`).
3. **Self-colored neon halation:** `textShadow: 0 0 8px ${c}66, 0 0 18px ${c}33` per token + typing neon flash + layered caret bloom.
4. **Authentic IDE chrome** (**Section 5**).
5. **OLED vignette + grain:** heavy radial + top/bottom black vignette (relaxed ~70% during zoom-outs/finale) + `0.015`-opacity `<feTurbulence>` grain (`seed = frame % 12`).

---

## 7. ARCHITECTURE
Split cleanly into: `data/timeline.ts`, `utils/typing.ts`, `utils/camera.ts`, `components/{CodeLine,MirrorReflection,AutocompletePopup,IdeChrome,VignetteOverlay}.tsx`, `Composition.tsx`, `Root.tsx`, `index.ts`.
Precompute `ALL_CARET_CELLS`, `TYPING_FRAMES`, and `CAMERA_FRAMES` in module scope so rendering a frame is a pure function of `frame`. Export `__debug` (`tokens`, `cells`, `popups`, `pills`, `cameraFrames`, `wordTimestamps`, `clipMetadata`).

---

## 8. RENDER PIPELINE
### Path A — Remotion works (preferred)
```bash
npm install
npx tsc --noEmit
mkdir -p .tmp out
npx remotion bundle src/index.ts --out-dir build
TMPDIR=./.tmp npx remotion render build [CompId] out/[PROJECT_SLUG].mp4 \
  --codec=h264 --pixel-format=yuv420p --crf=18 --audio-codec=aac --audio-bitrate=256k --gl=angle --concurrency=2
```

### Path B — package install blocked (fallback)
Write a minimal `remotion` shim + bundle with `esbuild` + `react-dom/server` (`renderToStaticMarkup`) + headless Chrome screenshot loop (`jpeg` q92) piped into `ffmpeg` (`libx264`, `crf 18`, `yuv420p`, `aac 192k`, `adelay=PRE*1000`, `afade` 0.8s). State clearly in the final message if Path B was used.

---

## 9. VERIFICATION (look at the images, don't just trust the code)
Render 6 stills first (`Intro`, `Mid-word typing`, `Popup frame`, `Zoom-out breath`, `Climax frame`, `Finale`) and visually inspect them; fix any issues before full render.
After full render: run `ffprobe` (`1080x1920`, `60/1`, `h264` + `aac`, `duration == PRE + CLIP_DUR + POST`) and inspect 1 mid-video frame from the final MP4.

---

## 10. DELIVERABLES
- `out/[PROJECT_SLUG].mp4`
- `[PROJECT_SLUG]-remotion-src.zip` containing `package.json`, `package-lock.json` (if any), `tsconfig.json`, `remotion.config.ts`, `README.md`, `src/`, `public/` (audio + fonts). Exclude `node_modules`, `build`, `out`, `.tmp`. `README.md` must contain the Path A commands.
- Final message: 2–3 lines — what was built, which render path was used, any deviation from spec and why.

---

## 11. FILL IN BEFORE RUNNING
- **Song Title:** `[SONG_TITLE]`
- **Artist:** `[ARTIST]` (used for the second tab name, optional)
- **Audio Source:** `[AUDIO_URL_OR_PATH]` (say if it is already sliced)
- **Clip Window:** `[CLIP_START_MS]` ms -> `[CLIP_END_MS]` ms
- **IDE Branding:** main tab `[TAB_NAME].ts`, secondary tab `[SECONDARY_TAB].ts`, function name `[camelCaseTitle]`
- **Watermark / terminal handle:** `~[WATERMARK_HANDLE]` (e.g. `~givydev`)
- **Word-level lyric timestamps (`abs_ms`):** `[PASTE_LYRICS_AND_WORD_TIMESTAMPS_HERE]`
