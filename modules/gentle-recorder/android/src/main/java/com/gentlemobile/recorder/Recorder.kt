package com.gentlemobile.recorder

import expo.modules.kotlin.exception.CodedException
import java.io.File
import java.util.UUID
import java.util.concurrent.atomic.AtomicReference
import kotlin.concurrent.thread
import kotlin.math.min

internal const val MAX_FRAMES = SAMPLE_RATE * 60 * 5
private const val CHUNK_FRAMES = SAMPLE_RATE / 25
private const val JOIN_MS = 1000L

internal class RecorderException(code: String, message: String, cause: Throwable? = null) : CodedException(code, message, cause)

internal interface PcmSource {
  fun read(into: ShortArray): Int
  fun stop()
  fun release()
}

internal data class Recording(val file: File, val durationMs: Int, val peak: Double)

internal enum class End(val reason: String?) {
  STOPPED(null),
  INTERRUPTED("interrupted"),
  LIMIT("limit"),
  FAILED("failed"),
}

internal class Capture(
  val file: File,
  private val source: PcmSource,
  private val maxFrames: Int,
  private val isPaused: () -> Boolean,
  private val onLevel: (Double) -> Unit,
  private val onEnded: (String) -> Unit,
) {
  private val writer = WavWriter(file)
  private val meter = LevelMeter()
  private val end = AtomicReference<End?>(null)
  private val worker = thread(start = false, name = "gentle-recorder") { run() }
  @Volatile private var recording: Recording? = null

  val ended: Boolean
    get() = end.get() != null

  fun start() = worker.start()

  fun end(how: End) {
    end.compareAndSet(null, how)
  }

  fun finish(): Recording? {
    end(End.STOPPED)
    worker.join(JOIN_MS)
    if (worker.isAlive) {
      runCatching { source.stop() }
      worker.join(JOIN_MS)
    }
    return if (worker.isAlive) null else recording
  }

  fun discard() {
    finish()
    file.delete()
  }

  fun close() {
    runCatching { source.stop() }
    runCatching { source.release() }
    recording = runCatching {
      writer.use { it.finish() }
      Recording(file, writer.durationMs, writer.peak)
    }.getOrNull()
  }

  private fun run() {
    try {
      capture()
    } catch (_: Exception) {
      end(End.FAILED)
    } finally {
      close()
    }
    end.get()?.reason?.let(onEnded)
  }

  private fun capture() {
    val chunk = ShortArray(CHUNK_FRAMES)
    while (!ended) {
      val read = source.read(chunk)
      if (read <= 0) return end(End.FAILED)
      val kept = min(read, maxFrames - writer.frames)
      writer.append(chunk, kept)
      val level = meter.add(chunk, kept, System.nanoTime() / 1_000_000)
      if (level != null && !ended) onLevel(level)
      if (writer.frames >= maxFrames) end(End.LIMIT)
      // Android delivers a permission result before the activity resumes, so a pause only counts
      // once a capture that began during it has run for a second.
      if (writer.frames >= SAMPLE_RATE && isPaused()) end(End.INTERRUPTED)
    }
  }
}

internal class Recorder(
  private val directory: () -> File,
  private val openSource: () -> PcmSource,
  private val onLevel: (Double) -> Unit,
  private val onEnded: (String) -> Unit,
  private val maxFrames: Int = MAX_FRAMES,
) {
  @Volatile private var capture: Capture? = null
  @Volatile private var paused = false
  @Volatile private var destroyed = false

  @Synchronized
  fun start() {
    if (capture?.ended == false) throw RecorderException("ERR_BUSY", "Already recording")
    abort()
    val next = open()
    capture = next
    try {
      next.start()
    } catch (e: Throwable) {
      capture = null
      next.close()
      next.file.delete()
      throw captureError(e)
    }
    if (destroyed) {
      abort()
      throw RecorderException("ERR_CAPTURE", "The recorder was destroyed")
    }
  }

  @Synchronized
  fun stop(): Recording {
    val current = capture ?: throw RecorderException("ERR_NOT_RECORDING", "Nothing is being recorded")
    val recording = current.finish()
    capture = null
    if (recording == null) {
      current.file.delete()
      throw captureError(null)
    }
    return recording
  }

  @Synchronized
  fun abort() {
    capture?.discard()
    capture = null
  }

  @Synchronized
  fun clean() {
    val kept = capture?.file
    directory().listFiles()?.forEach { if (it != kept) it.delete() }
  }

  fun interrupt() {
    capture?.end(End.INTERRUPTED)
  }

  fun pause() {
    paused = true
    interrupt()
  }

  fun resume() {
    paused = false
  }

  fun destroy() {
    destroyed = true
    capture?.run {
      end(End.STOPPED)
      file.delete()
    }
  }

  private fun open(): Capture {
    val file = File(directory(), "${UUID.randomUUID()}.wav")
    val source = openSource()
    try {
      return Capture(file, source, maxFrames, { paused }, onLevel, onEnded)
    } catch (e: Exception) {
      source.release()
      file.delete()
      throw captureError(e)
    }
  }

  private fun captureError(cause: Throwable?) = RecorderException("ERR_CAPTURE", "Could not record from the microphone", cause)
}
