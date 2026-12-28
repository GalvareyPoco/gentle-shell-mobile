package com.gentlemobile.unifiedpush

class LaunchLink {
  private var link: String? = null
  private var listened = false

  @Synchronized fun created(link: String?, restored: Boolean) {
    this.link = if (restored) null else link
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
