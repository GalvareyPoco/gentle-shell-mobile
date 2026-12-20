# Dependency patches

Applied by pnpm on install (`patchedDependencies` in `pnpm-workspace.yaml`,
hash in `pnpm-lock.yaml`). Made with `pnpm patch <pkg>` and
`pnpm patch-commit <dir>`; never edit a `.patch` by hand.
`src/ui/__tests__/webviewPatch.test.ts` (changes 1 to 3) and
`src/terminal/__tests__/webviewGeolocation.test.ts` (change 4) check this one
is still here and still does what is listed below.

## react-native-webview@14.0.1.patch (Android only)

The app's two WebViews show untrusted content: html written by an agent
(`src/ui/SandboxedHtml.tsx`) and a remote terminal (`src/terminal`). Both
refuse every navigation after the first load in `onShouldStartLoadWithRequest`.

1. **Navigation decisions fail closed.** `RNCWebViewClient.shouldOverrideUrlLoading`
   blocks the WebView thread for at most 250 ms waiting for the JS answer;
   upstream then logs "defaulting to allow loading" and returns `false` (load),
   so a busy JS thread let a page navigate anywhere. The patch returns `true`
   (do not load) on that timeout and when the wait is interrupted. A real
   navigation refused this way is simply not made; neither WebView needs one.
2. **No download listener.** `RNCWebViewManagerImpl.createViewInstance`
   installed a `DownloadListener` on every WebView that queued whatever a page
   started downloading into the public Downloads folder (with the page's
   cookies), and nothing in JS could refuse it. The patch removes the listener;
   with none set, Android's WebView ignores downloads. This is smaller and
   safer than an opt-in prop (which would need a new prop in the codegen spec,
   both architectures' managers and the JS types) and no WebView in the app
   needs downloads. Unused imports and helpers stay to keep the diff small.
3. **Every permission request denied.** Upstream
   `RNCWebChromeClient.onPermissionRequest` granted a page camera or
   microphone at once when the app already held that Android permission
   (expo-image-picker puts CAMERA in the merged manifest) and asked the system
   otherwise; 14.0.1 has no prop to deny it (`mediaCapturePermissionGrantType`
   is iOS only). The patch makes `onPermissionRequest` call only
   `request.deny()` (camera, microphone, protected media, MIDI, anything); the
   upstream body is renamed to an unused private method,
   `upstreamOnPermissionRequest`, to keep the diff small. Neither WebView needs
   a permission. Geolocation is a separate prompt (change 4).
4. **Every geolocation prompt denied.** Upstream
   `RNCWebChromeClient.onGeolocationPermissionsShowPrompt` granted a page the
   location at once when the app held `ACCESS_FINE_LOCATION` and asked the
   system otherwise; the only guard was the `geolocationEnabled: false` prop
   (which the app still passes). The patch makes it call only
   `callback.invoke(origin, false, false)` (denied, not remembered); the
   upstream body is renamed to an unused private method,
   `upstreamOnGeolocationPermissionsShowPrompt`, as in change 3. Neither
   WebView needs a location.

iOS needs none of these: `decidePolicyForNavigationAction` (`apple/RNCWebViewImpl.m`)
waits for the JS answer with no timeout, and downloads only start through an
`onFileDownload` handler, which the app does not pass, and media capture is
denied by the app's `mediaCapturePermissionGrantType: 'deny'`; geolocation
is off through `geolocationEnabled: false` (not checked on iOS yet).

When upgrading react-native-webview, re-check the four places, regenerate the
patch (`pnpm patch react-native-webview@<version>`, apply the same four edits,
`pnpm patch-commit`) and update the version in both guard tests.
