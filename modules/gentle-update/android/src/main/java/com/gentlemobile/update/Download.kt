package com.gentlemobile.update

import java.io.Closeable
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.URI

internal interface Answer : Closeable {
  val code: Int
  val location: String?
  val length: Long
  val body: InputStream
}

internal fun interface Web {
  fun open(address: URI): Answer
}

internal class Download(
  private val release: Release,
  private val folder: File,
  private val web: Web,
  private val room: () -> Long,
  private val clock: () -> Long,
  private val log: (String, Throwable) -> Unit = { _, _ -> },
  private val progress: (Long) -> Unit,
) {
  @Volatile var cancelled = false
    private set

  @Volatile private var answer: Answer? = null

  fun cancel() {
    cancelled = true
    runCatching { answer?.close() }
  }

  fun run(): File {
    val part = File(folder, PART)
    try {
      goOn()
      if (room() < 2 * release.size + SPARE) throw Refused("space")
      request().use { save(it, part) }
      goOn()
      val whole = File(folder, release.file)
      if (!part.renameTo(whole)) throw Refused("storage")
      return whole
    } catch (e: Exception) {
      if (cancelled) throw Refused("cancelled")
      if (e is Refused) throw e
      log("download", e)
      throw Refused("network")
    } finally {
      part.delete()
    }
  }

  private fun goOn() {
    if (cancelled) throw Refused("cancelled")
  }

  private fun request(): Answer {
    var address = Route.checked(release.url)
    repeat(Route.MOST + 1) {
      val next = web.open(address)
      answer = next
      try {
        goOn()
        when (next.code) {
          200 -> return next
          301, 302, 303, 307, 308 -> address = Route.next(address, next.location)
          else -> throw Refused("network")
        }
      } catch (e: Exception) {
        next.close()
        throw e
      }
      next.close()
    }
    throw Refused("host")
  }

  private fun save(from: Answer, part: File) {
    if (from.length >= 0 && from.length != release.size) throw Refused("size")
    var done = 0L
    var told = clock()
    val out = keeping { FileOutputStream(part) }
    val digest = out.use {
      digestOf(from.body) { chunk, count ->
        goOn()
        done += count
        if (done > release.size) throw Refused("size")
        keeping { out.write(chunk, 0, count) }
        val now = clock()
        if (now - told >= PACE_MS) {
          told = now
          progress(done)
        }
      }.also { keeping { out.fd.sync() } }
    }
    if (done != release.size) throw Refused("size")
    if (digest != release.sha256) throw Refused("digest")
    progress(done)
  }

  private inline fun <T> keeping(write: () -> T): T =
    try {
      write()
    } catch (e: IOException) {
      log("saving", e)
      throw Refused(if (room() < SPARE) "space" else "storage")
    }

  companion object {
    const val PART = "update.part"
    const val PACE_MS = 250L
    const val SPARE = 32L * 1024 * 1024
  }
}
