package com.gentlemobile.unifiedpush

import org.junit.Assert.*
import org.junit.Test

class LiveHoldTest {
  private fun entry(key: String, state: LiveState, at: Long = 1) =
    LiveEntry(
      key = key, session = key, machine = "m1", aliases = emptyList(), via = null, hub = null, title = key, text = "", state = state, chip = "",
      at = at, expiresAt = if (state.ongoing) 0 else at + 60_000, done = -1, total = -1, question = null,
    )

  @Test fun holdsOnlyWithTheLiveUpdatesTheSwitchThePermissionAndSomeoneActive() {
    val active = listOf(entry("m1/a", LiveState.NEEDS))
    assertTrue(LiveHold.wanted(enabled = true, background = true, allowed = true, entries = active))
    assertFalse(LiveHold.wanted(enabled = false, background = true, allowed = true, entries = active))
    assertFalse(LiveHold.wanted(enabled = true, background = false, allowed = true, entries = active))
    assertFalse(LiveHold.wanted(enabled = true, background = true, allowed = false, entries = active))
    assertFalse(LiveHold.wanted(enabled = true, background = true, allowed = true, entries = emptyList()))
    val over = listOf(entry("m1/a", LiveState.DONE), entry("m1/b", LiveState.FAILED))
    assertFalse(LiveHold.wanted(enabled = true, background = true, allowed = true, entries = over))
  }

  @Test fun aWakeIsNeverInThePastNorBeyondADay() {
    assertEquals(0L, LiveHold.wakeIn(-5.0))
    assertEquals(0L, LiveHold.wakeIn(Double.NaN))
    assertEquals(251L, LiveHold.wakeIn(250.4))
    assertEquals(LiveHold.WAKE_LIMIT_MS, LiveHold.wakeIn(Double.POSITIVE_INFINITY))
    assertEquals(LiveHold.WAKE_LIMIT_MS, LiveHold.wakeIn(1e15))
  }

  @Test fun inTheBackgroundTheCardChangesOnceASecondAndTheLastChangeIsNeverLost() {
    val pace = LivePace(1_000)
    assertEquals(LivePace.NOW, pace.ask(10_000, slow = true))
    assertEquals(900L, pace.ask(10_100, slow = true))
    assertEquals(LivePace.ALREADY, pace.ask(10_200, slow = true))
    assertEquals(LivePace.ALREADY, pace.ask(10_900, slow = true))
    pace.caughtUp(11_000)
    assertEquals(500L, pace.ask(11_500, slow = true))
    pace.caughtUp(12_000)
    assertEquals(LivePace.NOW, pace.ask(13_000, slow = true))
  }

  @Test fun inFrontEveryChangeIsDrawnAtOnceAndCountsForThePace() {
    val pace = LivePace(1_000)
    assertEquals(LivePace.NOW, pace.ask(10_000, slow = false))
    assertEquals(LivePace.NOW, pace.ask(10_001, slow = false))
    assertEquals(999L, pace.ask(10_002, slow = true))
    assertEquals(LivePace.NOW, pace.ask(10_003, slow = false))
  }

  @Test fun theOneCardHasOnePlaceTakenWhileSomeoneIsActive() {
    val labels = LiveLabels()
    val a = entry("m1/a", LiveState.WORKING)
    val b = entry("m1/b", LiveState.NEEDS, 2)
    val done = entry("m1/c", LiveState.DONE, 3)
    assertEquals(LiveSlot.POST, LiveModel.plan(false, listOf(a), "m1/a", emptyList(), labels).slot)
    assertEquals(LiveSlot.POST, LiveModel.plan(false, listOf(a, b), "m1/b", emptyList(), labels).slot)
    assertEquals(LiveSlot.POST, LiveModel.plan(true, listOf(a, done), "m1/c", emptyList(), labels).slot)
    assertEquals(LiveSlot.KEEP, LiveModel.plan(false, listOf(a, done), "m1/c", emptyList(), labels).slot)
    assertEquals(LiveSlot.CLEAR, LiveModel.plan(false, listOf(done), "m1/c", emptyList(), labels).slot)
    assertEquals(LiveSlot.CLEAR, LiveModel.plan(true, emptyList(), null, listOf("m1/a", "m1/b"), labels).slot)
  }

  @Test fun theCardAloneIsTheOnlyActiveOnes() {
    val a = entry("m1/a", LiveState.WORKING)
    assertEquals(a, LiveModel.alone(listOf(entry("m1/c", LiveState.DONE, 3), a)))
    assertNull(LiveModel.alone(listOf(entry("m1/c", LiveState.DONE, 3))))
    assertNull(LiveModel.alone(listOf(a, entry("m1/b", LiveState.WORKING))))
  }

  @Test fun whatIsShowingInTheOnePlaceIsTheSummaryOrTheActiveOne() {
    val entries = listOf(entry("m1/a", LiveState.WORKING), entry("m1/c", LiveState.DONE, 3))
    assertEquals(setOf("m1/c"), LiveModel.showing(setOf("m1/c"), slot = false, combined = false, entries = entries))
    assertEquals(setOf("m1/c", "m1/a"), LiveModel.showing(setOf("m1/c"), slot = true, combined = false, entries = entries))
    assertEquals(setOf(LiveModel.SUMMARY_KEY), LiveModel.showing(emptySet(), slot = true, combined = true, entries = entries))
  }
}
