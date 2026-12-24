package com.gentlemobile.recorder

import kotlin.math.log10
import kotlin.math.sqrt

internal const val LEVEL_INTERVAL_MS = 80L
private const val FLOOR_DB = 60.0

internal fun levelOf(rms: Double): Double =
  if (rms <= 0) 0.0 else ((20 * log10(rms) + FLOOR_DB) / FLOOR_DB).coerceIn(0.0, 1.0)

internal class LevelMeter {
  private var squares = 0.0
  private var count = 0
  private var lastAt: Long? = null

  fun add(samples: ShortArray, size: Int, nowMs: Long): Double? {
    for (i in 0 until size) {
      val sample = samples[i] / 32768.0
      squares += sample * sample
    }
    count += size
    val last = lastAt
    if (count == 0 || (last != null && nowMs - last < LEVEL_INTERVAL_MS)) return null
    val level = levelOf(sqrt(squares / count))
    squares = 0.0
    count = 0
    lastAt = nowMs
    return level
  }
}
