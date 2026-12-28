package com.gentlemobile.update

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.net.URI
import java.security.MessageDigest

internal const val ASSETS = "https://release-assets.githubusercontent.com/a/b?sig=x%2By"
internal val BYTES = ByteArray(200_000) { (it % 251).toByte() }

internal fun sha(bytes: ByteArray) = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

internal fun release(size: Int = BYTES.size, sha256: String = sha(BYTES), version: String = "0.1.6") =
  Release.of(version, "arm64-v8a", size.toDouble(), sha256, listOf("arm64-v8a", "armeabi-v7a"))

internal class FakeAnswer(override val code: Int, override val location: String? = null, override val length: Long = -1, override val body: InputStream = ByteArrayInputStream(ByteArray(0))) : Answer {
  var closed = false
  override fun close() {
    closed = true
  }
}

internal class FakeWeb(var last: () -> FakeAnswer = { FakeAnswer(200, length = BYTES.size.toLong(), body = ByteArrayInputStream(BYTES)) }) : Web {
  val asked = mutableListOf<String>()
  val answers = mutableListOf<FakeAnswer>()
  var redirects = mutableListOf<String?>(ASSETS)

  override fun open(address: URI): Answer {
    asked += address.toString()
    val answer = if (asked.size <= redirects.size) FakeAnswer(302, redirects[asked.size - 1]) else last()
    answers += answer
    return answer
  }
}

internal val INSTALLED = Apk("com.gentlemobile.app", "0.1.5", 18, setOf("release"), false)
internal val NEWER = INSTALLED.copy(versionName = "0.1.6", versionCode = 19)

internal class FakeSessions : Sessions {
  var forgotten = 0
  var written: ByteArray? = null
  var fails: Exception? = null
  var before: () -> Unit = {}

  override fun forget() {
    forgotten++
    written = null
  }

  override fun write(name: String, size: Long, copy: (OutputStream) -> Unit) {
    before()
    fails?.let { throw it }
    val out = ByteArrayOutputStream()
    copy(out)
    written = out.toByteArray()
  }
}

internal fun File.names() = list()!!.sorted()
