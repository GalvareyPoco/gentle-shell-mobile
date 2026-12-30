package com.gentlemobile.update

internal class Confirmation<T>(
  private val exists: (Int) -> Boolean,
  private val abandon: (Int) -> Unit,
  private val launch: (T) -> Boolean,
  private val later: (Long, () -> Unit) -> Unit,
) {
  private inner class Asked(val session: Int, val end: (String) -> Unit) {
    var dialog: T? = null
    var shown = 0
  }

  private var asked: Asked? = null
  private var inFront = true
  private var visit = 0

  @Synchronized fun ask(session: Int, end: (String) -> Unit) {
    forget()
    val now = Asked(session, end)
    asked = now
    later(SILENT_MS) { endSilent(now) }
  }

  @Synchronized fun dialog(session: Int, dialog: T?) {
    val now = asked?.takeIf { it.session == session } ?: return
    if (dialog == null) return giveUp(now, "failed")
    now.dialog = dialog
    if (inFront) show(now, dialog)
  }

  @Synchronized fun answer(session: Int, reason: String) {
    asked?.takeIf { it.session == session }?.let { finish(it, reason) }
  }

  @Synchronized fun front() {
    inFront = true
    val now = asked ?: return
    val dialog = now.dialog ?: return
    if (now.shown == 0) return show(now, dialog)
    val mine = ++visit
    later(GRACE_MS) { unanswered(now, dialog, mine) }
  }

  @Synchronized fun away() {
    inFront = false
    visit++
  }

  @Synchronized fun forget() {
    asked?.let { finish(it, "cancelled") }
  }

  @Synchronized private fun endSilent(now: Asked) {
    if (asked === now && now.dialog == null) giveUp(now, "failed")
  }

  @Synchronized private fun unanswered(now: Asked, dialog: T, mine: Int) {
    if (asked !== now || visit != mine) return
    if (now.shown < TIMES && exists(now.session)) show(now, dialog) else giveUp(now, "cancelled")
  }

  private fun show(now: Asked, dialog: T) {
    now.shown++
    if (!launch(dialog)) giveUp(now, "failed")
  }

  private fun giveUp(now: Asked, reason: String) {
    finish(now, reason)
    abandon(now.session)
  }

  private fun finish(now: Asked, reason: String) {
    asked = null
    now.end(reason)
  }

  companion object {
    const val GRACE_MS = 1_000L
    const val SILENT_MS = 60_000L
    private const val TIMES = 2
  }
}
