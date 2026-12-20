# Appearance settings and animated themes

What the desktop app offers for style, and how the phone takes it. The values
come from the desktop sources at commit `d67fc27` (paths below are in that
repository; it is this page's measurement point, kept as is, while the app's
`pi-rpc` pin has moved on to `8cb2aa0`). Where a file was not read, the entry is marked *open*: read it
before building that part, never guess.

## Appearance and style settings

Labels are the desktop's (`crates/core/locales/en.json`, `es.json`).

| Setting | `settings.json` key | Values and default | Desktop control | On the phone |
| --- | --- | --- | --- | --- |
| Theme | `theme` | name; `Gentleman-Cute` | card list, filter All / Dark / Light / Animated | exists; add the filter |
| Interface size | `interfaceScale` | 80–150 %, step 10, 100 | − / + / Reset | exists |
| Code font size | `codeFontSize` | 8–32 px, 13 (`crates/core/src/fonts.rs:39-44`); every code text scales by it over 13 (`shared/ui.rs` `code_rems` 390-412) | a px field beside the code font (`settings/fonts.rs` `size_field` 629-660) | as is, stepped 1 px at a time; code blocks, step commands, diffs and output |
| Terminal font size | `terminalFontSize` | 8–32 px, 13; times the interface size | a px field beside the terminal font | as is (xterm), passed into the page |
| Interface, code and terminal font | `interfaceFont`, `codeFont`, `terminalFont` (`shared/themes.rs:808-815`) | family name; unset is the default, and the terminal follows the code font ("Same as code font") | searchable list of installed fonts | system families only (the platform's fixed names), no font enumeration; said in the page |
| Transparency | `transparency` | 0–1; 0.6, 0.15 on Linux (`themes.rs:940`) | slider 0–100 %, step 1 | only matters with a backdrop; see Glass; 0.6 on the phone |
| Blur | `blur` | 0–1; 0 | slider | only for a picture backdrop |
| Opacity | `opacity` | 0–1; 0 | slider | makes text areas more solid; see Glass |
| Decorations | `themeDecorations` | `shown` / `hidden`; shown | Show / Hide | as is |
| Scene motion | `backdropMotion` | `fluid`, `smooth`, `calm`, `still`; smooth (`shared/backdrop/mod.rs:285-325`) | segmented | as is, with the phone's power rules |
| Scene scale (the phone's own) | — (`sceneScale` in the phone's v2 record) | `middle`, `desktop`, `fixed22`; middle; a missing, broken or unknown value is middle | — | segmented in Visual effects after Scene motion (Middle / Desktop / Fixed 22 px, each with its line); the backdrop's page is made again at once |
| Animate while you work | `animateWhileWorking` | bool; true | toggle | tied to the shown agent working or the keyboard being up |
| Animate in the background | `animateWhenUnfocused` | bool; false | toggle | no meaning: a backgrounded app never animates |
| Typing kisses | `composerParticles` | `auto` / `off`; auto | segmented | as is |
| Panel borders | `panelBorders`, `panelBorderColor` | off, theme, neutral, custom; neutral; the color `#rrggbb` only (custom without one draws neutral) | miniatures, color picker for custom | all four; custom's picker is the theme's accents as swatches and a `#rrggbb` field |
| Task list style | `todoStyle` | island, chip, line, panel, card, corner, drawer, board; island (`crates/core/src/todo_view.rs:20-98`) | miniatures | line, island, card, drawer, corner, chip fit; panel falls back to island; board may scroll |
| Task corner | `todoCorner` | four corners; bottom-right | drag the widget | a choice, shown with the corner style |
| Progress on tab, task notices | `todoTabProgress`, `todoToasts` | bool; off (only `true` turns them on) | toggles | tab progress on the tab strip (the last plan its conversation reported); notices as a short banner |
| Thinking in the chat | `hideThinking` | bool; shown | Hide / Show beside the effort (`view/effort.rs` `thinking_switch`) | in Appearance › Composer |
| Agent UI | `genuiMode` | `proactive`, `asked`, `off`; proactive (`features/genui/mode.rs:12-43`) | segmented | the session's host decides for a remote session: read-only or omitted |
| Composer style, conversation width | `inputStyle` (`crates/core/src/input_style.rs`: trimmed, any case; card), `chatWidth` | Card / Bar / Prompt / Pill / Soft; Reading / Full | previews (`settings/input_style.rs`; layouts in `session/view/composer.rs` 628-1028) | composer style yes (a phone has no Esc key: Bar and Prompt draw no "esc"; Bar's framed Stop has no orbit); width has no meaning |
| Custom background | `customBackground` | image or video, fit, position, dim 0–0.9, parallax 0–0.08 | pickers, sliders | image from the phone's library; video later |
| Window layout, navigator style, tool placement | — | — | drag and drop | desktop only |

These settings are the phone's own (stored on the phone, like the theme); they
are not written to the machine's `settings.json`.

On the phone: stored under `gentle-shell-mobile/appearance/v2` (`src/theme/appearance.ts`).
Every setting applies at once with the app open and is saved as it
applies (no Apply, no reload, no restart): the theme exports
are filled in place, the styles made from them are remade in place
(`themed`, `src/theme/store.ts`) and every component drawing
with them redraws (`useTheme`), keeping its state. Decorations,
scene motion and animate while you work are shown in Visual effects always
(the desktop shows them only for a theme with a backdrop). The tab
progress hint is the phone's own ("touch it", not "hover it"). The
device tool listing few elements of Appearance and General is not the
page's markup: no container there groups its controls or hides them
(a test reaches every radio, switch and slider); Android exposes the
visible part of a scroll view, so the rest shows after scrolling. To
confirm on a device.

### Glass

Each palette role fades with transparency and firms up with opacity
(`shared/ui.rs:102-190`):

```
faded = solid − (solid − floor) × transparency
alpha = faded + (1 − faded) × opacity        (text areas)
```

| Role | Solid | Floor |
| --- | --- | --- |
| window | 0.92 light, 0.90 dark | 0.30 |
| panel | 0.93 | 0.16 |
| surface | 0.94 | 0.40 |
| hover | 0.96 | 0.55 |
| raised | 0.96 | 0.70 |
| well | 0.92 | 0.45 |
| popover, screen | 1 | 1 |

Themes marked `solid` (Clay) stay opaque. On the phone there is no desktop
behind the window: with no backdrop the panels are opaque; with a backdrop the
same formulas apply.

On the phone (`src/theme/palette.ts`
`derivePalette`): the glass applies when the active theme has a backdrop
and its decorations are shown, never to a `solid` theme. Text is
nudged to AA on each text area at ui.rs `INK_COVERAGE` (0.92) over black
and white. The shell's root is the theme's own `bg` (opaque), under the
backdrop, only while the panels are glass; screens pushed over the app
stay opaque (the panel's color at alpha 1, `ground`; the navigator's
content `ground` and its header the window at alpha 1), as the desktop's
screens do, and so do the left and right drawers (`ground`: the desktop's
sidebars sit beside content, not over it). Hiding the decorations stops
the scene and makes the panels opaque at once; showing them brings
both back.

## Animated themes (scenes)

A scene is a small JavaScript program that draws the backdrop
(`crates/app/themes/GUIDE.md`, `shared/backdrop/`, helpers in `kit.js`). The
desktop runs it in QuickJS with no files, network, timers, DOM or modules, a
64 MiB memory limit and a deadline per frame (`shared/backdrop/scene.rs`).

- Registration: `SCENES['name'] = { draw?, cell?, sprites?, size? }`.
- Pixel scenes: `draw(g, t)` with `g.width`, `g.height`, `g.theme` colors and
  `rect`, `circle`, `ellipse`, `line`, `poly`, `polyline`, `text`, `glow`,
  `gradient`, `pixels`, a path builder (`moveTo`, `lineTo`, `quadTo`,
  `curveTo`, `arc`, `fill`, `stroke`, `fillGradient`) and transforms.
- ASCII scenes: `cell(x, y, cols, rows, t)` and `sprites(cols, rows, t)`.
- Helpers: `hash`, `noise`, `fbm`, `lerp`, `clamp`, `smoothstep`, `mix`,
  `shade`, and the ASCII kit.
- Output: ten numbers per drawing command into a shared buffer, with caps on
  shapes and points.
- `g.app` gives the session's context use, so a scene can react to it.
- Twenty built-in scenes (`shared/backdrop/mod.rs:39-108`); none of the seven
  bundled themes uses one: scenes come with the example themes
  (`crates/app/themes/examples/`). The phone bundles the 21 that draw a
  built-in scene (all but Gentle Panda Yozakura, which needs its picture),
  unchanged, after the seven; the Animated filter lists them.
- Theme JSON `background`: `scene` or inline `sceneCode`, `image`, `video`,
  `fit`, `position`, `parallax`, `sky`, `speed`, `cell`, `veil`.
- Picture effects (`flow`, `sway`, `light`) move parts of an image.

### Pace, pauses and failures

| Motion | Frames | CPU share (desktop) | Page-thread share (phone) |
| --- | --- | --- | --- |
| Fluid | 60 fps | 0.5 | 0.5 |
| Smooth | 20 fps | 0.04 | 0.25 |
| Calm, Still | 12 fps | 0.04 | 0.04 |

A frame that costs more than its share is drawn less often (cost ÷ share,
between the period and 4 s); three failing frames in a row stop the scene with
its error. On the desktop the share counts the scene's frame alone (its window
paints on its own render path); on a phone the canvas paints on the page
thread with the scene, so the phone's share counts frame plus painting.
4 % of both drew koi-pond (1.45 ms a frame, 10.8 ms with its painting) once
every 280 ms on a phone, so the phone gives Smooth 25 % (20 fps for koi-pond)
and its tween as much. The 500 ms budget
(on the frame), the 2 s painting limit and the failure rules are unchanged.
On the desktop an unplugged laptop drops Fluid and Smooth to Calm; on the
phone unplugged keeps the chosen pace (same decision), and only power saving
(battery saver, Low Power Mode) makes every scene Still. Reduced motion holds every scene still. A scene rests
after two minutes without input. Hidden decorations run nothing.

Between frames (mod.rs `Motion::tween`, scene.rs `tween`): at Fluid and
Smooth, while a scene's frames draw the same shapes in the same order, the
window draws at 60 or 20 a second and moves each shape between frames, a
frame and a half behind; the scene computes 15 a second within 8 % of a
core (Fluid) or 8 within 3 % (Smooth; on a phone 20 within 25 % of the page
thread, where the draws between frames are paintings on that thread too:
with less, a tweened scene would be drawn less often than an untweened one;
and at Smooth the phone moves between frames only a scene too slow to be
drawn as computed whose frames keep following, see "Smooth on the phone"
below). On the
phone each draw is due a gap after the one before was due, so neither the
painting nor a scene frame holding the thread adds to the gap. Colors, characters, the bold flag
and path ranges change in steps; a rosefall petal that wrapped to the top
is not swept back. Calm and Still are not tweened, nor are context-rain and
heavy-rain-forest in a window in front.

### How the phone runs them

In a transparent, hardened WebView placed behind the app's views, with an HTML
canvas that replays the scene's drawing commands. This runs `kit.js` and the
scenes unmodified, adds no native dependency, and reuses the app's WebView
hardening (no network, no navigation, a strict policy). The scene source is
injected as inline script: the policy has no `unsafe-eval`, and none is added.

To confirm on a device before committing to it: a transparent WebView under
React Native views on Android and iOS, and the canvas frame cost. If the cost
is too high the fallbacks are a lower pace by default, then Skia.

On the phone, part A (built): `src/scenes` (page, runtime,
message allow-list, the twenty scenes and `kit.js` generated by
`scripts/scenes.generate.mjs` from `d67fc27`) and
`src/theme/SceneBackdrop.tsx`, with a hidden scene check in
Settings › About (long press on the version) for the device check.
Decided while building it, from the desktop sources: the painter follows
`mod.rs` `paint_run` (an ellipse is a quad with corners of the smaller
radius; glows use `glow_picture`'s falloff; paths fill even-odd, lyon's
default; the kit draws ASCII glyphs bold). Not carried over: the
500 ms interrupt (a browser can't stop a running script; a slower frame
counts as failed once it returns) and the 64 MiB limit. Without tweening
a phone drew most scenes every 0.1–0.6 s, so the page adds the desktop's
tweening.

The page tweens as above (Fluid and Smooth, the rain
scenes excepted; the two-of-three-frames rule, `shown_at`, a frame and a
half behind) and paints the theme's sky under the canvas and its veil over
it as page styles (`paint_sky` bands, `veil_alpha`'s shoulders in 16 steps
a side, in the theme's `bg`). The shell mounts the backdrop behind its
views for a theme with a scene and glass panels, with the theme's `speed`
and `cell`; it rests after two minutes without a touch (the keyboard
coming up counts as input). The app side takes one `ready` per page and
only for the mounted scene, one `error`, `stats` at most once a second;
sends the motion and pause of the moment to a restarted page once it is
ready; makes the page again for new theme colors, light flag, code font,
sky, veil, speed or cell; and reports an error when renderer restarts give
up or no first frame arrives within 15 s of the page loading (counted
while the app is in front). The page cuts an error text that would
serialise past the 2048-character cap. The battery and power-saving
rules apply with `expo-battery` (no permission, no config plugin;
`src/theme/power.ts`): mod.rs `eased` on power.rs's states,
read at mount and followed through its listeners (the desktop polls every
20 s): unplugged is on battery, battery saver or Low Power Mode is saving
power, anything else (charging, full, unknown, or a build without the
module) is plugged in. Only saving power eases the pace (to
Still); on battery the chosen pace runs, unlike the desktop's Calm. Only the pace that runs is eased; the chosen one
is kept. A scene that fails in the shell (a page error, no first frame,
renderer restarts given up, or the WebView module missing, caught by an
error boundary) is unmounted for the rest of the app session, leaving the
theme's plain background.

Desktop fidelity:

- Frame cost: the page times what the desktop's scene thread times
  (scene.rs `run`): the scene's frame and keeping it for the tween, not
  the canvas painting (the desktop's window paints on its own). The pace,
  the 500 ms budget (on the scene's frame) and the three-failure stop are
  unchanged; the scene check's average and worst are that cost. On a
  phone the pace counts the frame plus the painting; a painting
  that sizes the canvas (the first, and the first after a resize) is not
  averaged into it: the first one stands in only until the first steady
  painting seeds the average.
- Glyph font: the desktop draws ASCII glyphs in `ui::mono()`, by default
  the first installed of `DEFAULT_MONO_CANDIDATES` (DejaVu Sans Mono on
  Linux). The page embeds DejaVu Sans Mono 2.37, regular and bold, subset
  to the 100 characters of the kit and the twenty scenes, unhinted WOFF2
  (6.9 KB each, about 18.5 KB of base64 per page), as `data:` fonts; the
  scene CSP's only change is `font-src data:`. It loads before the first
  frame (a second at most). A code font the user picks is used instead.
  License: Bitstream Vera and Arev font licenses, DejaVu changes public
  domain (`assets/fonts/LICENSE.dejavu`, verbatim from the
  font package, in About's licenses); the subset keeps the name "DejaVu
  Sans Mono" (the licenses forbid only "Bitstream", "Vera", "Arev" and
  "Tavmjong Bah" in a modified font's name) and every name record.
  Generated by `scripts/scene-font.generate.mjs` (fontTools'
  `pyftsubset`).
- Baseline: `textBaseline = 'alphabetic'` at `y + (ascent − descent) / 2`
  of the font's box (`measureText`), as mod.rs `paint_run` draws it.
- Cell scale (Appearance › Visual effects › Scene scale,
  `middle` by default, read live by `SceneBackdrop.tsx` as its
  `cellScale`): the page computes the
  kit's cell from the screen width at every frame (so a foldable opening
  or a rotation follows), `round(cell × width / across)` within the kit's
  8 px minimum and 22 px cap. `desktop`: across 1440 (the desktop's
  composition, about 65 columns at 22 px); `middle`: across 700 (12–14 px
  and 30–35 columns on a 412 dp phone); `fixed22`: the theme's cell at any
  width. At a 22 px theme cell:

  | Width (dp) | desktop | middle | fixed22 |
  | --- | --- | --- | --- |
  | 360 | 8 | 11 | 22 |
  | 412 | 8 | 13 | 22 |
  | 600 (foldable inner) | 9 | 19 | 22 |
  | 800 | 12 | 22 | 22 |
  | 1280 | 20 | 22 | 22 |

  The kit itself still grows a cell past 4500 cells (kit.js
  `__MAX_CELLS`): at `desktop` a 412 × 915 phone draws 10 px cells, not 8.
  The scene check (About, long press on the version) shows the three
  beside Next scene, starting at the chosen one, to compare one scene
  live (it changes only the check).

### Smooth on the phone

Some scenes (koi-pond, aurora) run steadily on a phone while others
(jellyfish, petals) used to stutter. `scripts/scenes/bench.mjs` measures
this offline:
it loads the page the app's WebView loads (`scenePage`, with each example
theme's sky, veil, speed and cell) in a local headless Chromium (canvas on
the GPU through ANGLE, as a phone's WebView paints it; `--software`
otherwise) at 412 × 915 css px, DPR 2.6, Smooth, Scene scale Middle, with
the CPU throttled 4× (CDP `Emulation.setCPUThrottlingRate`), and reports
per theme: fps (paintings that changed what is shown, a second), draws a
second, dropped frames against 20 a second, the 95th percentile gap,
p50/p95 cost of each painting callback, the scene's frame and the painting,
the page's main-thread share, shapes and the draw-call mix; `--breakdown`
times each kind of draw call by leaving it out, `--profile` lists the
busiest functions, `--rev <git rev>` runs `page.ts` as it was at that
revision. Run from the repository root: `node scripts/scenes/bench.mjs`.

Why some scenes stuttered:

1. Tween switching (the lag): nine scenes (petals, jellyfish, sakura-dusk,
   neon-rain, lantern-night, snow-cabin, star-voyage, honu-lagoon,
   cloud-drift) draw the same shapes from one frame to the next only now
   and then (petals: a glint appears on a petal as it turns; jellyfish and
   the other ASCII scenes: cells come and go). At Smooth the page then
   switched between moving between frames (computed 8 a second, a frame
   held at each one that didn't follow, shown 1.5 intervals late) and
   drawing frames as computed (20 a second, shown at once), several times
   a second, so frames were held up to 170 ms and the shown moment jumped
   about 110 ms back and forth. koi-pond never follows (always drawn as
   computed) and aurora always does (always moved between frames): both
   steady, so both looked good. The desktop has the same rule; its window
   is not throttled the same way.
2. Painting cost: an ASCII frame is 1000–3100 rounded squares and glyphs;
   each square was six canvas calls (a path of four arcs) and each command
   built and handed the canvas a new color string to parse.

Phone adaptations (`page.ts`; documented like the Smooth share 0.25):

- Smooth's tween computes at Smooth's own 20 a second (the desktop's 8
  stays at Fluid's 15 within 8 %), so both ways of drawing a scene keep the
  same pace and nothing jumps when a scene changes from one to the other.
- The page moves between frames at Smooth only while the scene is too slow
  to be drawn as computed: frame plus painting over the 25 % share would
  space frames more than 1.3 draw gaps apart for 10 frames in a row; it
  stops once they come within 1.1 (a long painting or a collection doesn't
  switch it). While it moves between frames it counts how steadily they
  follow (an average, each frame 0.1); under 0.8 the scene is drawn as
  computed for the rest of the page's life, as moving between frames would
  hold a frame at each one that doesn't follow. Fluid keeps the desktop's
  rule.
- The painter draws the same picture with fewer calls: the canvas's own
  `roundRect` for rounded quads and ellipses (the same circular corners;
  arcs where it is missing), a color handed to the canvas only when it
  changes, color strings and glyph texts made once and kept (up to 4096,
  then the memory starts again). No scene, effect, count or size changed.

Benchmark (Chrome 159 headless, GPU canvas, 4× CPU throttle, 10 s each
after 2 s; before = `page.ts` without the phone adaptations; fps = changed paintings a
second, drop = frames missed against 20 a second, gap95 in ms, paint = the
canvas paintings per scene frame in ms):

| Theme | fps before → after | drop | gap95 | paint ms |
| --- | --- | --- | --- | --- |
| Aurora | 19.9 → 19.7 | 0 → 2 | 67 → 55 | 21.6 → 9.1 |
| Petals | 14.8 → 20.0 | 44 → 0 | 166 → 51 | 1.2 → 0.8 |
| Moonlit | 19.6 → 20.0 | 3 → 0 | 67 → 51 | 8.5 → 3.2 |
| Koi Pond | 20.0 → 20.0 | 0 → 0 | 51 → 51 | 8.8 → 6.9 |
| Sakura Dusk | 13.2 → 20.1 | 65 → 0 | 167 → 51 | 10.2 → 4.6 |
| Neon Rain | 12.6 → 20.0 | 76 → 0 | 167 → 51 | 17.2 → 6.6 |
| Jellyfish | 13.7 → 20.0 | 58 → 0 | 166 → 51 | 7.5 → 3.4 |
| Lantern Night | 12.9 → 20.1 | 65 → 0 | 167 → 51 | 12.2 → 5.2 |
| Fireflies | 20.0 → 20.0 | 0 → 0 | 67 → 51 | 5.4 → 2.0 |
| Snow Cabin | 12.8 → 18.4 | 71 → 0 | 162 → 67 | 28.7 → 12.1 |
| Star Voyage | 12.7 → 20.0 | 68 → 0 | 167 → 51 | 4.2 → 2.4 |
| Honu Lagoon | 12.7 → 20.0 | 74 → 0 | 151 → 51 | 12.2 → 4.9 |
| Cloud Drift | 17.7 → 20.1 | 24 → 0 | 84 → 51 | 10.0 → 3.7 |
| Rosefall | 20.1 → 20.0 | 0 → 0 | 66 → 51 | 4.0 → 2.2 |
| Rosefall Pink | 20.1 → 20.0 | 0 → 0 | 67 → 51 | 4.1 → 2.2 |
| Heavy Rain Forest | 20.0 → 20.0 | 0 → 0 | 51 → 51 | 2.8 → 2.8 |
| Tube Amp | 20.1 → 19.9 | 0 → 0 | 67 → 54 | 13.4 → 4.5 |
| Context Rain | 17.7 → 20.0 | 10 → 0 | 77 → 51 | 10.8 → 7.0 |
| EGDEV Pulso | 20.0 → 20.0 | 0 → 0 | 66 → 51 | 9.7 → 2.5 |
| Panda | 20.0 → 20.0 | 0 → 0 | 59 → 51 | 10.3 → 3.2 |
| Gentle Panda | 20.0 → 20.0 | 0 → 0 | 67 → 51 | 22.8 → 7.7 |

At 8× (a slower phone; 8 s each), the scenes bound by their cost:
aurora 12.9 → 12.3 fps, koi-pond 11.4 → 14.0, snow-cabin 8.2 → 10.6 (gap95
228 → 108 ms), gentle-panda 10.1 → 11.3; and the switching ones: petals
14.7 → 20.0, jellyfish 13.2 → 19.9, sakura-dusk 13.0 → 19.7. What costs most
(`--breakdown`, painting ms left out, 4×): ASCII scenes their squares and
glyphs (snow-cabin glyphs 16.6, squares 11.5), aurora its 840 gradients
(9.8). The benchmark runs on a desktop GPU and CPU: the phone check (the
scene check in About) remains the judge.

A scene is code: only bundled scenes run by default. A scene from a theme file
the user imports runs in the same sandboxed page and is still untrusted; it
gets no bridge to the app beyond the numbers it draws.

### Licenses

- Scenes and the ASCII engine: MIT, "Copyright (c) 2026 0toshigami"
  (`crates/app/themes/scenes/LICENSE`); `kit.js` says its ASCII helpers are
  adapted from claude-desktop-themes by the same author. Bundle the notice.
- The example picture `gentle-panda-yozakura.jpg` is CC BY-SA 4.0 (credit in
  `crates/app/themes/examples/IMAGES.md`): bundle it only with that credit and
  under that license, or leave it out.
