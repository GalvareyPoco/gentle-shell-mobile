package com.gentlemobile.tinyasr

import org.junit.Assert.*
import org.junit.Test

private class FakeSpeech : Speech {
  var answer = Reply(1, null, "", null)
  var whileLoading: () -> Unit = {}
  val released = mutableListOf<Int>()

  override fun load(modelPath: String, vadPath: String): Reply {
    whileLoading()
    return answer
  }

  override fun begin(context: Int) = answer
  override fun run(context: Int, wavPath: String, languages: List<String>) = answer
  override fun stop(context: Int) = Unit
  override fun release(context: Int) {
    released.add(context)
  }
}

class RecognizersTest {
  private val speech = FakeSpeech()
  private val recognizers = Recognizers { speech }

  private fun failure(block: () -> Unit): Pair<String, String?> {
    try {
      block()
    } catch (e: TinyasrException) {
      return e.code to e.message
    }
    return "none" to null
  }

  @Test fun aRefusalKeepsTheCodeAndTheReason() {
    speech.answer = Reply(0, "ERR_MODEL", "model file: truncated", null)
    assertEquals("ERR_MODEL" to "model file: truncated", failure { recognizers.load("m", "v") })
    speech.answer = Reply(1, "ERR_BUSY", "busy", null)
    assertEquals("ERR_BUSY" to "busy", failure { recognizers.begin(1) })
    speech.answer = Reply(1, "ERR_AUDIO", "not a WAV", null)
    assertEquals("ERR_AUDIO" to "not a WAV", failure { recognizers.run(1, "w", listOf("es")) })
  }

  @Test fun aStopIsAResultAndNotAnError() {
    speech.answer = Reply(1, "STOPPED", "", null)
    assertEquals(mapOf("stopped" to true), recognizers.run(1, "w", listOf("es")))
  }

  @Test fun textComesWithItsLanguageAndNothingWithNone() {
    speech.answer = Reply(1, null, "hola", "es")
    assertEquals(mapOf("stopped" to false, "text" to "hola", "language" to "es"), recognizers.run(1, "w", listOf("es")))
    speech.answer = Reply(1, null, "", null)
    assertEquals(mapOf("stopped" to false, "text" to "", "language" to null), recognizers.run(1, "w", listOf("es")))
  }

  @Test fun destroyReleasesWhatIsStillOpen() {
    recognizers.load("m", "v")
    speech.answer = Reply(2, null, "", null)
    recognizers.load("m", "v")
    recognizers.release(1)
    recognizers.destroy()
    recognizers.destroy()
    assertEquals(listOf(1, 2), speech.released)
  }

  @Test fun aModelLoadedAfterDestroyIsReleased() {
    speech.whileLoading = recognizers::destroy
    assertEquals("ERR_RELEASED", failure { recognizers.load("m", "v") }.first)
    assertEquals(listOf(1), speech.released)
  }

  @Test fun destroyBeforeTheFirstLoadStillReleasesIt() {
    var opened = 0
    val first = Recognizers { speech.also { opened += 1 } }
    first.destroy()
    assertEquals(0, opened)
    assertEquals("ERR_RELEASED", failure { first.load("m", "v") }.first)
    assertEquals(listOf(1), speech.released)
  }
}
