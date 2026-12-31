# gentle-unifiedpush

Android only. Web Push through a UnifiedPush distributor (the ntfy app, for
one), and the live card of the working agents, kept current with the app in
the background.

- `index.ts`: the module's TypeScript shape and its loaders (null in Jest, on
  iOS, in Expo Go and in builds without it).
- `PushReceiver`, `WebPushDecrypt`, `PushKeys`, `PushStore`,
  `PushNotifier`: the registration, RFC 8291 decryption with the app closed,
  and the ordinary notification of a push.
- `LiveModel`, `LiveHold` (with `LivePace`): every decision, in plain Kotlin
  with unit tests. `LiveStore` keeps the entries, `LiveNotifier` draws them.
- `LiveService`: the foreground service. `LiveWaker`: wakes JavaScript's
  timers.

## One card, one place

`startForeground` takes an id and no tag. So the card of what is active (one
session, or the summary of several) always has the same place, whoever draws
it: no tag, id `SLOT_ID`. The service adopts the notification already there
and lets go of it without removing it (`STOP_FOREGROUND_DETACH`); a push with
the app closed updates the same place. Finished sessions keep a notification
each, tagged `live:<key>`.

## The service

- Type `specialUse`: `dataSync` is stopped after 6 hours a day from Android
  15 on, and an agent can work longer. The use is declared in the manifest
  (`PROPERTY_SPECIAL_USE_FGS_SUBTYPE`).
- The app asks for it (`liveHold`) only in front, while a session is active,
  with the live updates and "Keep up to date in the background" on.
- It starts with `startService`, not `startForegroundService`: the app is in
  front, so it is allowed, and stopping it before it reached
  `startForeground` can't crash the app.
- Any refusal leaves the card as an ordinary notification. `onLiveHold`
  `{ on: false }` tells the app that the service ended by itself: a refusal,
  a timeout, a blocked channel or permission, or the app swiped away. The app
  asks again once it is in front.
- Swiped away from Recents (`onTaskRemoved`), the service ends. With push
  registered (`LiveHold.keptByPush`: a registration with its endpoint) the
  card of what is active stays, and push updates it. Without it, that card
  and its entries go, nothing active is drawn until the app is in front, and
  `onLiveHold` says `cleared: true` so that the app posts them again then.
- With nobody active any more, the service it already holds stays 15 minutes
  (`keepMs`, what a finished card stays). The module alone decides that end
  (`LiveHold.linger`), so it comes without JavaScript too: a timer in the
  service's process looks at the time at least once a minute while the phone
  is awake, so a late or early wake does no harm. JavaScript never asks it to end
  because agents finished; it hears `onLiveHold` and only then lets its
  timers go. `liveHold(false)` is for the switches and the app's own end.
- In those minutes the slot has the card of the one that finished last, and
  that session has no tagged one. If the last active one left without
  finishing (or its machine was removed), the slot takes the card of the
  finished one that ended last, and so do the rest of the minutes when the
  one in the slot goes. Only with no finished card left has it the `resting`
  label. Somebody active again takes the slot, and the finished one gets its
  own card back. Switched off or swiped away, the slot goes at once and the
  finished card is an ordinary one again.
- One that ends for being out of reach (`liveEnd(key, lapsed)`) has had its
  15 minutes: the service ends with it, or with the time left to a finished
  card.
- A finished card the person dismissed is not posted again by any of this:
  before moving a card, `LiveNotifier` looks whether it is still there.
- `START_NOT_STICKY`, nothing at boot, no wake lock.

## Timers in the background

React Native stops `setTimeout` while the activity is paused. Rather than a
headless task, which would start every timer of the app again and draw a frame
callback on each vsync, `liveWake(ms)` asks for one wake and `onLiveWake`
answers it. Only what runs on `src/relay/wakingClock.ts` goes on: the
connections and the live card.

In the background the card is drawn at most once a second; the last change is
always drawn.
