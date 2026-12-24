package com.gentlemobile.recorder

import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.file.Files
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

private class FakeSource(private val chunks: Int = Int.MAX_VALUE, private val pace: Long = 1) : PcmSource {
  private var served = 0
  @Volatile var released = false
  private val firstChunkWritten = CountDownLatch(2)

  fun awaitAudio() = assertTrue(firstChunkWritten.await(5, TimeUnit.SECONDS))

  override fun read(into: ShortArray): Int {
    firstChunkWritten.countDown()
    if (served++ >= chunks) return -1
    Thread.sleep(pace)
    into.fill(16384)
    return into.size
  }

  override fun stop() = Unit

  override fun release() {
    released = true
  }
}

class RecorderTest {
  private lateinit var folder: File
  private val sources = CopyOnWriteArrayList<FakeSource>()
  private val ends = CopyOnWriteArrayList<String>()
  private val levels = CopyOnWriteArrayList<Double>()
  private var endedOnce = CountDownLatch(1)

  @Before fun setUp() {
    folder = Files.createTempDirectory("gentle-recorder").toFile()
  }

  @After fun tearDown() {
    folder.deleteRecursively()
  }

  private fun recorder(maxFrames: Int = MAX_FRAMES, source: () -> FakeSource = { FakeSource() }) = Recorder(
    directory = { folder },
    openSource = { source().also(sources::add) },
    onLevel = { levels.add(it) },
    onEnded = {
      ends.add(it)
      endedOnce.countDown()
    },
    maxFrames = maxFrames,
  )

  private fun awaitEnd() = assertTrue(endedOnce.await(5, TimeUnit.SECONDS))

  private fun codeOf(block: () -> Unit): String {
    try {
      block()
    } catch (e: RecorderException) {
      return e.code
    }
    return "none"
  }

  private fun files() = folder.listFiles()!!.toList()

  @Test fun stopReturnsAWavWhoseHeaderMatchesItsData() {
    val recorder = recorder()
    recorder.start()
    sources.single().awaitAudio()
    val recording = recorder.stop()
    val bytes = ByteBuffer.wrap(recording.file.readBytes()).order(ByteOrder.LITTLE_ENDIAN)
    val data = bytes.getInt(40)
    assertTrue(data > 0)
    assertEquals(bytes.capacity(), 44 + data)
    assertEquals(36 + data, bytes.getInt(4))
    assertEquals(1, bytes.getShort(20).toInt())
    assertEquals(1, bytes.getShort(22).toInt())
    assertEquals(16_000, bytes.getInt(24))
    assertEquals(32_000, bytes.getInt(28))
    assertEquals(2, bytes.getShort(32).toInt())
    assertEquals(16, bytes.getShort(34).toInt())
    assertEquals(16384, bytes.getShort(44).toInt())
    assertEquals(0.5, recording.peak, 0.0)
    assertEquals(data / 32, recording.durationMs)
    assertTrue(sources.single().released)
    assertTrue(ends.isEmpty())
  }

  @Test fun theLimitEndsOnceAndKeepsTheAudio() {
    val recorder = recorder(maxFrames = 1000)
    recorder.start()
    awaitEnd()
    assertTrue(sources.single().released)
    val recording = recorder.stop()
    assertEquals(44L + 2000, recording.file.length())
    assertEquals(listOf("limit"), ends.toList())
  }

  @Test fun aReadErrorEndsAsFailedAndKeepsTheAudio() {
    val recorder = recorder { FakeSource(chunks = 2) }
    recorder.start()
    awaitEnd()
    assertEquals(80, recorder.stop().durationMs)
    assertEquals(listOf("failed"), ends.toList())
  }

  @Test fun goingToTheBackgroundInterruptsAndKeepsTheAudio() {
    val recorder = recorder()
    recorder.start()
    sources.single().awaitAudio()
    recorder.pause()
    awaitEnd()
    assertTrue(sources.single().released)
    assertTrue(recorder.stop().durationMs > 0)
    assertEquals(listOf("interrupted"), ends.toList())
  }

  @Test fun aCaptureBegunWhilePausedEndsUnlessTheAppResumes() {
    val recorder = recorder()
    recorder.pause()
    recorder.start()
    awaitEnd()
    assertEquals(1000, recorder.stop().durationMs)
    assertEquals(listOf("interrupted"), ends.toList())
  }

  @Test fun aSecondStartIsBusyAndLeavesTheFirstRunning() {
    val recorder = recorder()
    recorder.start()
    assertEquals("ERR_BUSY", codeOf { recorder.start() })
    assertEquals(1, sources.size)
    assertFalse(sources.single().released)
    recorder.abort()
  }

  @Test fun aStartAfterAnUncollectedEndDropsTheOldFile() {
    val recorder = recorder(maxFrames = 1000)
    recorder.start()
    awaitEnd()
    recorder.start()
    assertEquals(1, files().size)
    recorder.abort()
  }

  @Test fun abortReleasesAndDeletesAndIsFineWhenIdle() {
    val recorder = recorder()
    recorder.abort()
    recorder.start()
    recorder.abort()
    recorder.abort()
    assertTrue(sources.single().released)
    assertTrue(files().isEmpty())
    assertTrue(ends.isEmpty())
    assertEquals("ERR_NOT_RECORDING", codeOf { recorder.stop() })
  }

  @Test fun cleanSparesTheActiveRecording() {
    File(folder, "old.wav").writeText("x")
    val recorder = recorder()
    recorder.start()
    recorder.clean()
    assertEquals(1, files().size)
    assertNotEquals("old.wav", files().single().name)
    recorder.stop()
    recorder.clean()
    assertTrue(files().isEmpty())
  }

  @Test fun destroyReleasesDeletesAndRefusesToStartAgain() {
    val recorder = recorder()
    recorder.start()
    recorder.destroy()
    assertTrue(files().isEmpty())
    val deadline = System.nanoTime() + 5_000_000_000
    while (!sources.single().released && System.nanoTime() < deadline) Thread.sleep(5)
    assertTrue(sources.single().released)
    assertEquals("ERR_CAPTURE", codeOf { recorder.start() })
    assertTrue(sources.all { it.released })
    assertTrue(files().isEmpty())
  }

  @Test fun racingStartsAndAbortsLeaveNoOpenMicrophone() {
    val recorder = recorder()
    val threads = (1..8).map { n ->
      Thread { repeat(20) { if (n % 2 == 0) codeOf { recorder.start() } else recorder.abort() } }.apply { start() }
    }
    threads.forEach { it.join() }
    recorder.abort()
    assertTrue(sources.all { it.released })
    assertTrue(files().isEmpty())
  }

  @Test fun levelsStayInRangeAndAtLeastEightyMillisecondsApart() {
    val meter = LevelMeter()
    val loud = ShortArray(640) { Short.MIN_VALUE }
    assertEquals(1.0, meter.add(loud, 640, 0)!!, 0.0)
    assertNull(meter.add(loud, 640, 79))
    assertEquals(1.0, meter.add(loud, 640, 80)!!, 0.0)
    assertEquals(0.0, meter.add(ShortArray(640), 640, 160)!!, 0.0)
  }
}
