package com.gentlemobile.widget

import org.junit.Assert.*
import org.junit.Test

class WidgetModelTest {
  private fun row(key: String, state: String, expiresAt: Long = 0, done: Int = -1, total: Int = -1, project: String = "", name: String = "", since: Long = 0) =
    WidgetRow(key, "t-$key", "x", state, state, done, total, expiresAt, "gentlemobile://live?machine=m1&session=$key", project, name, since)

  @Test fun dropsTheExpiredAndUnknownAndPutsWhatNeedsYouFirst() {
    val v = WidgetModel.view(listOf(row("a", "done", expiresAt = 500), row("b", "working"), row("c", "done", expiresAt = 50), row("d", "sleeping"), row("e", "needs")), 100)
    assertEquals(listOf("e", "b", "a"), v.rows.map { it.key })
    assertEquals(0, v.more)
  }

  // Grouped by project, the projects that need you first, each named once over its first row.

  @Test fun groupsByProjectWithWhatNeedsYouFirst() {
    val v =
      WidgetModel.view(
        listOf(
          row("a", "working", project = "m1:/g/gentlemobile", name = "gentlemobile", since = 5),
          row("b", "needs", project = "m1:/g/webapp", name = "webapp", since = 1),
          row("c", "working", project = "m1:/g/gentlemobile", name = "gentlemobile", since = 3),
          row("d", "done", expiresAt = 500, project = "m2:/", name = "/", since = 9),
        ),
        100,
      )
    assertEquals(listOf("b", "a", "c", "d"), v.rows.map { it.key })
    assertEquals(listOf("webapp", "gentlemobile", null, "/"), v.headers)
    assertEquals(0, v.more)
  }

  @Test fun everyProjectGetsARowBeforeAnyGetsTwoAndOnlyTheCutAreCounted() {
    val v =
      WidgetModel.view(
        listOf(
          row("n1", "needs", project = "p1", name = "p1", since = 1),
          row("w1", "working", project = "p1", name = "p1", since = 9),
          row("w2", "working", project = "p1", name = "p1", since = 8),
          row("w3", "working", project = "p2", name = "p2", since = 7),
          row("w4", "working", project = "p2", name = "p2", since = 6),
          row("d1", "done", expiresAt = 500, project = "p3", name = "p3", since = 2),
        ),
        100,
      )
    assertEquals(listOf("n1", "w1", "w3", "d1"), v.rows.map { it.key })
    assertEquals(listOf("p1", null, "p2", "p3"), v.headers)
    assertEquals(2, v.more)
  }

  @Test fun showsAtMostFourAndCountsTheRest() {
    val v = WidgetModel.view((1..6).map { row("s$it", "working") }, 0)
    assertEquals(WidgetModel.ROWS, v.rows.size)
    assertEquals(2, v.more)
  }

  @Test fun aBarOnlyForAPlan() {
    assertEquals(3 to 9, row("a", "working", done = 3, total = 9).progress)
    assertNull(row("a", "working").progress)
    assertNull(row("a", "working", done = 10, total = 9).progress)
  }

  @Test fun anEmptyListShowsNoRows() {
    val v = WidgetModel.view(emptyList(), 0)
    assertTrue(v.rows.isEmpty())
    assertTrue(v.headers.isEmpty())
    assertEquals(0, v.more)
  }

  @Test fun dropsAnOngoingRowOnceItsEndHasPassed() {
    val v = WidgetModel.view(listOf(row("a", "working", expiresAt = 100), row("b", "needs", expiresAt = 50), row("c", "working", expiresAt = 101)), 100)
    assertEquals(listOf("c"), v.rows.map { it.key })
  }

  @Test fun keepsAnOngoingRowStoredWithNoEnd() {
    assertEquals(listOf("a"), WidgetModel.view(listOf(row("a", "working")), 100).rows.map { it.key })
  }
}
