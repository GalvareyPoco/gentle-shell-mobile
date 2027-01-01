package com.gentlemobile.unifiedpush

import android.os.Handler
import android.os.Looper

object LiveWaker {
  private val main = Handler(Looper.getMainLooper())
  private val wake = Runnable { GentleUnifiedPushModule.emit("onLiveWake", emptyMap()) }

  fun wakeIn(ms: Double) {
    main.removeCallbacks(wake)
    main.postDelayed(wake, LiveHold.wakeIn(ms))
  }

  fun later(ms: Long, task: () -> Unit) {
    main.postDelayed({ task() }, ms)
  }
}
