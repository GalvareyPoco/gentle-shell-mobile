package com.gentlemobile.unifiedpush

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class LiveSweepReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    LiveNotifier.sweep(context)
  }
}
