# gentle-live-activity

The session Live Activity on iOS: a card
per session the agent works in, on the Lock Screen and in the Dynamic Island,
updated by the app itself while it runs or was just backgrounded. No push:
once iOS suspends the app the card stops changing, and after 10 minutes
without news iOS marks it stale ("Not updated: open Gentle Shell").
With two or more sessions at work they share one combined card
instead (key `summary`): "2 agents · 1 needs you", a row per session with
the one needing you first, the most relevant plan, and a tap that opens the
session needing you; its rows ride in the content state (`title`, `lines`,
`more`, `url`, optional so an older card's state still decodes).

- `index.ts`: the module's TypeScript shape and its loader (null on Android,
  in Jest, Expo Go and builds without it).
- `ios/GentleLiveActivityModule.swift`: start, update, end, list and
  `endStale` through ActivityKit (iOS 16.2 APIs, guarded).
- `ios/GentleLiveActivityAttributes.swift`: the card's data, compiled by this
  module and, copied by `plugins/withLiveActivity.js`, by the widget
  extension. One file: ActivityKit matches both sides by the type's name.
- `../../targets/live-activity/GentleLiveActivityWidget.swift`: the card's
  look (Lock Screen, Dynamic Island compact, minimal and expanded).
- `../../src/liveActivity/`: the driver that decides when cards start,
  change and end, and their words (English and Spanish).

## Building it

The extension is added only when the build asks for it, so the default
build has no app-extension target and needs no signing setup for one:

```sh
GENTLE_LIVE_ACTIVITY=1 npx expo prebuild -p ios --clean
```

then build and install from Xcode with a signing team (app.json
`ios.appleTeamId`, or the team picked in Xcode for the app target, which the
plugin copies to the extension). The extension's bundle id is the app's plus
`.LiveActivity`. Without the flag, `expo prebuild` leaves the project exactly
as before, `isSupported()` is false (no NSSupportsLiveActivities) and the
driver never starts.

Changes with the flag: the app's Info.plist gets `NSSupportsLiveActivities =
true`; a `GentleLiveActivityExtension` app-extension target (WidgetKit) is embedded in
the app. No entitlements (no push, no app group).

## Why no Approve / Deny buttons

iOS 17 lets a Live Activity run an App Intent (`LiveActivityIntent`) in the
app's process. Answering a question means sending `answer` with the
question's id over the app's relay connection to the machine (Rust core +
JavaScript). From a Lock Screen button that connection is usually gone: iOS
suspended the app, and a background launch for the intent gets a few seconds
with no JavaScript runtime and no Tailscale route guaranteed, so an approval
could be lost or sent late without the person knowing, and it would approve
a tool run from a locked phone without opening the app. So the card's
"needs approval" and "needs your answer" states open the session instead
(the tap, or the Open button in the expanded Island), where the question
island shows the question with its buttons.
