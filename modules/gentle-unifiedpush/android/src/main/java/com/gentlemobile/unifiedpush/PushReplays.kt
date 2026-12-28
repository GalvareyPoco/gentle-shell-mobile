package com.gentlemobile.unifiedpush

object PushReplays {
  const val LIMIT = 200

  fun idOf(body: ByteArray): String = body.take(WebPushDecrypt.SALT).joinToString("") { "%02x".format(java.util.Locale.ROOT, it) }

  fun handled(ids: List<String>, id: String): Boolean = id in ids

  fun with(ids: List<String>, id: String): List<String> = (listOf(id) + ids).take(LIMIT)
}
