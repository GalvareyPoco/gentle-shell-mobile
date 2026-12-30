package com.gentlemobile.update

import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.File
import java.io.IOException
import java.nio.file.Files

class UpdaterTest {
  private lateinit var folder: File
  private val web = FakeWeb()
  private val sessions = FakeSessions()
  private var room = Long.MAX_VALUE
  private var apk: Apk? = NEWER
  private val logged = mutableListOf<String>()
  private lateinit var updater: Updater

  @Before fun setUp() {
    folder = Files.createTempDirectory("gentle-update").toFile()
    updater = Updater(folder, web, { room }, { 0 }, { apk }, { INSTALLED }, sessions) { what, e -> logged += "$what ${namesOf(e)}" }
  }

  @After fun tearDown() {
    folder.deleteRecursively()
  }

  private fun download(release: Release = release()) = updater.download(release) {}.also { web.asked.clear() }()

  private val file get() = File(folder, release().file)

  private fun bothRefuse(reason: String, other: Apk?) {
    apk = other
    assertEquals(reason, download())
    assertEquals(emptyList<String>(), folder.names())
    apk = NEWER
    assertEquals("done", download())
    apk = other
    assertEquals(reason, updater.prepare(release()))
    assertEquals(emptyList<String>(), folder.names())
    assertNull(sessions.written)
  }

  @Test fun downloadsChecksAndHandsOverThatFile() {
    assertEquals("done", download())
    assertEquals("ready", updater.prepare(release()))
    assertArrayEquals(BYTES, sessions.written)
    assertEquals(listOf(release().file), folder.names())
  }

  @Test fun refusesAnotherPackage() = bothRefuse("package", NEWER.copy(packageName = "com.example.app"))

  @Test fun refusesTheSameVersionCode() = bothRefuse("version", NEWER.copy(versionCode = INSTALLED.versionCode))

  @Test fun refusesALowerVersionCode() = bothRefuse("version", NEWER.copy(versionCode = 17))

  @Test fun refusesAVersionOtherThanTheReleaseSays() = bothRefuse("version", NEWER.copy(versionName = "0.1.7"))

  @Test fun refusesAnotherCertificate() = bothRefuse("certificate", NEWER.copy(certificates = setOf("other")))

  @Test fun refusesOneCertificateMore() = bothRefuse("certificate", NEWER.copy(certificates = setOf("release", "other")))

  @Test fun refusesNoCertificate() = bothRefuse("certificate", NEWER.copy(certificates = emptySet()))

  @Test fun refusesWhenAndroidDoesNotSayTheInstalledCertificate() {
    updater = Updater(folder, web, { room }, { 0 }, { NEWER.copy(certificates = emptySet()) }, { INSTALLED.copy(certificates = emptySet()) }, sessions)
    assertEquals("certificate", download())
  }

  @Test fun refusesADebuggableOne() = bothRefuse("debuggable", NEWER.copy(debuggable = true))

  @Test fun refusesWhatAndroidCannotRead() = bothRefuse("unreadable", null)

  @Test fun checksTheDigestAgainBeforeInstalling() {
    assertEquals("done", download())
    file.writeBytes(BYTES.copyOf().also { it[7] = 1 })
    var opened = false
    sessions.before = { opened = true }
    assertEquals("digest", updater.prepare(release()))
    assertEquals(emptyList<String>(), folder.names())
    assertFalse(opened)
  }

  @Test fun checksTheVeryBytesItHandsOver() {
    assertEquals("done", download())
    sessions.before = { file.writeBytes(BYTES.copyOf().also { it[7] = 1 }) }
    assertEquals("digest", updater.prepare(release()))
    assertNull(sessions.written)
    assertEquals(emptyList<String>(), folder.names())
  }

  @Test fun saysAFileThatIsNotThere() {
    assertEquals("missing", updater.prepare(release()))
  }

  @Test fun keepsTheFileWhenThereIsNoRoomToInstall() {
    assertEquals("done", download())
    room = 10
    sessions.fails = IOException("no space")
    assertEquals("space", updater.prepare(release()))
    room = Long.MAX_VALUE
    assertEquals("failed", updater.prepare(release()))
    sessions.fails = SecurityException("no")
    assertEquals("failed", updater.prepare(release()))
    assertEquals(listOf(release().file), folder.names())
  }

  @Test fun preparingAgainForgetsTheSessionBefore() {
    download()
    updater.prepare(release())
    val before = sessions.forgotten
    updater.prepare(release())
    assertEquals(before + 1, sessions.forgotten)
  }

  @Test fun doesOneThingAtATime() {
    val first = updater.download(release()) {}
    assertEquals("busy", updater.download(release()) {}())
    assertEquals("busy", updater.prepare(release()))
    assertEquals("done", first())
    assertEquals("done", download())
  }

  @Test fun cancelReachesADownloadThatHasNotBegun() {
    val first = updater.download(release()) {}
    updater.cancel()
    assertEquals("cancelled", first())
    assertEquals(emptyList<String>(), folder.names())
    assertEquals("done", download())
  }

  @Test fun cancelWhileCheckingDeletesTheFile() {
    updater = Updater(folder, web, { room }, { 0 }, { NEWER.also { updater.cancel() } }, { INSTALLED }, sessions)
    assertEquals("cancelled", download())
    assertEquals(emptyList<String>(), folder.names())
  }

  @Test fun deletesWhatWasLeft() {
    File(folder, "update.part").writeText("half")
    File(folder, "gentle-shell-mobile-0.1.4-arm64-v8a.apk").writeText("old")
    file.writeBytes(BYTES)
    assertTrue(updater.clean(release()))
    assertEquals(listOf(release().file), folder.names())
    assertEquals(1, sessions.forgotten)
    assertFalse(updater.clean(null))
    assertEquals(emptyList<String>(), folder.names())
    file.writeText("short")
    assertFalse(updater.clean(release()))
    assertEquals(emptyList<String>(), folder.names())
  }

  @Test fun aNewDownloadDeletesTheOldFile() {
    File(folder, "gentle-shell-mobile-0.1.4-arm64-v8a.apk").writeText("old")
    web.last = { FakeAnswer(404, body = ByteArrayInputStream(ByteArray(0))) }
    assertEquals("network", download())
    assertEquals(emptyList<String>(), folder.names())
  }

  @Test fun logsWhatItSwallowsWithoutItsWords() {
    assertEquals("done", download())
    assertEquals(emptyList<String>(), logged)
    sessions.fails = IllegalStateException("https://secret", IOException("/home/me"))
    assertEquals("failed", updater.prepare(release()))
    web.last = { FakeAnswer(200, body = object : java.io.InputStream() { override fun read(): Int = throw IOException("https://signed?token") }) }
    assertEquals("network", download())
    assertEquals(listOf("session IllegalStateException < IOException", "download IOException"), logged)
  }
}
