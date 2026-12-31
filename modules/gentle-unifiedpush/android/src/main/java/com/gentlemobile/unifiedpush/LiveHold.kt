package com.gentlemobile.unifiedpush

import kotlin.math.ceil

object LiveHold {
  const val WAKE_LIMIT_MS = 24L * 60 * 60 * 1000

  fun wanted(enabled: Boolean, background: Boolean, allowed: Boolean, entries: Collection<LiveEntry>): Boolean =
    enabled && background && allowed && entries.any { it.ongoing }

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
