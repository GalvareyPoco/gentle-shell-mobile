package com.gentlemobile.recorder

import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import java.io.File
import java.nio.file.Files

class ModelFilesTest {
  private lateinit var root: File
  private lateinit var cache: File
  private lateinit var models: File

  @Before fun setUp() {
    root = Files.createTempDirectory("gentle-models").toFile()
    cache = File(root, "cache").apply { mkdirs() }
    models = File(root, "models").apply { mkdirs() }
  }

  @After fun tearDown() {
    root.deleteRecursively()
  }

  private fun file(parent: File, name: String) = File(parent, name).apply { writeText(name) }

  private fun codeOf(source: File, name: String): String {
    try {
      ModelFiles.install(source, cache, models, name)
    } catch (e: RecorderException) {
      return e.code
    }
    return "none"
  }

  @Test fun movesTheFileOverAnExistingOne() {
    val source = file(cache, "new")
    file(models, "ggml-base.bin")
    val target = ModelFiles.install(source, cache, models, "ggml-base.bin")
    assertEquals("new", target.readText())
    assertFalse(source.exists())
  }

  @Test fun rejectsUnsafeNames() {
    val source = file(cache, "new")
    for (name in listOf("", ".", "..", ".hidden", "a/b", "../a", "a b", "a\n", "ñ")) {
      assertEquals(name, "ERR_MODEL_NAME", codeOf(source, name))
    }
    assertTrue(source.exists())
    assertTrue(models.list()!!.isEmpty())
  }

  @Test fun rejectsSourcesOutsideTheCache() {
    val outside = file(root, "outside")
    val sibling = file(File(root, "cache-2").apply { mkdirs() }, "a")
    val link = File(cache, "link").also { Files.createSymbolicLink(it.toPath(), outside.toPath()) }
    for (source in listOf(outside, sibling, link, File(cache, "../outside"), cache, File(cache, "missing"))) {
      assertEquals(source.path, "ERR_MODEL_SOURCE", codeOf(source, "a.bin"))
    }
    assertTrue(outside.exists())
    assertTrue(models.list()!!.isEmpty())
  }
}
