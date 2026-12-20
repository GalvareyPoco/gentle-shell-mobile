// React Native only sends key events to a focused view behind `enableKeyEvents`, so this wraps the
// window callback and sees each key first.

package com.gentlemobile.keys

import android.app.Activity
import android.os.Build
import android.view.KeyCharacterMap
import android.view.KeyEvent
import android.view.KeyboardShortcutGroup
import android.view.KeyboardShortcutInfo
import android.view.Menu
import android.view.Window
import android.widget.EditText
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.lang.ref.WeakReference

private const val CTRL = 1
private const val SHIFT = 2
private const val ALT = 4

private val CHORDS: Map<Int, Set<Int>> = buildMap {
  for (code in listOf(KeyEvent.KEYCODE_T, KeyEvent.KEYCODE_N, KeyEvent.KEYCODE_B, KeyEvent.KEYCODE_COMMA, KeyEvent.KEYCODE_GRAVE)) {
    put(code, setOf(CTRL))
  }
  for (code in KeyEvent.KEYCODE_1..KeyEvent.KEYCODE_9) put(code, setOf(CTRL))
  put(KeyEvent.KEYCODE_K, setOf(CTRL, CTRL or ALT))
  put(KeyEvent.KEYCODE_W, setOf(CTRL, CTRL or SHIFT))
  put(KeyEvent.KEYCODE_TAB, setOf(CTRL, CTRL or SHIFT))
  put(KeyEvent.KEYCODE_O, setOf(CTRL or SHIFT))
  put(KeyEvent.KEYCODE_A, setOf(CTRL or SHIFT))
  // Ctrl+Space the leader; Ctrl+Shift+Space the composer's dictation.
  put(KeyEvent.KEYCODE_SPACE, setOf(CTRL, CTRL or SHIFT))
}

private val PALETTE: Map<Int, Set<Int>> = mapOf(
  KeyEvent.KEYCODE_DPAD_UP to setOf(0),
  KeyEvent.KEYCODE_DPAD_DOWN to setOf(0),
  KeyEvent.KEYCODE_DPAD_LEFT to setOf(0),
  KeyEvent.KEYCODE_DPAD_RIGHT to setOf(0),
  KeyEvent.KEYCODE_ENTER to setOf(0),
  KeyEvent.KEYCODE_NUMPAD_ENTER to setOf(0),
  KeyEvent.KEYCODE_TAB to setOf(0, SHIFT),
  KeyEvent.KEYCODE_ESCAPE to setOf(0),
  KeyEvent.KEYCODE_N to setOf(CTRL),
  KeyEvent.KEYCODE_P to setOf(CTRL),
)

/** Sent to JS and left to the focused field as well (the caret moves with text in it). */
private val SHARED = setOf(KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT)

/** The review's keys, while a review asks for them and no field has the focus. */
private val REVIEW: Map<Int, Set<Int>> = mapOf(
  KeyEvent.KEYCODE_J to setOf(0),
  KeyEvent.KEYCODE_K to setOf(0),
  KeyEvent.KEYCODE_A to setOf(0, SHIFT),
  KeyEvent.KEYCODE_R to setOf(0, SHIFT),
  KeyEvent.KEYCODE_C to setOf(0),
  KeyEvent.KEYCODE_ESCAPE to setOf(0),
)

/** Keys the Ctrl+Space leader binds (keys.ts): taken from the field after the leader; others still type. */
private val LEADER_KEYS: Set<Int> = setOf(
  KeyEvent.KEYCODE_B, KeyEvent.KEYCODE_N, KeyEvent.KEYCODE_P, KeyEvent.KEYCODE_C, KeyEvent.KEYCODE_X,
  KeyEvent.KEYCODE_W, KeyEvent.KEYCODE_SEMICOLON, KeyEvent.KEYCODE_ESCAPE,
) + (KeyEvent.KEYCODE_1..KeyEvent.KEYCODE_9)

private fun codeName(keyCode: Int): String? = when (keyCode) {
  in KeyEvent.KEYCODE_A..KeyEvent.KEYCODE_Z -> "Key${'A' + (keyCode - KeyEvent.KEYCODE_A)}"
  in KeyEvent.KEYCODE_0..KeyEvent.KEYCODE_9 -> "Digit${keyCode - KeyEvent.KEYCODE_0}"
  KeyEvent.KEYCODE_COMMA -> "Comma"
  KeyEvent.KEYCODE_GRAVE -> "Backquote"
  KeyEvent.KEYCODE_SEMICOLON -> "Semicolon"
  KeyEvent.KEYCODE_TAB -> "Tab"
  KeyEvent.KEYCODE_SPACE -> "Space"
  KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER -> "Enter"
  KeyEvent.KEYCODE_ESCAPE -> "Escape"
  KeyEvent.KEYCODE_DPAD_UP -> "ArrowUp"
  KeyEvent.KEYCODE_DPAD_DOWN -> "ArrowDown"
  KeyEvent.KEYCODE_DPAD_LEFT -> "ArrowLeft"
  KeyEvent.KEYCODE_DPAD_RIGHT -> "ArrowRight"
  else -> null
}

/** The W3C `key`: the named key's name, else the character with Shift only, else `Unidentified`. */
private fun keyName(event: KeyEvent, code: String?): String {
  when (code) {
    "Tab", "Enter", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight" -> return code
    "Space" -> return " "
  }
  val char = event.getUnicodeChar(event.metaState and KeyEvent.META_SHIFT_MASK)
  return if (char > 0 && (char and KeyCharacterMap.COMBINING_ACCENT) == 0) String(Character.toChars(char)) else "Unidentified"
}

class GentleKeysModule : Module() {
  @Volatile private var observing = false
  @Volatile private var paletteKeys = false
  @Volatile private var reviewKeys = false

  // Main thread only (dispatchKeyEvent).
  private var leading = false
  private val taken = HashSet<Int>()
  private var wrapped = WeakReference<Window>(null)

  override fun definition() = ModuleDefinition {
    Name("GentleKeys")

    Events("onKey")

    OnStartObserving("onKey") {
      observing = true
      attach()
    }

    OnStopObserving("onKey") {
      observing = false
    }

    OnActivityEntersForeground {
      attach()
    }

    AsyncFunction("setPaletteKeys") { on: Boolean ->
      paletteKeys = on
    }

    AsyncFunction("setReviewKeys") { on: Boolean ->
      reviewKeys = on
    }
  }

  /** Wraps the current Activity window's callback, once per window (a new Activity gets its own). */
  private fun attach() {
    val activity: Activity = appContext.currentActivity ?: return
    activity.runOnUiThread {
      val window = activity.window ?: return@runOnUiThread
      if (wrapped.get() === window) return@runOnUiThread
      val base = window.callback ?: return@runOnUiThread
      if (base is KeyCallback) return@runOnUiThread
      window.callback = KeyCallback(base, this)
      wrapped = WeakReference(window)
    }
  }

  private fun mods(event: KeyEvent): Int =
    (if (event.isCtrlPressed) CTRL else 0) or (if (event.isShiftPressed) SHIFT else 0) or (if (event.isAltPressed) ALT else 0)

  /** Whether the module takes the key (true: the focused view never sees it). Main thread. */
  internal fun intercept(event: KeyEvent): Boolean {
    val keyCode = event.keyCode
    if (event.action == KeyEvent.ACTION_UP) return taken.remove(keyCode)
    if (event.action != KeyEvent.ACTION_DOWN || !observing) return false
    if (KeyEvent.isModifierKey(keyCode)) return false
    val code = codeName(keyCode)
    val meta = event.isMetaPressed
    val mods = mods(event)
    if (leading) {
      // The leader's next key goes to keys.ts; the field keeps it unless it is one of the leader's
      // entries or a chord (a plain letter still types).
      leading = false
      send(event, code ?: "")
      val ownsIt = keyCode in LEADER_KEYS || (mods and CTRL) != 0
      if (!ownsIt) return false
      taken.add(keyCode)
      return true
    }
    if (code == null || meta) return false
    val chord = CHORDS[keyCode]?.contains(mods) == true
    val palette = paletteKeys && PALETTE[keyCode]?.contains(mods) == true
    val review = reviewKeys && REVIEW[keyCode]?.contains(mods) == true && !editing()
    if (!chord && !palette && !review) return false
    if (keyCode == KeyEvent.KEYCODE_SPACE && mods == CTRL && event.repeatCount == 0) leading = true
    send(event, code)
    if (!chord && keyCode in SHARED) return false
    taken.add(keyCode)
    return true
  }

  private fun editing(): Boolean = wrapped.get()?.currentFocus is EditText

  private fun send(event: KeyEvent, code: String) {
    sendEvent(
      "onKey",
      mapOf(
        "key" to keyName(event, code),
        "code" to code,
        "meta" to event.isMetaPressed,
        "ctrl" to event.isCtrlPressed,
        "alt" to event.isAltPressed,
        "shift" to event.isShiftPressed,
        "repeat" to (event.repeatCount > 0),
      ),
    )
  }

  internal fun shortcuts(): KeyboardShortcutGroup? {
    if (!observing) return null
    val ctrl = KeyEvent.META_CTRL_ON
    val ctrlShift = ctrl or KeyEvent.META_SHIFT_ON
    fun item(label: String, keyCode: Int, modifiers: Int) = KeyboardShortcutInfo(label, keyCode, modifiers)
    return KeyboardShortcutGroup(
      "Gentle Shell",
      listOf(
        item("Command palette", KeyEvent.KEYCODE_K, ctrl),
        item("Switch workspace", KeyEvent.KEYCODE_K, ctrl or KeyEvent.META_ALT_ON),
        item("New agent tab", KeyEvent.KEYCODE_T, ctrl),
        item("New session", KeyEvent.KEYCODE_N, ctrl),
        item("Close pane", KeyEvent.KEYCODE_W, ctrl),
        item("Close tab", KeyEvent.KEYCODE_W, ctrlShift),
        item("Next tab", KeyEvent.KEYCODE_TAB, ctrl),
        item("Previous tab", KeyEvent.KEYCODE_TAB, ctrlShift),
        item("Go to tab 1–8", KeyEvent.KEYCODE_1, ctrl),
        item("Go to last tab", KeyEvent.KEYCODE_9, ctrl),
        item("Toggle Files sidebar", KeyEvent.KEYCODE_B, ctrl),
        item("Toggle floating terminal", KeyEvent.KEYCODE_GRAVE, ctrl),
        item("Sessions", KeyEvent.KEYCODE_O, ctrlShift),
        item("Settings", KeyEvent.KEYCODE_COMMA, ctrl),
        item("Toggle Agents panel", KeyEvent.KEYCODE_A, ctrlShift),
        item("Leader", KeyEvent.KEYCODE_SPACE, ctrl),
        item("Dictate", KeyEvent.KEYCODE_SPACE, ctrlShift),
      ),
    )
  }
}

internal class KeyCallback(private val base: Window.Callback, private val module: GentleKeysModule) : Window.Callback by base {
  override fun dispatchKeyEvent(event: KeyEvent): Boolean = module.intercept(event) || base.dispatchKeyEvent(event)

  override fun onProvideKeyboardShortcuts(data: MutableList<KeyboardShortcutGroup>?, menu: Menu?, deviceId: Int) {
    base.onProvideKeyboardShortcuts(data, menu, deviceId)
    module.shortcuts()?.let { data?.add(it) }
  }

  override fun onPointerCaptureChanged(hasCapture: Boolean) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) base.onPointerCaptureChanged(hasCapture)
  }
}
