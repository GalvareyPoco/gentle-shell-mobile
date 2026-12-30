# Generative UI (`src/genui`)

The agent's `gentle_ui` surfaces as React Native components. The desktop
app is the only reference: `crates/app/src/features/genui` (each
kind's view), `crates/core/src/genui` (specs, changes, events) and
`docs/integrations.md` "Generative UI". The kinds' drawings and edit
builders began as a port of the server's phone page (`surfaces.js`, still
cited in their comments for provenance); where they are not yet checked
rule by rule against the desktop's kind views it is listed under
"Differences from the desktop".

The conversation draws them as the desktop's `GenUi` does
(`src/conversation/README.md`, "Generative UI"): `selectSurfaces` finds each
surface's latest version and its home (its latest call), `SurfaceStep`
renders `<Surface>` there with the conversation's send state, and the other
calls show a row ("Drawing…", "vN · updated below", "closed by the agent").

```tsx
import { eventPrompt, Surface } from '../genui';

<Surface
  surface={tool.details}                       // or the whole tool result
  onEvent={(event) => session.prompt(eventPrompt(event))} // omit: read-only
  status={sendState}                            // optional: the parent keeps the send state
  onRetry={retry}                               // the failed state's Retry
/>;
```

Two ways to keep the send state:

- Without `status`, each view keeps its own: `onEvent` may return a
  promise; the surface shows "sending" until it settles, and a rejection
  gives the controls back with its message. After a send the surface waits
  for the agent's next version.
- With `status` (`{state: 'idle' | 'sending' | 'waiting'}` or
  `{state: 'failed', error}`, `SurfaceSendState`), the parent keeps it (the
  conversation does, so the wait also ends on the extension's outcome):
  the card's footer says "Sending…", "Sent · waiting for the agent", or the
  error with **Retry** (`onRetry`); the view locks while it sends or waits
  (a form reads Submitted) and gets its controls back, local edits kept,
  when it failed.

Either way a new `version` remounts the view, so local edits, a submitted
form's lock and the waiting state start over from the agent's spec (this
is how an update reopens a form).

### Html pages: the seam

`HtmlRenderer.tsx` is the one place a web view plugs in (the app mounts
`src/ui/SandboxedHtml.tsx` in `AppRoot.tsx`): wrap the app (or a screen) in
`<HtmlRendererProvider value={(page) => <SandboxedWebView source={page.document} height={page.height} />}>`
and every `<Surface>` below it, the conversation's included, draws html
pages with it (`page.document` is the sandboxed document described under
html below). A `renderHtml` prop on one `<Surface>` still wins. Without a renderer an
html surface is a card saying the page can't be shown here, and it has no
full-screen toggle.

### Full screen

A wide kind's full-screen view is a `Modal` drawn edge to edge
(`statusBarTranslucent`, `navigationBarTranslucent`) and padded by the safe
area insets of `react-native-safe-area-context` (the app's
`SafeAreaProvider`; outside one the padding is 0).

### Mermaid in markdown

`src/markdown/MermaidBlock.tsx` draws a ```` ```mermaid ```` fence through
`mermaidDiagram` (`layout/mermaid.ts`, surfaces.js `mermaidDiagram`) and
`DiagramView`, as rich.js `codeBlock` does, captioned "Mermaid diagram";
its head has a **Source** toggle (the text, selectable) and the copy
button. Only flowcharts are read: `graph`/`flowchart` with a direction
(TB, TD, BT, LR, RL; BT reads as TB and RL as LR), nodes `id`, `id[label]`,
`id[[label]]`, `id(label)`, `id((label))`, `id{label}`, `id>label]`, links
`-->`, `---`, `-.->`, `==>`, `-- text -->` and `|label|`, chained on one
line; `subgraph`/`end`, `style`, `classDef`, `class`, `click`,
`linkStyle` and `%%` comments are skipped (subgraphs are not drawn as
groups). Any other source (sequence, class, state, ER, gantt, pie, …
diagrams, or a flowchart with no node it can read) falls back to the plain
code block.

## Layout

- `types.ts`: the 12 kinds' spec types, `KIND_NAMES`, `WIDE_KINDS`, and
  `parseSurface(raw)` → `{ ok: true, surface } | { ok: false, error }`
  (never throws). It checks the id, the kind, that the spec is an object and
  that each kind's main list (or the html text) is there; specs stay as the
  agent sent them, so an edit sends back the same spec with only the change.
- `events.ts`: `GenUiEvent`, `OnEvent`, `eventPrompt(event)`.
- `model/`: the pure rules and event builders of the interactive kinds
  (`table`, `form`, `checklist`, `kanban`, `review`).
- `layout/`: pure layout, unit-tested: `layered` (the reference's longest-path
  ranks, cycle breaking and mean-of-parents order), `diagram`, `state`,
  `sequence`, `erd`, `timeline`, `chart`, `graph` (edge points, bends,
  arrowheads, group boxes) and `mermaid` (a flowchart fence as a diagram
  spec, which `src/markdown/MermaidBlock.tsx` draws).
- `kinds/`: one view per kind. `ui/`: the canvas, SVG pieces, icons, chips
  and the send state (`useSend`, `ManagedSend`). `Surface.tsx`: the card.
  `HtmlRenderer.tsx`: the html seam.
- Test helpers (sample specs, geometry, gestures): `src/testing/genui`.

## Kinds and what each interaction emits

Every event is `{ id, version, kind, changes, summary, spec }`; `spec` is
the whole spec with the edit in it. `eventPrompt` gives the reference's
prompt, `/gentle-ui:event {"id","version","changes","summary","spec"}`
(`kind` is not sent: the extension knows each id's kind). The pending-changes
bar (`ui/Details.tsx` `ChangesBar`: diagram, state, erd, kanban, checklist,
sequence, timeline) has the desktop's "Add a note…": a note written there
goes with Send as the event's `note`, trimmed and last in the prompt (none
when blank; core genui/mod.rs `event_command_json`).

| Kind | Drawn as | Interaction → `changes` / `summary` |
| --- | --- | --- |
| diagram | SVG: layered nodes (shape and tint by `kind`, `color`, `status`), groups, edges with labels; `icon` badges | read-only |
| sequence | SVG lanes, messages (sync, async, return, self), notes, fragments with `else` | read-only |
| erd | SVG tables with keys and types, relations routed square between column rows, cardinality at each end; the relations also listed | read-only |
| state | SVG layered states (initial, final, choice), current highlighted, `event [guard] / action` labels, self loops | read-only |
| timeline | SVG bars with progress, milestones, group headings, dependency arrows (red when the later task starts before the earlier ends) | read-only |
| table | rows and columns, sideways scroll, status chips, links | tap a header: sort (view only, asc ↔ desc); rows are selectable unless `selectable: false` (core table.rs 348); **Send selection** → `{op:"select", rows}` / `selected 2 rows: A and B` (or `cleared the selection`) |
| form | text, textarea, number, select, multiselect, checkbox, radio, slider, date; a choice field with `custom: true` has an "Other answer…" field (typed text replaces a single choice, joins a multiselect's picks last; core form.rs `with_custom`) | **Submit** (once; required and format checks first) → `{op:"submit", values}` / `submitted the form (Label: answer; …)` (core form.rs `describe` 577-582, `Field::display` 340-351), spec `{…, values, submitted: true}` |
| checklist | nested items with status marks (pending, running, done, failed, skipped) and the count (top-level items and their sub-items, core checklist.rs `count` 309-311) | tap a box → `{op:"toggle", item, done}` / `checked “X”` / `unchecked “X”`; run plans (`run`): the bar "done/steps" (done or skipped), "Running step N · X", "Next: step N · X" or "Every step is through"; **Run** / **Run next** → `{op:"run", mode:"all"\|"step", item}` (off when nothing is pending); **Skip** / **Unskip** → `{op:"status", item, status:"skipped"\|"pending"}`; **Stop** while busy (a step runs, or a run was asked for) → `{op:"stop"}` (app genui/checklist.rs 718-818) |
| kanban | columns with counts against limits (over a limit flagged), cards with tags, assignee, icon | **Move to…** sheet → `{op:"order", column, cards}` / `moved “X” from A to B` (core kanban.rs `describe` 571-586) |
| chart | bar (grouped or stacked), line, area (stacked too), pie, donut, scatter; unit on the axis, axis titles, legend | read-only |
| review | files, hunks, added/removed/context lines, applied hunks marked; on a wide screen with two files or more the file list beside the diff (review.rs `render_file_list`); with a hardware keyboard j/k, a/r (Shift: the file), c, Esc on the current hunk (review.rs `review_key`) | **Accept** / **Reject** per named hunk, **Send decisions** → one `{op:"decide", hunk, decision}` per changed hunk, in reading order / `accepted hunk 1 of a.rs` |
| html | only through `renderHtml(page)` (`page.document` is the reference's sandboxed document: CSP, `window.gentleUi.data`, the html); without it a card says the page can't be shown here | none here (the page's own messages belong to the web view the parent adds) |

Wide kinds (diagram, sequence, erd, state, timeline, kanban, chart, and
html when it can be shown) have a full-screen toggle. In the card a canvas
fills the card's width (up to 2×, a deviation from the desktop's 100 %) and
scrolls sideways only past the readable 60 %, leaving vertical drags to the
transcript; full screen it opens whole below the kind's top tools, pans
with one finger from anywhere and pinch-zooms with two, with Zoom in, Zoom
out and Fit to screen. Gestures are react-native-gesture-handler's
(`ui/drag.ts`, `ui/Canvas.tsx`): an item drags after a 300 ms long press
(a move before it is the scroll's), a tap races the drag, and while a drag
is active the transcript and the board don't scroll.

`color` takes the reference's names (blue, green, yellow, red, purple,
teal, pink, gold, gray) and the desktop's synonyms (orange, cyan, …).
`icon` takes the desktop's Lucide names and aliases; the ones the app's
icon set has (server, inbox, gear, folder, file, check, x, error, …) are
drawn, any other draws a neutral glyph.

## Differences from the desktop, and why

- **erd** is a drawing of tables and routed relations, as the desktop
  draws it; the relations are also listed under it (a phone's narrow card).
- **timeline** is one SVG with dependency arrows, as on the desktop. Dates
  read "Jan 5" in English, not the device locale.
- **table selection** is sent with a button rather than per tap, so a tap
  doesn't start an agent turn (the desktop's ops and summary words).
  **review reject** and the **run plan controls** use the desktop's ops.
- **Sending**: after one edit the whole surface waits for the agent's next
  version, or in the conversation for the extension's outcome, with Retry
  on a failure (the desktop's card).
- **kanban** moves through a "Move to…" sheet; no drag and drop (it needs a
  gesture library). Moving into a full column is allowed and flagged, as
  on the desktop.
- Checked against the desktop (core genui): each edit's op and summary words
  (table select, form submit, checklist toggle/status/run/stop, kanban
  order, review decide), the table's selection default, the checklist's
  count and run bar. Not yet checked rule by rule: the layouts
  (`layout/*`), the read-only kinds' drawings (diagram, sequence, erd,
  state, timeline, chart), the spec readers (`types.ts`), and the desktop's
  richer edits the phone does not offer (renaming, adding, comments, cell
  edits, Accept all). Some comments still cite the server's phone page
  (`surfaces.js`) for the drawings they were ported from.
- **form**: no native date picker or slider dependency: a date is typed as
  YYYY-MM-DD (checked before sending) and a slider is a track with − and +
  steps. A select is a row of chips (tap the chosen one to clear it).
- **Arrowheads** are computed polygons rather than SVG markers, which
  react-native-svg scopes unreliably when several drawings share a screen.
- **html** is never drawn without a renderer (`renderHtml` or an
  `HtmlRendererProvider`); no web view dependency is added here.
- Read-only: tapping a diagram, sequence, erd, state, timeline or chart
  element does nothing (the desktop's editing and "Ask about this" are not
  ported).
