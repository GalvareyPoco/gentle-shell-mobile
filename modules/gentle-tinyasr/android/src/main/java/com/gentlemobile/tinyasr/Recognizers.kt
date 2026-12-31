package com.gentlemobile.tinyasr

import expo.modules.kotlin.exception.CodedException

private const val STOPPED = "STOPPED"

internal class TinyasrException(code: String, message: String, cause: Throwable? = null) : CodedException(code, message, cause)

internal class Recognizers(speech: () -> Speech) {
  private val speech by lazy(speech)
  private val open = mutableSetOf<Int>()
  private var destroyed = false

  fun load(modelPath: String, vadPath: String): Int {
    val context = speech.load(modelPath, vadPath).orThrow().context
    if (!keep(context)) {
      speech.release(context)
      throw TinyasrException("ERR_RELEASED", "The app closed while the model was loading")
    }
    return context
  }

  fun begin(context: Int) {
    speech.begin(context).orThrow()
  }

  fun run(context: Int, wavPath: String, languages: List<String>): Map<String, Any?> {
    val reply = speech.run(context, wavPath, languages)
    if (reply.code == STOPPED) return mapOf("stopped" to true)
    reply.orThrow()
    return mapOf("stopped" to false, "text" to reply.text, "language" to reply.language)
  }

  fun stop(context: Int) = speech.stop(context)

  fun release(context: Int) {
    synchronized(open) { open.remove(context) }
    speech.release(context)
  }

  fun destroy() {
    val left = synchronized(open) {
      destroyed = true
      open.toList().also { open.clear() }
    }
    left.forEach { speech.release(it) }
  }

  private fun keep(context: Int): Boolean = synchronized(open) { !destroyed && open.add(context) }

  private fun Reply.orThrow(): Reply = if (code == null) this else throw TinyasrException(code, text)
}
