package com.gentlemobile.unifiedpush

import android.Manifest
import android.annotation.TargetApi
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.RemoteInput
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.provider.Settings
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.style.StyleSpan

object LiveNotifier {
  const val CHANNEL_ID = "agent_activity"
  private const val TAG_PREFIX = "live:"
  private const val SLOT_ID = 0x11e
  private const val PACE_MS = 1_000L
  private const val BAKLAVA = 36
  private val lock = Any()
  private val pace = LivePace(PACE_MS)
  private var service: Service? = null
  private var holding = false
  private var linger: LiveLinger? = null
  private var watch = 0

  @Volatile
  var inFront = false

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
        show(context, store, entries, LiveModel.plan(store.combined, entries, null, emptyList(), store.labels, everything = true))
      } else {
        for (e in entries) cancel(context, e.key)
        clearSlot(context)
        store.combined = false
      }
    }
  }

  fun setBackground(context: Context, on: Boolean) {
    synchronized(lock) {
      LiveStore(context).background = on
      if (!on) letGo(context)
    }
  }

  fun hold(context: Context, on: Boolean): Boolean {
    synchronized(lock) {
      val may = on && if (service != null) permitted(context) else holdable(context)
      if (!may) {
        letGo(context)
        return false
      }
      if (service != null) return true
      holding =
        try {
          context.startService(Intent(context, LiveService::class.java)) != null
        } catch (_: RuntimeException) {
          false
        }
      return holding
    }
  }

  fun adopt(started: Service) {
    val taken =
      synchronized(lock) {
        if (service === started) return
        val card = if (holding && holdable(started)) slotCard(started, LiveStore(started)) else null
        val foreground = card != null && startForeground(started, card)
        if (foreground) service = started else release(remove = false)
        foreground
      }
    if (taken) return
    started.stopSelf()
    tellDropped()
  }

  fun leave(ending: Service) {
    synchronized(lock) {
      if (service !== ending) return
      letGo(ending)
    }
    tellDropped()
  }

  private fun permitted(context: Context): Boolean {
    val store = LiveStore(context)
    return LiveHold.permitted(store.enabled, store.background, visible(context))
  }

  private fun letGo(context: Context) {
    val rest = linger
    if (rest == null) {
      release(remove = false)
      return
    }
    val store = LiveStore(context)
    release(remove = true)
    removeSlot(context)
    ownAgain(context, store, store.entries(), rest)
  }

  private fun ownAgain(context: Context, store: LiveStore, entries: List<LiveEntry>, rest: LiveLinger) {
    if (LiveHold.over(rest, SystemClock.elapsedRealtime())) return
    entries.firstOrNull { it.key == rest.key && !it.ongoing }?.let { post(context, it, store) }
  }

  private fun watchRest(context: Context, rest: LiveLinger) {
    val turn = ++watch
    LiveWaker.later(LiveHold.nextCheck(rest, SystemClock.elapsedRealtime())) { checkRest(context, turn) }
  }

  private fun checkRest(context: Context, turn: Int) {
    synchronized(lock) {
      val rest = linger ?: return
      if (turn != watch) return
      if (!LiveHold.over(rest, SystemClock.elapsedRealtime())) {
        watchRest(context, rest)
        return
      }
      letGo(context)
    }
    tellDropped()
  }

  private fun holdable(context: Context): Boolean {
    val store = LiveStore(context)
    return LiveHold.wanted(store.enabled, store.background, visible(context), store.entries())
  }

  private fun startForeground(started: Service, card: Notification): Boolean =
    try {
      started.startForeground(SLOT_ID, card)
      true
    } catch (_: RuntimeException) {
      false
    }

  private fun release(remove: Boolean) {
    holding = false
    linger = null
    val held = service ?: return
    service = null
    held.stopForeground(if (remove) Service.STOP_FOREGROUND_REMOVE else Service.STOP_FOREGROUND_DETACH)
    held.stopSelf()
  }

  private fun drop(remove: Boolean) {
    if (service == null) return
    release(remove)
    tellDropped()
  }

  private fun tellDropped() = GentleUnifiedPushModule.emit("onLiveHold", mapOf("on" to false))

  fun refresh(context: Context) {
    synchronized(lock) {
      val store = LiveStore(context)
      val entries = store.entries()
      show(context, store, entries, LiveModel.plan(store.combined, entries, null, emptyList(), store.labels, everything = true))
    }
  }

  fun recolor(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return
    synchronized(lock) {
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      val active = manager.activeNotifications
      val tags = active.mapNotNull { it.tag }.filter { it.startsWith(TAG_PREFIX) }.map { it.removePrefix(TAG_PREFIX) }.toSet()
      val store = LiveStore(context)
      val entries = store.entries()
      val slot = active.any { it.tag == null && it.id == SLOT_ID }
      if (slot && linger != null) postSlot(context, store)
      val showing = LiveModel.showing(tags, slot, store.combined, entries)
      if (showing.isEmpty()) return
      draw(context, store, LiveModel.repaint(store.combined, entries, showing, store.labels))
    }
  }

  fun takeReply(context: Context, intent: Intent?) {
    if (intent == null) return
    val data = intent.data ?: return
    if (data.getQueryParameter("answer") != "reply") return
    val results = RemoteInput.getResultsFromIntent(intent) ?: return
    val text = results.getCharSequence(LiveReplies.KEY)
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
    show(context, store, entries, LiveModel.plan(store.combined, entries, shown?.key, ended, store.labels), shown)
    tellWidget(context, entries)
  }

  private fun show(context: Context, store: LiveStore, entries: List<LiveEntry>, plan: LivePlan, shown: LiveEntry? = null) {
    val was = linger
    val rest = LiveHold.linger(was, service != null, entries, shown, System.currentTimeMillis(), SystemClock.elapsedRealtime(), store.labels.keepMs)
    linger = rest
    draw(context, store, plan)
    if (was == null && rest != null) watchRest(context.applicationContext, rest)
    if (was != null && rest == null && !plan.combined) ownAgain(context, store, entries, was)
  }

  private fun draw(context: Context, store: LiveStore, plan: LivePlan) {
    for (key in plan.cancel) cancel(context, key)
    store.combined = plan.combined
    for (e in plan.post) if (e.ongoing || e.key == linger?.key) cancel(context, e.key) else post(context, e, store)
    when (plan.slot) {
      LiveSlot.POST -> postSlot(context, store)
      LiveSlot.CLEAR -> if (linger != null) postSlot(context, store) else clearSlot(context)
      LiveSlot.KEEP -> Unit
    }
  }

  private fun postSlot(context: Context, store: LiveStore) {
    val app = context.applicationContext
    when (val wait = pace.ask(SystemClock.elapsedRealtime(), slow = service != null && !inFront)) {
      LivePace.NOW -> drawSlot(app, store)
      LivePace.ALREADY -> Unit
      else -> LiveWaker.later(wait) { catchUp(app) }
    }
  }

  private fun catchUp(context: Context) {
    synchronized(lock) {
      pace.caughtUp(SystemClock.elapsedRealtime())
      drawSlot(context, LiveStore(context))
    }
  }

  private fun drawSlot(context: Context, store: LiveStore) {
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (!store.enabled || !allowed(context, manager)) {
      val held = service != null
      letGo(context)
      if (held) tellDropped()
      return
    }
    val card = slotCard(context, store) ?: return
    cancel(context, LiveModel.SUMMARY_KEY)
    manager.notify(SLOT_ID, card)
  }

  private fun slotCard(context: Context, store: LiveStore): Notification? {
    val entries = store.entries()
    val summary = LiveModel.summary(entries, store.labels)
    val active = LiveModel.alone(entries)
    val card =
      when {
        summary != null -> summaryCard(context, summary, store)
        active != null -> entryCard(context, active, store)
        else -> linger?.let { restCard(context, LiveModel.resting(entries, it.key), store) }
      }
    if (card != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) card.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
    return card?.build()
  }

  private fun restCard(context: Context, last: LiveEntry?, store: LiveStore): Notification.Builder {
    if (last != null) return entryCard(context, last, store).setAutoCancel(false)
    channel(context, store)
    val push = PushStore(context)
    val color = PushNotifier.color(context, push)
    val now = System.currentTimeMillis()
    val builder = newBuilder(context)
    builder
      .setSmallIcon(PushNotifier.smallIcon(context))
      .setContentTitle(store.labels.resting)
      .setOnlyAlertOnce(true)
      .setShowWhen(false)
      .setCategory(Notification.CATEGORY_STATUS)
      .setVisibility(Notification.VISIBILITY_PRIVATE)
      .setPublicVersion(publicVersion(context, color, store.labels.resting, false, now))
    color?.let { builder.setColor(it) }
    launch(context)?.let { builder.setContentIntent(it) }
    return builder
  }

  private fun clearSlot(context: Context) {
    drop(remove = true)
    removeSlot(context)
  }

  private fun removeSlot(context: Context) {
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    manager.cancel(SLOT_ID)
    cancel(context, LiveModel.SUMMARY_KEY)
  }

  private fun visible(context: Context): Boolean {
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (!allowed(context, manager)) return false
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true
    return manager.getNotificationChannel(CHANNEL_ID)?.importance != NotificationManager.IMPORTANCE_NONE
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
    manager.notify(TAG_PREFIX + e.key, 0, entryCard(context, e, store).build())
  }

  private fun entryCard(context: Context, e: LiveEntry, store: LiveStore): Notification.Builder {
    val now = System.currentTimeMillis()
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
    val color = PushNotifier.color(context, push)
    color?.let { builder.setColor(it) }
    builder.setVisibility(Notification.VISIBILITY_PRIVATE)
    builder.setPublicVersion(publicVersion(context, color, e.chip, e.ongoing, e.at))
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
    return builder
  }

  private fun summaryCard(context: Context, s: LiveSummary, store: LiveStore): Notification.Builder {
    channel(context, store)
    val labels = store.labels
    val push = PushStore(context)
    val card = if (Build.VERSION.SDK_INT >= BAKLAVA && s.promoted) s.card else null
    val color = card?.accent ?: PushNotifier.color(context, push)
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
      .setCategory(if (card != null || s.progress != null) Notification.CATEGORY_PROGRESS else Notification.CATEGORY_STATUS)
    color?.let { builder.setColor(it) }
    builder.setVisibility(Notification.VISIBILITY_PRIVATE)
    builder.setPublicVersion(publicVersion(context, color, s.chip, true, s.at))
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) builder.setTimeoutAfter((s.endsAt - System.currentTimeMillis()).coerceAtLeast(1))
    if (Build.VERSION.SDK_INT >= BAKLAVA) {
      builder.setShortCriticalText(card?.chip ?: s.chip)
      builder.addExtras(promotion(s.promoted))
    } else {
      builder.setSubText(s.chip)
    }
    if (Build.VERSION.SDK_INT >= BAKLAVA && card != null) {
      builder.setStyle(sessionsStyle(card.segments, PushNotifier.accent(context, push)))
    } else {
      builder.setStyle(Notification.BigTextStyle().bigText(linesText(s)))
      s.progress?.let { builder.setProgress(it.total, it.done, false) }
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
    return builder
  }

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

  @TargetApi(BAKLAVA)
  private fun sessionsStyle(segments: List<LiveSegment>, accent: Int?): Notification.ProgressStyle {
    val drawn = segments.map { s ->
      val segment = Notification.ProgressStyle.Segment(s.length)
      (s.color ?: accent)?.let { segment.setColor(it) }
      segment
    }
    return Notification.ProgressStyle().setProgressSegments(drawn).setStyledByProgress(false).setProgress(segments.sumOf { it.length })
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

  private fun publicVersion(context: Context, color: Int?, chip: String, ongoing: Boolean, at: Long): Notification {
    val public = newBuilder(context)
    public
      .setSmallIcon(PushNotifier.smallIcon(context))
      .setContentTitle(chip)
      .setOngoing(ongoing)
      .setShowWhen(true)
      .setWhen(at)
    color?.let { public.setColor(it) }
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
    alarms.set(AlarmManager.RTC, due, later)
  }

  private const val SWEEP_REQUEST = 0x11e
}
