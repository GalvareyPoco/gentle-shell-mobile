package com.gentlemobile.update

import java.net.URI

internal class Refused(val reason: String) : Exception(reason)

internal const val MOST_BYTES = 512L * 1024 * 1024

internal class Release private constructor(val version: String, val size: Long, val sha256: String, abi: String) {
  val file = "gentle-shell-mobile-$version-$abi.apk"
  val url: URI = URI("https://github.com/GalvareyPoco/gentle-shell-mobile/releases/download/v$version/$file")

  companion object {
    private val VERSION = Regex("(0|[1-9][0-9]{0,8})\\.(0|[1-9][0-9]{0,8})\\.(0|[1-9][0-9]{0,8})")
    private val SHA256 = Regex("[0-9a-f]{64}")
    private val PUBLISHED = setOf("arm64-v8a", "x86_64")

    fun of(version: String, abi: String, size: Double, sha256: String, phone: List<String>): Release {
      val whole = size >= 1 && size <= MOST_BYTES && size % 1.0 == 0.0
      if (!whole || abi !in PUBLISHED || abi !in phone || !VERSION.matches(version) || !SHA256.matches(sha256)) throw Refused("release")
      return Release(version, size.toLong(), sha256, abi)
    }
  }
}
