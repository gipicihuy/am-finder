# 3D Macro Kinetic Code-Typography Lyric Video — Master Prompt v4 (battle-tested)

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
- Closing lines (`});`, `}`) are typed inside long vocal holds / breaths, not squeezed between fast words.
- Keep every code line `<= ~38` columns (incl. indent `2/4/6` spaces) so macro zoom stays readable and the right-side pills + `// ...` ghost text fit without clipping. Split long lyric lines across 2 indented code lines (e.g. `.at(...)` on the next line) when needed.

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
- **Adaptive word pacing (no rushing dense lines, no dragging sparse lines):**
  - Given line slot `slot = max(0.5, lineEnd - lineStart)`:
    - `idealBody = max(0.55, (n - 1) * 0.16 + leadChars * 0.022)`
    - `maxBody = max(0.45, min(slot * 0.80, slot - 0.34))`
    - `body = clamp(idealBody, min(slot * 0.48, maxBody), maxBody)`
  - Distribute word starts over `body` weighted by `word.length + 1.8`.
  - **Reserve syntax spacing before words:** count syntax chars (`nextSyn`) preceding each word and reserve `synReserve = nextSyn > 0 ? min(gap * 0.38, nextSyn * 0.028 + 0.016) : 0.012` so multi-char punctuation like `(["` or `"]).` never bursts into 1 single frame.
  - **Word typing duration (seconds):**
    - non-last word: `avail = max(0.10, gap - synReserve)`, `clamp(min(avail, max(0.15, chars * 0.048)), 0.10, min(0.34, avail))`
    - last word of a line: `clamp(min(sustain * 0.72, max(0.24, chars * 0.052)), 0.24, 0.42)` (or `clamp(min(sustain * 0.78, 0.56), 0.38, 0.62)` when it has an IntelliSense popup)
  Characters are spread evenly over that duration; syntax between words is typed smoothly in the reserved gap before the next word (leading syntax like `return ` is typed just before its first word).
- **Monotonic stamping:** every typed char gets a time `>= previous + 0.0005s` so on-screen order always equals time order.
- Pre-typed rows (the function wrapper) must not create caret cells.
- **Wide establishing intro -> smooth zoom-in:** the caret idles (visibly blinking) at the first lyric row/indent from frame 0; the camera starts wide (`scale = 0.74`, centered on the IDE window) for `~0.14s` so the viewer sees the full IDE frame, then swoops smoothly (`smootherstep`) to macro (`scale = 2.72`) right onto that blinking caret before the first word starts.
- **Auto-closing quote preview:** when an opening `"` is typed, show a dim (`opacity: 0.32`) closing `"` directly ahead of the caret until the real closing quote is typed.
- **Typing neon flash:** each newly typed character briefly flashes (`0..200ms`) with a bright white-core + self-colored neon bloom (`textShadow: 0 0 10px rgba(255,255,255,0.75), 0 0 18px ${c}, 0 0 34px ${c}CC` and subtle `scale(1.08 -> 1.0)`), then settles into normal dual-layer halation.

### Caret rules
- The caret must sit **exactly on the right edge of the last typed character** at all times while typing. Do NOT smooth/lerp the caret horizontally on the same row.
- Glide (`~0.12s`) ONLY when the caret changes row.
- **Bright white core + neon glow:** `width: 4px`, `backgroundColor: '#FFFFFF'`, `boxShadow: 0 0 8px #FFFFFFDD, 0 0 18px ${caretColor}, 0 0 34px ${caretColor}AA` (where `caretColor` = color of the last typed char, red during emotional words).
- **Crisp idle blink (`kelap-kelip`):** when `!lastTypedCell || idleSec > 0.22`, blink at `~2 Hz` (`0.5 + 0.5 * cos(phase * 12.5)` shaped with smoothstep between `0.08` and `1.0`) so the caret clearly blinks on/off during the opening and pauses; snap back to `1.0` the moment typing resumes.
- Caret + its bright white/neon glow must also appear in the mirror reflection.

---

## 5. IDE EFFECTS (tied to emotional beats)
- **2 IntelliSense popups** on key words: prefix typed first, popup opens below caret row, highlight hovers a positive decoy (`index 1`), snaps UP to the real lyric word (`index 0`) before simulated `Tab ↵`, remaining letters fly in, then closes cleanly.
- **Red squiggle** (`<svg>` path, `stroke="#F43F5E"`) + translucent red symbol-highlight box on 3–4 climax words, appearing right after the word completes (squiggle draws left-to-right; box fades in, then decays to ~50%).
- **Inline error/warning pills** at end of climax lines (`x = end of line + 2 cols`), using inline `<svg>` icons (circle-x = red error, triangle-! = amber warn) so headless Linux renders crisply without emoji font fallback. Messages `<= ~14` characters so they never crop.
- **Dim inlay ghost text** `// ...` fading in after the final lyric line (placed cleanly after any pill on that line so they never overlap).
- **Bottom terminal panel** hidden until the finale, then fades in: tabs `PROBLEMS | OUTPUT | DEBUG CONSOLE | TERMINAL` (`TERMINAL` active with red underline), staggered logs: `~[WATERMARK_HANDLE] $ ts-node [TAB_NAME].ts` / `[info] ...` / `[warn] ...` / `[err] Error: ...` / `Process exited with code 1`.
- **Chrome:** active tab with `TS` badge + CSS circle unsaved dot, second dim tab, breadcrumbs `src > [TAB_NAME].ts > [camelCaseTitle]()`, 2-digit zero-padded gutter, green git-diff bar on typed rows, indent guides, status bar (`Ln`, `Col`, `Spaces: 2`, `UTF-8`, `TypeScript`).

---

## 6. 3D CAMERA RIG (butter-smooth v4: continuous target + 2nd-order spring + cinema sway)
All motion must be deterministic and precomputed per frame in module scope (`CAMERA_FRAMES`). Keep the background pure OLED black (`#000000`) — no background particles/dots or bass-pulse camera shake. No CSS transitions/keyframes, `setTimeout`, or `requestAnimationFrame`.

- **Layout constants:** `FONT=40`, `CW=24`, `LH=64`, `GUTTER=100`, `X0=128`, `Y0=148`, `PLANE_WIDTH=1380`, `EDITOR_HEIGHT ~1180`, `TERMINAL_HEIGHT=380`.
- **Viewport:** `perspective: 950px`, `transformStyle: 'preserve-3d'`.
  Plane transform: `translate3d(ax*W + swayX, ay*H + swayY) rotateX rotateY rotateZ scale(s) translate3d(-camX, -camY)` pinning the caret at anchor `(56% W, 54% H)` in macro shots (`MACRO_SCALE = 2.72`).

### Continuous sub-frame target + lookahead pre-glide (CRITICAL — zero teleport or whip)
- Do NOT feed discrete integer character positions directly into the spring, and do NOT wait until the next line starts to move left.
- Compute `getSmoothCaretTarget(frame)` over `ALL_CARET_CELLS`:
  - **Same line:** smoothly interpolate X (`smoothstep`) between `prevCell` and `nextCell` over the gap between them.
  - **Line transition:** start gliding (`smootherstep`) toward `nextCell` (new line's left indent) during the last `glideDur = min(0.36, max(0.16, gap * 0.78))` seconds before `nextCell.timeSec`. This produces a natural, flowing right-to-left sweep across lines.
- Integrate a **2nd-order critically-damped physics spring** sequentially across `frame = 0 .. TOTAL_FRAMES` (2 substeps per frame for stability):
  - `stiffX = timeSec < PRE_SEC ? 36 : 22` (`dampX = 2 * sqrt(stiffX) * 1.05`)
  - `stiffY = 28` (`dampY = 2 * sqrt(28) * 1.04`)
  - `stiffS = 24` (`dampS = 2 * sqrt(24) * 1.03`)
- **Carriage-return micro scale dip:** when `|targetX - camX| > 110px` during normal typing, dip target scale gently (`carriageDip = min(0.32, (panDist - 110) * 0.00075)`) so the camera breathes out as it sweeps left and refocuses on the new line.

### Wide intro, active sway, velocity banking, breaths, finale & motion blur
- **Wide opening -> macro zoom-in:** start at `camX = 690, camY = 760, curScale = 0.74`, `rotateX = 9.5deg`, `rotateZ = -5.0deg`. Hold `~0.14s`, then `smootherstep` to `initPt`, `MACRO_SCALE = 2.72`, `rotateX = 7.5deg`, `rotateZ = 5.5deg` by `PRE_SEC + 0.08s`.
- **Active smooth handheld cinema sway + 3D velocity banking:**
  - `swayX = 14 * sin(f * 0.029) + 6 * sin(f * 0.053 + 1.1)`
  - `swayY = 10 * sin(f * 0.035 + 0.5) + 5 * cos(f * 0.051)`
  - `velBankY = clamp(velX * 0.0095, -6.5, 6.5) * (1 - finaleFactor)`
  - `velBankZ = clamp(-velX * 0.0038, -2.8, 2.8) * (1 - finaleFactor)`
  - `rotateX = baseX + 2.6 * sin(f * 0.025)`
  - `rotateY = (sin(f * 0.021) * 7.2 + velBankY) * (1 - finaleFactor * 0.9)`
  - `rotateZ = baseZ + velBankZ + 2.1 * sin(f * 0.028) + 1.1 * cos(f * 0.047)`
  - `breathing = 1 + 0.016 * sin(f * 0.036)`
- **Zoom-out breaths (3–4):** place ONLY in real vocal holds/gaps `>= ~0.62s` derived from word timestamps. `smootherstep` rise/plateau/fall, `targetScale -> ~1.48`, `rotateZ` alternating `+4.5deg / -4.8deg`, aiming directly toward the upcoming line's left indent during zoom-in so there is never a middle-pause snap.
- **Finale:** after the final word + `}`, zoom out (`smootherstep` over `1.15s`) to `scale ~0.68`, `camX ~690`, `camY ~PLANE_CY`, `rotateZ: -7.2deg` so the entire `1380px` plane (gutter + all lines + pills + terminal + status bar) fits inside `1080x1920` without clipping. Fade smoothly to black over the final `0.85s`.
- **Subtle directional motion blur:** measure screen velocity `(vx, vy)` and `dlnS`; apply `<feGaussianBlur stdDeviation="bx by">` on the screen-space wrapper ONLY when `vMag > 14 || dlnS > 0.005`, capped at `3.2px` so code stays crisp.

### 5 signature effects (all required)
1. **Glass mirror (MUST sit BELOW active line):** active line only, `top: topOffset + LINE_HEIGHT - 10`, `height: LINE_HEIGHT`, `transform: 'scaleY(-1)'`, `transformOrigin: 'center center'` (**NEVER** `'top center'`, which flips it upward over the active line!), `opacity: 0.36`, `filter: 'blur(0.9px)'`, `maskImage: 'linear-gradient(to top, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0) 82%)'`, including chars, colors, and white/neon caret glow.
2. **Active line highlight + per-line depth of field:** active row (`d === 0`) gets a subtle highlight `background: rgba(148,163,184,0.07)` and left green gutter accent `borderLeft: 3px solid #34D399` with `blur 0, op 1`; adjacent row (`d === 1 -> blur 1.5px, op 0.64`); distant rows (`d >= 2 -> blur 3.0–6.5px, op 0.45–0.25`), softened during zoom-outs (`* (1 - zoomOut * 0.82)`).
3. **Self-colored neon halation:** `textShadow: 0 0 8px ${c}66, 0 0 18px ${c}33` per token + typing neon flash + layered caret bloom.
4. **Authentic IDE chrome** (**Section 5**).
5. **Moody OLED vignette + grain:** smooth radial (`0%` at 42%, `0.45` at 74%, `0.92` at 100%) + top (`280px`, `0.88 -> 0.35 -> 0`) and bottom (`300px`, `0.92 -> 0.40 -> 0`) black gradients (relaxed ~68% during zoom-outs/finale) + `0.015`-opacity `<feTurbulence>` grain (`seed = frame % 12`).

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
  --codec=h264 --pixel-format=yuv420p --crf=17 --audio-codec=aac --log=error
```
*(Using local `build/` and `TMPDIR=./.tmp` prevents `/tmp` reaper/tmpwatch from deleting bundled assets or `pre-encode.mp4` during long renders.)*

### Path B — package install blocked (fallback)
Write a minimal `remotion` shim + bundle with `esbuild` + `react-dom/server` (`renderToStaticMarkup`) + headless Chrome screenshot loop (`jpeg` q92) piped into `ffmpeg` (`libx264`, `crf 18`, `yuv420p`, `aac 192k`, `adelay=PRE*1000`, `afade` 0.8s). State clearly in the final message if Path B was used.

---

## 9. VERIFICATION (look at the images, don't just trust the code)
Render stills first (`Wide Intro`, `MirrorReflection mid-typing`, `Popup frame`, `Zoom-out breath`, `Finale`) and visually inspect them; verify the wide opening, visible mirror reflection **below** the active line, blinking caret, and unclipped finale pills before full render.
After full render: run `ffprobe` (`1080x1920`, `60/1`, `h264` + `aac`, `duration == PRE + CLIP_DUR + POST`).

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
