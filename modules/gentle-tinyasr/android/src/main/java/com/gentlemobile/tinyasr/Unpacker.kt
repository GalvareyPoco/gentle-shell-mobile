package com.gentlemobile.tinyasr

import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.security.MessageDigest
import java.util.zip.GZIPInputStream

private const val CHUNK_BYTES = 256 * 1024

internal data class FileFacts(val bytes: Long, val sha256: String)

internal class Unpacked(val installed: Boolean, val written: FileFacts)

internal object Unpacker {
  @Synchronized
  fun unpack(gzip: File, destination: File, installOnlyIf: FileFacts): Unpacked {
    val part = File("${destination.path}.part")
    try {
      val written = opened(gzip).use { write(it, part, installOnlyIf.bytes) }
      val installed = written == installOnlyIf
      if (installed && !part.renameTo(destination)) throw storageError(null)
      return Unpacked(installed, written)
    } catch (e: IOException) {
      throw storageError(e)
    } finally {
      part.delete()
    }
  }

  private fun opened(gzip: File): InputStream = reading {
    val file = gzip.inputStream()
    try {
      GZIPInputStream(file, CHUNK_BYTES)
    } catch (e: IOException) {
      file.close()
      throw e
    }
  }

  private fun write(input: InputStream, part: File, expectedBytes: Long): FileFacts {
    val digest = MessageDigest.getInstance("SHA-256")
    val chunk = ByteArray(CHUNK_BYTES)
    var bytes = 0L
    FileOutputStream(part).use { output ->
      while (bytes <= expectedBytes) {
        val count = reading { input.read(chunk) }
        if (count < 0) break
        output.write(chunk, 0, count)
        digest.update(chunk, 0, count)
        bytes += count
      }
      output.fd.sync()
    }
    return FileFacts(bytes, digest.digest().joinToString("") { "%02x".format(it) })
  }

  private fun <T> reading(read: () -> T): T = try {
    read()
  } catch (e: IOException) {
    throw TinyasrException("ERR_GZIP", "The compressed model cannot be read: ${e.message}", e)
  }

  private fun storageError(cause: IOException?) =
    TinyasrException("ERR_STORAGE", "Could not write the unpacked model: ${cause?.message ?: "it could not be moved into place"}", cause)
}
