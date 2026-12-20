// The decrypted server message; parsed strictly, anything unexpected is dropped.

package com.gentlemobile.unifiedpush

import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.CodingErrorAction
import org.json.JSONException
import org.json.JSONObject

class PushPayload(
  val title: String,
  val body: String,
  val state: String?,
  val machine: String?,
  val session: String?,
  /** The yes/no question Approve and Deny answer, when the server named one (`confirm` true). */
  val question: String? = null,
  val done: Int? = null,
  val total: Int? = null,
) {
  /** The key the local notifications share (`<session>|<state>`), for a session's change. */
  val dedupeKey: String? get() = if (session != null && state != null && state != "test") "$session|$state" else null

  companion object {
    private const val TITLE_LIMIT = 200
    private const val BODY_LIMIT = 500
    private const val ID_LIMIT = 512
    private const val TASK_LIMIT = 10_000

    fun parse(bytes: ByteArray): PushPayload? {
      if (bytes.isEmpty() || bytes.size > WebPushDecrypt.MAX_PAYLOAD) return null
      val text = try {
        Charsets.UTF_8.newDecoder()
          .onMalformedInput(CodingErrorAction.REPORT)
          .onUnmappableCharacter(CodingErrorAction.REPORT)
          .decode(ByteBuffer.wrap(bytes))
          .toString()
      } catch (_: CharacterCodingException) {
        return null
      }
      val json = try {
        JSONObject(text)
      } catch (_: JSONException) {
        return null
      }
      fun string(name: String): String? = if (json.has(name) && json.get(name) is String) json.getString(name) else null
      fun id(name: String): String? = string(name)?.takeIf { it.isNotEmpty() && it.length <= ID_LIMIT }
      fun count(name: String): Int? {
        if (!json.has(name)) return null
        val value = json.get(name)
        if (value !is Int) return null
        return value.takeIf { it in 0..TASK_LIMIT }
      }
      val title = string("title")?.trim()?.takeIf { it.isNotEmpty() } ?: return null
      val body = string("body") ?: return null
      val confirm = json.has("confirm") && json.get("confirm") == true
      val done = count("done")
      val total = count("total")
      val planned = done != null && total != null && total > 0 && done <= total
      return PushPayload(
        title = title.take(TITLE_LIMIT),
        body = body.take(BODY_LIMIT),
        state = id("state"),
        machine = id("machine"),
        session = id("session"),
        question = if (confirm) id("question") else null,
        done = if (planned) done else null,
        total = if (planned) total else null,
      )
    }
  }
}
