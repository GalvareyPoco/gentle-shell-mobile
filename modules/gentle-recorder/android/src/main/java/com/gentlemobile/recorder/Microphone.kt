package com.gentlemobile.recorder

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.MediaRecorder
import kotlin.math.max

private const val BUFFER_BYTES = SAMPLE_RATE

@Suppress("DEPRECATION")
internal class Microphone private constructor(
  private val record: AudioRecord,
  private val audio: AudioManager,
  onInterrupted: () -> Unit,
) : PcmSource {
  private val focusListener = AudioManager.OnAudioFocusChangeListener { change ->
    if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) onInterrupted()
  }

  override fun read(into: ShortArray): Int = record.read(into, 0, into.size)

  override fun stop() = record.stop()

  override fun release() {
    record.release()
    audio.abandonAudioFocus(focusListener)
  }

  private fun begin() {
    check(record.state == AudioRecord.STATE_INITIALIZED)
    audio.requestAudioFocus(focusListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE)
    record.startRecording()
    check(record.recordingState == AudioRecord.RECORDSTATE_RECORDING)
  }

  companion object {
    @SuppressLint("MissingPermission")
    fun open(context: Context, onInterrupted: () -> Unit): Microphone {
      try {
        val channel = AudioFormat.CHANNEL_IN_MONO
        val encoding = AudioFormat.ENCODING_PCM_16BIT
        val bytes = max(AudioRecord.getMinBufferSize(SAMPLE_RATE, channel, encoding), BUFFER_BYTES)
        val record = AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, SAMPLE_RATE, channel, encoding, bytes)
        val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val microphone = Microphone(record, audio, onInterrupted)
        try {
          microphone.begin()
        } catch (e: Exception) {
          microphone.release()
          throw e
        }
        return microphone
      } catch (e: Exception) {
        throw RecorderException("ERR_CAPTURE", "Could not open the microphone", e)
      }
    }
  }
}
