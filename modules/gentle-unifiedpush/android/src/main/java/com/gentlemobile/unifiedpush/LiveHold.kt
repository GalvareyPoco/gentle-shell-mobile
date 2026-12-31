package com.gentlemobile.unifiedpush

import kotlin.math.ceil

data class LiveLinger(val key: String?, val until: Long)

object LiveHold {
  const val WAKE_LIMIT_MS = 24L * 60 * 60 * 1000
  const val CHECK_MS = 60_000L
  private const val SLACK_MS = 1_000L

  fun permitted(enabled: Boolean, background: Boolean, allowed: Boolean): Boolean = enabled && background && allowed

  fun wanted(enabled: Boolean, background: Boolean, allowed: Boolean, entries: Collection<LiveEntry>): Boolean =
    permitted(enabled, background, allowed) && entries.any { it.ongoing }

  fun linger(was: LiveLinger?, held: Boolean, entries: Collection<LiveEntry>, shown: LiveEntry?, now: Long, elapsed: Long, keepMs: Long): LiveLinger? {
    if (!held || entries.any { it.ongoing }) return null
    if (was == null) {
      val last = shown?.takeIf { s -> entries.any { it.key == s.key } }
      val left = if (last == null) keepMs else (last.expiresAt - now).coerceIn(0, keepMs)
      return LiveLinger(last?.key, elapsed + left)
    }
    if (over(was, elapsed)) return null
    return if (was.key == null || entries.any { it.key == was.key }) was else was.copy(key = null)
  }

  fun over(linger: LiveLinger, elapsed: Long): Boolean = elapsed >= linger.until - SLACK_MS

  fun nextCheck(linger: LiveLinger, elapsed: Long): Long = (linger.until - elapsed).coerceIn(0, CHECK_MS)

  fun wakeIn(ms: Double): Long = if (ms.isNaN()) 0 else ceil(ms.coerceIn(0.0, WAKE_LIMIT_MS.toDouble())).toLong()
}

class LivePace(private val gapMs: Long) {
  private var last: Long? = null
  private var waiting = false

  fun ask(now: Long, slow: Boolean): Long {
    val before = last
    val left = if (!slow || before == null) NOW else (before + gapMs - now).coerceIn(NOW, gapMs)
    if (left == NOW) {
      last = now
      return NOW
    }
    if (waiting) return ALREADY
    waiting = true
    return left
  }

  fun caughtUp(now: Long) {
    waiting = false
    last = now
  }

  companion object {
    const val NOW = 0L
    const val ALREADY = -1L
  }
}
