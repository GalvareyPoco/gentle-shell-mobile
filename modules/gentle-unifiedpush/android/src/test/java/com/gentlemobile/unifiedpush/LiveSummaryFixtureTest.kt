package com.gentlemobile.unifiedpush

import java.io.File
import org.junit.Assert.*
import org.junit.Test

/** The combined live update by project. */
class LiveSummaryFixtureTest {
  private val labels = LiveLabels()

  @Test fun theSharedCasesGiveTheAppsLines() {
    val cases = (Json.parse(fixture().readText()) as Map<*, *>)["cases"] as List<*>
    assertTrue(cases.size >= 3)
    for (raw in cases) {
      val c = raw as Map<*, *>
      val name = c["name"] as String
      val entries = (c["entries"] as List<*>).map { entryOf(it as Map<*, *>) }
      val s = LiveModel.summary(entries, labels)
      val expected = c["expected"] as Map<*, *>?
      if (expected == null) {
        assertNull(name, s)
        assertFalse(name, LiveModel.plan(false, entries, entries.first().key, emptyList(), labels).combined)
        continue
      }
      assertNotNull(name, s)
      s!!
      assertEquals(name, expected["title"], s.title)
      assertEquals(name, expected["text"], s.text)
      assertEquals(name, expected["lines"], s.lines)
      assertEquals(name, (expected["more"] as Number).toInt(), s.more)
      assertEquals(name, expected["rows"], s.rows.map { it.key })
      assertEquals(name, expected["progress"], s.progress?.key)
      assertEquals(name, expected["target"], s.target?.key)
      val card = expected["card"] as Map<*, *>
      assertEquals(name, card["title"], s.card.title)
      assertEquals(name, card["text"], s.card.text)
      assertEquals(name, card["lines"], s.card.lines)
      assertEquals(name, (listOf(card["text"]) + (card["lines"] as List<*>)).joinToString("\n"), s.card.expanded)
      assertEquals(name, card["chip"], s.card.chip)
      assertEquals(name, card["progress"], s.card.progress?.key)
      // The same whatever order they come in.
      assertEquals(name, s.lines, LiveModel.summary(entries.reversed(), labels)!!.lines)
      // Without the card (before Android 16): the compact text first, then every line.
      assertTrue(name, s.promoted)
      assertTrue(name, s.text.length <= LiveModel.COMPACT_CHARS)
      assertEquals(name, s.text + "\n" + s.lines.joinToString("\n"), LiveModel.expandedText(s))
      // None names a machine by its id.
      for (line in s.lines + s.card.lines + s.title + s.text) for (e in entries) assertFalse("$name: $line", line.contains(e.machine))
    }
  }

  private fun entryOf(m: Map<*, *>): LiveEntry {
    val state = LiveState.of(m["state"])!!
    val since = (m["since"] as Number).toLong()
    return LiveEntry(
      key = m["key"] as String,
      session = m["sessionId"] as String,
      machine = m["machineId"] as String,
      aliases = emptyList(),
      via = null,
      hub = null,
      title = m["title"] as String,
      text = "",
      state = state,
      chip = labels.chip(state),
      at = since,
      expiresAt = if (state.ongoing) 0 else since + labels.keepMs,
      done = (m["done"] as Number).toInt(),
      total = (m["total"] as Number).toInt(),
      question = null,
      since = since,
      project = m["project"] as String,
      projectName = m["projectName"] as String,
      machineName = m["machineName"] as String,
    )
  }

  /** The fixture, found from the module's folder up to the app's. */
  private fun fixture(): File {
    var dir: File? = File(System.getProperty("user.dir")).absoluteFile
    while (dir != null) {
      val f = File(dir, "src/notifications/live/__tests__/fixtures/summary.json")
      if (f.isFile) return f
      dir = dir.parentFile
    }
    throw AssertionError("summary.json not found above ${System.getProperty("user.dir")}")
  }

  /** Just enough JSON for the fixture (no org.json in plain JVM tests). */
  private class Json(private val s: String) {
    private var i = 0

    companion object {
      fun parse(text: String): Any? = Json(text).run { value().also { space(); check(i == s.length) { "trailing JSON at $i" } } }
    }

    private fun space() {
      while (i < s.length && s[i].isWhitespace()) i++
    }

    private fun value(): Any? {
      space()
      return when (val c = s[i]) {
        '{' -> obj()
        '[' -> arr()
        '"' -> str()
        't' -> word("true", true)
        'f' -> word("false", false)
        'n' -> word("null", null)
        else -> if (c == '-' || c.isDigit()) num() else error("bad JSON at $i")
      }
    }

    private fun word(w: String, v: Any?): Any? {
      check(s.startsWith(w, i)) { "bad JSON at $i" }
      i += w.length
      return v
    }

    private fun num(): Number {
      val start = i
      while (i < s.length && (s[i] == '-' || s[i] == '+' || s[i] == '.' || s[i] == 'e' || s[i] == 'E' || s[i].isDigit())) i++
      val t = s.substring(start, i)
      return if (t.any { it == '.' || it == 'e' || it == 'E' }) t.toDouble() else t.toLong()
    }

    private fun str(): String {
      val out = StringBuilder()
      i++
      while (s[i] != '"') {
        if (s[i] == '\\') {
          i++
          when (val e = s[i]) {
            'n' -> out.append('\n')
            't' -> out.append('\t')
            'u' -> {
              out.append(s.substring(i + 1, i + 5).toInt(16).toChar())
              i += 4
            }
            else -> out.append(e)
          }
        } else {
          out.append(s[i])
        }
        i++
      }
      i++
      return out.toString()
    }

    private fun arr(): List<Any?> {
      val out = mutableListOf<Any?>()
      i++
      space()
      if (s[i] == ']') return out.also { i++ }
      while (true) {
        out.add(value())
        space()
        if (s[i++] == ']') return out
      }
    }

    private fun obj(): Map<String, Any?> {
      val out = linkedMapOf<String, Any?>()
      i++
      space()
      if (s[i] == '}') return out.also { i++ }
      while (true) {
        space()
        val k = str()
        space()
        i++ // ':'
        out[k] = value()
        space()
        if (s[i++] == '}') return out
      }
    }
  }
}
