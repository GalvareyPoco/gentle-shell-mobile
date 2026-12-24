// What the widget draws, kept free of Android types so it can be unit-tested.

package com.gentlemobile.widget

data class WidgetRow(
  val key: String,
  val title: String,
  val text: String,
  val state: String,
  val chip: String,
  val done: Int,
  val total: Int,
  val expiresAt: Long,
  val link: String,
  val project: String = "",
  val projectName: String = "",
  val since: Long = 0,
) {
  val ongoing: Boolean get() = state == "working" || state == "needs"

  val progress: Pair<Int, Int>? get() = if (total > 0 && done in 0..total) done to total else null
}

/** The rows to draw; `headers[i]`: the project name over row i when it starts its project, else null. */
data class WidgetView(val rows: List<WidgetRow>, val more: Int, val headers: List<String?> = emptyList())

object WidgetModel {
  const val ROWS = 4
  private val STATES = setOf("working", "needs", "done", "failed")

  private fun rank(state: String): Int =
    when (state) {
      "needs" -> 0
      "working" -> 1
      "failed" -> 2
      else -> 3
    }

  fun view(rows: List<WidgetRow>, now: Long): WidgetView {
    val live = rows
      .filter { it.state in STATES && (it.expiresAt > now || (it.ongoing && it.expiresAt <= 0)) }
      .sortedWith(compareBy<WidgetRow> { rank(it.state) }.thenByDescending { it.since }.thenBy { it.key })
    val groups = live.groupBy { it.project }.values.toList()
    val shown =
      if (live.size <= ROWS) {
        live.toSet()
      } else {
        val fit = groups.take(ROWS)
        val out = LinkedHashSet(fit.map { it.first() })
        val keys = fit.map { it.first().project }.toSet()
        for (r in live) {
          if (out.size >= ROWS) break
          if (r.project in keys) out.add(r)
        }
        out
      }
    val out = mutableListOf<WidgetRow>()
    val headers = mutableListOf<String?>()
    for (group in groups) {
      val mine = group.filter { it in shown }
      for ((i, r) in mine.withIndex()) {
        out.add(r)
        headers.add(if (i == 0) r.projectName.ifEmpty { null } else null)
      }
    }
    return WidgetView(out, live.size - out.size, headers)
  }
}
