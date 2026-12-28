package com.gentlemobile.update

import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URI
import javax.net.ssl.HttpsURLConnection

internal object HttpsWeb : Web {
  private const val CONNECT_MS = 15_000
  private const val READ_MS = 30_000

  override fun open(address: URI): Answer {
    val connection = address.toURL().openConnection() as HttpsURLConnection
    connection.instanceFollowRedirects = false
    connection.useCaches = false
    connection.connectTimeout = CONNECT_MS
    connection.readTimeout = READ_MS
    connection.setRequestProperty("Accept-Encoding", "identity")
    connection.setRequestProperty("User-Agent", "gentle-shell-mobile")
    return HttpsAnswer(connection)
  }
}

private class HttpsAnswer(private val connection: HttpURLConnection) : Answer {
  override val code: Int get() = connection.responseCode
  override val location: String? get() = connection.getHeaderField("Location")
  override val length: Long get() = connection.contentLengthLong
  override val body: InputStream get() = connection.inputStream

  override fun close() = connection.disconnect()
}
