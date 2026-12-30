package com.gentlemobile.update

import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.nio.file.Files

class DownloadTest {
  private lateinit var folder: File
  private val web = FakeWeb()
  private var room = Long.MAX_VALUE
  private var now = 0L
  private val told = mutableListOf<Long>()

  @Before fun setUp() {
    folder = Files.createTempDirectory("gentle-update").toFile()
  }

  @After fun tearDown() {
    folder.deleteRecursively()
  }

  private fun download(release: Release = release()) = Download(release, folder, web, { room }, { now }, progress = { told += it })

  private fun reason(download: Download = download()): String =
    try {
      download.run()
      "none"
    } catch (e: Refused) {
      e.reason
    }

  private fun serves(bytes: ByteArray, length: Long = -1) {
    web.last = { FakeAnswer(200, length = length, body = ByteArrayInputStream(bytes)) }
  }

  private fun refuses(expected: String, download: Download = download()) {
    assertEquals(expected, reason(download))
    assertEquals(emptyList<String>(), folder.names())
    assertTrue(web.answers.all { it.closed })
  }

  @Test fun savesTheFileOfTheRelease() {
    val file = download().run()
    assertArrayEquals(BYTES, file.readBytes())
    assertEquals(listOf("gentle-shell-mobile-0.1.6-arm64-v8a.apk"), folder.names())
    assertEquals(listOf(release().url.toString(), ASSETS), web.asked)
    assertTrue(web.answers.all { it.closed })
  }

  @Test fun isWrittenAsideUntilItIsChecked() {
    var seen = emptyList<String>()
    web.last = { FakeAnswer(200, body = Watched { seen = folder.names() }) }
    download().run()
    assertEquals(listOf("update.part"), seen)
  }

  @Test fun refusesAnotherDigest() = refuses("digest", download(release(sha256 = "0f".repeat(32))))

  @Test fun refusesMoreThanTold() {
    serves(BYTES + 1)
    refuses("size")
    var read = 0
    web.asked.clear()
    web.last = { FakeAnswer(200, body = Endless { read += it }) }
    refuses("size")
    assertTrue("read $read", read < BYTES.size + 200_000)
  }

  @Test fun refusesLessThanTold() {
    serves(BYTES.copyOf(BYTES.size - 1))
    refuses("size")
  }

  @Test fun refusesAnotherLengthBeforeReading() {
    var read = 0
    web.last = { FakeAnswer(200, length = BYTES.size + 1L, body = Endless { read += it }) }
    refuses("size")
    assertEquals(0, read)
  }

  @Test fun refusesAnotherHost() {
    web.redirects = mutableListOf("https://example.com/x.apk")
    refuses("host")
    assertEquals(1, web.asked.size)
  }

  @Test fun refusesARedirectWithoutTls() {
    web.redirects = mutableListOf(ASSETS.replace("https", "http"))
    refuses("host")
    assertEquals(1, web.asked.size)
  }

  @Test fun refusesEndlessRedirects() {
    web.redirects = MutableList(50) { ASSETS }
    refuses("host")
    assertEquals(Route.MOST + 1, web.asked.size)
  }

  @Test fun failsOnAnotherAnswer() {
    for (code in listOf(204, 206, 304, 403, 404, 500)) {
      web.asked.clear()
      web.last = { FakeAnswer(code, body = ByteArrayInputStream(BYTES)) }
      refuses("network")
    }
  }

  @Test fun failsWhenTheConnectionDrops() {
    web.last = { FakeAnswer(200, body = Dropped()) }
    refuses("network")
  }

  @Test fun asksForRoomForTheFileAndItsInstallation() {
    room = 2L * BYTES.size + Download.SPARE - 1
    refuses("space")
    assertEquals(0, web.asked.size)
    room += 1
    assertEquals("none", reason())
  }

  @Test fun cancelDeletesThePart() {
    lateinit var download: Download
    var reads = 0
    web.last = { FakeAnswer(200, body = Endless { if (++reads == 2) download.cancel() }) }
    download = download(release(size = 100_000_000))
    refuses("cancelled", download)
    assertTrue(reads <= 3)
  }

  @Test fun cancelledBeforeItStartsAsksNothing() {
    val download = download().apply { cancel() }
    refuses("cancelled", download)
    assertEquals(0, web.asked.size)
  }

  @Test fun cancelClosesAConnectionThatDoesNotAnswer() {
    lateinit var download: Download
    web.last = {
      object : InputStream() {
        override fun read(): Int = throw IOException("closed")
        override fun read(into: ByteArray): Int {
          download.cancel()
          assertTrue(web.answers.last().closed)
          throw IOException("closed")
        }
      }.let { FakeAnswer(200, body = it) }
    }
    download = download()
    refuses("cancelled", download)
  }

  @Test fun tellsItsProgressAtASanePace() {
    val large = ByteArray(5_000_000)
    web.last = { FakeAnswer(200, body = Watched(large) { now += 10 }) }
    download(release(size = large.size, sha256 = sha(large))).run()
    assertEquals(large.size.toLong(), told.last())
    assertEquals(told.sorted(), told)
    assertTrue("told ${told.size} in $now ms", told.size in 2..(now / Download.PACE_MS + 1).toInt())
  }
}

private class Watched(bytes: ByteArray = BYTES, private val onRead: () -> Unit) : ByteArrayInputStream(bytes) {
  override fun read(into: ByteArray): Int = read(into, 0, into.size)

  override fun read(into: ByteArray, at: Int, most: Int): Int {
    onRead()
    return super.read(into, at, most)
  }
}

private class Endless(private val onRead: (Int) -> Unit) : InputStream() {
  private var left = 300_000_000

  override fun read(): Int = 0

  override fun read(into: ByteArray): Int = read(into, 0, into.size)

  override fun read(into: ByteArray, at: Int, most: Int): Int {
    if (left <= 0) return -1
    left -= most
    onRead(most)
    return most
  }
}

private class Dropped : InputStream() {
  override fun read(): Int = throw IOException("reset")
}
