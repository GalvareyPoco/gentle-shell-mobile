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

  private val keep = 15L * 60 * 1000

  private fun rest(was: LiveLinger?, entries: List<LiveEntry>, shown: LiveEntry? = null, held: Boolean = true, now: Long = 1_000, elapsed: Long = 50_000, lapsed: Boolean = false, hidden: Set<String> = emptySet()) =
    LiveHold.linger(was, held, entries, shown, now, elapsed, keep, lapsed, hidden)

  private fun finished(key: String, state: LiveState = LiveState.DONE, at: Long = 1_000) = entry(key, state, at).copy(expiresAt = at + keep)

  @Test fun theLastOneToFinishTakesTheSlotForAsLongAsItsCardStays() {
    val done = finished("m1/a")
    assertEquals(LiveLinger("m1/a", 50_000 + keep), rest(null, listOf(done, finished("m1/b")), done))
    val failed = finished("m1/a", LiveState.FAILED)
    assertEquals(LiveLinger("m1/a", 50_000 + keep), rest(null, listOf(failed), failed))
    assertEquals(LiveLinger("m1/a", 50_000 + keep - 400), rest(null, listOf(done), done, now = 1_400))
    assertEquals(LiveLinger("m1/a", 50_000 + keep), rest(null, listOf(done.copy(expiresAt = 1_000 + 9 * keep)), done.copy(expiresAt = 1_000 + 9 * keep)))
  }

  @Test fun oneThatLeftWithoutFinishingLeavesTheSlotToTheLastFinishedOrToNobody() {
    assertEquals(LiveLinger(null, 50_000 + keep), rest(null, emptyList()))
    val before = finished("m1/a", at = 1_000)
    val last = finished("m1/b", at = 2_000)
    assertEquals(LiveLinger("m1/b", 50_000 + keep), rest(null, listOf(before, last), now = 5_000))
    assertEquals(LiveLinger("m1/a", 50_000 + keep), rest(null, listOf(before, last), now = 5_000, hidden = setOf("m1/b")))
    assertEquals(LiveLinger(null, 50_000 + keep), rest(null, listOf(last), now = 5_000, hidden = setOf("m1/b")))
  }

  @Test fun oneOutOfReachTooLongEndsItUnlessAnotherIsActiveOrAFinishedOneHasTimeLeft() {
    assertNull(rest(null, emptyList(), lapsed = true))
    assertNull(rest(null, listOf(entry("m1/b", LiveState.WORKING)), lapsed = true))
    val done = finished("m1/a")
    assertEquals(LiveLinger("m1/a", 50_000 + keep - 4_000), rest(null, listOf(done), now = 5_000, lapsed = true))
    assertNull(rest(null, listOf(done), now = 5_000, lapsed = true, hidden = setOf("m1/a")))
  }

  @Test fun aFinishedCardComesBackOnlyIfItWasNotDismissedAndHasTimeLeft() {
    val done = finished("m1/a")
    val was = LiveLinger("m1/a", 50_000 + keep)
    assertEquals(done, LiveHold.back(listOf(done), was, 5_000))
    assertNull(LiveHold.back(listOf(done), was.copy(dismissed = true), 5_000))
    assertNull(LiveHold.back(listOf(done), was, 1_000 + keep))
    assertNull(LiveHold.back(listOf(done), LiveLinger(null, 50_000 + keep), 5_000))
    assertNull(LiveHold.back(listOf(entry("m1/a", LiveState.WORKING)), was, 5_000))
  }

  @Test fun aCardIsDismissedWhenItIsNotThereAndWasNotPostedJustNow() {
    assertFalse(LiveHold.dismissed(there = true, postedAt = 1_000, elapsed = 90_000))
    assertTrue(LiveHold.dismissed(there = false, postedAt = 1_000, elapsed = 90_000))
    assertTrue(LiveHold.dismissed(there = false, postedAt = null, elapsed = 90_000))
    assertFalse(LiveHold.dismissed(there = false, postedAt = 89_500, elapsed = 90_000))
  }

  @Test fun whileItRestsADismissedCardGivesItsPlaceToNobody() {
    val was = LiveLinger("m1/a", 60_000 + keep, dismissed = true)
    assertEquals(was, rest(was, listOf(finished("m1/a"), finished("m1/b"))))
    assertEquals(was, rest(was, listOf(finished("m1/b"))))
    assertNull(rest(was, listOf(entry("m1/b", LiveState.WORKING))))
  }

  @Test fun theRestEndsWithItsTimeOrWhenItsCardIsDismissed() {
    val rest = LiveLinger("m1/a", 100_000)
    assertFalse(LiveHold.finished(rest, 50_000))
    assertTrue(LiveHold.finished(rest, 100_000))
    assertTrue(LiveHold.finished(rest.copy(dismissed = true), 50_000))
  }

  @Test fun closedFromRecentsTheActiveCardStaysOnlyWithPushRegistered() {
    assertTrue(LiveHold.keptByPush(registered = true, endpoint = "https://ntfy.sh/up1"))
    assertFalse(LiveHold.keptByPush(registered = true, endpoint = null))
    assertFalse(LiveHold.keptByPush(registered = false, endpoint = "https://ntfy.sh/up1"))
  }

  @Test fun aBlockedChannelShowsNothingAndOneNotMadeYetDoes() {
    assertTrue(LiveHold.visible(allowed = true, importance = null))
    assertTrue(LiveHold.visible(allowed = true, importance = 2))
    assertFalse(LiveHold.visible(allowed = true, importance = 0))
    assertFalse(LiveHold.visible(allowed = false, importance = 2))
  }

  @Test fun aPageAndroidCannotOpenGivesWayToTheNext() {
    val asked = mutableListOf<String>()
    LivePages.open(listOf("promotion", "app", "other")) { page ->
      asked.add(page)
      if (page == "promotion") throw IllegalStateException(page)
    }
    assertEquals(listOf("promotion", "app"), asked)
    val refusal = assertThrows(IllegalStateException::class.java) { LivePages.open(listOf("promotion", "app")) { throw IllegalStateException(it) } }
    assertEquals("promotion", refusal.message)
  }

  @Test fun itOnlyRestsIfItWasHeldAndNobodyIsActive() {
    val done = finished("m1/a")
    assertNull(rest(null, listOf(done), done, held = false))
    val active = entry("m1/b", LiveState.WORKING)
    assertNull(rest(null, listOf(done, active), done))
    assertNull(rest(LiveLinger("m1/a", 60_000), listOf(done, active), active))
  }

  @Test fun theCountGoesOnWhateverElseChangesAndACardThatIsGoneGivesItsPlaceToTheOneLeft() {
    val was = LiveLinger("m1/a", 60_000 + keep)
    val done = finished("m1/a")
    val other = finished("m1/b")
    assertEquals(was, rest(was, listOf(done, other), other, elapsed = 70_000))
    assertEquals(LiveLinger("m1/b", 60_000 + keep), rest(was, listOf(other), elapsed = 70_000))
    assertEquals(LiveLinger(null, 60_000 + keep), rest(was, emptyList(), elapsed = 70_000))
  }

  @Test fun theTimeIsReadAgainAtEachWakeSoALateOrEarlyOneDoesNoHarm() {
    val was = LiveLinger("m1/a", 100_000)
    assertFalse(LiveHold.over(was, 90_000))
    assertTrue(LiveHold.over(was, 100_000))
    assertTrue(LiveHold.over(was, 9_000_000))
    assertNull(rest(was, listOf(finished("m1/a")), elapsed = 9_000_000))
    assertEquals(10_000L, LiveHold.nextCheck(was, 90_000))
    assertEquals(LiveHold.CHECK_MS, LiveHold.nextCheck(LiveLinger(null, keep), 0))
    assertEquals(0L, LiveHold.nextCheck(was, 200_000))
  }

  @Test fun itsCardHasNoProgressAndIsTheSamesOtherwise() {
    val done = finished("m1/a").copy(done = 3, total = 9, text = "Done · mac")
    assertEquals(done.copy(done = -1, total = -1), LiveModel.resting(listOf(done), "m1/a"))
    assertNull(LiveModel.resting(listOf(done), null))
    assertNull(LiveModel.resting(listOf(entry("m1/a", LiveState.WORKING)), "m1/a"))
  }

  @Test fun theWordsForNobodyActiveAreTheApps() {
    assertEquals("Sin agentes activos a la vista", LiveLabels.of(mapOf("resting" to "Sin agentes activos a la vista")).resting)
    assertEquals("No active agents in sight", LiveLabels.of(emptyMap()).resting)
    val own = LiveLabels(resting = "x")
    assertEquals(own, LiveLabels.of(own.stored()))
  }

  @Test fun onceHeldItMayGoOnWithNobodyActiveButNotWithoutTheSwitches() {
    assertTrue(LiveHold.permitted(enabled = true, background = true, allowed = true))
    assertFalse(LiveHold.permitted(enabled = false, background = true, allowed = true))
    assertFalse(LiveHold.permitted(enabled = true, background = false, allowed = true))
    assertFalse(LiveHold.permitted(enabled = true, background = true, allowed = false))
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
