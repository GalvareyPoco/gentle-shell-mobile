package com.gentlemobile.update

import java.io.File
import java.io.InputStream
import java.security.MessageDigest

internal const val CHUNK = 64 * 1024

internal fun hex(bytes: ByteArray): String = bytes.joinToString("") { "%02x".format(it) }

internal inline fun digestOf(from: InputStream, each: (chunk: ByteArray, count: Int) -> Unit): String {
  val digest = MessageDigest.getInstance("SHA-256")
  val chunk = ByteArray(CHUNK)
  while (true) {
    val count = from.read(chunk)
    if (count < 0) return hex(digest.digest())
    digest.update(chunk, 0, count)
    each(chunk, count)
  }
}

internal fun sha256(file: File): String = file.inputStream().use { from -> digestOf(from) { _, _ -> } }
