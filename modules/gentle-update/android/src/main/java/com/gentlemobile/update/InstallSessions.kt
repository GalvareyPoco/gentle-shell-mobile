package com.gentlemobile.update

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.os.Build
import java.io.OutputStream

internal fun reasonOf(status: Int): String = when (status) {
  PackageInstaller.STATUS_SUCCESS -> "installed"
  PackageInstaller.STATUS_FAILURE_ABORTED -> "cancelled"
  PackageInstaller.STATUS_FAILURE_BLOCKED -> "blocked"
  PackageInstaller.STATUS_FAILURE_CONFLICT -> "conflict"
  PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> "incompatible"
  PackageInstaller.STATUS_FAILURE_INVALID -> "invalid"
  PackageInstaller.STATUS_FAILURE_STORAGE -> "space"
  else -> "failed"
}

internal class InstallSessions(private val context: Context) : Sessions {
  private class Asked(val session: Int, val show: (Intent) -> Unit, val end: (String) -> Unit)

  private val installer get() = context.packageManager.packageInstaller
  private var written: Int? = null
  private var asked: Asked? = null

  init {
    hearing = ::hear
  }

  @Synchronized override fun forget() {
    written = null
    asked?.end?.invoke("cancelled")
    asked = null
    for (session in installer.mySessions) runCatching { installer.abandonSession(session.sessionId) }
  }

  override fun write(name: String, size: Long, copy: (OutputStream) -> Unit) {
    val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
    params.setAppPackageName(context.packageName)
    params.setSize(size)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) params.setInstallReason(PackageManager.INSTALL_REASON_USER)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED)
    val id = installer.createSession(params)
    try {
      installer.openSession(id).use { session ->
        session.openWrite(name, 0, size).use { out ->
          copy(out)
          session.fsync(out)
        }
      }
    } catch (e: Exception) {
      runCatching { installer.abandonSession(id) }
      throw e
    }
    synchronized(this) { written = id }
  }

  fun confirm(show: (Intent) -> Unit, end: (String) -> Unit) {
    val id = synchronized(this) {
      val id = written ?: return end("missing")
      written = null
      asked = Asked(id, show, end)
      id
    }
    try {
      installer.openSession(id).use { it.commit(result(id).intentSender) }
    } catch (_: Exception) {
      finish(id, "failed")
    }
  }

  private fun result(id: Int): PendingIntent {
    val told = Intent(context, InstallResultReceiver::class.java)
    val filledInByAndroid = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
    return PendingIntent.getBroadcast(context, id, told, PendingIntent.FLAG_UPDATE_CURRENT or filledInByAndroid)
  }

  private fun hear(id: Int, status: Int, confirmation: Intent?) {
    if (status != PackageInstaller.STATUS_PENDING_USER_ACTION) return finish(id, reasonOf(status))
    val waiting = synchronized(this) { asked?.takeIf { it.session == id } } ?: return
    if (confirmation == null) finish(id, "failed") else waiting.show(confirmation)
  }

  private fun finish(id: Int, reason: String) {
    val waiting = synchronized(this) { asked?.takeIf { it.session == id }?.also { asked = null } }
    waiting?.end?.invoke(reason)
  }

  companion object {
    @Volatile internal var hearing: ((Int, Int, Intent?) -> Unit)? = null
  }
}

class InstallResultReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val session = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1)
    val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
    @Suppress("DEPRECATION")
    val confirmation: Intent? = intent.getParcelableExtra(Intent.EXTRA_INTENT)
    InstallSessions.hearing?.invoke(session, status, confirmation)
  }
}
