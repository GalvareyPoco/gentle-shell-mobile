package com.gentlemobile.update

import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.content.pm.Signature
import android.os.Build
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.security.MessageDigest

@Suppress("DEPRECATION")
private val WITH_CERTIFICATES =
  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES

@Suppress("DEPRECATION")
private fun signers(app: PackageInfo): Array<Signature> =
  (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) app.signingInfo?.apkContentsSigners else app.signatures) ?: emptyArray()

private fun sha256(certificate: Signature): String =
  MessageDigest.getInstance("SHA-256").digest(certificate.toByteArray()).joinToString("") { "%02x".format(it) }

class GentleUpdateModule : Module() {
  private val context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("GentleUpdate")

    Function("installed") {
      val app = context.packageManager.getPackageInfo(context.packageName, WITH_CERTIFICATES)
      mapOf(
        "version" to (app.versionName ?: ""),
        "certificates" to signers(app).map(::sha256),
        "abis" to Build.SUPPORTED_ABIS.toList(),
      )
    }
  }
}
