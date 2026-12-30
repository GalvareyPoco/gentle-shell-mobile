package com.gentlemobile.update

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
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

internal class InstallSessions(private val context: Context, launch: (Intent) -> Boolean) : Sessions {
  private val installer get() = context.packageManager.packageInstaller
  @Volatile private var written: Int? = null
  private val main = Handler(Looper.getMainLooper())

  val confirmation = Confirmation<Intent>(
    exists = { id -> installer.getSessionInfo(id) != null },
    abandon = ::abandon,
    launch = launch,
    later = { ms, work -> main.postDelayed(work, ms) },
  )

  init {
    hearing = ::hear
  }

  override fun forget() {
    written = null
    confirmation.forget()
    for (session in installer.mySessions) abandon(session.sessionId)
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
      abandon(id)
      throw e
    }
    written = id
  }

  fun confirm(end: (String) -> Unit) {
    val id = written ?: return end("missing")
    written = null
    confirmation.ask(id, end)
    try {
      installer.openSession(id).use { it.commit(result(id).intentSender) }
    } catch (e: Exception) {
      warn("commit", e)
      confirmation.answer(id, "failed")
    }
  }

  private fun abandon(id: Int) {
    try {
      installer.abandonSession(id)
    } catch (e: Exception) {
      warn("abandon", e)
    }
  }

  private fun result(id: Int): PendingIntent {
    val told = Intent(context, InstallResultReceiver::class.java)
    val filledInByAndroid = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
    return PendingIntent.getBroadcast(context, id, told, PendingIntent.FLAG_UPDATE_CURRENT or filledInByAndroid)
  }

  private fun hear(id: Int, status: Int, dialog: Intent?) {
    if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) confirmation.dialog(id, dialog) else confirmation.answer(id, reasonOf(status))
  }

  companion object {
    @Volatile internal var hearing: ((Int, Int, Intent?) -> Unit)? = null
  }
}

class InstallResultReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val session = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1)
    val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
    intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)?.let { warn("answer $status", it) }
    @Suppress("DEPRECATION")
    val dialog: Intent? = intent.getParcelableExtra(Intent.EXTRA_INTENT)
    InstallSessions.hearing?.invoke(session, status, dialog)
  }
}
