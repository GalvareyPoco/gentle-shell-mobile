package com.gentlemobile.update

internal data class Apk(
  val packageName: String,
  val versionName: String?,
  val versionCode: Long,
  val certificates: Set<String>,
  val debuggable: Boolean,
)

internal fun refusal(apk: Apk?, installed: Apk, release: Release): String? = when {
  apk == null -> "unreadable"
  apk.packageName != installed.packageName -> "package"
  apk.certificates.isEmpty() || apk.certificates != installed.certificates -> "certificate"
  apk.debuggable -> "debuggable"
  apk.versionCode <= installed.versionCode || apk.versionName != release.version -> "version"
  else -> null
}
