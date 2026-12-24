package com.gentlemobile.unifiedpush

import android.Manifest
import android.annotation.TargetApi
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.RemoteInput
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.style.StyleSpan

object LiveNotifier {
  const val CHANNEL_ID = "agent_activity"
  private const val TAG_PREFIX = "live:"
  private const val BAKLAVA = 36
  private val lock = Any()

  fun update(context: Context, next: LiveEntry) {
    synchronized(lock) {
      val store = LiveStore(context)
      val now = System.currentTimeMillis()
      val entries = store.entries(now).toMutableList()
      val taken = LiveModel.takenOver(entries, next)
      for (key in taken) entries.removeAll { it.key == key }
      val old = entries.firstOrNull { it.key == next.key }
      val merged = LiveModel.merge(old, next) ?: return
      entries.removeAll { it.key == next.key }
      val gone = LiveModel.expired(merged, now)
      if (!gone) entries.add(merged)
      changed(context, store, entries, if (gone) null else merged, if (gone) taken + merged.key else taken)
    }
  }

  /** The key of the entry it changed; null when none. */
  fun fromPush(context: Context, payload: PushPayload, push: PushStore): String? {
    synchronized(lock) {
      val store = LiveStore(context)
      val now = System.currentTimeMillis()
      val entries = store.entries(now).toMutableList()
      val next = LiveModel.fromPush(payload, push.via, store.labels, entries, now) ?: return null
      val merged = LiveModel.merge(entries.firstOrNull { it.key == next.key }, next) ?: return null
      entries.removeAll { it.key == next.key }
      entries.add(merged)
      changed(context, store, entries, merged, emptyList())
      return merged.key
    }
  }

  fun entries(context: Context): List<LiveEntry> = synchronized(lock) { LiveStore(context).entries() }

  /** Drop what is due to go, here and in the widget. */
  fun sweep(context: Context) {
    synchronized(lock) {
      val store = LiveStore(context)
      val now = System.currentTimeMillis()
      val (gone, kept) = store.all().partition { LiveModel.expired(it, now) }
      if (gone.isEmpty()) tellWidget(context, kept) else changed(context, store, kept, null, gone.map { it.key })
    }
  }

  fun end(context: Context, key: String) {
    synchronized(lock) {
      val store = LiveStore(context)
      val entries = store.entries().filter { it.key != key }
      changed(context, store, entries, null, listOf(key))
    }
  }

  fun setEnabled(context: Context, on: Boolean) {
    synchronized(lock) {
      val store = LiveStore(context)
      store.enabled = on
      val entries = store.entries()
      if (on) {
        show(context, store, LiveModel.plan(store.combined, entries, null, emptyList(), store.labels, everything = true))
      } else {
        for (e in entries) cancel(context, e.key)
        cancel(context, LiveModel.SUMMARY_KEY)
        store.combined = false
      }
    }
  }

  /** Post them all again as they are (after a reply, so its field stops waiting). */
  fun refresh(context: Context) {
    synchronized(lock) {
      val store = LiveStore(context)
      show(context, store, LiveModel.plan(store.combined, store.entries(), null, emptyList(), store.labels, everything = true))
    }
  }

  fun recolor(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return
    synchronized(lock) {
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      val showing = manager.activeNotifications.mapNotNull { it.tag }.filter { it.startsWith(TAG_PREFIX) }.map { it.removePrefix(TAG_PREFIX) }.toSet()
      if (showing.isEmpty()) return
      val store = LiveStore(context)
      show(context, store, LiveModel.repaint(store.combined, store.entries(), showing, store.labels))
    }
  }

  /** The reply typed in an Answer's field, when `intent` (the one that opened the app) carries one. */
  fun takeReply(context: Context, intent: Intent?) {
    if (intent == null) return
    val data = intent.data ?: return
    if (data.getQueryParameter("answer") != "reply") return
    val results = RemoteInput.getResultsFromIntent(intent) ?: return
    val text = results.getCharSequence(LiveReplies.KEY)
    // The activity keeps its intent: read it once.
    intent.clipData = null
    if (LiveReplies.keep(data.getQueryParameter("question"), text, System.currentTimeMillis())) refresh(context)
  }

  fun canPromote(): Boolean = Build.VERSION.SDK_INT >= BAKLAVA

  fun promoted(context: Context): Boolean {
    if (!canPromote()) return false
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    return try {
      manager.canPostPromotedNotifications()
    } catch (_: Exception) {
      false
    }
  }

  fun settingsIntent(context: Context): Intent {
    val pkg = context.packageName
    return when {
      canPromote() -> Intent(Settings.ACTION_APP_NOTIFICATION_PROMOTION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, pkg)
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.O -> {
        channel(context, LiveStore(context))
        Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, pkg).putExtra(Settings.EXTRA_CHANNEL_ID, CHANNEL_ID)
      }
      else -> Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", pkg, null))
    }
  }

  private fun changed(context: Context, store: LiveStore, entries: List<LiveEntry>, shown: LiveEntry?, ended: List<String>) {
    val push = PushStore(context)
    store.save(entries) { linkOf(it, it.actions.indexOf(LiveAction.OPEN), push.scheme)?.toString() }
    show(context, store, LiveModel.plan(store.combined, entries, shown?.key, ended, store.labels))
    tellWidget(context, entries)
  }

  private fun show(context: Context, store: LiveStore, plan: LivePlan) {
    for (key in plan.cancel) cancel(context, key)
    if (plan.cancelSummary) cancel(context, LiveModel.SUMMARY_KEY)
    store.combined = plan.combined
    plan.summary?.let { postSummary(context, it, store) }
    for (e in plan.post) post(context, e, store)
  }

  private fun allowed(context: Context, manager: NotificationManager): Boolean {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
      context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
    ) {
      return false
    }
    return Build.VERSION.SDK_INT < Build.VERSION_CODES.N || manager.areNotificationsEnabled()
  }

  private fun channel(context: Context, store: LiveStore) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    val labels = store.labels
    val existing = manager.getNotificationChannel(CHANNEL_ID)
    // Made once; later only its name and description follow the app's language.
    val channel = existing ?: NotificationChannel(CHANNEL_ID, labels.channel, NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) }
    channel.name = labels.channel
    channel.description = labels.channelDescription
    manager.createNotificationChannel(channel)
  }

  private fun post(context: Context, e: LiveEntry, store: LiveStore) {
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (!store.enabled || !allowed(context, manager)) return
    val now = System.currentTimeMillis()
    if (LiveModel.expired(e, now)) {
      cancel(context, e.key)
      return
    }
    channel(context, store)
    val labels = store.labels
    val push = PushStore(context)
    val builder = newBuilder(context)
    builder
      .setSmallIcon(PushNotifier.smallIcon(context))
      .setContentTitle(e.title)
      .setContentText(e.text)
      .setOngoing(e.ongoing)
      .setAutoCancel(!e.ongoing)
      .setOnlyAlertOnce(true)
      .setShowWhen(true)
      .setWhen(e.at)
      .setCategory(if (e.hasProgress) Notification.CATEGORY_PROGRESS else Notification.CATEGORY_STATUS)
    PushNotifier.color(context, push)?.let { builder.setColor(it) }
    // On a locked screen show only the state, never the session's title or machine.
    builder.setVisibility(Notification.VISIBILITY_PRIVATE)
    builder.setPublicVersion(publicVersion(context, push, e.chip, e.ongoing, e.at))
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) builder.setTimeoutAfter(LiveModel.remainingMs(e, now).coerceAtLeast(1))
    if (Build.VERSION.SDK_INT >= BAKLAVA) {
      builder.setShortCriticalText(e.chip)
      builder.addExtras(promotion(LiveModel.promotes(e)))
      if (e.hasProgress) {
        builder.setStyle(progressStyle(e, PushNotifier.accent(context, push)))
      } else {
        builder.setStyle(Notification.BigTextStyle().bigText(e.text))
      }
    } else {
      builder.setSubText(e.chip)
      if (e.hasProgress) builder.setProgress(e.total, e.done, false) else builder.setStyle(Notification.BigTextStyle().bigText(e.text))
    }
    activity(context, e, e.actions.indexOf(LiveAction.OPEN), push.scheme)?.let { builder.setContentIntent(it) }
    addActions(context, builder, e, labels, push.scheme)
    manager.notify(TAG_PREFIX + e.key, 0, builder.build())
  }

  private fun postSummary(context: Context, s: LiveSummary, store: LiveStore) {
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (!store.enabled || !allowed(context, manager)) return
    channel(context, store)
    val labels = store.labels
    val push = PushStore(context)
    val card = if (Build.VERSION.SDK_INT >= BAKLAVA && s.promoted) s.card else null
    val bar = if (card != null) card.progress else s.progress
    val builder = newBuilder(context)
    builder
      .setSmallIcon(PushNotifier.smallIcon(context))
      .setContentTitle(card?.title ?: s.title)
      .setContentText(card?.text ?: s.text)
      .setOngoing(true)
      .setAutoCancel(false)
      .setOnlyAlertOnce(true)
      .setShowWhen(true)
      .setWhen(s.at)
      .setCategory(if (bar != null) Notification.CATEGORY_PROGRESS else Notification.CATEGORY_STATUS)
    PushNotifier.color(context, push)?.let { builder.setColor(it) }
    builder.setVisibility(Notification.VISIBILITY_PRIVATE)
    builder.setPublicVersion(publicVersion(context, push, s.chip, true, s.at))
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) builder.setTimeoutAfter((s.endsAt - System.currentTimeMillis()).coerceAtLeast(1))
    if (Build.VERSION.SDK_INT >= BAKLAVA) {
      builder.setShortCriticalText(card?.chip ?: s.chip)
      builder.addExtras(promotion(s.promoted))
    } else {
      builder.setSubText(s.chip)
    }
    if (Build.VERSION.SDK_INT >= BAKLAVA && card != null && bar != null) {
      builder.setStyle(progressStyle(bar, PushNotifier.accent(context, push)))
    } else {
      builder.setStyle(Notification.BigTextStyle().bigText(card?.expanded ?: linesText(s)))
      bar?.let { builder.setProgress(it.total, it.done, false) }
    }
    val target = card?.lead ?: s.target
    if (target != null) {
      activity(context, target, target.actions.indexOf(LiveAction.OPEN), push.scheme)?.let { builder.setContentIntent(it) }
      addActions(context, builder, target, labels, push.scheme, card?.actions ?: target.actions)
    } else {
      launch(context)?.let {
        builder.setContentIntent(it)
        builder.addAction(Notification.Action.Builder(null as Icon?, labels.open, it).build())
      }
    }
    manager.notify(TAG_PREFIX + LiveModel.SUMMARY_KEY, 0, builder.build())
  }

  /** The summary's lines ([LiveModel.expandedText]), the project headers bold where the system keeps it (it drops the styling of an ordinary big text). */
  private fun linesText(s: LiveSummary): CharSequence {
    val text = SpannableStringBuilder(LiveModel.expandedText(s))
    var start = s.text.length + 1
    for ((index, line) in s.lines.withIndex()) {
      if (index in s.headers) text.setSpan(StyleSpan(android.graphics.Typeface.BOLD), start, start + line.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
      start += line.length + 1
    }
    return text
  }

  @TargetApi(BAKLAVA)
  private fun progressStyle(e: LiveEntry, color: Int?): Notification.ProgressStyle {
    val segment = Notification.ProgressStyle.Segment(e.total)
    color?.let { segment.setColor(it) }
    return Notification.ProgressStyle().setProgressSegments(listOf(segment)).setProgress(e.done)
  }

  private fun promotion(promoted: Boolean): Bundle {
    val extras = Bundle()
    for ((name, value) in LiveModel.promotionExtras(promoted)) extras.putBoolean(name, value)
    return extras
  }

  private fun newBuilder(context: Context): Notification.Builder =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(context, CHANNEL_ID)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(context).setPriority(Notification.PRIORITY_LOW)
    }

  private fun publicVersion(context: Context, push: PushStore, chip: String, ongoing: Boolean, at: Long): Notification {
    val public = newBuilder(context)
    public
      .setSmallIcon(PushNotifier.smallIcon(context))
      .setContentTitle(chip)
      .setOngoing(ongoing)
      .setShowWhen(true)
      .setWhen(at)
    PushNotifier.color(context, push)?.let { public.setColor(it) }
    return public.build()
  }

  private fun addActions(context: Context, builder: Notification.Builder, e: LiveEntry, labels: LiveLabels, scheme: String, actions: List<LiveAction> = e.actions) {
    for (action in actions) {
      val index = e.actions.indexOf(action)
      val label =
        when (action) {
          LiveAction.OPEN -> labels.open
          LiveAction.APPROVE -> labels.approve
          LiveAction.DENY -> labels.deny
          LiveAction.ANSWER, LiveAction.REPLY -> labels.answer
        }
      val reply = action == LiveAction.REPLY
      val intent = activity(context, e, index, scheme, mutable = reply) ?: continue
      val button = Notification.Action.Builder(null as Icon?, label, intent)
      if (action == LiveAction.APPROVE && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) button.setAuthenticationRequired(true)
      if (reply) button.addRemoteInput(RemoteInput.Builder(LiveReplies.KEY).setLabel(labels.replyHint).build())
      builder.addAction(button.build())
    }
  }

  private fun launch(context: Context): PendingIntent? {
    val intent = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0)
    return PendingIntent.getActivity(context, (TAG_PREFIX + LiveModel.SUMMARY_KEY + "|open").hashCode(), intent, flags)
  }

  private fun cancel(context: Context, key: String) {
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    manager.cancel(TAG_PREFIX + key, 0)
  }

  private fun linkOf(e: LiveEntry, index: Int, scheme: String): Uri? {
    e.links.getOrNull(index)?.let { text ->
      val uri = Uri.parse(text)
      if (uri.scheme == scheme) return uri
    }
    val via = e.via ?: return null
    val hub = e.hub ?: return null
    val link = Uri.Builder().scheme(scheme).authority("push").appendQueryParameter("via", via).appendQueryParameter("machine", hub)
    link.appendQueryParameter("session", e.session).appendQueryParameter("title", e.title)
    val answer = e.actions.getOrNull(index)?.answer
    if (answer != null && !e.question.isNullOrEmpty()) link.appendQueryParameter("answer", answer).appendQueryParameter("question", e.question)
    return link.build()
  }

  private fun activity(context: Context, e: LiveEntry, index: Int, scheme: String, mutable: Boolean = false): PendingIntent? {
    val link = linkOf(e, index, scheme)
    val answer = e.actions.getOrNull(index)?.answer
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
    // Explicit by component, not only package: a mutable reply intent can't be redirected.
    val intent = (if (link != null) Intent(Intent.ACTION_VIEW, link).setPackage(context.packageName).apply { launch?.component?.let { component = it } } else launch) ?: return null
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    val access =
      when {
        mutable && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S -> PendingIntent.FLAG_MUTABLE
        mutable -> 0
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.M -> PendingIntent.FLAG_IMMUTABLE
        else -> 0
      }
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or access
    return PendingIntent.getActivity(context, (TAG_PREFIX + e.key + "|" + (answer ?: "open")).hashCode(), intent, flags)
  }

  private fun tellWidget(context: Context, entries: List<LiveEntry>) {
    context.sendBroadcast(Intent(LiveStore.ACTION_CHANGED).setPackage(context.packageName))
    val due = entries.minOfOrNull { LiveModel.endsAt(it) } ?: return
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0)
    val later = PendingIntent.getBroadcast(context, SWEEP_REQUEST, Intent(context, LiveSweepReceiver::class.java), flags)
    val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    // Inexact: no exact-alarm permission; the widget drops what has expired whenever it draws.
    alarms.set(AlarmManager.RTC, due, later)
  }

  private const val SWEEP_REQUEST = 0x11e
}
