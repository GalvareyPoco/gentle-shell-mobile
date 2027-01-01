package com.gentlemobile.unifiedpush

enum class LiveState(val wire: String) {
  WORKING("working"),
  NEEDS("needs"),
  DONE("done"),
  FAILED("failed");

  val ongoing: Boolean get() = this == WORKING || this == NEEDS

  companion object {
    fun of(wire: Any?): LiveState? = values().firstOrNull { it.wire == wire }

    fun ofPush(state: String?): LiveState? =
      when (state) {
        "working" -> WORKING
        "waiting" -> NEEDS
        "idle" -> DONE
        "error" -> FAILED
        else -> null
      }
  }
}

enum class LiveAction(val wire: String) {
  OPEN("open"),
  APPROVE("approve"),
  DENY("deny"),
  ANSWER("answer"),
  REPLY("reply");

  val answer: String? get() = if (this == APPROVE || this == DENY || this == REPLY) wire else null

  companion object {
    fun of(wire: Any?): LiveAction? = values().firstOrNull { it.wire == wire }
  }
}

object LiveAsk {
  const val CONFIRM = "confirm"
  const val CHOICE = "choice"
  const val TEXT = "text"

  fun of(wire: Any?): String? = (wire as? String)?.takeIf { it == CONFIRM || it == CHOICE || it == TEXT }
}

data class LiveColors(
  val needs: String? = null,
  val failed: String? = null,
  val working: String? = null,
  val done: String? = null,
  val needsPill: String? = null,
) {
  fun of(state: LiveState): Int? =
    argb(
      when (state) {
        LiveState.NEEDS -> needs
        LiveState.FAILED -> failed
        LiveState.WORKING -> working
        LiveState.DONE -> done
      },
    )

  val pill: Int? get() = argb(needsPill)

  private fun argb(hex: String?): Int? = hex?.let { (0xFF000000L or it.drop(1).toLong(16)).toInt() }

  companion object {
    fun of(map: Map<String, Any?>): LiveColors {
      fun color(name: String): String? = (map[name] as? String)?.takeIf { PushStore.COLOR.matches(it) }
      return LiveColors(
        needs = color("colorNeeds"),
        failed = color("colorFailed"),
        working = color("colorWorking"),
        done = color("colorDone"),
        needsPill = color("colorNeedsPill"),
      )
    }
  }
}

data class LiveSegment(val length: Int, val color: Int?)

data class LiveLabels(
  val working: String = "Working",
  val needs: String = "Review",
  val done: String = "Done",
  val failed: String = "Failed",
  val needsLine: String = "Needs you",
  val doneLine: String = "Finished",
  val failedLine: String = "Stopped with an error",
  val open: String = "Open",
  val approve: String = "Approve",
  val deny: String = "Deny",
  val answer: String = "Answer",
  val replyHint: String = "Your answer",
  val summaryAgents: String = "{count} agents",
  val summaryNeedsOne: String = "1 needs you",
  val summaryNeedsMany: String = "{count} need you",
  val summaryWorking: String = "{count} working",
  val summaryFailed: String = "{count} failed",
  val summaryDoneOne: String = "1 done",
  val summaryDoneMany: String = "{count} done",
  val summaryMore: String = "+{count} more",
  val resting: String = "No active agents in sight",
  val channel: String = "Agent activity",
  val channelDescription: String = "",
  val keepMs: Long = 15 * 60 * 1000L,
  val replyTtlMs: Long = 5 * 60 * 1000L,
  val summaryLines: Int = 9,
  val colors: LiveColors = LiveColors(),
) {
  fun stored(): Map<String, Any> {
    val out = mutableMapOf<String, Any>(
      "working" to working,
      "needs" to needs,
      "done" to done,
      "failed" to failed,
      "needsLine" to needsLine,
      "doneLine" to doneLine,
      "failedLine" to failedLine,
      "open" to open,
      "approve" to approve,
      "deny" to deny,
      "answer" to answer,
      "replyHint" to replyHint,
      "summaryAgents" to summaryAgents,
      "summaryNeedsOne" to summaryNeedsOne,
      "summaryNeedsMany" to summaryNeedsMany,
      "summaryWorking" to summaryWorking,
      "summaryFailed" to summaryFailed,
      "summaryDoneOne" to summaryDoneOne,
      "summaryDoneMany" to summaryDoneMany,
      "summaryMore" to summaryMore,
      "resting" to resting,
      "channel" to channel,
      "channelDescription" to channelDescription,
      "keepMs" to keepMs,
      "replyTtlMs" to replyTtlMs,
      "summaryLines" to summaryLines,
    )
    colors.needs?.let { out["colorNeeds"] = it }
    colors.failed?.let { out["colorFailed"] = it }
    colors.working?.let { out["colorWorking"] = it }
    colors.done?.let { out["colorDone"] = it }
    colors.needsPill?.let { out["colorNeedsPill"] = it }
    return out
  }

  fun chip(state: LiveState): String =
    when (state) {
      LiveState.WORKING -> working
      LiveState.NEEDS -> needs
      LiveState.DONE -> done
      LiveState.FAILED -> failed
    }

  fun line(state: LiveState): String =
    when (state) {
      LiveState.WORKING -> working
      LiveState.NEEDS -> needsLine
      LiveState.DONE -> doneLine
      LiveState.FAILED -> failedLine
    }

  companion object {
    private const val LIMIT = 200
    private const val NUMBER_LIMIT = 86_400_000.0
    private const val LINES_LIMIT = 50L

    fun of(map: Map<String, Any?>): LiveLabels {
      val d = LiveLabels()
      fun word(name: String, default: String): String = (map[name] as? String)?.trim()?.takeIf { it.isNotEmpty() }?.take(LIMIT) ?: default
      fun number(name: String, default: Long): Long = (map[name] as? Number)?.toDouble()?.takeIf { it.isFinite() && it >= 0 && it <= NUMBER_LIMIT }?.toLong() ?: default
      return LiveLabels(
        working = word("working", d.working),
        needs = word("needs", d.needs),
        done = word("done", d.done),
        failed = word("failed", d.failed),
        needsLine = word("needsLine", d.needsLine),
        doneLine = word("doneLine", d.doneLine),
        failedLine = word("failedLine", d.failedLine),
        open = word("open", d.open),
        approve = word("approve", d.approve),
        deny = word("deny", d.deny),
        answer = word("answer", d.answer),
        replyHint = word("replyHint", d.replyHint),
        summaryAgents = word("summaryAgents", d.summaryAgents),
        summaryNeedsOne = word("summaryNeedsOne", d.summaryNeedsOne),
        summaryNeedsMany = word("summaryNeedsMany", d.summaryNeedsMany),
        summaryWorking = word("summaryWorking", d.summaryWorking),
        summaryFailed = word("summaryFailed", d.summaryFailed),
        summaryDoneOne = word("summaryDoneOne", d.summaryDoneOne),
        summaryDoneMany = word("summaryDoneMany", d.summaryDoneMany),
        summaryMore = word("summaryMore", d.summaryMore),
        resting = word("resting", d.resting),
        channel = word("channel", d.channel),
        channelDescription = (map["channelDescription"] as? String)?.take(LIMIT) ?: d.channelDescription,
        keepMs = number("keepMs", d.keepMs),
        replyTtlMs = number("replyTtlMs", d.replyTtlMs),
        summaryLines = number("summaryLines", d.summaryLines.toLong()).coerceAtMost(LINES_LIMIT).toInt(),
        colors = LiveColors.of(map),
      )
    }
  }
}

data class LiveEntry(
  val key: String,
  val session: String,
  val machine: String,
  val aliases: List<String>,
  val via: String?,
  val hub: String?,
  val title: String,
  val text: String,
  val state: LiveState,
  val chip: String,
  val at: Long,
  val expiresAt: Long,
  val done: Int,
  val total: Int,
  val question: String?,
  val ask: String? = null,
  val since: Long = at,
  val actions: List<LiveAction> = LiveModel.pushActions(state, question),
  val links: List<String> = emptyList(),
  val line: String = "",
  val project: String = "",
  val projectName: String = "",
  val machineName: String = "",
) {
  val ongoing: Boolean get() = state.ongoing
  val hasProgress: Boolean get() = total > 0 && done in 0..total
}

data class LiveCard(
  val lead: LiveEntry,
  val text: String,
  val chip: String,
  val segments: List<LiveSegment>,
  val accent: Int?,
) {
  val title: String get() = lead.title
  val actions: List<LiveAction> get() = lead.actions.filter { it != LiveAction.OPEN } + LiveAction.OPEN
}

data class LiveSummary(
  val title: String,
  val state: LiveState,
  val chip: String,
  val lines: List<String>,
  val text: String,
  val rows: List<LiveEntry>,
  val more: Int,
  val progress: LiveEntry?,
  val target: LiveEntry?,
  val card: LiveCard,
  val at: Long,
  val endsAt: Long,
  val headers: Set<Int> = emptySet(),
  val promoted: Boolean = true,
) {
  val actions: List<LiveAction> get() = target?.actions ?: listOf(LiveAction.OPEN)
}

enum class LiveSlot { KEEP, POST, CLEAR }

data class LivePlan(
  val combined: Boolean,
  val cancel: List<String>,
  val post: List<LiveEntry>,
  val summary: LiveSummary?,
  val slot: LiveSlot,
)

object LiveReplies {
  const val KEY = "gentle_live_reply"
  const val LIMIT = 4000
  private const val ID_LIMIT = 512
  private var kept: Triple<String, String, Long>? = null

  @Synchronized
  fun keep(question: String?, text: CharSequence?, now: Long): Boolean {
    val id = question?.takeIf { it.isNotEmpty() && it.length <= ID_LIMIT } ?: return false
    val reply = text?.toString()?.trim()?.takeIf { it.isNotEmpty() }?.take(LIMIT) ?: return false
    kept = Triple(id, reply, now)
    return true
  }

  @Synchronized
  fun claim(question: String, now: Long, ttlMs: Long): String? {
    val k = kept ?: return null
    if (k.first != question) return null
    kept = null
    return if (now - k.third <= ttlMs) k.second else null
  }
}

object LiveModel {
  private const val ID_LIMIT = 512
  private const val TEXT_LIMIT = 500
  private const val ALIASES_LIMIT = 8
  private const val LINK_LIMIT = 4096

  const val SUMMARY_KEY = "summary"

  const val ONGOING_TIMEOUT_MS = 3L * 60 * 60 * 1000

  private const val EXTRA_REQUEST_PROMOTED_ONGOING = "android.requestPromotedOngoing"

  const val COMPACT_CHARS = 80

  private const val SEGMENTS_LIMIT = 10

  fun pushActions(state: LiveState, question: String?): List<LiveAction> =
    when {
      state != LiveState.NEEDS -> listOf(LiveAction.OPEN)
      !question.isNullOrEmpty() -> listOf(LiveAction.OPEN, LiveAction.APPROVE, LiveAction.DENY)
      else -> listOf(LiveAction.OPEN, LiveAction.ANSWER)
    }

  private fun rank(state: LiveState): Int =
    when (state) {
      LiveState.NEEDS -> 0
      LiveState.WORKING -> 1
      LiveState.FAILED -> 2
      LiveState.DONE -> 3
    }

  fun ordered(entries: Collection<LiveEntry>): List<LiveEntry> =
    entries.sortedWith(compareBy<LiveEntry> { rank(it.state) }.thenByDescending { it.since }.thenBy { it.key })

  fun combines(entries: Collection<LiveEntry>): Boolean = entries.count { it.ongoing } >= 2

  fun line(e: LiveEntry): String = e.line.ifEmpty { "${e.chip} · ${e.title}" + (if (e.hasProgress) " · ${e.done}/${e.total}" else "") }

  fun projectOf(e: LiveEntry): String = e.project.ifEmpty { e.machine.ifEmpty { "push:" + (e.hub ?: "") } }

  fun projectNameOf(e: LiveEntry): String = e.projectName.ifEmpty { machineNameOf(e) }

  fun machineNameOf(e: LiveEntry): String = e.machineName.ifEmpty { e.text.split(" · ").getOrNull(1)?.trim() ?: "" }

  private fun named(name: String, rest: String, separator: String = " · "): String = if (name.isEmpty()) rest else "$name$separator$rest"

  fun promotes(e: LiveEntry): Boolean = e.ongoing

  fun promotionExtras(promoted: Boolean): Map<String, Boolean> = if (promoted) mapOf(EXTRA_REQUEST_PROMOTED_ONGOING to true) else emptyMap()

  private fun segments(sorted: List<LiveEntry>, colors: LiveColors): List<LiveSegment> =
    if (sorted.size <= SEGMENTS_LIMIT) {
      sorted.map { LiveSegment(1, colors.of(it.state)) }
    } else {
      sorted.groupBy { it.state }.map { (state, same) -> LiveSegment(same.size, colors.of(state)) }
    }

  private fun card(entries: List<LiveEntry>, labels: LiveLabels): LiveCard {
    val lead = entries.first()
    val segments = segments(entries, labels.colors)
    val project = projectNameOf(lead)
    val others = countsText(entries.filter { it.state != lead.state }, labels)
    fun join(vararg parts: String): String = parts.filter { it.isNotEmpty() }.joinToString(" · ")
    if (lead.state == LiveState.NEEDS) {
      val needs = entries.count { it.state == LiveState.NEEDS }
      val chip = if (needs > 1) count(labels.summaryNeedsMany, needs) else labels.needs
      return LiveCard(lead, join(project, chip, others), chip, segments, labels.colors.pill)
    }
    val working = count(labels.summaryWorking, entries.count { it.state == LiveState.WORKING })
    val chip = if (lead.hasProgress) "${lead.done}/${lead.total}" else labels.working
    return LiveCard(lead, join(working, project, others), chip, segments, null)
  }

  fun expandedText(s: LiveSummary): String = s.text + "\n" + s.lines.joinToString("\n")

  private fun compactProject(group: List<LiveEntry>, labels: LiveLabels): String {
    val name = projectNameOf(group.first())
    val needs = group.count { it.state == LiveState.NEEDS }
    if (needs == 0) return named(name, group.size.toString(), " ")
    val words = if (needs == 1) count(labels.summaryNeedsOne, 1) else count(labels.summaryNeedsMany, needs)
    val others = group.size - needs
    return named(name, words, " ") + (if (others > 0) " +$others" else "")
  }

  private fun compact(groups: List<List<LiveEntry>>, labels: LiveLabels): String {
    val parts = groups.map { compactProject(it, labels) }
    fun cut(k: Int): String = parts.take(k).joinToString(" · ") + (if (k < parts.size) " · " + count(labels.summaryMore, parts.size - k) else "")
    for (k in parts.size downTo 2) {
      val text = cut(k)
      if (text.length <= COMPACT_CHARS) return text
    }
    return cut(1)
  }

  private fun count(word: String, n: Int): String = word.replace("{count}", n.toString())

  fun countsText(entries: Collection<LiveEntry>, labels: LiveLabels): String {
    val needs = entries.count { it.state == LiveState.NEEDS }
    val working = entries.count { it.state == LiveState.WORKING }
    val failed = entries.count { it.state == LiveState.FAILED }
    val done = entries.count { it.state == LiveState.DONE }
    val parts = mutableListOf<String>()
    if (needs > 0) parts.add(if (needs == 1) count(labels.summaryNeedsOne, 1) else count(labels.summaryNeedsMany, needs))
    if (working > 0) parts.add(count(labels.summaryWorking, working))
    if (failed > 0) parts.add(count(labels.summaryFailed, failed))
    if (done > 0) parts.add(if (done == 1) count(labels.summaryDoneOne, 1) else count(labels.summaryDoneMany, done))
    return parts.joinToString(" · ")
  }

  private fun shown(sorted: List<LiveEntry>, groups: List<List<LiveEntry>>, budget: Int): Set<LiveEntry> {
    if (budget <= 0 || groups.size + sorted.size <= budget) return sorted.toSet()
    val room = maxOf(3, budget) - 1
    val fit = groups.take(maxOf(1, minOf(groups.size, room / 2)))
    val out = LinkedHashSet(fit.map { it.first() })
    val keys = fit.map { projectOf(it.first()) }.toSet()
    var left = room - 2 * fit.size
    for (e in sorted) {
      if (left <= 0) break
      if (e in out || projectOf(e) !in keys) continue
      out.add(e)
      left--
    }
    return out
  }

  fun summary(entries: Collection<LiveEntry>, labels: LiveLabels): LiveSummary? {
    if (!combines(entries)) return null
    val sorted = ordered(entries)
    val groups = sorted.groupBy { projectOf(it) }.values.toList()
    val shown = shown(sorted, groups, labels.summaryLines)
    val lines = mutableListOf<String>()
    val headers = mutableSetOf<Int>()
    val rows = mutableListOf<LiveEntry>()
    for (group in groups) {
      val mine = group.filter { it in shown }
      if (mine.isEmpty()) continue
      val plans = group.filter { it.ongoing && it.hasProgress }
      val plan = if (plans.isEmpty()) "" else " · " + plans.sumOf { it.done } + "/" + plans.sumOf { it.total }
      headers.add(lines.size)
      lines.add(named(projectNameOf(group.first()), countsText(group, labels) + plan))
      for (e in mine) lines.add("• " + line(e))
      rows.addAll(mine)
    }
    val more = sorted.size - shown.size
    if (more > 0) lines.add(count(labels.summaryMore, more))
    val states = countsText(sorted, labels)
    val agents = count(labels.summaryAgents, sorted.size)
    val lead = sorted.first()
    return LiveSummary(
      title = if (states.isEmpty()) agents else "$agents · $states",
      state = lead.state,
      chip = labels.chip(lead.state),
      lines = lines,
      text = compact(groups, labels),
      rows = rows,
      more = more,
      progress = sorted.firstOrNull { it.ongoing && it.hasProgress },
      target = sorted.firstOrNull { it.state == LiveState.NEEDS },
      card = card(sorted, labels),
      at = entries.maxOf { it.at },
      endsAt = entries.filter { it.ongoing }.maxOf { endsAt(it) },
      headers = headers,
    )
  }

  fun plan(wasCombined: Boolean, entries: List<LiveEntry>, shown: String?, ended: List<String>, labels: LiveLabels, everything: Boolean = false): LivePlan {
    val summary = summary(entries, labels)
    if (summary != null) {
      val own = if (!wasCombined || everything) entries.map { it.key } else emptyList()
      return LivePlan(combined = true, cancel = (ended + own).distinct(), post = emptyList(), summary = summary, slot = LiveSlot.POST)
    }
    val post = if (wasCombined || everything) ordered(entries) else entries.filter { it.key == shown }
    val slot =
      when {
        entries.none { it.ongoing } -> LiveSlot.CLEAR
        post.any { it.ongoing } -> LiveSlot.POST
        else -> LiveSlot.KEEP
      }
    return LivePlan(combined = false, cancel = ended.distinct(), post = post, summary = null, slot = slot)
  }

  fun alone(entries: Collection<LiveEntry>): LiveEntry? = entries.filter { it.ongoing }.singleOrNull()

  fun resting(entries: Collection<LiveEntry>, key: String?): LiveEntry? =
    entries.firstOrNull { it.key == key && !it.ongoing }?.copy(done = -1, total = -1)

  fun showing(tags: Set<String>, slot: Boolean, combined: Boolean, entries: Collection<LiveEntry>): Set<String> =
    when {
      !slot -> tags
      combined -> tags + SUMMARY_KEY
      else -> tags + entries.filter { it.ongoing }.map { it.key }
    }

  fun repaint(combined: Boolean, entries: List<LiveEntry>, showing: Set<String>, labels: LiveLabels): LivePlan {
    val post = entries.filter { it.key in showing }
    val summary = if (SUMMARY_KEY in showing) summary(entries, labels) else null
    return LivePlan(
      combined = combined,
      cancel = emptyList(),
      post = post,
      summary = summary,
      slot = if (summary != null || post.any { it.ongoing }) LiveSlot.POST else LiveSlot.KEEP,
    )
  }

  fun endsAt(entry: LiveEntry): Long = if (entry.ongoing) entry.at + ONGOING_TIMEOUT_MS else entry.expiresAt

  fun expired(entry: LiveEntry, now: Long): Boolean = endsAt(entry) <= now

  fun remainingMs(entry: LiveEntry, now: Long): Long = maxOf(0, endsAt(entry) - now)

  fun listed(e: LiveEntry): Map<String, Any?> =
    mapOf("key" to e.key, "machineId" to e.machine, "via" to e.via, "hub" to e.hub, "aliases" to e.aliases, "sessionId" to e.session, "state" to e.state.wire)

  fun fromApp(map: Map<String, Any?>): LiveEntry? {
    fun id(name: String): String? = (map[name] as? String)?.takeIf { it.isNotEmpty() && it.length <= ID_LIMIT }
    fun text(name: String): String = ((map[name] as? String) ?: "").take(TEXT_LIMIT)
    fun number(name: String): Long? = (map[name] as? Number)?.toDouble()?.takeIf { it.isFinite() }?.toLong()
    val key = id("key") ?: return null
    val machine = id("machineId") ?: return null
    val session = id("sessionId") ?: return null
    val state = LiveState.of(map["state"]) ?: return null
    val at = number("at") ?: return null
    val title = text("title").trim().takeIf { it.isNotEmpty() } ?: return null
    val keep = number("keepMs") ?: 0
    val done = number("done")?.toInt() ?: -1
    val total = number("total")?.toInt() ?: -1
    val planned = total > 0 && done in 0..total
    val aliases = (map["aliases"] as? List<*>)?.filterIsInstance<String>()?.filter { it.isNotEmpty() && it.length <= ID_LIMIT }?.take(ALIASES_LIMIT) ?: emptyList()
    val actions = (map["actions"] as? List<*>)?.mapNotNull { LiveAction.of(it) }?.distinct()?.takeIf { it.isNotEmpty() } ?: listOf(LiveAction.OPEN)
    val links = (map["links"] as? List<*>)?.filterIsInstance<String>()?.filter { it.isNotEmpty() && it.length <= LINK_LIMIT }?.takeIf { it.size == actions.size } ?: emptyList()
    return LiveEntry(
      key = key,
      session = session,
      machine = machine,
      aliases = aliases,
      via = null,
      hub = null,
      title = title,
      text = text("text"),
      state = state,
      chip = text("chip"),
      at = at,
      expiresAt = if (state.ongoing) 0 else at + maxOf(0, keep),
      done = if (planned) done else -1,
      total = if (planned) total else -1,
      question = if (state == LiveState.NEEDS) id("question") else null,
      ask = if (state == LiveState.NEEDS) LiveAsk.of(map["ask"]) else null,
      since = number("since") ?: at,
      actions = actions,
      links = links,
      line = text("line"),
      project = id("project") ?: machine,
      projectName = text("projectName").trim(),
      machineName = text("machineName").trim(),
    )
  }

  fun fromPush(payload: PushPayload, via: String?, labels: LiveLabels, existing: Collection<LiveEntry>, now: Long): LiveEntry? {
    val state = LiveState.ofPush(payload.state) ?: return null
    val session = payload.session ?: return null
    val hub = payload.machine ?: return null
    if (via == null) return null
    val known = find(existing, session, hub)
    val name = payload.body.substringAfter(" · ", "").trim()
    val planned = payload.done != null && payload.total != null
    val line = labels.line(state) + (if (name.isNotEmpty()) " · $name" else "")
    return LiveEntry(
      key = known?.key ?: "push:$hub/$session",
      session = session,
      machine = known?.machine ?: "",
      aliases = known?.aliases ?: listOf(hub),
      via = via,
      hub = hub,
      title = payload.title,
      text = if (planned) "$line · ${payload.done}/${payload.total}" else line,
      state = state,
      chip = labels.chip(state),
      at = now,
      expiresAt = if (state.ongoing) 0 else now + labels.keepMs,
      done = if (planned) payload.done!! else -1,
      total = if (planned) payload.total!! else -1,
      question = if (state == LiveState.NEEDS) payload.question else null,
      ask = if (state == LiveState.NEEDS && payload.question != null) LiveAsk.CONFIRM else null,
      since = now,
      project = known?.project?.takeIf { it.isNotEmpty() } ?: "push:$hub",
      projectName = known?.projectName?.takeIf { it.isNotEmpty() } ?: name,
      machineName = known?.machineName?.takeIf { it.isNotEmpty() } ?: name,
    )
  }

  fun find(existing: Collection<LiveEntry>, session: String, hub: String): LiveEntry? =
    existing.firstOrNull { it.session == session && (hub in it.aliases || it.hub == hub) }

  fun takenOver(existing: Collection<LiveEntry>, next: LiveEntry): List<String> =
    existing.filter { it.key != next.key && it.session == next.session && it.machine.isEmpty() && it.hub != null && it.hub in next.aliases }.map { it.key }

  fun merge(old: LiveEntry?, next: LiveEntry): LiveEntry? {
    if (old == null) return next
    if (next.at < old.at) return null
    val asked = if (next.state == LiveState.NEEDS && next.question.isNullOrEmpty() && old.state == LiveState.NEEDS && !old.question.isNullOrEmpty()) old else next
    val expiresAt =
      when {
        next.ongoing -> 0
        !old.ongoing && old.expiresAt > 0 -> minOf(old.expiresAt, next.expiresAt)
        else -> next.expiresAt
      }
    return next.copy(
      machine = next.machine.ifEmpty { old.machine },
      aliases = next.aliases.ifEmpty { old.aliases },
      via = next.via ?: old.via,
      hub = next.hub ?: old.hub,
      question = if (next.state == LiveState.NEEDS) asked.question else null,
      ask = if (next.state == LiveState.NEEDS && !asked.question.isNullOrEmpty()) asked.ask else null,
      actions = asked.actions,
      links = asked.links,
      project = next.project.ifEmpty { old.project },
      projectName = next.projectName.ifEmpty { old.projectName },
      machineName = next.machineName.ifEmpty { old.machineName },
      expiresAt = expiresAt,
      since = if (old.state == next.state) minOf(old.since, next.since) else next.since,
    )
  }
}
