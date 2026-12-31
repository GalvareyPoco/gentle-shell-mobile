package com.gentlemobile.tinyasr

import android.content.Context
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File
import java.io.IOException
import kotlin.concurrent.thread

private const val VAD_ASSET = "silero_vad.onnx"

internal class ExpectedFile : Record {
  @Field val bytes: Double = 0.0
  @Field val sha256: String = ""
}

class GentleTinyasrModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val recognizers = Recognizers { NativeSpeech }

  override fun definition() = ModuleDefinition {
    Name("GentleTinyasr")

    OnDestroy {
      thread(name = "gentle-tinyasr") { recognizers.destroy() }
    }

    AsyncFunction("load") { modelPath: String, promise: Promise ->
      settle(promise) { withVad { recognizers.load(modelPath, it.path) } }
    }

    AsyncFunction("transcribe") { context: Int, wavPath: String, languages: List<String>, promise: Promise ->
      rejecting(promise) {
        recognizers.begin(context)
        settle(promise) { recognizers.run(context, wavPath, languages) }
      }
    }

    AsyncFunction("stop") { context: Int ->
      recognizers.stop(context)
    }

    AsyncFunction("release") { context: Int, promise: Promise ->
      settle(promise) {
        recognizers.release(context)
        null
      }
    }

    AsyncFunction("unpack") { gzipPath: String, destinationPath: String, installOnlyIf: ExpectedFile, promise: Promise ->
      settle(promise) {
        val expected = FileFacts(installOnlyIf.bytes.toLong(), installOnlyIf.sha256.lowercase())
        val unpacked = Unpacker.unpack(File(gzipPath), File(destinationPath), expected)
        mapOf(
          "outcome" to if (unpacked.installed) "installed" else "mismatch-and-removed",
          "written" to mapOf("bytes" to unpacked.written.bytes.toDouble(), "sha256" to unpacked.written.sha256),
        )
      }
    }
  }

  private fun settle(promise: Promise, work: () -> Any?) {
    thread(name = "gentle-tinyasr") {
      rejecting(promise) { promise.resolve(work()) }
    }
  }

  private fun rejecting(promise: Promise, step: () -> Unit) {
    try {
      step()
    } catch (e: CodedException) {
      promise.reject(e)
    } catch (e: Throwable) {
      promise.reject(TinyasrException("ERR_ENGINE", e.message ?: "The engine failed", e))
    }
  }

  private fun <T> withVad(use: (File) -> T): T {
    val vad = copiedVad()
    try {
      return use(vad)
    } finally {
      vad.delete()
    }
  }

  private fun copiedVad(): File {
    var copy: File? = null
    try {
      val file = File.createTempFile("silero_vad", null, context.cacheDir).also { copy = it }
      context.assets.open(VAD_ASSET).use { input -> file.outputStream().use(input::copyTo) }
      return file
    } catch (e: IOException) {
      copy?.delete()
      throw TinyasrException("ERR_STORAGE", "Could not prepare the voice detector: ${e.message}", e)
    }
  }
}
