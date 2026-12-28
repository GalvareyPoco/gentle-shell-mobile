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
import java.util.concurrent.RejectedExecutionException

class GentleUpdateModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  private val worker = Executors.newSingleThreadExecutor()
  private val packages by lazy { Packages(context) }
  private val lazySessions = lazy { InstallSessions(context, ::show) }
  private val sessions by lazySessions
  private val lazyUpdater = lazy {
    val folder = File(context.noBackupFilesDir, "app-update").apply { mkdirs() }
    Updater(folder, HttpsWeb, { folder.usableSpace }, SystemClock::elapsedRealtime, packages::read, packages::installed, sessions, ::warn)
  }
  private val updater by lazyUpdater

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
        val keep = if (version != null && abi != null && size != null && sha256 != null) releaseOrNull(version, abi, size, sha256) else null
        updater.clean(keep)
      }
    }

    AsyncFunction("download") { version: String, abi: String, size: Double, sha256: String, promise: Promise ->
      val run = try {
        updater.download(Release.of(version, abi, size, sha256, phone())) { done -> tell(done) }
      } catch (e: Exception) {
        if (e !is Refused) warn("download", e)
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
      if (canInstall()) sessions.confirm { reason -> promise.resolve(reason) } else promise.resolve("permission")
    }

    OnActivityEntersForeground {
      if (lazySessions.isInitialized()) sessions.confirmation.front()
    }

    OnActivityEntersBackground {
      if (lazySessions.isInitialized()) sessions.confirmation.away()
    }

    OnDestroy {
      if (lazyUpdater.isInitialized()) updater.cancel()
      worker.shutdown()
    }
  }

  private fun phone(): List<String> = Build.SUPPORTED_ABIS.toList()

  private fun releaseOrNull(version: String, abi: String, size: Double, sha256: String): Release? =
    try {
      Release.of(version, abi, size, sha256, phone())
    } catch (_: Refused) {
      null
    }

  private fun tell(done: Long) {
    try {
      sendEvent("onProgress", mapOf("done" to done.toDouble()))
    } catch (e: Exception) {
      warn("progress", e)
    }
  }

  private fun later(promise: Promise, otherwise: Any, work: () -> Any) {
    try {
      worker.execute { promise.resolve(runCatching(work).onFailure { warn("worker", it) }.getOrDefault(otherwise)) }
    } catch (e: RejectedExecutionException) {
      warn("worker", e)
      promise.resolve(otherwise)
    }
  }

  private fun canInstall(): Boolean = Build.VERSION.SDK_INT < Build.VERSION_CODES.O || context.packageManager.canRequestPackageInstalls()

  private fun askToAllow(): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true
    val screen = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
    return show(screen)
  }

  private fun show(screen: Intent): Boolean {
    val activity = appContext.currentActivity ?: return false
    return try {
      activity.startActivity(screen)
      true
    } catch (e: Exception) {
      warn("screen", e)
      false
    }
  }
}
