package com.gentlemobile.unifiedpush

import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.unifiedpush.android.connector.UnifiedPush

class GentleUnifiedPushModule : Module() {
  private val context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("GentleUnifiedPush")

    Events("onEndpoint", "onUnregistered", "onFailed", "onLivePush", "onLiveHold", "onLiveWake")

    OnCreate {
      current = this@GentleUnifiedPushModule
      appContext.reactContext?.let { ctx -> LiveNotifier.takeReply(ctx, appContext.currentActivity?.intent) }
    }

    OnNewIntent { intent ->
      appContext.reactContext?.let { ctx -> LiveNotifier.takeReply(ctx, intent) }
    }

    OnDestroy {
      if (current === this@GentleUnifiedPushModule) current = null
    }

    Function("takeLaunchLink") {
      LaunchLink.current.take()
    }

    AsyncFunction("distributors") { ->
      val pm = context.packageManager
      UnifiedPush.getDistributors(context)
        .filter { it != context.packageName }
        .map { id ->
          val app =
            try {
              @Suppress("DEPRECATION")
              pm.getApplicationInfo(id, 0)
            } catch (_: PackageManager.NameNotFoundException) {
              null
            }
          mapOf(
            "id" to id,
            "label" to (app?.let { pm.getApplicationLabel(it).toString() } ?: id),
            "stopped" to (app != null && (app.flags and ApplicationInfo.FLAG_STOPPED) != 0),
          )
        }
    }

    AsyncFunction("state") { ->
      val store = PushStore(context)
      val keys = PushKeys.load(context)
      val distributor = UnifiedPush.getDistributor(context)?.takeIf { it.isNotEmpty() }
      mapOf(
        "distributor" to distributor,
        "endpoint" to (if (store.registered) store.endpoint else null),
        "keys" to keys?.let { mapOf("p256dh" to it.p256dh(), "auth" to it.authText()) },
      )
    }

    AsyncFunction("register") { distributor: String, via: String ->
      if (distributor !in UnifiedPush.getDistributors(context)) throw IllegalArgumentException("Unknown distributor: $distributor")
      if (via.isEmpty() || via.length > 512) throw IllegalArgumentException("Bad machine id")
      val store = PushStore(context)
      PushKeys.loadOrCreate(context)
      store.via = via
      store.registered = true
      UnifiedPush.saveDistributor(context, distributor)
      UnifiedPush.registerApp(context)
    }

    AsyncFunction("unregister") { ->
      val store = PushStore(context)
      store.registered = false
      store.endpoint = null
      try {
        UnifiedPush.unregisterApp(context)
      } finally {
        PushKeys.reset(context)
      }
    }

    AsyncFunction("setLook") { color: String, accent: String, channel: String, channelDescription: String, scheme: String ->
      if (PushStore(context).setLook(color, accent, channel, channelDescription, scheme)) LiveNotifier.recolor(context)
    }

    Function("wasShown") { key: String ->
      PushStore(context).wasShown(key)
    }

    Function("markShown") { key: String ->
      PushStore(context).markShown(key)
    }

    AsyncFunction("liveState") { ->
      mapOf(
        "enabled" to LiveStore(context).enabled,
        "canPromote" to LiveNotifier.canPromote(),
        "promoted" to LiveNotifier.promoted(context),
        "background" to LiveStore(context).background,
      )
    }

    AsyncFunction("liveSetBackground") { on: Boolean ->
      LiveNotifier.setBackground(context, on)
    }

    AsyncFunction("liveHold") { on: Boolean ->
      LiveNotifier.hold(context, on)
    }

    AsyncFunction("liveWake") { ms: Double ->
      LiveWaker.wakeIn(ms)
    }

    AsyncFunction("liveSetEnabled") { on: Boolean ->
      LiveNotifier.setEnabled(context, on)
    }

    AsyncFunction("liveSetLabels") { labels: Map<String, Any?> ->
      if (LiveStore(context).setLabels(LiveLabels.of(labels)) && LiveNotifier.canPromote()) LiveNotifier.recolor(context)
    }

    AsyncFunction("liveUpdate") { notice: Map<String, Any?> ->
      val entry = LiveModel.fromApp(notice) ?: throw IllegalArgumentException("Not a live update")
      LiveNotifier.update(context, entry)
    }

    AsyncFunction("liveEnd") { key: String, lapsed: Boolean? ->
      LiveNotifier.end(context, key, lapsed == true)
    }

    AsyncFunction("liveEntries") { ->
      LiveNotifier.entries(context).map { LiveModel.listed(it) }
    }

    AsyncFunction("liveTakeReply") { questionId: String ->
      LiveNotifier.takeReply(context, appContext.currentActivity?.intent)
      LiveReplies.claim(questionId, System.currentTimeMillis(), LiveStore(context).labels.replyTtlMs)
    }

    AsyncFunction("liveOpenSettings") { ->
      val activity = appContext.currentActivity
      LivePages.open(LiveNotifier.settingsIntents(context)) { intent ->
        if (activity != null) {
          activity.startActivity(intent)
        } else {
          context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
      }
    }
  }

  companion object {
    @Volatile
    private var current: GentleUnifiedPushModule? = null

    fun emit(event: String, body: Map<String, Any?>) {
      val module = current ?: return
      try {
        module.sendEvent(event, body)
      } catch (_: Exception) {
      }
    }
  }
}
