// Live-update entries per agent session, kept free of Android types so they can be unit-tested.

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

/** ANSWER opens the session at its question; REPLY is Answer with a reply field (free text), offered prefilled in the app. */
enum class LiveAction(val wire: String) {
  OPEN("open"),
  APPROVE("approve"),
  DENY("deny"),
  ANSWER("answer"),
  REPLY("reply");

  /** The answer its link carries (`answer=`); null for Open and Answer, which only open the session. */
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

/**
 * The words shown with the app closed, as the app last set them (English until then), and the app's
 * numbers for then.
 */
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
  val channel: String = "Agent activity",
  val channelDescription: String = "",
  // Until the app sends its own numbers (first run after an update): the app's defaults.
  val keepMs: Long = 15 * 60 * 1000L,
  val replyTtlMs: Long = 5 * 60 * 1000L,
  val summaryLines: Int = 9,
) {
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
    /** A day, in ms: no keep or wait is longer. */
    private const val NUMBER_LIMIT = 86_400_000.0
    private const val LINES_LIMIT = 50L

    /** From the app's map; a word missing or blank keeps its default. */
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
        channel = word("channel", d.channel),
        channelDescription = (map["channelDescription"] as? String)?.take(LIMIT) ?: d.channelDescription,
        keepMs = number("keepMs", d.keepMs),
        replyTtlMs = number("replyTtlMs", d.replyTtlMs),
        summaryLines = number("summaryLines", d.summaryLines.toLong()).coerceAtMost(LINES_LIMIT).toInt(),
      )
    }
  }
}

data class LiveEntry(
  val key: String,
  val session: String,
  /** The app's machine id; '' for a pushed update the app hasn't taken over. */
  val machine: String,
  val aliases: List<String>,
  /** A pushed update's route: the app's id of the machine subscribed to, and the host's name for the session's machine. */
  val via: String?,
  val hub: String?,
  val title: String,
  val text: String,
  val state: LiveState,
  val chip: String,
  val at: Long,
  /** Not ongoing: when it goes (ms); 0 while ongoing. */
  val expiresAt: Long,
  val done: Int,
  val total: Int,
  val question: String?,
  val ask: String? = null,
  /** When it entered its state (ms): the newest first among the summary's equals. */
  val since: Long = at,
  val actions: List<LiveAction> = LiveModel.pushActions(state, question),
  /** The app's link for each action, in the same order; empty: the push link ([via], [hub]). */
  val links: List<String> = emptyList(),
  val line: String = "",
  /** Its project (the app's workspace, `<machine>:<folder>`), which the combined notification groups by; '' when kept before projects were recorded ([LiveModel.projectOf]). */
  val project: String = "",
  val projectName: String = "",
  val machineName: String = "",
) {
  val ongoing: Boolean get() = state.ongoing
  val hasProgress: Boolean get() = total > 0 && done in 0..total
}

/** What a promoted summary shows (Android 16+): a small card has room for one session, the lead one. */
data class LiveCard(
  val lead: LiveEntry,
  val text: String,
  val chip: String,
  /** The other sessions, one short line each, then how many more. */
  val lines: List<String>,
  /** The lead, when its plan is what the card draws; null: the card draws [expanded]. */
  val progress: LiveEntry?,
) {
  val title: String get() = lead.title
  val expanded: String get() = (listOf(text) + lines).joinToString("\n")
  val actions: List<LiveAction> get() = lead.actions.filter { it != LiveAction.OPEN } + LiveAction.OPEN
}

data class LiveSummary(
  /** "5 agents · 1 needs you · 3 working · 1 done". */
  val title: String,
  val state: LiveState,
  val chip: String,
  val lines: List<String>,
  /** Every project with its counts, needs-you first, within [LiveModel.COMPACT_CHARS]: what the Live Update card shows under the title. */
  val text: String,
  val rows: List<LiveEntry>,
  val more: Int,
  val progress: LiveEntry?,
  /** The session that needs you, whose actions and tap it offers; null: it opens the app. */
  val target: LiveEntry?,
  val card: LiveCard,
  val at: Long,
  /** When it goes by itself: with its last ongoing entry. */
  val endsAt: Long,
  val headers: Set<Int> = emptySet(),
  /** Promoted to a Live Update: its compact [text] fits the card the system cuts to two lines. */
  val promoted: Boolean = true,
) {
  val actions: List<LiveAction> get() = target?.actions ?: listOf(LiveAction.OPEN)
}

data class LivePlan(
  val combined: Boolean,
  val cancel: List<String>,
  val post: List<LiveEntry>,
  val summary: LiveSummary?,
  val cancelSummary: Boolean,
)

/**
 * A reply typed in a live update's Answer, kept for the running app to offer prefilled in that
 * question's field; never sent from here.
 */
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

  /** The reply kept for `question`, taken; null when none, for another question, or older than `ttlMs`. */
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

  /** An ongoing entry not refreshed for this long goes by itself: the app was closed or killed (the app posts again well before, `REPOST_MS`). */
  const val ONGOING_TIMEOUT_MS = 3L * 60 * 60 * 1000

  private const val EXTRA_REQUEST_PROMOTED_ONGOING = "android.requestPromotedOngoing"

  /** The combined notification's compact text: at most this many characters, about two lines of a phone's Live Update card (the app's `SUMMARY_CHARS`). */
  const val COMPACT_CHARS = 80

  private const val CARD_LINES = 4
  private const val CARD_LINE_CHARS = 40

  /** A pushed state's actions (the app's notice brings its own). */
  fun pushActions(state: LiveState, question: String?): List<LiveAction> =
    when {
      state != LiveState.NEEDS -> listOf(LiveAction.OPEN)
      !question.isNullOrEmpty() -> listOf(LiveAction.OPEN, LiveAction.APPROVE, LiveAction.DENY)
      else -> listOf(LiveAction.OPEN, LiveAction.ANSWER)
    }

  /** Needs you first, then working, failed, done (the app's `rankOf`). */
  private fun rank(state: LiveState): Int =
    when (state) {
      LiveState.NEEDS -> 0
      LiveState.WORKING -> 1
      LiveState.FAILED -> 2
      LiveState.DONE -> 3
    }

  /** By state, the newest state first within each, then by key (the app's `ranked`). */
  fun ordered(entries: Collection<LiveEntry>): List<LiveEntry> =
    entries.sortedWith(compareBy<LiveEntry> { rank(it.state) }.thenByDescending { it.since }.thenBy { it.key })

  fun combines(entries: Collection<LiveEntry>): Boolean = entries.count { it.ongoing } >= 2

  fun line(e: LiveEntry): String = e.line.ifEmpty { "${e.chip} · ${e.title}" + (if (e.hasProgress) " · ${e.done}/${e.total}" else "") }

  /** Its project: the app's, else (kept before projects were recorded, or pushed) its machine's. An id, for grouping only: never shown. */
  fun projectOf(e: LiveEntry): String = e.project.ifEmpty { e.machine.ifEmpty { "push:" + (e.hub ?: "") } }

  /** Its project's name: the workspace's, else its machine's ([machineNameOf]); '' when none is known, never an id. */
  fun projectNameOf(e: LiveEntry): String = e.projectName.ifEmpty { machineNameOf(e) }

  fun machineNameOf(e: LiveEntry): String = e.machineName.ifEmpty { e.text.split(" · ").getOrNull(1)?.trim() ?: "" }

  private fun named(name: String, rest: String, separator: String = " · "): String = if (name.isEmpty()) rest else "$name$separator$rest"

  /** Whether `e`'s own notification asks to be promoted to a Live Update (Android 16+): while it is ongoing. The combined one is too ([LiveSummary.promoted]). */
  fun promotes(e: LiveEntry): Boolean = e.ongoing

  fun promotionExtras(promoted: Boolean): Map<String, Boolean> = if (promoted) mapOf(EXTRA_REQUEST_PROMOTED_ONGOING to true) else emptyMap()

  private fun shortened(line: String): String {
    if (line.length <= CARD_LINE_CHARS) return line
    val cut = line.take(CARD_LINE_CHARS - 1)
    return (if (cut.last().isHighSurrogate()) cut.dropLast(1) else cut).trimEnd() + "…"
  }

  private fun cardLines(others: List<LiveEntry>, labels: LiveLabels): List<String> {
    val lines = others.take(CARD_LINES).map { e ->
      val state = if (e.state == LiveState.WORKING) "" else labels.chip(e.state)
      shortened(listOf(state, projectNameOf(e), e.title).filter { it.isNotEmpty() }.joinToString(" · "))
    }
    val more = others.size - lines.size
    return if (more > 0) lines + count(labels.summaryMore, more) else lines
  }

  /** The app's `cardOf`; `entries` are ranked, and the first is ongoing, as a summary always has ongoing entries. */
  private fun card(entries: List<LiveEntry>, labels: LiveLabels): LiveCard {
    val lead = entries.first()
    val lines = cardLines(entries.drop(1), labels)
    val project = projectNameOf(lead)
    fun join(vararg parts: String): String = parts.filter { it.isNotEmpty() }.joinToString(" · ")
    if (lead.state == LiveState.NEEDS) {
      val needs = entries.count { it.state == LiveState.NEEDS }
      return LiveCard(lead, join(project, labels.needs, if (needs > 1) count(labels.summaryNeedsMany, needs) else ""), labels.needs, lines, null)
    }
    val working = count(labels.summaryWorking, entries.count { it.state == LiveState.WORKING })
    if (!lead.hasProgress) return LiveCard(lead, join(working, project), labels.working, lines, null)
    val others = countsText(entries.filter { it.state != LiveState.WORKING }, labels)
    return LiveCard(lead, join(working, project, others), "${lead.done}/${lead.total}", lines, lead)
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

  /** Which of `sorted` are shown in `budget` lines, by project (the app's `shownOf`). */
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

  /** The combined notification of `entries`; null unless two or more are ongoing. */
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

  /**
   * What to show once the entries are `entries`: `shown` changed, `ended` went, and the combined
   * notification was up or not (`wasCombined`).
   */
  fun plan(wasCombined: Boolean, entries: List<LiveEntry>, shown: String?, ended: List<String>, labels: LiveLabels, everything: Boolean = false): LivePlan {
    val summary = summary(entries, labels)
    if (summary != null) {
      val own = if (!wasCombined || everything) entries.map { it.key } else emptyList()
      return LivePlan(combined = true, cancel = (ended + own).distinct(), post = emptyList(), summary = summary, cancelSummary = false)
    }
    val post = if (wasCombined || everything) ordered(entries) else entries.filter { it.key == shown }
    return LivePlan(combined = false, cancel = ended.distinct(), post = post, summary = null, cancelSummary = wasCombined || everything)
  }

  /** What to post again in a new colour: only what is `showing` (keys, or [SUMMARY_KEY]), so nothing dismissed comes back. */
  fun repaint(combined: Boolean, entries: List<LiveEntry>, showing: Set<String>, labels: LiveLabels): LivePlan =
    LivePlan(
      combined = combined,
      cancel = emptyList(),
      post = entries.filter { it.key in showing },
      summary = if (SUMMARY_KEY in showing) summary(entries, labels) else null,
      cancelSummary = false,
    )

  fun endsAt(entry: LiveEntry): Long = if (entry.ongoing) entry.at + ONGOING_TIMEOUT_MS else entry.expiresAt

  fun expired(entry: LiveEntry, now: Long): Boolean = endsAt(entry) <= now

  fun remainingMs(entry: LiveEntry, now: Long): Long = maxOf(0, endsAt(entry) - now)

  /** An entry as the app reads it back (index.ts `LiveStored`). */
  fun listed(e: LiveEntry): Map<String, Any?> =
    mapOf("key" to e.key, "machineId" to e.machine, "via" to e.via, "hub" to e.hub, "aliases" to e.aliases, "sessionId" to e.session, "state" to e.state.wire)

  /** The app's notice (index.ts `LiveNotice`), read strictly; null when it isn't one. */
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
    // A link per action, or none: then only the push link, which an app's own entry doesn't have.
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
      // Grouped by its machine when no workspace is named, and named by its machine's name, never its id.
      project = id("project") ?: machine,
      projectName = text("projectName").trim(),
      machineName = text("machineName").trim(),
    )
  }

  /**
   * A pushed message as a live update, under the key of the session's entry when there is one
   * (`existing`), received at `now`; null for a test or a message without its session's route.
   */
  fun fromPush(payload: PushPayload, via: String?, labels: LiveLabels, existing: Collection<LiveEntry>, now: Long): LiveEntry? {
    val state = LiveState.ofPush(payload.state) ?: return null
    val session = payload.session ?: return null
    val hub = payload.machine ?: return null
    if (via == null) return null
    val known = find(existing, session, hub)
    // The body is "<state> · <machine name>"; without the name, none.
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
      // The server names a question only for a yes/no confirm.
      ask = if (state == LiveState.NEEDS && payload.question != null) LiveAsk.CONFIRM else null,
      since = now,
      // The app's project when it posted this session; else the machine the host names, by the name its body gives (never the host's id for it).
      project = known?.project?.takeIf { it.isNotEmpty() } ?: "push:$hub",
      projectName = known?.projectName?.takeIf { it.isNotEmpty() } ?: name,
      machineName = known?.machineName?.takeIf { it.isNotEmpty() } ?: name,
    )
  }

  fun find(existing: Collection<LiveEntry>, session: String, hub: String): LiveEntry? =
    existing.firstOrNull { it.session == session && (hub in it.aliases || it.hub == hub) }

  fun takenOver(existing: Collection<LiveEntry>, next: LiveEntry): List<String> =
    existing.filter { it.key != next.key && it.session == next.session && it.machine.isEmpty() && it.hub != null && it.hub in next.aliases }.map { it.key }

  /** `next` over `old` (the entry kept under its key); null: `next` is older and is dropped. */
  fun merge(old: LiveEntry?, next: LiveEntry): LiveEntry? {
    if (old == null) return next
    if (next.at < old.at) return null
    // The question, its kind, its actions and their links go together.
    val asked = if (next.state == LiveState.NEEDS && next.question.isNullOrEmpty() && old.state == LiveState.NEEDS && !old.question.isNullOrEmpty()) old else next
    val expiresAt =
      when {
        next.ongoing -> 0
        // Still ended: it goes when it was first due to.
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
