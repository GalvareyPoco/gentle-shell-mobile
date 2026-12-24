package com.gentlemobile.unifiedpush

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build

object PushNotifier {
  /** The local notifications' channel (src/notifications/notifier.ts `CHANNEL_ID`). */
  const val CHANNEL_ID = "sessions"

  fun show(context: Context, payload: PushPayload, store: PushStore) {
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
      context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
    ) {
      return
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && !manager.areNotificationsEnabled()) return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager.getNotificationChannel(CHANNEL_ID) == null) {
      val channel = NotificationChannel(CHANNEL_ID, store.channelName, NotificationManager.IMPORTANCE_HIGH)
      store.channelDescription?.let { channel.description = it }
      manager.createNotificationChannel(channel)
    }
    val tag = "push:" + (payload.session ?: "test")
    val builder =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Notification.Builder(context, CHANNEL_ID)
      } else {
        @Suppress("DEPRECATION")
        Notification.Builder(context).setPriority(Notification.PRIORITY_HIGH)
      }
    builder
      .setSmallIcon(smallIcon(context))
      .setContentTitle(payload.title)
      .setContentText(payload.body)
      .setStyle(Notification.BigTextStyle().bigText(payload.body))
      .setAutoCancel(true)
      .setShowWhen(true)
      .setWhen(System.currentTimeMillis())
    color(context, store)?.let { builder.setColor(it) }
    tapIntent(context, payload, store, tag)?.let { builder.setContentIntent(it) }
    manager.notify(tag, 0, builder.build())
  }

  internal fun smallIcon(context: Context): Int {
    val id = context.resources.getIdentifier("notification_icon", "drawable", context.packageName)
    return if (id != 0) id else context.applicationInfo.icon
  }

  internal fun color(context: Context, store: PushStore): Int? = parsed(store.color) ?: defaultColor(context)

  internal fun accent(context: Context, store: PushStore): Int? = parsed(store.accent) ?: color(context, store)

  private fun parsed(text: String?): Int? =
    try {
      text?.let { Color.parseColor(it) }
    } catch (_: IllegalArgumentException) {
      null
    }

  private fun defaultColor(context: Context): Int? {
    val id = context.resources.getIdentifier("notification_icon_color", "color", context.packageName)
    if (id == 0) return null
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) context.getColor(id) else null
  }

  private fun tapIntent(context: Context, payload: PushPayload, store: PushStore, tag: String): PendingIntent? {
    val via = store.via
    val intent =
      if (payload.session != null && payload.machine != null && via != null) {
        val link = Uri.Builder()
          .scheme(store.scheme)
          .authority("push")
          .appendQueryParameter("via", via)
          .appendQueryParameter("machine", payload.machine)
          .appendQueryParameter("session", payload.session)
          .appendQueryParameter("title", payload.title)
          .build()
        Intent(Intent.ACTION_VIEW, link).setPackage(context.packageName)
      } else {
        context.packageManager.getLaunchIntentForPackage(context.packageName)
      } ?: return null
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0)
    return PendingIntent.getActivity(context, tag.hashCode(), intent, flags)
  }
}
