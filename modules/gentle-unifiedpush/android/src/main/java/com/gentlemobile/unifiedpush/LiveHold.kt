package com.gentlemobile.unifiedpush

import kotlin.math.ceil

data class LiveLinger(val key: String?, val until: Long, val dismissed: Boolean = false)

object LiveHold {
  const val WAKE_LIMIT_MS = 24L * 60 * 60 * 1000
  const val CHECK_MS = 60_000L
  private const val SLACK_MS = 1_000L
  private const val BLOCKED = 0

  fun permitted(enabled: Boolean, background: Boolean, allowed: Boolean): Boolean = enabled && background && allowed

  fun wanted(enabled: Boolean, background: Boolean, allowed: Boolean, entries: Collection<LiveEntry>): Boolean =
    permitted(enabled, background, allowed) && entries.any { it.ongoing }

  fun visible(allowed: Boolean, importance: Int?): Boolean = allowed && importance != BLOCKED

  fun keptByPush(registered: Boolean, endpoint: String?): Boolean = registered && !endpoint.isNullOrEmpty()

  fun linger(
    was: LiveLinger?,
    held: Boolean,
    entries: Collection<LiveEntry>,
    shown: LiveEntry?,
    now: Long,
    elapsed: Long,
    keepMs: Long,
    lapsed: Boolean = false,
    hidden: Set<String> = emptySet(),
  ): LiveLinger? {
    if (!held || entries.any { it.ongoing }) return null
    val last = entries.filter { it.key !in hidden }.maxByOrNull { it.expiresAt }
    if (was == null) {
      val ended = shown?.takeIf { s -> entries.any { it.key == s.key } }
      val next = ended ?: last
      if (lapsed && next == null) return null
      val left = if (next != null && (ended != null || lapsed)) (next.expiresAt - now).coerceIn(0, keepMs) else keepMs
      return LiveLinger(next?.key, elapsed + left)
    }
    if (over(was, elapsed)) return null
    return if (was.dismissed || entries.any { it.key == was.key }) was else was.copy(key = last?.key)
  }

  fun back(entries: Collection<LiveEntry>, was: LiveLinger, now: Long): LiveEntry? =
    if (was.dismissed) null else entries.firstOrNull { it.key == was.key && !it.ongoing && it.expiresAt - now > SLACK_MS }

  fun dismissed(there: Boolean, postedAt: Long?, elapsed: Long): Boolean = !there && (postedAt == null || elapsed - postedAt >= SLACK_MS)

  fun over(linger: LiveLinger, elapsed: Long): Boolean = elapsed >= linger.until - SLACK_MS

  fun finished(linger: LiveLinger, elapsed: Long): Boolean = linger.dismissed || over(linger, elapsed)

  fun nextCheck(linger: LiveLinger, elapsed: Long): Long = (linger.until - elapsed).coerceIn(0, CHECK_MS)

  fun wakeIn(ms: Double): Long = if (ms.isNaN()) 0 else ceil(ms.coerceIn(0.0, WAKE_LIMIT_MS.toDouble())).toLong()
}

object LivePages {
  fun <T> open(pages: List<T>, start: (T) -> Unit) {
    var refusal: RuntimeException? = null
    for (page in pages) {
      try {
        start(page)
        return
      } catch (e: RuntimeException) {
        refusal = refusal ?: e
      }
    }
    refusal?.let { throw it }
  }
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
