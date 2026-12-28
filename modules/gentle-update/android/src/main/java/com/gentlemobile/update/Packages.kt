package com.gentlemobile.update

import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.content.pm.Signature
import android.os.Build
import java.io.File
import java.security.MessageDigest

@Suppress("DEPRECATION")
internal class Packages(private val context: Context) {
  private val certificates =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) PackageManager.GET_SIGNING_CERTIFICATES or PackageManager.GET_SIGNATURES else PackageManager.GET_SIGNATURES

  fun installed(): Apk = apk(context.packageManager.getPackageInfo(context.packageName, certificates))

  fun read(file: File): Apk? = context.packageManager.getPackageArchiveInfo(file.path, certificates)?.let(::apk)

  private fun apk(info: PackageInfo): Apk = Apk(
    packageName = info.packageName,
    versionName = info.versionName,
    versionCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode else info.versionCode.toLong(),
    certificates = signers(info).map { hex(MessageDigest.getInstance("SHA-256").digest(it.toByteArray())) }.toSet(),
    debuggable = info.applicationInfo.let { it == null || it.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0 },
  )

  private fun signers(info: PackageInfo): Array<Signature> {
    val current = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.signingInfo?.apkContentsSigners else null
    return current ?: info.signatures ?: emptyArray()
  }
}
