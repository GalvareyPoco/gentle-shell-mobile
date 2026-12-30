package com.gentlemobile.update

import android.content.pm.PackageInstaller
import org.junit.Assert.assertEquals
import org.junit.Test

class InstallResultTest {
  @Test fun saysWhatAndroidAnswered() {
    val said = mapOf(
      PackageInstaller.STATUS_SUCCESS to "installed",
      PackageInstaller.STATUS_FAILURE_ABORTED to "cancelled",
      PackageInstaller.STATUS_FAILURE_BLOCKED to "blocked",
      PackageInstaller.STATUS_FAILURE_CONFLICT to "conflict",
      PackageInstaller.STATUS_FAILURE_INCOMPATIBLE to "incompatible",
      PackageInstaller.STATUS_FAILURE_INVALID to "invalid",
      PackageInstaller.STATUS_FAILURE_STORAGE to "space",
      PackageInstaller.STATUS_FAILURE to "failed",
      99 to "failed",
    )
    for ((status, reason) in said) assertEquals("$status", reason, reasonOf(status))
  }
}
