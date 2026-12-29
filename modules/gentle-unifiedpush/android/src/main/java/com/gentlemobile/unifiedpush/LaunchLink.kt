package com.gentlemobile.unifiedpush

import android.content.Intent

internal fun linkIn(action: String?, link: String?, flags: Int): String? {
  val fromRecents = flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0
  return link?.takeIf { action == Intent.ACTION_VIEW && !fromRecents }
}

class LaunchLink {
  private var link: String? = null
  private var listened = false

  @Synchronized fun created(link: String?, restored: Boolean) {
    this.link = if (restored) null else link
    listened = false
  }

  @Synchronized fun came(link: String?) {
    if (!listened && link != null) this.link = link
  }

  @Synchronized fun take(): String? {
    listened = true
    return link.also { link = null }
  }

  companion object {
    val current = LaunchLink()
  }
}
