package com.gentlemobile.update

import org.junit.Assert.*
import org.junit.Test

class ConfirmationTest {
  private val shown = mutableListOf<String>()
  private val abandoned = mutableListOf<Int>()
  private val ends = mutableListOf<String>()
  private val timers = mutableListOf<Pair<Long, () -> Unit>>()
  private var now = 0L
  private var exists = true
  private var launches = true
  private val confirmation = Confirmation<String>({ exists }, { abandoned += it }, { shown += it; launches }, { ms, work -> timers += now + ms to work })

  private fun pass(ms: Long) {
    now += ms
    val due = timers.filter { it.first <= now }
    timers.removeAll(due)
    due.forEach { it.second() }
  }

  private fun open() {
    confirmation.ask(7) { ends += it }
    confirmation.dialog(7, "dialog")
    confirmation.away()
  }

  private fun comeBack() {
    confirmation.front()
    pass(Confirmation.GRACE_MS)
  }

  @Test fun saysWhatAndroidAnswersOnce() {
    open()
    confirmation.front()
    confirmation.answer(7, "cancelled")
    confirmation.answer(7, "failed")
    pass(Confirmation.SILENT_MS)
    assertEquals(listOf("cancelled"), ends)
    assertEquals(listOf("dialog"), shown)
    assertEquals(emptyList<Int>(), abandoned)
  }

  @Test fun endsWhenTheDialogCannotOpen() {
    launches = false
    open()
    assertEquals(listOf("failed"), ends)
    assertEquals(listOf(7), abandoned)
    comeBack()
    assertEquals(listOf("dialog"), shown)
  }

  @Test fun endsWhenAndroidSendsNoDialog() {
    confirmation.ask(7) { ends += it }
    confirmation.dialog(7, null)
    assertEquals(listOf("failed"), ends)
  }

  @Test fun showsItAgainOnceAndThenEndsAsCancelled() {
    open()
    comeBack()
    assertEquals(listOf("dialog", "dialog"), shown)
    assertEquals(emptyList<String>(), ends)
    confirmation.away()
    comeBack()
    assertEquals(listOf("dialog", "dialog"), shown)
    assertEquals(listOf("cancelled"), ends)
    assertEquals(listOf(7), abandoned)
  }

  @Test fun endsAsCancelledWhenTheSessionIsGone() {
    open()
    exists = false
    comeBack()
    assertEquals(listOf("dialog"), shown)
    assertEquals(listOf("cancelled"), ends)
  }

  @Test fun comingBackTwiceQuicklyCountsOnce() {
    open()
    confirmation.front()
    confirmation.away()
    confirmation.front()
    pass(Confirmation.GRACE_MS)
    assertEquals(listOf("dialog", "dialog"), shown)
    assertEquals(emptyList<String>(), ends)
  }

  @Test fun waitsForTheAppToBeInFront() {
    confirmation.ask(7) { ends += it }
    confirmation.away()
    confirmation.dialog(7, "dialog")
    assertEquals(emptyList<String>(), shown)
    confirmation.front()
    assertEquals(listOf("dialog"), shown)
    confirmation.away()
    comeBack()
    assertEquals(listOf("dialog", "dialog"), shown)
  }

  @Test fun endsWhenAndroidSaysNothingAtAll() {
    confirmation.ask(7) { ends += it }
    pass(Confirmation.SILENT_MS)
    assertEquals(listOf("failed"), ends)
    assertEquals(listOf(7), abandoned)
  }

  @Test fun aNewSessionEndsTheOneBefore() {
    open()
    confirmation.ask(8) { ends += "new $it" }
    assertEquals(listOf("cancelled"), ends)
    confirmation.answer(7, "failed")
    confirmation.dialog(7, "old")
    assertEquals(listOf("dialog"), shown)
    confirmation.forget()
    assertEquals(listOf("cancelled", "new cancelled"), ends)
  }
}
