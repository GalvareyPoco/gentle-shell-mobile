package com.gentlemobile.tinyasr

internal class Reply(val context: Int, val code: String?, val text: String, val language: String?)

internal interface Speech {
  fun load(modelPath: String, vadPath: String): Reply
  fun begin(context: Int): Reply
  fun run(context: Int, wavPath: String, languages: List<String>): Reply
  fun stop(context: Int)
  fun release(context: Int)
}

internal object NativeSpeech : Speech {
  init {
    System.loadLibrary("gentle-tinyasr")
  }

  override fun load(modelPath: String, vadPath: String) =
    reply { nativeLoad(modelPath.toByteArray(), vadPath.toByteArray(), it) }

  override fun begin(context: Int) = reply {
    nativeBegin(context, it)
    context
  }

  override fun run(context: Int, wavPath: String, languages: List<String>) = reply {
    nativeRun(context, wavPath.toByteArray(), languages.joinToString("\n").toByteArray(), it)
    context
  }

  external override fun stop(context: Int)

  external override fun release(context: Int)

  private external fun nativeLoad(modelPath: ByteArray, vadPath: ByteArray, reply: Array<ByteArray?>): Int

  private external fun nativeBegin(context: Int, reply: Array<ByteArray?>)

  private external fun nativeRun(context: Int, wavPath: ByteArray, languagesByLine: ByteArray, reply: Array<ByteArray?>)

  private fun reply(call: (Array<ByteArray?>) -> Int): Reply {
    val texts = arrayOfNulls<ByteArray>(3)
    val context = call(texts)
    val (code, text, language) = texts.map { it?.toString(Charsets.UTF_8) }
    return Reply(context, code, text.orEmpty(), language)
  }
}
