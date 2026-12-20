// Switches the launcher activity-alias (and, on Android 13+, the splash theme) that
// plugins/withAppIcons.js declares per icon variant.

package com.gentlemobile.appicon

import android.content.ComponentName
import android.content.pm.PackageManager
import android.os.Build
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class GentleAppIconModule : Module() {
  private val context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private fun alias(id: String) = ComponentName(context.packageName, "${context.packageName}.Icon_$id")

  /** Whether the alias is enabled: as last set, else as the manifest declares it. */
  private fun enabled(id: String): Boolean {
    val pm = context.packageManager
    val component = alias(id)
    return when (pm.getComponentEnabledSetting(component)) {
      PackageManager.COMPONENT_ENABLED_STATE_ENABLED -> true
      PackageManager.COMPONENT_ENABLED_STATE_DEFAULT ->
        try {
          @Suppress("DEPRECATION")
          pm.getActivityInfo(component, PackageManager.MATCH_DISABLED_COMPONENTS).enabled
        } catch (_: PackageManager.NameNotFoundException) {
          false
        }
      else -> false
    }
  }

  override fun definition() = ModuleDefinition {
    Name("GentleAppIcon")

    AsyncFunction("current") { ids: List<String> ->
      ids.firstOrNull { enabled(it) }
    }

    AsyncFunction("setIcon") { id: String?, ids: List<String> ->
      val target = id ?: throw IllegalArgumentException("Android needs the variant's id")
      if (target !in ids) throw IllegalArgumentException("Unknown icon variant: $target")
      val pm = context.packageManager
      pm.setComponentEnabledSetting(alias(target), PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP)
      for (other in ids) {
        if (other != target) {
          pm.setComponentEnabledSetting(alias(other), PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP)
        }
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        val activity = appContext.currentActivity
        val res = context.resources
        val style = res.getIdentifier("Theme.App.SplashScreen.Icon_$target", "style", context.packageName)
          .takeIf { it != 0 }
          ?: res.getIdentifier("Theme_App_SplashScreen_Icon_$target", "style", context.packageName)
        if (activity != null && style != 0) {
          activity.runOnUiThread { activity.splashScreen.setSplashScreenTheme(style) }
        }
      }
    }
  }
}
