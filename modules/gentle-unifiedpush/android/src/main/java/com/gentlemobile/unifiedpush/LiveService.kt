package com.gentlemobile.unifiedpush

import android.app.Service
import android.content.Intent
import android.os.IBinder

class LiveService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    LiveNotifier.adopt(this)
    return START_NOT_STICKY
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    LiveNotifier.leave(this, closing = true)
  }

  override fun onTimeout(startId: Int) {
    LiveNotifier.leave(this)
  }

  override fun onTimeout(startId: Int, fgsType: Int) {
    LiveNotifier.leave(this)
  }

  override fun onDestroy() {
    LiveNotifier.leave(this)
    super.onDestroy()
  }
}
