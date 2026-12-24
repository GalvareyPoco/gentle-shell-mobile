package com.gentlemobile.recorder

import java.io.Closeable
import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs
import kotlin.math.max

internal const val SAMPLE_RATE = 16_000
internal const val WAV_HEADER_BYTES = 44
private const val BYTES_PER_FRAME = 2

internal fun wavHeader(frames: Int): ByteArray {
  val dataBytes = frames * BYTES_PER_FRAME
  return ByteBuffer.allocate(WAV_HEADER_BYTES).order(ByteOrder.LITTLE_ENDIAN).apply {
    put("RIFF".toByteArray(Charsets.US_ASCII))
    putInt(WAV_HEADER_BYTES - 8 + dataBytes)
    put("WAVEfmt ".toByteArray(Charsets.US_ASCII))
    putInt(16)
    putShort(1)
    putShort(1)
    putInt(SAMPLE_RATE)
    putInt(SAMPLE_RATE * BYTES_PER_FRAME)
    putShort(BYTES_PER_FRAME.toShort())
    putShort(16)
    put("data".toByteArray(Charsets.US_ASCII))
    putInt(dataBytes)
  }.array()
}

internal class WavWriter(file: File) : Closeable {
  private val out = RandomAccessFile(file, "rw")
  private var loudest = 0

  var frames = 0
    private set

  val durationMs: Int
    get() = (frames * 1000L / SAMPLE_RATE).toInt()

  val peak: Double
    get() = loudest / 32768.0

  init {
    try {
      out.setLength(0)
      out.write(wavHeader(0))
    } catch (e: Exception) {
      out.close()
      throw e
    }
  }

  fun append(samples: ShortArray, count: Int) {
    val bytes = ByteBuffer.allocate(count * BYTES_PER_FRAME).order(ByteOrder.LITTLE_ENDIAN)
    bytes.asShortBuffer().put(samples, 0, count)
    out.write(bytes.array())
    frames += count
    for (i in 0 until count) loudest = max(loudest, abs(samples[i].toInt()))
  }

  fun finish() {
    out.setLength(WAV_HEADER_BYTES + frames.toLong() * BYTES_PER_FRAME)
    out.seek(0)
    out.write(wavHeader(frames))
  }

  override fun close() = out.close()
}
