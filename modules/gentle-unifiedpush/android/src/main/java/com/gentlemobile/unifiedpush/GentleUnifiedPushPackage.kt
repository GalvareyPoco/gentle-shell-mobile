package com.gentlemobile.unifiedpush

import android.app.Activity
import android.app.Application
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener

private fun linkOf(intent: Intent?): String? = intent?.takeIf { it.action == Intent.ACTION_VIEW }?.dataString

class GentleUnifiedPushPackage : Package {
  override fun createApplicationLifecycleListeners(context: Context): List<ApplicationLifecycleListener> = listOf(
    object : ApplicationLifecycleListener {
      override fun onCreate(application: Application) = application.registerActivityLifecycleCallbacks(LaunchWatch)
    },
  )

  override fun createReactActivityLifecycleListeners(activityContext: Context): List<ReactActivityLifecycleListener> = listOf(
    object : ReactActivityLifecycleListener {
      override fun onNewIntent(intent: Intent?): Boolean {
        LiveNotifier.takeReply(activityContext, intent)
        LaunchLink.current.came(linkOf(intent))
        return false
      }
    },
  )
}

private object LaunchWatch : Application.ActivityLifecycleCallbacks {
  private val saysRestored = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q

  override fun onActivityPreCreated(activity: Activity, savedInstanceState: Bundle?) {
    created(activity, savedInstanceState != null)
  }

  override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {
    if (!saysRestored) created(activity, false)
  }

  private fun created(activity: Activity, restored: Boolean) {
    if (activity.javaClass.name == "${activity.packageName}.MainActivity") LaunchLink.current.created(linkOf(activity.intent), restored)
  }

  override fun onActivityStarted(activity: Activity) = Unit
  override fun onActivityResumed(activity: Activity) = Unit
  override fun onActivityPaused(activity: Activity) = Unit
  override fun onActivityStopped(activity: Activity) = Unit
  override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit
  override fun onActivityDestroyed(activity: Activity) = Unit
}
