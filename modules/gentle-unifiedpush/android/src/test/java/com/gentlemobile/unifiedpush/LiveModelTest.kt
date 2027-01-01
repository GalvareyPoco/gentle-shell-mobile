package com.gentlemobile.unifiedpush

import org.junit.Assert.*
import org.junit.Test

class LiveModelTest {
  private val keep = 15L * 60 * 1000
  private val replyTtl = 5L * 60 * 1000
  private val labels = LiveLabels(keepMs = keep, replyTtlMs = replyTtl, summaryLines = 9)

  private fun app(
    state: String = "working",
    at: Long = 1_000,
    keepMs: Long = 0,
    question: String = "",
    done: Int = -1,
    total: Int = -1,
    actions: List<String> = listOf("open"),
  ): Map<String, Any?> =
    mapOf(
      "key" to "m1/s1",
      "machineId" to "m1",
      "sessionId" to "s1",
      "aliases" to listOf("this", "tailscale://box.tail1.ts.net:47471"),
      "title" to "Fix login",
      "text" to "Working · mac",
      "state" to state,
      "chip" to "Working",
      "ongoing" to (state == "working" || state == "needs"),
      "at" to at.toDouble(),
      "keepMs" to keepMs.toDouble(),
      "done" to done.toDouble(),
      "total" to total.toDouble(),
      "question" to question,
      "actions" to actions,
      "links" to actions.map { "gentlemobile://live?machine=m1&session=s1&title=Fix%20login" + (if (it == "open" || it == "answer") "" else "&answer=$it&question=$question") },
      "since" to (at - 500).toDouble(),
      "line" to "Working · Fix login",
      "project" to "m1:/home/me/gentlemobile",
      "projectName" to "gentlemobile",
      "machineName" to "mac",
    )

  private fun push(state: String, question: String? = null, machine: String = "this", body: String = "Needs you · mac", done: Int? = null, total: Int? = null) =
    PushPayload(title = "Fix login", body = body, state = state, machine = machine, session = "s1", question = question, done = done, total = total)

  @Test fun readsTheAppsNotice() {
    val e = LiveModel.fromApp(app(done = 3, total = 9))!!
    assertEquals("m1/s1", e.key)
    assertEquals(LiveState.WORKING, e.state)
    assertTrue(e.ongoing)
    assertEquals(0L, e.expiresAt)
    assertEquals(3, e.done)
    assertEquals(9, e.total)
    assertEquals(listOf(LiveAction.OPEN), e.actions)
    assertEquals(listOf("gentlemobile://live?machine=m1&session=s1&title=Fix%20login"), e.links)
    assertEquals(500L, e.since)
    assertEquals("Working · Fix login", e.line)
    assertEquals("m1:/home/me/gentlemobile", e.project)
    assertEquals("gentlemobile", e.projectName)
  }

  @Test fun aNoticeWithoutItsProjectIsItsMachinesNamedByItsNameNeverItsId() {
    val e = LiveModel.fromApp(app() - "project" - "projectName")!!
    assertEquals("m1", LiveModel.projectOf(e))
    assertEquals("mac", e.machineName)
    assertEquals("mac", LiveModel.projectNameOf(e))
    val older = LiveModel.fromApp(app() - "project" - "projectName" - "machineName")!!
    assertEquals("mac", LiveModel.projectNameOf(older))
  }

  @Test fun anEntryKeptBeforeItsWorkspaceWasKnownIsNamedByItsMachineNeverItsId() {
    val kept =
      LiveEntry(
        key = "m-mxshkque-0/h1", session = "h1", machine = "m-mxshkque-0", aliases = emptyList(), via = null, hub = null,
        title = "Handoff", text = "Trabajando · studio-laptop · 2/5", state = LiveState.WORKING, chip = "Trabajando",
        at = 1, expiresAt = 0, done = 2, total = 5, question = null,
      )
    assertEquals("m-mxshkque-0", LiveModel.projectOf(kept))
    assertEquals("studio-laptop", LiveModel.projectNameOf(kept))
    assertEquals("", LiveModel.projectNameOf(kept.copy(text = "")))
    val s = LiveModel.summary(listOf(kept.copy(text = ""), kept.copy(key = "m-mxshkque-0/r1", session = "r1", text = "")), labels)!!
    assertEquals("2 working · 4/10", s.lines.first())
    for (line in s.lines + s.title + s.text) assertFalse(line, line.contains("m-mxshkque-0"))
  }

  @Test fun theMachinesNameMergesAndPersistsWithItsEntry() {
    val kept = LiveModel.fromApp(app())!!
    val next = LiveModel.fromApp(app(at = 2_000) - "machineName" - "project" - "projectName")!!.copy(text = "")
    val merged = LiveModel.merge(kept, next)!!
    assertEquals("mac", merged.machineName)
    assertEquals("gentlemobile", merged.projectName)
    assertEquals("mac", LiveModel.fromPush(push("working", body = "Working"), "m1", labels, listOf(kept), 3_000)!!.machineName)
  }

  @Test fun aPushedUpdateIsInItsSessionsProjectOrElseItsMachines() {
    val kept = LiveModel.fromApp(app())!!
    val known = LiveModel.fromPush(push("waiting", question = "q1"), "m1", labels, listOf(kept), 2_000)!!
    assertEquals("m1:/home/me/gentlemobile", known.project)
    assertEquals("gentlemobile", known.projectName)
    assertEquals("gentlemobile", LiveModel.merge(kept, known)!!.projectName)
    val alone = LiveModel.fromPush(push("waiting", body = "Needs you · mac"), "m1", labels, emptyList(), 2_000)!!
    assertEquals("push:this", alone.project)
    assertEquals("mac", alone.projectName)
    assertEquals("mac", alone.machineName)
    val bare = LiveModel.fromPush(push("waiting", body = "Needs you"), "m1", labels, emptyList(), 2_000)!!
    assertEquals("push:this", LiveModel.projectOf(bare))
    assertEquals("", LiveModel.projectNameOf(bare))
  }

  @Test fun anEndedNoticeGoesAfterItsKeep() {
    val e = LiveModel.fromApp(app(state = "done", at = 1_000, keepMs = keep))!!
    assertFalse(e.ongoing)
    assertEquals(1_000 + keep, e.expiresAt)
    assertFalse(LiveModel.expired(e, 1_000 + keep - 1))
    assertTrue(LiveModel.expired(e, 1_000 + keep))
    assertEquals(60_000L, LiveModel.remainingMs(e, 1_000 + keep - 60_000))
  }

  @Test fun refusesWhatIsNotANotice() {
    assertNull(LiveModel.fromApp(app() - "key"))
    assertNull(LiveModel.fromApp(app(state = "sleeping")))
    assertNull(LiveModel.fromApp(app() + ("title" to "  ")))
    assertNull(LiveModel.fromApp(app() + ("sessionId" to "s".repeat(600))))
    assertNull(LiveModel.fromApp(app() + ("at" to "now")))
  }

  @Test fun aBadPlanIsNoProgress() {
    assertEquals(-1, LiveModel.fromApp(app(done = 10, total = 9))!!.total)
    assertEquals(-1, LiveModel.fromApp(app(done = 0, total = 0))!!.total)
  }

  @Test fun aPushedStateGetsTheLeastActions() {
    assertEquals(listOf(LiveAction.OPEN), LiveModel.pushActions(LiveState.WORKING, "q1"))
    assertEquals(listOf(LiveAction.OPEN, LiveAction.ANSWER), LiveModel.pushActions(LiveState.NEEDS, null))
    assertEquals(listOf(LiveAction.OPEN, LiveAction.ANSWER), LiveModel.pushActions(LiveState.NEEDS, ""))
    assertEquals(listOf(LiveAction.OPEN, LiveAction.APPROVE, LiveAction.DENY), LiveModel.pushActions(LiveState.NEEDS, "q1"))
    assertEquals(listOf(LiveAction.OPEN), LiveModel.pushActions(LiveState.DONE, "q1"))
    assertNull(LiveModel.fromApp(app(state = "working", question = "q1"))!!.question)
  }

  @Test fun aPushFindsTheAppsEntryByItsMachinesName() {
    val kept = LiveModel.fromApp(app())!!
    val e = LiveModel.fromPush(push("waiting", question = "q1"), "m1", labels, listOf(kept), 2_000)!!
    assertEquals("m1/s1", e.key)
    assertEquals("m1", e.machine)
    assertEquals(LiveState.NEEDS, e.state)
    assertEquals("Review", e.chip)
    assertEquals("Needs you · mac", e.text)
    assertEquals("q1", e.question)
    assertEquals(listOf(LiveAction.OPEN, LiveAction.APPROVE, LiveAction.DENY), e.actions)
    val other = LiveModel.fromPush(push("waiting", machine = "tailscale://box.tail1.ts.net:47471"), "m1", labels, listOf(kept), 2_000)!!
    assertEquals("m1/s1", other.key)
  }

  @Test fun aPushForASessionTheAppNeverPostedLivesUnderItsOwnKey() {
    val e = LiveModel.fromPush(push("idle", body = "Finished · mac"), "m1", labels, emptyList(), 5_000)!!
    assertEquals("push:this/s1", e.key)
    assertEquals("", e.machine)
    assertEquals("Finished · mac", e.text)
    assertEquals("Done", e.chip)
    assertFalse(e.ongoing)
    assertEquals(5_000 + keep, e.expiresAt)
    assertEquals(-1, e.total)
    assertEquals(emptyList<String>(), e.links)
    val mine = LiveModel.fromApp(app(state = "done", at = 6_000, keepMs = keep))!!
    assertEquals(listOf("push:this/s1"), LiveModel.takenOver(listOf(e), mine))
    assertEquals(emptyList<String>(), LiveModel.takenOver(listOf(e), mine.copy(aliases = listOf("tailscale://other:1"))))
  }

  @Test fun aPushCarriesProgressOnlyWhenItsPayloadDoes() {
    val none = LiveModel.fromPush(push("waiting"), "m1", labels, emptyList(), 1)!!
    assertFalse(none.hasProgress)
    val some = LiveModel.fromPush(push("waiting", done = 3, total = 9), "m1", labels, emptyList(), 1)!!
    assertEquals(3, some.done)
    assertEquals(9, some.total)
    assertEquals("Needs you · mac · 3/9", some.text)
  }

  @Test fun aTestOrARoutelessPushIsNoLiveUpdate() {
    assertNull(LiveModel.fromPush(push("test"), "m1", labels, emptyList(), 1))
    assertNull(LiveModel.fromPush(PushPayload("t", "b", "waiting", null, "s1"), "m1", labels, emptyList(), 1))
    assertNull(LiveModel.fromPush(push("waiting"), null, labels, emptyList(), 1))
  }

  @Test fun anOlderUpdateIsDropped() {
    val newer = LiveModel.fromApp(app(at = 2_000))!!
    val older = LiveModel.fromApp(app(at = 1_000, state = "needs"))!!
    assertNull(LiveModel.merge(newer, older))
    assertEquals(LiveState.NEEDS, LiveModel.merge(older, newer.copy(state = LiveState.NEEDS))!!.state)
  }

  @Test fun needsYouKeepsThePushedQuestionUntilItNoLongerNeedsYou() {
    val pushed = LiveModel.fromPush(push("waiting", question = "q1"), "m1", labels, listOf(LiveModel.fromApp(app())!!), 2_000)!!
    val appNeeds = LiveModel.fromApp(app(state = "needs", at = 3_000))!!
    assertEquals("q1", LiveModel.merge(pushed, appNeeds)!!.question)
    val appWorking = LiveModel.fromApp(app(state = "working", at = 4_000))!!
    assertNull(LiveModel.merge(pushed, appWorking)!!.question)
  }

  @Test fun aLaterFinishDoesNotPushTheEndBack() {
    val first = LiveModel.fromApp(app(state = "done", at = 1_000, keepMs = keep))!!
    val pushed = LiveModel.fromPush(push("idle", body = "Finished · mac"), "m1", labels, listOf(first), 9_000)!!
    val merged = LiveModel.merge(first, pushed)!!
    assertEquals(1_000 + keep, merged.expiresAt)
    assertEquals(first.since, merged.since)
    assertEquals("m1", merged.machine)
    assertEquals(0L, LiveModel.merge(merged, LiveModel.fromApp(app(at = 10_000))!!)!!.expiresAt)
  }

  @Test fun theAppsActionsAndTheirLinksAreTakenAsTheAppNamedThem() {
    val text = LiveModel.fromApp(app(state = "needs", question = "q1", actions = listOf("open", "reply")) + ("ask" to "text"))!!
    assertEquals(listOf(LiveAction.OPEN, LiveAction.REPLY), text.actions)
    assertEquals("gentlemobile://live?machine=m1&session=s1&title=Fix%20login&answer=reply&question=q1", text.links[1])
    val confirm = LiveModel.fromApp(app(state = "needs", question = "q1", actions = listOf("open", "approve", "deny")) + ("ask" to "confirm"))!!
    assertEquals(listOf(LiveAction.OPEN, LiveAction.APPROVE, LiveAction.DENY), confirm.actions)
    assertEquals(listOf(LiveAction.OPEN), LiveModel.fromApp(app() + ("actions" to listOf("dance")))!!.actions)
    assertEquals(emptyList<String>(), LiveModel.fromApp(app() + ("links" to listOf("a", "b")))!!.links)
    assertEquals(listOf("approve", "deny", "reply", null, null), listOf(LiveAction.APPROVE, LiveAction.DENY, LiveAction.REPLY, LiveAction.OPEN, LiveAction.ANSWER).map { it.answer })
  }

  @Test fun readsTheAppsQuestionKindAndAPushedConfirm() {
    val choice = LiveModel.fromApp(app(state = "needs", question = "q1", actions = listOf("open", "answer")) + ("ask" to "choice"))!!
    assertEquals(LiveAsk.CHOICE, choice.ask)
    assertEquals(listOf(LiveAction.OPEN, LiveAction.ANSWER), choice.actions)
    assertNull(LiveModel.fromApp(app(state = "needs", question = "q1") + ("ask" to "riddle"))!!.ask)
    assertNull(LiveModel.fromApp(app(state = "working") + ("ask" to "text"))!!.ask)
    val pushed = LiveModel.fromPush(push("waiting", question = "q7"), "m1", labels, emptyList(), 1)!!
    assertEquals(LiveAsk.CONFIRM, pushed.ask)
    val unnamed = LiveModel.fromPush(push("waiting"), "m1", labels, emptyList(), 1)!!
    assertEquals(listOf(LiveAction.OPEN, LiveAction.ANSWER), unnamed.actions)
  }

  @Test fun theQuestionAndItsKindMergeTogether() {
    val pushed = LiveModel.fromPush(push("waiting", question = "q1"), "m1", labels, listOf(LiveModel.fromApp(app())!!), 2_000)!!
    val appText = LiveModel.fromApp(app(state = "needs", at = 3_000, question = "q2", actions = listOf("open", "reply")) + ("ask" to "text"))!!
    val merged = LiveModel.merge(pushed, appText)!!
    assertEquals("q2", merged.question)
    assertEquals(LiveAsk.TEXT, merged.ask)
    val unnamed = LiveModel.fromApp(app(state = "needs", at = 4_000, actions = listOf("open", "answer")))!!
    val kept = LiveModel.merge(merged, unnamed)!!
    assertEquals("q2", kept.question)
    assertEquals(LiveAsk.TEXT, kept.ask)
    assertEquals(listOf(LiveAction.OPEN, LiveAction.REPLY), kept.actions)
    assertEquals(appText.links, kept.links)
  }

  @Test fun theAppsUnnamedNeedsKeepsThePushedConfirmsActions() {
    val pushed = LiveModel.fromPush(push("waiting", question = "q1"), "m1", labels, listOf(LiveModel.fromApp(app())!!), 2_000)!!
    val appNeeds = LiveModel.fromApp(app(state = "needs", at = 3_000, actions = listOf("open", "answer")))!!
    val merged = LiveModel.merge(pushed, appNeeds)!!
    assertEquals(listOf(LiveAction.OPEN, LiveAction.APPROVE, LiveAction.DENY), merged.actions)
    assertEquals(emptyList<String>(), merged.links)
    assertEquals("m1", merged.via)
    val working = LiveModel.merge(merged, LiveModel.fromApp(app(at = 4_000))!!)!!
    assertEquals(listOf(LiveAction.OPEN), working.actions)
    assertEquals(1, working.links.size)
  }

  private fun entry(key: String, state: LiveState, at: Long, title: String = key, done: Int = -1, total: Int = -1, question: String? = null, ask: String? = null) =
    LiveEntry(
      key = key,
      session = key.substringAfter('/'),
      machine = "m1",
      aliases = emptyList(),
      via = null,
      hub = null,
      title = title,
      text = "",
      state = state,
      chip = labels.chip(state),
      at = at,
      expiresAt = if (state.ongoing) 0 else at + keep,
      done = done,
      total = total,
      question = question,
      ask = ask,
      machineName = "mac",
    )

  @Test fun oneOngoingIsNotCombined() {
    val one = listOf(entry("m1/a", LiveState.WORKING, 1), entry("m1/b", LiveState.DONE, 2))
    assertFalse(LiveModel.combines(one))
    assertNull(LiveModel.summary(one, labels))
  }

  @Test fun theSummaryLeadsWithWhatNeedsYou() {
    val entries =
      listOf(
        entry("m1/a", LiveState.WORKING, 5, "Docs", done = 1, total = 8),
        entry("m1/b", LiveState.NEEDS, 3, "Fix login", question = "q1", ask = LiveAsk.CONFIRM),
        entry("m1/c", LiveState.DONE, 9, "Deploy"),
      )
    val s = LiveModel.summary(entries, labels)!!
    assertEquals("3 agents · 1 needs you · 1 working · 1 done", s.title)
    assertEquals(LiveState.NEEDS, s.state)
    assertEquals("Review", s.chip)
    assertEquals(listOf("mac · 1 needs you · 1 working · 1 done · 1/8", "• Review · Fix login", "• Working · Docs · 1/8", "• Done · Deploy"), s.lines)
    assertEquals("mac 1 needs you +2", s.text)
    assertEquals("m1/a", s.progress?.key)
    assertEquals("m1/b", s.target?.key)
    assertEquals(listOf(LiveAction.OPEN, LiveAction.APPROVE, LiveAction.DENY), s.actions)
    assertEquals(9L, s.at)
  }

  @Test fun withNobodyNeedingYouTheSummaryOnlyOpens() {
    val s = LiveModel.summary(listOf(entry("m1/a", LiveState.WORKING, 1), entry("m1/b", LiveState.WORKING, 2)), labels)!!
    assertEquals("2 agents · 2 working", s.title)
    assertEquals("Working", s.chip)
    assertNull(s.target)
    assertNull(s.progress)
    assertEquals(listOf(LiveAction.OPEN), s.actions)
  }

  @Test fun theSummaryCountsSeveralNeedingYouAndCapsItsLines() {
    val many = (1..12).map { entry("m1/s$it", if (it <= 2) LiveState.NEEDS else LiveState.WORKING, it.toLong()) }
    val es =
      LiveLabels.of(
        mapOf(
          "summaryAgents" to "{count} agentes",
          "summaryNeedsOne" to "1 te necesita",
          "summaryNeedsMany" to "{count} te necesitan",
          "summaryWorking" to "{count} trabajando",
          "summaryMore" to "+{count} más",
          "summaryLines" to 6.0,
        ),
      )
    val s = LiveModel.summary(many, es)!!
    assertEquals("12 agentes · 2 te necesitan · 10 trabajando", s.title)
    assertEquals(listOf("mac · 2 te necesitan · 10 trabajando", "• Review · m1/s2", "• Review · m1/s1", "• Working · m1/s12", "• Working · m1/s11", "+8 más"), s.lines)
    assertEquals(8, s.more)
    assertEquals(9, LiveModel.summary(many, LiveLabels())!!.lines.size)
    assertEquals("+5 more", LiveModel.summary(many, LiveLabels())!!.lines.last())
    assertEquals("m1/s2", s.target?.key)
  }

  @Test fun goingFromOneToSeveralCancelsEachSessionsOwn() {
    val two = listOf(entry("m1/a", LiveState.WORKING, 1), entry("m1/b", LiveState.WORKING, 2))
    val plan = LiveModel.plan(false, two, "m1/b", emptyList(), labels)
    assertTrue(plan.combined)
    assertEquals(listOf("m1/a", "m1/b"), plan.cancel)
    assertEquals(emptyList<LiveEntry>(), plan.post)
    assertNotNull(plan.summary)
    assertEquals(LiveSlot.POST, plan.slot)
  }

  @Test fun whileCombinedAChangeOnlyUpdatesTheSummary() {
    val two = listOf(entry("m1/a", LiveState.NEEDS, 3), entry("m1/b", LiveState.WORKING, 2))
    val plan = LiveModel.plan(true, two, "m1/a", emptyList(), labels)
    assertTrue(plan.combined)
    assertEquals(emptyList<String>(), plan.cancel)
    assertEquals(emptyList<LiveEntry>(), plan.post)
    assertEquals("Review", plan.summary?.chip)
  }

  @Test fun goingBackToOneEndsTheSummaryAndPostsEachAgain() {
    val left = listOf(entry("m1/a", LiveState.WORKING, 1), entry("m1/b", LiveState.DONE, 4))
    val plan = LiveModel.plan(true, left, "m1/b", emptyList(), labels)
    assertFalse(plan.combined)
    assertEquals(LiveSlot.POST, plan.slot)
    assertNull(plan.summary)
    assertEquals(listOf("m1/a", "m1/b"), plan.post.map { it.key })
    val gone = LiveModel.plan(true, listOf(entry("m1/a", LiveState.WORKING, 1)), null, listOf("m1/b"), labels)
    assertEquals(listOf("m1/b"), gone.cancel)
    assertEquals(listOf("m1/a"), gone.post.map { it.key })
  }

  @Test fun withOneOngoingOnlyTheChangedOneIsPosted() {
    val one = listOf(entry("m1/a", LiveState.WORKING, 1), entry("m1/b", LiveState.DONE, 2))
    val plan = LiveModel.plan(false, one, "m1/a", listOf("push:this/a"), labels)
    assertFalse(plan.combined)
    assertEquals(LiveSlot.POST, plan.slot)
    assertEquals(listOf("push:this/a"), plan.cancel)
    assertEquals(listOf("m1/a"), plan.post.map { it.key })
    val all = LiveModel.plan(false, one, null, emptyList(), labels, everything = true)
    assertEquals(listOf("m1/a", "m1/b"), all.post.map { it.key })
    assertEquals(LiveSlot.POST, all.slot)
  }

  @Test fun aPushLandsInTheCombinedNotification() {
    val a = LiveModel.fromApp(app(at = 1_000))!!
    val b = LiveModel.fromApp(app(at = 1_000) + mapOf("key" to "m1/s2", "sessionId" to "s2", "title" to "Docs"))!!
    val pushed = LiveModel.fromPush(push("waiting", question = "q1"), "m1", labels, listOf(a, b), 2_000)!!
    assertEquals("m1/s1", pushed.key)
    val merged = LiveModel.merge(a, pushed)!!
    val plan = LiveModel.plan(true, listOf(merged, b), merged.key, emptyList(), labels)
    assertTrue(plan.combined)
    assertEquals(emptyList<LiveEntry>(), plan.post)
    assertEquals("2 agents · 1 needs you · 1 working", plan.summary?.title)
    assertEquals("m1/s1", plan.summary?.target?.key)
    assertEquals(listOf(LiveAction.OPEN, LiveAction.APPROVE, LiveAction.DENY), plan.summary?.actions)
  }

  @Test fun aReplyIsTakenOnceForItsOwnQuestionWhileFresh() {
    assertFalse(LiveReplies.keep("q1", "   ", 0))
    assertFalse(LiveReplies.keep(null, "text", 0))
    assertTrue(LiveReplies.keep("q1", "  staging  ", 1_000))
    assertNull(LiveReplies.claim("q2", 1_000, replyTtl))
    assertEquals("staging", LiveReplies.claim("q1", 1_000, replyTtl))
    assertNull(LiveReplies.claim("q1", 1_000, replyTtl))
    assertTrue(LiveReplies.keep("q1", "x".repeat(LiveReplies.LIMIT + 5), 0))
    assertNull(LiveReplies.claim("q1", replyTtl + 1, replyTtl))
    assertTrue(LiveReplies.keep("q1", "x".repeat(LiveReplies.LIMIT + 5), 0))
    assertEquals(LiveReplies.LIMIT, LiveReplies.claim("q1", replyTtl, replyTtl)!!.length)
  }

  @Test fun labelsKeepTheirDefaultsForMissingWords() {
    val l = LiveLabels.of(mapOf("working" to "Trabajando", "needs" to " ", "deny" to 3))
    assertEquals("Trabajando", l.chip(LiveState.WORKING))
    assertEquals("Review", l.chip(LiveState.NEEDS))
    assertEquals("Deny", l.deny)
    assertEquals("Needs you", l.line(LiveState.NEEDS))
    assertEquals("Answer", l.answer)
    assertEquals("{count} agents", l.summaryAgents)
    assertEquals("{count} working", l.summaryWorking)
    assertEquals("{count} failed", l.summaryFailed)
    assertEquals("1 done", l.summaryDoneOne)
    assertEquals("{count} done", l.summaryDoneMany)
    assertEquals("+{count} more", l.summaryMore)
    assertEquals(15 * 60 * 1000L, l.keepMs)
    assertEquals(5 * 60 * 1000L, l.replyTtlMs)
    assertEquals(9, l.summaryLines)
    val n = LiveLabels.of(mapOf("keepMs" to 900_000.0, "replyTtlMs" to 300_000.0, "summaryLines" to 7.0))
    assertEquals(900_000L, n.keepMs)
    assertEquals(300_000L, n.replyTtlMs)
    assertEquals(7, n.summaryLines)
    assertEquals(15 * 60 * 1000L, LiveLabels.of(mapOf("keepMs" to -1.0)).keepMs)
  }

  @Test fun theSummaryUsesTheAppsRowsAndRanksByStateThenTheNewestState() {
    val a = entry("m1/a", LiveState.WORKING, 1).copy(line = "Trabajando · Docs · 1/8", since = 1)
    val b = entry("m1/b", LiveState.WORKING, 2).copy(since = 2)
    val s = LiveModel.summary(listOf(a, b), labels)!!
    assertEquals(listOf("mac · 2 working", "• Working · m1/b", "• Trabajando · Docs · 1/8"), s.lines)
  }

  @Test fun bothOnesOwnOngoingUpdateAndTheCombinedOneArePromoted() {
    assertTrue(LiveModel.promotes(entry("m1/a", LiveState.WORKING, 1)))
    assertTrue(LiveModel.promotes(entry("m1/a", LiveState.NEEDS, 1)))
    assertFalse(LiveModel.promotes(entry("m1/a", LiveState.DONE, 1)))
    assertFalse(LiveModel.promotes(entry("m1/a", LiveState.FAILED, 1)))
    val s = LiveModel.summary(listOf(entry("m1/a", LiveState.NEEDS, 3, "Fix login"), entry("m1/b", LiveState.WORKING, 2, "Docs")), labels)!!
    assertTrue(s.promoted)
  }

  @Test fun theCombinedNotificationsExpandedTextIsTheCompactTextThenEveryLine() {
    val s = LiveModel.summary((1..4).map { entry("m1/s$it", LiveState.WORKING, it.toLong(), "S$it") }, labels)!!
    assertEquals("mac 4", s.text)
    assertEquals("mac 4\nmac · 4 working\n• Working · S4\n• Working · S3\n• Working · S2\n• Working · S1", LiveModel.expandedText(s))
    assertEquals(setOf(0), s.headers)
  }

  @Test fun theCompactTextCountsTheProjectsThatDontFitInTheAppsWords() {
    val es = labels.copy(summaryNeedsOne = "1 te necesita", summaryNeedsMany = "{count} te necesitan", summaryMore = "+{count} más")
    fun e(key: String, state: LiveState, since: Long, project: String) = entry(key, state, since).copy(project = "m1:/w/$project", projectName = project)
    val entries =
      listOf(
        e("m1/a", LiveState.NEEDS, 9, "gentle-shell-gpui"),
        e("m1/b", LiveState.NEEDS, 8, "gentle-shell-gpui"),
        e("m1/c", LiveState.WORKING, 7, "gentlemobile"),
        e("m1/d", LiveState.WORKING, 6, "relay-demo"),
        e("m1/f", LiveState.WORKING, 5, "notes-sync"),
        e("m1/g", LiveState.WORKING, 4, "shop-landing"),
      )
    assertEquals("gentle-shell-gpui 2 te necesitan · gentlemobile 1 · relay-demo 1 · +2 más", LiveModel.summary(entries, es)!!.text)
    val long = "x".repeat(100)
    assertEquals("$long 1 · +1 more", LiveModel.summary(listOf(e("m1/a", LiveState.WORKING, 2, long), e("m1/b", LiveState.WORKING, 1, "y")), labels)!!.text)
  }

  @Test fun aPromotedPostCarriesOnlyTheStandardRequest() {
    assertEquals(mapOf("android.requestPromotedOngoing" to true), LiveModel.promotionExtras(true))
    assertEquals(emptyMap<String, Boolean>(), LiveModel.promotionExtras(false))
  }

  @Test fun aNewColourRepaintsOnlyWhatIsShowingAsItWas() {
    val one = entry("m1/a", LiveState.WORKING, 10)
    val dismissed = entry("m1/b", LiveState.DONE, 20)
    val own = LiveModel.repaint(false, listOf(one, dismissed), setOf("m1/a", "m1/gone"), labels)
    assertEquals(LivePlan(combined = false, cancel = emptyList(), post = listOf(one), summary = null, slot = LiveSlot.POST), own)

    val both = listOf(one, entry("m1/c", LiveState.NEEDS, 30))
    val combined = LiveModel.repaint(true, both, setOf(LiveModel.SUMMARY_KEY), labels)
    assertEquals(LivePlan(combined = true, cancel = emptyList(), post = emptyList(), summary = LiveModel.summary(both, labels), slot = LiveSlot.POST), combined)

    val swiped = LiveModel.repaint(true, both, emptySet(), labels)
    assertEquals(LivePlan(combined = true, cancel = emptyList(), post = emptyList(), summary = null, slot = LiveSlot.KEEP), swiped)
  }

  @Test fun anOngoingEntryNotRefreshedForThreeHoursIsGone() {
    val hours = 3L * 60 * 60 * 1000
    for (state in listOf("working", "needs")) {
      val e = LiveModel.fromApp(app(state = state, at = 1_000))!!
      assertFalse(LiveModel.expired(e, 1_000 + hours - 1))
      assertTrue(LiveModel.expired(e, 1_000 + hours))
      assertEquals(hours, LiveModel.remainingMs(e, 1_000))
      assertEquals(0L, LiveModel.remainingMs(e, 1_000 + hours + 5))
      assertEquals(1_000 + hours, LiveModel.endsAt(e))
      val refreshed = LiveModel.merge(e, LiveModel.fromApp(app(state = state, at = 5_000))!!)!!
      assertEquals(5_000 + hours, LiveModel.endsAt(refreshed))
    }
    val done = LiveModel.fromApp(app(state = "done", at = 1_000, keepMs = keep))!!
    assertEquals(1_000 + keep, LiveModel.endsAt(done))
  }

  @Test fun theSummaryGoesWithItsLastOngoingEntry() {
    val hours = 3L * 60 * 60 * 1000
    val s = LiveModel.summary(listOf(entry("m1/a", LiveState.WORKING, 10), entry("m1/b", LiveState.NEEDS, 20), entry("m1/c", LiveState.DONE, 99)), labels)!!
    assertEquals(20 + hours, s.endsAt)
  }

  @Test fun listsAStoredEntryWithItsRouteForTheApp() {
    val pushed = LiveModel.fromPush(push("waiting"), "m1", labels, emptyList(), 2_000)!!
    assertEquals(
      mapOf("key" to "push:this/s1", "machineId" to "", "via" to "m1", "hub" to "this", "aliases" to listOf("this"), "sessionId" to "s1", "state" to "needs"),
      LiveModel.listed(pushed),
    )
    assertEquals(
      mapOf("key" to "m1/s1", "machineId" to "m1", "via" to null, "hub" to null, "aliases" to listOf("this", "tailscale://box.tail1.ts.net:47471"), "sessionId" to "s1", "state" to "working"),
      LiveModel.listed(LiveModel.fromApp(app())!!),
    )
  }

  @Test fun theCardsButtonsAreTheLeadsWithOpenLast() {
    fun actions(vararg entries: LiveEntry): List<LiveAction> = LiveModel.summary(entries.toList(), labels)!!.card.actions
    val working = entry("m1/w", LiveState.WORKING, 9)
    assertEquals(listOf(LiveAction.APPROVE, LiveAction.DENY, LiveAction.OPEN), actions(working, entry("m1/n", LiveState.NEEDS, 1, question = "q1", ask = LiveAsk.CONFIRM)))
    assertEquals(listOf(LiveAction.REPLY, LiveAction.OPEN), actions(working, entry("m1/n", LiveState.NEEDS, 1).copy(actions = listOf(LiveAction.OPEN, LiveAction.REPLY))))
    assertEquals(listOf(LiveAction.ANSWER, LiveAction.OPEN), actions(working, entry("m1/n", LiveState.NEEDS, 1)))
    assertEquals(listOf(LiveAction.OPEN), actions(working, entry("m1/v", LiveState.WORKING, 1)))
  }

  @Test fun theCardLeadsWithItsSessionAndCountsTheOthers() {
    val s = LiveModel.summary(listOf(entry("m1/a", LiveState.WORKING, 3, "Docs"), entry("m1/b", LiveState.NEEDS, 2, "Fix login")), labels)!!
    assertEquals("m1/b", s.card.lead.key)
    assertEquals("mac · Review · 1 working", s.card.text)
    val planned = LiveModel.summary(listOf(entry("m1/a", LiveState.WORKING, 3, done = 8, total = 10), entry("m1/b", LiveState.WORKING, 2)), labels)!!
    assertEquals("8/10", planned.card.chip)
    assertEquals("Working", planned.chip)
  }

  @Test fun aCardWithNoProjectNamedLeavesItOut() {
    val s = LiveModel.summary(listOf(entry("m1/a", LiveState.WORKING, 3).copy(machineName = ""), entry("m1/b", LiveState.WORKING, 2)), labels)!!
    assertEquals("2 working", s.card.text)
    val asking = LiveModel.summary(listOf(entry("m1/a", LiveState.WORKING, 1), entry("m1/b", LiveState.NEEDS, 2).copy(machineName = "")), labels)!!
    assertEquals("Review · 1 working", asking.card.text)
  }

  private val colors = mapOf("colorNeeds" to "#e5c07b", "colorFailed" to "#E06C75", "colorWorking" to "#f095c8", "colorDone" to "#8ccf7e", "colorNeedsPill" to "#8b754b")
  private val colored = LiveLabels.of(colors)
  private val needs = 0xFFE5C07B.toInt()
  private val failed = 0xFFE06C75.toInt()
  private val working = 0xFFF095C8.toInt()
  private val done = 0xFF8CCF7E.toInt()

  private fun card(labels: LiveLabels, vararg states: LiveState): LiveCard =
    LiveModel.summary(states.mapIndexed { i, state -> entry("m1/s$i", state, i.toLong(), done = 1, total = 5) }, labels)!!.card

  @Test fun theBarHasASegmentPerSessionInItsStatesColourTheMostUrgentFirst() {
    val card = card(colored, LiveState.DONE, LiveState.WORKING, LiveState.FAILED, LiveState.NEEDS, LiveState.WORKING)
    assertEquals(listOf(LiveSegment(1, needs), LiveSegment(1, working), LiveSegment(1, working), LiveSegment(1, failed), LiveSegment(1, done)), card.segments)
  }

  @Test fun theBarKeepsASegmentPerSessionUpToTheSystemsLimit() {
    val ten = listOf(LiveState.NEEDS, LiveState.FAILED) + List(8) { LiveState.WORKING }
    assertEquals(listOf(LiveSegment(1, needs)) + List(8) { LiveSegment(1, working) } + LiveSegment(1, failed), card(colored, *ten.toTypedArray()).segments)
  }

  @Test fun overTheSystemsLimitTheBarHasASegmentPerStateAsLongAsItsSessions() {
    val eleven = listOf(LiveState.DONE, LiveState.NEEDS, LiveState.FAILED, LiveState.DONE) + List(7) { LiveState.WORKING }
    assertEquals(listOf(LiveSegment(1, needs), LiveSegment(7, working), LiveSegment(1, failed), LiveSegment(2, done)), card(colored, *eleven.toTypedArray()).segments)
    assertEquals(listOf(LiveSegment(11, working)), card(colored, *Array(11) { LiveState.WORKING }).segments)
  }

  @Test fun theChipSaysHowManyNeedYouWhenSeveralDo() {
    assertEquals("Review", card(labels, LiveState.NEEDS, LiveState.WORKING).chip)
    assertEquals("2 need you", card(labels, LiveState.NEEDS, LiveState.NEEDS, LiveState.WORKING).chip)
    assertEquals("3 te necesitan", card(labels.copy(summaryNeedsMany = "{count} te necesitan"), LiveState.NEEDS, LiveState.NEEDS, LiveState.NEEDS).chip)
    assertEquals("1/5", card(labels, LiveState.WORKING, LiveState.WORKING).chip)
  }

  @Test fun theAccentIsTheNeedsPillOnlyWhileSomeoneNeedsYou() {
    assertEquals(0xFF8B754B.toInt(), card(colored, LiveState.WORKING, LiveState.NEEDS).accent)
    assertNull(card(colored, LiveState.WORKING, LiveState.WORKING, LiveState.FAILED).accent)
  }

  @Test fun aColourThatIsNotRrggbbIsIgnored() {
    for (bad in listOf("red", "#fff", "#e5c07b80", "e5c07b", "#e5c07g", " #e5c07b", "#e5c07b\n", "", 7, null)) {
      val card = card(LiveLabels.of(colors + mapOf("colorNeeds" to bad, "colorNeedsPill" to bad)), LiveState.NEEDS, LiveState.WORKING)
      assertEquals("$bad", listOf(LiveSegment(1, null), LiveSegment(1, working)), card.segments)
      assertNull("$bad", card.accent)
    }
  }

  @Test fun labelsStoredByAnOlderVersionHaveNoColoursAndLeaveTodaysAccent() {
    val card = card(LiveLabels.of(mapOf("working" to "Trabajando", "needs" to "Revisar", "keepMs" to 900_000)), LiveState.NEEDS, LiveState.WORKING)
    assertEquals("Revisar", card.chip)
    assertEquals(listOf(LiveSegment(1, null), LiveSegment(1, null)), card.segments)
    assertNull(card.accent)
  }

  @Test fun whatIsStoredGivesTheSameLabelsAndColoursBack() {
    val own = colored.copy(working = "Trabajando", channelDescription = "Agentes", keepMs = 1, replyTtlMs = 2, summaryLines = 3)
    assertEquals(own, LiveLabels.of(own.stored()))
    assertEquals("#e5c07b", own.stored()["colorNeeds"])
    assertEquals(labels, LiveLabels.of(labels.stored()))
  }

  @Test fun aNewThemesColoursRepaintTheSummaryOnlyWhileItIsShowing() {
    val both = listOf(entry("m1/a", LiveState.WORKING, 1), entry("m1/b", LiveState.NEEDS, 2))
    val next = LiveLabels.of(colors + ("colorNeeds" to "#112233"))
    assertNotEquals(colored.colors, next.colors)
    assertEquals(colored.colors, colored.copy(working = "Trabajando").colors)
    val shown = LiveModel.repaint(true, both, setOf(LiveModel.SUMMARY_KEY), next).summary!!
    assertEquals(listOf(LiveSegment(1, 0xFF112233.toInt()), LiveSegment(1, working)), shown.card.segments)
    val dismissed = LiveModel.repaint(true, both, emptySet(), next)
    assertNull(dismissed.summary)
    assertEquals(emptyList<LiveEntry>(), dismissed.post)
  }

  @Test fun theColoursChangeOnlyTheAndroid16Card() {
    val one = listOf(entry("m1/a", LiveState.NEEDS, 1, done = 1, total = 5), entry("m1/b", LiveState.DONE, 2))
    assertEquals(LiveModel.plan(false, one, "m1/a", emptyList(), LiveLabels()), LiveModel.plan(false, one, "m1/a", emptyList(), colored))
    val several = one + entry("m1/c", LiveState.NEEDS, 3)
    val plain = LiveModel.summary(several, LiveLabels())!!
    assertEquals(plain, LiveModel.summary(several, colored)!!.copy(card = plain.card))
    assertEquals("Review", plain.chip)
    assertEquals("m1/a", plain.progress?.key)
  }
}
