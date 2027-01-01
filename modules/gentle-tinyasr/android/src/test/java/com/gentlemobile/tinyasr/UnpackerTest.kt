package com.gentlemobile.tinyasr

import org.junit.After
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.file.Files
import java.security.MessageDigest
import java.util.zip.GZIPOutputStream
import kotlin.random.Random

class UnpackerTest {
  private lateinit var root: File
  private lateinit var destination: File
  private val model = Random(7).nextBytes(700_000) + ByteArray(700_000)

  @Before fun setUp() {
    root = Files.createTempDirectory("gentle-tinyasr").toFile()
    destination = File(File(root, "models").apply { mkdirs() }, "model.tzf")
  }

  @After fun tearDown() {
    root.deleteRecursively()
  }

  private fun factsOf(bytes: ByteArray) =
    FileFacts(bytes.size.toLong(), MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) })

  private fun gzipped(bytes: ByteArray) =
    ByteArrayOutputStream().also { out -> GZIPOutputStream(out).use { it.write(bytes) } }.toByteArray()

  private fun gzip(content: ByteArray) = File(root, "model.gz").apply { writeBytes(content) }

  private fun codeOf(gzip: File, into: File = destination): String {
    try {
      Unpacker.unpack(gzip, into, factsOf(model))
    } catch (e: TinyasrException) {
      return e.code
    }
    return "none"
  }

  private fun installedFiles() = destination.parentFile!!.list()!!.toList()

  @Test fun installsWhatMatchesAndLeavesNoPart() {
    val source = gzip(gzipped(model))
    destination.writeText("an older model")
    File("${destination.path}.part").writeText("left by a killed app")
    val unpacked = Unpacker.unpack(source, destination, factsOf(model))
    assertTrue(unpacked.installed)
    assertEquals(factsOf(model), unpacked.written)
    assertArrayEquals(model, destination.readBytes())
    assertEquals(listOf("model.tzf"), installedFiles())
    assertTrue(source.exists())
  }

  @Test fun removesWhatDoesNotMatchAndSaysWhatItWas() {
    val other = model.copyOf().also { it[0] = (it[0] + 1).toByte() }
    val unpacked = Unpacker.unpack(gzip(gzipped(other)), destination, factsOf(model))
    assertFalse(unpacked.installed)
    assertEquals(factsOf(other), unpacked.written)
    assertTrue(installedFiles().isEmpty())
  }

  @Test fun stopsWritingSoonAfterTheExpectedSize() {
    val expected = FileFacts(1000, factsOf(model).sha256)
    val unpacked = Unpacker.unpack(gzip(gzipped(model)), destination, expected)
    assertFalse(unpacked.installed)
    assertTrue(unpacked.written.bytes in 1001L until model.size)
    assertTrue(installedFiles().isEmpty())
  }

  @Test fun aCutOrCorruptGzipLeavesNothingAndKeepsTheInstalledModel() {
    val whole = gzipped(model)
    val corrupt = whole.copyOf().also { for (i in 5000 until 6000) it[i] = 0 }
    destination.writeText("installed")
    for (content in listOf(whole.copyOf(whole.size / 2), whole.copyOf(whole.size - 1), whole.copyOf(5), ByteArray(0), corrupt, model)) {
      assertEquals("ERR_GZIP", codeOf(gzip(content)))
      assertEquals(listOf("model.tzf"), installedFiles())
      assertEquals("installed", destination.readText())
    }
    assertEquals("ERR_GZIP", codeOf(File(root, "missing.gz")))
  }

  @Test fun saysWhenItCannotWrite() {
    assertEquals("ERR_STORAGE", codeOf(gzip(gzipped(model)), File(root, "no-folder/model.tzf")))
  }

  @Test fun unpacksTheRealModel() {
    val path = System.getenv("TINYASR_MODEL_GZ")
    assumeTrue("SKIPPED: set TINYASR_MODEL_GZ", path != null)
    val expected = FileFacts(36_923_569, "93d31b5893148bc52012611ad0075fd84d1b51eee5b32bac8fca39fa1c8afdf3")
    assertTrue(Unpacker.unpack(File(path!!), destination, expected).installed)
  }
}
