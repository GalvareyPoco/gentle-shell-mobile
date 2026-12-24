// Live-update state in private preferences, readable by the receiver and the widget while the app
// is closed.

package com.gentlemobile.unifiedpush

import android.content.Context
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

class LiveStore(context: Context) {
  private val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  var enabled: Boolean
    get() = prefs.getBoolean("enabled", true)
    set(value) {
      prefs.edit().putBoolean("enabled", value).commit()
    }

  var combined: Boolean
    get() = prefs.getBoolean("combined", false)
    set(value) {
      prefs.edit().putBoolean("combined", value).commit()
    }

  var labels: LiveLabels
    get() =
      try {
        val json = JSONObject(prefs.getString("labels", null) ?: "{}")
        LiveLabels.of(json.keys().asSequence().associateWith { json.opt(it) })
      } catch (_: JSONException) {
        LiveLabels()
      }
    set(value) {
      val json = JSONObject()
        .put("working", value.working)
        .put("needs", value.needs)
        .put("done", value.done)
        .put("failed", value.failed)
        .put("needsLine", value.needsLine)
        .put("doneLine", value.doneLine)
        .put("failedLine", value.failedLine)
        .put("open", value.open)
        .put("approve", value.approve)
        .put("deny", value.deny)
        .put("answer", value.answer)
        .put("replyHint", value.replyHint)
        .put("summaryAgents", value.summaryAgents)
        .put("summaryNeedsOne", value.summaryNeedsOne)
        .put("summaryNeedsMany", value.summaryNeedsMany)
        .put("summaryWorking", value.summaryWorking)
        .put("summaryFailed", value.summaryFailed)
        .put("summaryDoneOne", value.summaryDoneOne)
        .put("summaryDoneMany", value.summaryDoneMany)
        .put("summaryMore", value.summaryMore)
        .put("channel", value.channel)
        .put("channelDescription", value.channelDescription)
        .put("keepMs", value.keepMs)
        .put("replyTtlMs", value.replyTtlMs)
        .put("summaryLines", value.summaryLines)
      prefs.edit().putString("labels", json.toString()).commit()
    }

  fun entries(now: Long = System.currentTimeMillis()): List<LiveEntry> =
    all().filter { !LiveModel.expired(it, now) }

  /** Keep `entries` (at most [LIMIT], the newest) and the widget's view of them, with each one's link. */
  fun save(entries: List<LiveEntry>, link: (LiveEntry) -> String?) {
    val kept = entries.sortedByDescending { it.at }.take(LIMIT)
    val all = JSONArray()
    for (e in kept) all.put(toJson(e))
    val widget = JSONArray()
    for (e in kept.sortedWith(compareByDescending<LiveEntry> { it.ongoing }.thenByDescending { it.at })) {
      widget.put(
        JSONObject()
          .put("key", e.key)
          .put("title", e.title)
          .put("text", e.text)
          .put("state", e.state.wire)
          .put("chip", e.chip)
          .put("done", e.done)
          .put("total", e.total)
          .put("expiresAt", LiveModel.endsAt(e))
          .put("link", link(e) ?: "")
          .put("project", LiveModel.projectOf(e))
          .put("projectName", LiveModel.projectNameOf(e))
          .put("since", e.since),
      )
    }
    prefs.edit().putString("entries", all.toString()).putString("widget", widget.toString()).commit()
  }

  /** Those due to go too. */
  fun all(): List<LiveEntry> {
    val array =
      try {
        JSONArray(prefs.getString("entries", null) ?: "[]")
      } catch (_: JSONException) {
        return emptyList()
      }
    val out = mutableListOf<LiveEntry>()
    for (i in 0 until array.length()) fromJson(array.optJSONObject(i))?.let { out.add(it) }
    return out
  }

  private fun toJson(e: LiveEntry): JSONObject =
    JSONObject()
      .put("key", e.key)
      .put("session", e.session)
      .put("machine", e.machine)
      .put("aliases", JSONArray(e.aliases))
      .put("via", e.via ?: JSONObject.NULL)
      .put("hub", e.hub ?: JSONObject.NULL)
      .put("title", e.title)
      .put("text", e.text)
      .put("state", e.state.wire)
      .put("chip", e.chip)
      .put("at", e.at)
      .put("expiresAt", e.expiresAt)
      .put("done", e.done)
      .put("total", e.total)
      .put("question", e.question ?: JSONObject.NULL)
      .put("ask", e.ask ?: JSONObject.NULL)
      .put("since", e.since)
      .put("actions", JSONArray(e.actions.map { it.wire }))
      .put("links", JSONArray(e.links))
      .put("line", e.line)
      .put("project", e.project)
      .put("projectName", e.projectName)
      .put("machineName", e.machineName)

  private fun fromJson(json: JSONObject?): LiveEntry? {
    if (json == null) return null
    fun text(name: String): String? = if (json.isNull(name)) null else json.optString(name, "").takeIf { it.isNotEmpty() }
    fun strings(name: String): List<String>? = json.optJSONArray(name)?.let { a -> (0 until a.length()).mapNotNull { a.optString(it, "").takeIf { s -> s.isNotEmpty() } } }
    val aliases = strings("aliases") ?: emptyList()
    val state = LiveState.of(json.optString("state")) ?: return null
    val question = text("question")
    val at = json.optLong("at", 0)
    val actions = strings("actions")?.mapNotNull { LiveAction.of(it) }?.takeIf { it.isNotEmpty() } ?: LiveModel.pushActions(state, question)
    val links = strings("links")?.takeIf { it.size == actions.size } ?: emptyList()
    return LiveEntry(
      key = text("key") ?: return null,
      session = text("session") ?: return null,
      machine = json.optString("machine", ""),
      aliases = aliases,
      via = text("via"),
      hub = text("hub"),
      title = json.optString("title", ""),
      text = json.optString("text", ""),
      state = state,
      chip = json.optString("chip", ""),
      at = at,
      expiresAt = json.optLong("expiresAt", 0),
      done = json.optInt("done", -1),
      total = json.optInt("total", -1),
      question = question,
      ask = LiveAsk.of(text("ask")),
      since = json.optLong("since", at),
      actions = actions,
      links = links,
      line = json.optString("line", ""),
      project = json.optString("project", ""),
      projectName = json.optString("projectName", ""),
      machineName = json.optString("machineName", ""),
    )
  }

  companion object {
    const val PREFS = "gentle_live"
    const val ACTION_CHANGED = "com.gentlemobile.live.CHANGED"
    private const val LIMIT = 50
  }
}
