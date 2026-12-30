package com.gentlemobile.update

import java.io.File
import java.io.OutputStream
import java.util.concurrent.atomic.AtomicBoolean

internal interface Sessions {
  fun forget()
  fun write(name: String, size: Long, copy: (OutputStream) -> Unit)
}

internal class Updater(
  private val folder: File,
  private val web: Web,
  private val room: () -> Long,
  private val clock: () -> Long,
  private val read: (File) -> Apk?,
  private val installed: () -> Apk,
  private val sessions: Sessions,
  private val log: (String, Throwable) -> Unit = { _, _ -> },
) {
  private val busy = AtomicBoolean(false)
  @Volatile private var current: Download? = null

  fun download(release: Release, progress: (Long) -> Unit): () -> String {
    if (!busy.compareAndSet(false, true)) return { "busy" }
    val download = Download(release, folder, web, room, clock, log, progress)
    current = download
    return {
      ending {
        sessions.forget()
        keepOnly(null)
        orDelete {
          check(download.run(), release)
          if (download.cancelled) throw Refused("cancelled")
          "done"
        }
      }
    }
  }

  fun cancel() {
    current?.cancel()
  }

  fun clean(keep: Release?): Boolean {
    if (!busy.compareAndSet(false, true)) return false
    return ending {
      sessions.forget()
      keepOnly(keep?.takeIf { File(folder, it.file).length() == it.size })
      keep != null && File(folder, keep.file).isFile
    }
  }

  fun prepare(release: Release): String {
    if (!busy.compareAndSet(false, true)) return "busy"
    return ending {
      sessions.forget()
      val file = File(folder, release.file)
      if (!file.isFile) return@ending "missing"
      orDelete {
        if (sha256(file) != release.sha256) throw Refused("digest")
        check(file, release)
        handOver(file, release)
      }
    }
  }

  private fun handOver(file: File, release: Release): String {
    try {
      sessions.write(release.file, release.size) { out ->
        val digest = file.inputStream().use { from -> digestOf(from) { chunk, count -> out.write(chunk, 0, count) } }
        if (digest != release.sha256) throw Refused("digest")
      }
    } catch (e: Refused) {
      throw e
    } catch (e: Exception) {
      log("session", e)
      return if (room() < release.size) "space" else "failed"
    }
    return "ready"
  }

  private fun check(file: File, release: Release) {
    refusal(read(file), installed(), release)?.let { throw Refused(it) }
  }

  private fun orDelete(work: () -> String): String =
    try {
      work()
    } catch (e: Exception) {
      keepOnly(null)
      if (e !is Refused) log("checking", e)
      (e as? Refused)?.reason ?: "failed"
    }

  private fun keepOnly(keep: Release?) {
    folder.listFiles()?.forEach { if (it.name != keep?.file) it.deleteRecursively() }
  }

  private inline fun <T> ending(work: () -> T): T =
    try {
      work()
    } finally {
      current = null
      busy.set(false)
    }
}
