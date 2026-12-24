package com.gentlemobile.recorder

import java.io.File

internal object ModelFiles {
  private val NAME = Regex("[A-Za-z0-9_-][A-Za-z0-9._-]*")

  fun install(source: File, cache: File, models: File, name: String): File {
    if (!NAME.matches(name)) throw RecorderException("ERR_MODEL_NAME", "Invalid model file name")
    val from = source.canonicalFile
    if (!from.startsWith(cache.canonicalFile) || !from.isFile) {
      throw RecorderException("ERR_MODEL_SOURCE", "The model must be a file in the app's cache folder")
    }
    val target = File(models, name)
    if (!from.renameTo(target)) throw RecorderException("ERR_MODEL_INSTALL", "Could not move the model into place")
    return target
  }
}
