package com.gentlemobile.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.view.View
import android.widget.RemoteViews
import org.json.JSONArray
import org.json.JSONException

class AgentsWidget : AppWidgetProvider() {
  override fun onReceive(context: Context, intent: Intent) {
    super.onReceive(context, intent)
    if (intent.action == ACTION_CHANGED) refresh(context)
  }

  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    draw(context, manager, ids)
  }

  companion object {
    const val ACTION_CHANGED = "com.gentlemobile.live.CHANGED"
    private const val PREFS = "gentle_live"
    private const val LINK_LIMIT = 4096

    private val ROW_IDS = intArrayOf(R.id.gentle_widget_row1, R.id.gentle_widget_row2, R.id.gentle_widget_row3, R.id.gentle_widget_row4)
    private val PROJECT_IDS = intArrayOf(R.id.gentle_widget_row1_project, R.id.gentle_widget_row2_project, R.id.gentle_widget_row3_project, R.id.gentle_widget_row4_project)
    private val CHIP_IDS = intArrayOf(R.id.gentle_widget_row1_chip, R.id.gentle_widget_row2_chip, R.id.gentle_widget_row3_chip, R.id.gentle_widget_row4_chip)
    private val TITLE_IDS = intArrayOf(R.id.gentle_widget_row1_title, R.id.gentle_widget_row2_title, R.id.gentle_widget_row3_title, R.id.gentle_widget_row4_title)
    private val TEXT_IDS = intArrayOf(R.id.gentle_widget_row1_text, R.id.gentle_widget_row2_text, R.id.gentle_widget_row3_text, R.id.gentle_widget_row4_text)
    private val BAR_IDS = intArrayOf(R.id.gentle_widget_row1_progress, R.id.gentle_widget_row2_progress, R.id.gentle_widget_row3_progress, R.id.gentle_widget_row4_progress)

    fun refresh(context: Context) {
      val manager = AppWidgetManager.getInstance(context) ?: return
      val ids = manager.getAppWidgetIds(ComponentName(context, AgentsWidget::class.java))
      if (ids.isNotEmpty()) draw(context, manager, ids)
    }

    private fun draw(context: Context, manager: AppWidgetManager, ids: IntArray) {
      val view = WidgetModel.view(read(context), System.currentTimeMillis())
      val views = RemoteViews(context.packageName, R.layout.gentle_agents_widget)
      views.setViewVisibility(R.id.gentle_widget_empty, if (view.rows.isEmpty()) View.VISIBLE else View.GONE)
      open(context, null, 0)?.let { views.setOnClickPendingIntent(R.id.gentle_widget_root, it) }
      for (i in ROW_IDS.indices) {
        val row = view.rows.getOrNull(i)
        if (row == null) {
          views.setViewVisibility(ROW_IDS[i], View.GONE)
          continue
        }
        views.setViewVisibility(ROW_IDS[i], View.VISIBLE)
        val header = view.headers.getOrNull(i)
        views.setViewVisibility(PROJECT_IDS[i], if (header != null) View.VISIBLE else View.GONE)
        views.setTextViewText(PROJECT_IDS[i], header ?: "")
        views.setTextViewText(CHIP_IDS[i], row.chip)
        views.setInt(CHIP_IDS[i], "setBackgroundResource", chip(row.state))
        views.setTextViewText(TITLE_IDS[i], row.title)
        views.setTextViewText(TEXT_IDS[i], row.text)
        val bar = row.progress
        if (bar != null) {
          views.setViewVisibility(BAR_IDS[i], View.VISIBLE)
          views.setProgressBar(BAR_IDS[i], bar.second, bar.first, false)
        } else {
          views.setViewVisibility(BAR_IDS[i], View.GONE)
        }
        open(context, row.link.takeIf { it.isNotEmpty() }, i + 1)?.let { views.setOnClickPendingIntent(ROW_IDS[i], it) }
      }
      if (view.more > 0) {
        views.setViewVisibility(R.id.gentle_widget_more, View.VISIBLE)
        views.setTextViewText(R.id.gentle_widget_more, context.getString(R.string.gentle_widget_more, view.more))
      } else {
        views.setViewVisibility(R.id.gentle_widget_more, View.GONE)
      }
      manager.updateAppWidget(ids, views)
    }

    private fun chip(state: String): Int =
      when (state) {
        "needs" -> R.drawable.gentle_widget_chip_needs
        "done" -> R.drawable.gentle_widget_chip_done
        "failed" -> R.drawable.gentle_widget_chip_failed
        else -> R.drawable.gentle_widget_chip_working
      }

    /** The app's link (only this app's, as the live updates built it), else the app. */
    private fun open(context: Context, link: String?, slot: Int): PendingIntent? {
      val intent =
        if (link != null && link.length <= LINK_LIMIT) {
          Intent(Intent.ACTION_VIEW, Uri.parse(link)).setPackage(context.packageName)
        } else {
          context.packageManager.getLaunchIntentForPackage(context.packageName)
        } ?: return null
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0)
      return PendingIntent.getActivity(context, 0x6a00 + slot, intent, flags)
    }

    private fun read(context: Context): List<WidgetRow> {
      val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      val array =
        try {
          JSONArray(prefs.getString("widget", null) ?: "[]")
        } catch (_: JSONException) {
          return emptyList()
        }
      val out = mutableListOf<WidgetRow>()
      for (i in 0 until array.length()) {
        val o = array.optJSONObject(i) ?: continue
        out.add(
          WidgetRow(
            key = o.optString("key", ""),
            title = o.optString("title", ""),
            text = o.optString("text", ""),
            state = o.optString("state", ""),
            chip = o.optString("chip", ""),
            done = o.optInt("done", -1),
            total = o.optInt("total", -1),
            expiresAt = o.optLong("expiresAt", 0),
            link = o.optString("link", ""),
            project = o.optString("project", ""),
            projectName = o.optString("projectName", ""),
            since = o.optLong("since", 0),
          ),
        )
      }
      return out
    }
  }
}
