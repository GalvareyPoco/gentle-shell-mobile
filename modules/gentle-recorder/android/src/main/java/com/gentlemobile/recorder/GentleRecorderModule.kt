package com.gentlemobile.recorder

import android.Manifest
import android.app.ActivityManager
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import expo.modules.interfaces.permissions.Permissions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

class GentleRecorderModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val recorder: Recorder = Recorder(
    directory = { folder(context.cacheDir, "dictation") },
    openSource = ::openMicrophone,
    onLevel = { emit("onLevel", mapOf("level" to it)) },
    onEnded = { emit("onEnded", mapOf("reason" to it)) },
  )

  override fun definition() = ModuleDefinition {
    Name("GentleRecorder")

    Events("onLevel", "onEnded")

    OnActivityEntersForeground {
      recorder.resume()
    }

    OnActivityEntersBackground {
      recorder.pause()
    }

    OnDestroy {
      recorder.destroy()
    }

    AsyncFunction("getPermission") { promise: Promise ->
      Permissions.getPermissionsWithPermissionsManager(appContext.permissions, promise, Manifest.permission.RECORD_AUDIO)
    }

    AsyncFunction("requestPermission") { promise: Promise ->
      Permissions.askForPermissionsWithPermissionsManager(appContext.permissions, promise, Manifest.permission.RECORD_AUDIO)
    }

    AsyncFunction("start") {
      if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
        throw RecorderException("ERR_PERMISSION", "The microphone permission is missing")
      }
      recorder.start()
    }

    AsyncFunction("stop") {
      val recording = recorder.stop()
      mapOf(
        "uri" to Uri.fromFile(recording.file).toString(),
        "durationMs" to recording.durationMs,
        "peak" to recording.peak,
      )
    }

    AsyncFunction("abort") {
      recorder.abort()
    }

    AsyncFunction("clean") {
      recorder.clean()
    }

    Function("hardware") {
      hardware()
    }

    Function("modelsDirectory") {
      Uri.fromFile(models()).toString()
    }

    AsyncFunction("installModel") { fromUri: String, name: String ->
      val uri = Uri.parse(fromUri)
      val path = uri.path
      if (uri.scheme != "file" || path == null) throw RecorderException("ERR_MODEL_SOURCE", "The model must be a file:// URI")
      Uri.fromFile(ModelFiles.install(File(path), context.cacheDir, models(), name)).toString()
    }
  }

  private fun openMicrophone(): PcmSource = Microphone.open(context) { recorder.interrupt() }

  private fun models(): File = folder(context.noBackupFilesDir, "voice-models")

  private fun folder(parent: File, name: String): File {
    val folder = File(parent, name)
    if (!folder.isDirectory && !folder.mkdirs() && !folder.isDirectory) {
      throw RecorderException("ERR_STORAGE", "Could not create the $name folder")
    }
    return folder
  }

  private fun hardware(): Map<String, Any?> {
    val manager = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
    val memory = ActivityManager.MemoryInfo().also(manager::getMemoryInfo)
    return mapOf(
      "totalMemory" to memory.totalMem.takeIf { it > 0 }?.toDouble(),
      "cores" to Runtime.getRuntime().availableProcessors(),
      "arch" to when (Build.SUPPORTED_ABIS.firstOrNull()) {
        "arm64-v8a" -> "arm64"
        "x86_64" -> "x86_64"
        else -> "other"
      },
      "lowRam" to manager.isLowRamDevice,
    )
  }

  private fun emit(name: String, body: Map<String, Any?>) {
    runCatching { sendEvent(name, body) }
  }
}
