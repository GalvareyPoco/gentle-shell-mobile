package com.gentlemobile.update

import org.junit.Assert.assertEquals
import org.junit.Test
import java.net.URI

class ReleaseTest {
  private val phone = listOf("arm64-v8a", "armeabi-v7a")

  private fun reason(version: String = "0.1.6", abi: String = "arm64-v8a", size: Double = 1000.0, sha256: String = "0f".repeat(32)): String =
    try {
      Release.of(version, abi, size, sha256, phone)
      "none"
    } catch (e: Refused) {
      e.reason
    }

  @Test fun buildsTheAddressItself() {
    assertEquals(
      "https://github.com/GalvareyPoco/gentle-shell-mobile/releases/download/v0.1.6/gentle-shell-mobile-0.1.6-arm64-v8a.apk",
      release().url.toString(),
    )
  }

  @Test fun refusesWhatIsNotARelease() {
    assertEquals("none", reason())
    for (version in listOf("", "0.1", "v0.1.6", "0.1.6-rc.1", "01.1.6", "0.1.6/../../x", "0.1.6\n", "0.1.6?x", "0.1." + "9".repeat(40))) assertEquals(version, "release", reason(version = version))
    for (abi in listOf("", "armeabi-v7a", "x86_64", "../arm64-v8a")) assertEquals(abi, "release", reason(abi = abi))
    for (size in listOf(0.0, -1.0, 1.5, Double.NaN, Double.POSITIVE_INFINITY, MOST_BYTES + 1.0)) assertEquals("$size", "release", reason(size = size))
    for (sha in listOf("", "0f0f", "0F".repeat(32), "zz".repeat(32), "0f".repeat(32) + "\n")) assertEquals(sha, "release", reason(sha256 = sha))
  }

  private fun next(location: String?, from: String = "https://github.com/a/b"): String =
    try {
      Route.next(URI(from), location).toString()
    } catch (e: Refused) {
      e.reason
    }

  @Test fun followsOnlyGitHub() {
    assertEquals("https://github.com/c", next("/c"))
    assertEquals(ASSETS, next(ASSETS))
    assertEquals("https://objects.githubusercontent.com/x", next("https://objects.githubusercontent.com/x"))
    for (other in listOf(
      "http://github.com/c",
      "http://release-assets.githubusercontent.com/x",
      "https://example.com/x",
      "https://raw.githubusercontent.com/x",
      "https://githubusercontent.com/x",
      "https://github.com.example.com/x",
      "https://xgithub.com/x",
      "https://user@github.com/x",
      "https://github.com@example.com/x",
      "https://github.com:8443/x",
      "//example.com/x",
      "file:///data/x",
      "https://exa mple.com/",
      "",
      null,
    )) assertEquals("$other", "host", next(other))
  }
}
