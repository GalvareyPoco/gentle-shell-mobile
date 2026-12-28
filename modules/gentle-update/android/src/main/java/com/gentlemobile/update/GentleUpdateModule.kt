package com.gentlemobile.update

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.concurrent.Executors

class GentleUpdateModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  private val worker = Executors.newSingleThreadExecutor()
  private val packages by lazy { Packages(context) }
  private val sessions by lazy { InstallSessions(context) }
  private val updater by lazy {
    val folder = File(context.noBackupFilesDir, "app-update").apply { mkdirs() }
    Updater(folder, HttpsWeb, { folder.usableSpace }, SystemClock::elapsedRealtime, packages::read, packages::installed, sessions)
  }

  @Volatile private var inFront = true
  @Volatile private var waiting: Intent? = null

  override fun definition() = ModuleDefinition {
    Name("GentleUpdate")

    Events("onProgress")

    Function("installed") {
      val app = packages.installed()
      mapOf(
        "version" to (app.versionName ?: ""),
        "certificates" to app.certificates.toList(),
        "abis" to phone(),
      )
    }

    AsyncFunction("clean") { version: String?, abi: String?, size: Double?, sha256: String?, promise: Promise ->
      later(promise, false) {
        val keep = if (version != null && abi != null && size != null && sha256 != null) runCatching { Release.of(version, abi, size, sha256, phone()) }.getOrNull() else null
        updater.clean(keep)
      }
    }

    AsyncFunction("download") { version: String, abi: String, size: Double, sha256: String, promise: Promise ->
      val run = try {
        updater.download(Release.of(version, abi, size, sha256, phone())) { done -> runCatching { sendEvent("onProgress", mapOf("done" to done.toDouble())) } }
      } catch (e: Exception) {
        promise.resolve((e as? Refused)?.reason ?: "failed")
        return@AsyncFunction
      }
      later(promise, "failed", run)
    }

    AsyncFunction("cancel") {
      updater.cancel()
    }

    Function("canInstall") {
      canInstall()
    }

    AsyncFunction("askToAllow") {
      askToAllow()
    }

    AsyncFunction("prepare") { version: String, abi: String, size: Double, sha256: String, promise: Promise ->
      later(promise, "failed") {
        try {
          val release = Release.of(version, abi, size, sha256, phone())
          if (canInstall()) updater.prepare(release) else "permission"
        } catch (e: Refused) {
          e.reason
        }
      }
    }

    AsyncFunction("confirm") { promise: Promise ->
      if (canInstall()) {
        sessions.confirm(::show) { reason ->
          waiting = null
          promise.resolve(reason)
        }
      } else {
        promise.resolve("permission")
      }
    }

    OnActivityEntersForeground {
      inFront = true
      waiting?.let(::show)
    }

    OnActivityEntersBackground {
      inFront = false
    }

    OnDestroy {
      runCatching { updater.cancel() }
      worker.shutdown()
    }
  }

  private fun phone(): List<String> = Build.SUPPORTED_ABIS.toList()

  private fun later(promise: Promise, otherwise: Any, work: () -> Any) {
    val run = { promise.resolve(runCatching(work).getOrDefault(otherwise)) }
    if (runCatching { worker.execute(run) }.isFailure) promise.resolve(otherwise)
  }

  private fun canInstall(): Boolean = Build.VERSION.SDK_INT < Build.VERSION_CODES.O || context.packageManager.canRequestPackageInstalls()

  private fun askToAllow(): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true
    val screen = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
    return runCatching { appContext.currentActivity!!.startActivity(screen) }.isSuccess
  }

  private fun show(confirmation: Intent) {
    val activity = appContext.currentActivity
    waiting = confirmation
    if (activity == null || !inFront) return
    waiting = null
    activity.runOnUiThread { runCatching { activity.startActivity(confirmation) }.onFailure { waiting = confirmation } }
  }
}
