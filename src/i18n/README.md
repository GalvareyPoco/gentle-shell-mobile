# The interface language

The app's own text in English, Spanish and Chinese, after the desktop app's
(`crates/core/src/locale.rs`, `crates/app/src/shared/language.rs` at
desktop commit `d67fc27`, the measurement point the catalog was copied
from; the `pi-rpc` pin is `8cb2aa0`).

## Source and license

`locales/en.json`, `locales/es.json` and `locales/zh.json` hold two kinds of keys:

- **The desktop's keys** (`workspace.*`, `session.*`, `settings.*`,
  `palette.*`, `usage.*`, `providers.*`, `date.*`, …): copied with their
  exact English and Spanish text from the desktop's
  `crates/core/locales/en.json` and `es.json`, which are MIT-licensed with
  the Gentle Shell desktop app (its `Cargo.toml`), the same rule the
  bundled themes follow (`src/theme/themes/README.md`). Only the strings
  the phone shows are copied.
- **`native.*`**: the phone's own strings (drawers, sheets, machines, the
  scanner, the "not connected" notices, the write guard, sign-in), with a
  Spanish translation in neutral Spanish (tú forms) that reuses the
  desktop catalog's terms: sesión, espacio de trabajo / workspace (as the
  desktop key at hand says it), máquina, host, ayudante, perfil, store,
  pin, proveedor, inaccesible, "No se escribió nada" / "No se envió nada".

## Rules

- `t(key, params?)` (outside components, read when called) and `useT()`
  (in components; re-renders on a change) return the text in the active
  language. A text missing from Spanish, or empty there, is shown in
  English (`locale.rs` `lookup`).
- Placeholders: `{name}` takes the parameter of that name, `{}` the single
  positional one, as the desktop's `.replace(…)` calls do.
- Plurals: `t.n(key, count)` picks `key.one` for a count of 1 and
  `key.other` otherwise, in both languages (the desktop's rule); `{}` and
  `{n}` get the count. Placeholders are filled in one pass: a value that
  itself reads `{}` or `{n}` is shown as it is.
- Dates and times: `formatRelative`, `formatShortDate`, `formatDay`,
  `formatMonth`, `formatClock` and `formatCount` (`format.ts`) draw them
  with the catalog's `date.*` keys as the desktop does ("5m ago" /
  "hace 5 min", "Nov 20" / "20 nov"). The clock (`5:30 p.m.`) and counts
  (`1,234`) are the same in both languages, as on the desktop.
- Machine-facing text stays as it is: relay message fields, RPC commands,
  log text, test ids, the server's refusal strings, slash commands, file
  names, model ids, product names, a field's format (`HH:MM`,
  `YYYY-MM-DD`), and the summary a generative UI event sends the agent
  (`genui/model/*`). A message built around server text keeps that text
  and translates only the frame.
- A desktop string split into pieces (`profiles.say.saved_prefix` +
  name + `profiles.say.named_suffix`) is put together the way the desktop
  does, so both languages read as the desktop's.
- Data a screen keeps (a reader's cards and tiles) keeps the words of the
  language it was read in; a view never decides by those words: it goes
  by the `id` `controls/stats.ts` sets on each card status (`CardStatusId`)
  and Local stats tile (`TileId`) where it reads them.
- A message written in code that reaches the screen (a connection error,
  a timeout, a Gentle Shell protocol error, a reason nothing was written)
  is translated where it is made; its protocol words (field, store and
  value names, a request's name) stay as the protocol spells them.

## The language

`store.ts` holds it. `startWithLanguage` (awaited by `App.tsx` before the
app root loads) reads the stored choice (`gentle-shell-mobile/language/v1`:
`system`, `en` or `es`; anything else is `system`); `system` follows the
phone's locale (Hermes' `Intl`, then the platform's `I18nManager`
constants; `es-AR`, `es_MX` → `es`, anything not offered → `en`).
Settings › General › Language changes it with `chooseLanguage`: applied at
once, live (every string resolves when drawn), then saved. Tests start in
English and never read storage unless they ask.

## Adding a string

1. Look for the English text in the desktop's `en.json`; if it is there,
   use that key and copy its English and Spanish text exactly.
2. Otherwise add a `native.<area>.<name>` key to both files, English as the
   app shows it, Spanish in neutral Spanish with the desktop's terms
   (grep the desktop's `es.json` for the word first).
3. Use `t('key')` / `t('key', { name })` / `t.n('key', count)`; never a
   literal in a component. `__tests__/untranslated.test.ts` fails on a JSX
   text node or a `label`, `title`, `placeholder`, `accessibilityLabel`,
   `accessibilityHint`, `message` or `body` literal outside its allow-lists,
   and `__tests__/i18n.test.ts` checks that both files have the same keys
   and placeholders and no empty text. The scan's `NOT_TRANSLATED_YET`
   holds only strings that never reach the screen, each with its reason.

## Chinese (zh)

`locales/zh.json` has every key the other catalogs have. Its desktop keys
(`workspace.*`, `session.*`, `settings.*`, `palette.*`, `usage.*`, `providers.*`,
`date.*`, …) are copied from the Chinese desktop build's
`crates/core/locales/zh-CN.json`; its `native.*` keys (and the few `genui.*`
the phone adds) are translated here. Placeholders `{name}` and `{}`, the plural
pairs and the machine-facing text follow the same rules as English and Spanish.
