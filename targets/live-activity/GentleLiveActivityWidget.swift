// The Live Activity's Lock Screen and Dynamic Island views.

import ActivityKit
import SwiftUI
import WidgetKit

@main
struct GentleLiveActivityBundle: WidgetBundle {
  var body: some Widget {
    GentleLiveActivityWidget()
  }
}

private let defaultTint = Color(red: 0xF0 / 255, green: 0x95 / 255, blue: 0xC8 / 255)

private func color(hex: String) -> Color {
  var text = hex.trimmingCharacters(in: .whitespaces)
  if text.hasPrefix("#") { text.removeFirst() }
  guard text.count == 6, let value = UInt32(text, radix: 16) else { return defaultTint }
  return Color(red: Double((value >> 16) & 0xFF) / 255, green: Double((value >> 8) & 0xFF) / 255, blue: Double(value & 0xFF) / 255)
}

private func fill(_ template: String, _ values: [String: String]) -> String {
  values.reduce(template) { text, pair in text.replacingOccurrences(of: "{\(pair.key)}", with: pair.value) }
}

private struct Phase {
  let symbol: String
  let label: String
}

private func phase(_ state: GentleLiveActivityAttributes.ContentState, _ labels: GentleLiveActivityAttributes.Labels, stale: Bool) -> Phase {
  phase(state.state, labels, stale: stale)
}

private func phase(_ state: String, _ labels: GentleLiveActivityAttributes.Labels, stale: Bool) -> Phase {
  let finished = state == "done" || state == "failed"
  if stale && !finished { return Phase(symbol: "clock", label: labels.stale) }
  switch state {
  case "working": return Phase(symbol: "ellipsis.circle", label: labels.working)
  case "needsApproval": return Phase(symbol: "checkmark.shield", label: labels.needsApproval)
  case "needsInput": return Phase(symbol: "questionmark.bubble", label: labels.needsInput)
  case "done": return Phase(symbol: "checkmark.circle.fill", label: labels.done)
  case "failed": return Phase(symbol: "xmark.octagon.fill", label: labels.failed)
  default: return Phase(symbol: "clock", label: labels.stale)
  }
}

private func title(_ context: ActivityViewContext<GentleLiveActivityAttributes>) -> String {
  context.state.title ?? context.attributes.sessionTitle
}

private func link(_ context: ActivityViewContext<GentleLiveActivityAttributes>) -> URL? {
  URL(string: context.state.url ?? context.attributes.url)
}

private func spoken(_ context: ActivityViewContext<GentleLiveActivityAttributes>) -> String {
  let attrs = context.attributes
  let state = context.state
  let now = phase(state, attrs.labels, stale: context.isStale)
  if let lines = state.lines {
    var sentence = title(context) + "."
    for line in lines {
      let label = phase(line.state, attrs.labels, stale: context.isStale).label
      sentence += " " + fill(attrs.labels.spoken, ["title": line.title, "state": label, "machine": line.project ?? line.machine])
    }
    if state.total > 0 {
      sentence += " " + fill(attrs.labels.spokenTasks, ["done": String(state.done), "total": String(state.total)])
    }
    return sentence
  }
  var sentence = fill(attrs.labels.spoken, ["title": attrs.sessionTitle, "state": now.label, "machine": attrs.machine])
  if state.total > 0 {
    sentence += " " + fill(attrs.labels.spokenTasks, ["done": String(state.done), "total": String(state.total)])
  }
  return sentence
}

private struct Mark: View {
  let phase: Phase
  let tint: Color

  var body: some View {
    Image(systemName: phase.symbol)
      .foregroundStyle(tint)
      .contentTransition(.identity)
      .accessibilityLabel(Text(phase.label))
  }
}

private struct Tasks: View {
  let state: GentleLiveActivityAttributes.ContentState
  let labels: GentleLiveActivityAttributes.Labels
  let tint: Color

  var body: some View {
    if state.total > 0 {
      HStack(spacing: 8) {
        ProgressView(value: Double(min(state.done, state.total)), total: Double(state.total))
          .tint(tint)
        Text(fill(labels.tasks, ["done": String(state.done), "total": String(state.total)]))
          .font(.caption2.monospacedDigit())
          .foregroundStyle(.secondary)
      }
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(Text(fill(labels.spokenTasks, ["done": String(state.done), "total": String(state.total)])))
    }
  }
}

private struct OpenButton: View {
  let url: URL?
  let label: String

  var body: some View {
    if let url {
      Link(destination: url) {
        Label(label, systemImage: "arrow.up.forward.app")
          .font(.caption.weight(.semibold))
      }
      .accessibilityLabel(Text(label))
    }
  }
}

private struct Rows: View {
  let lines: [GentleLiveActivityAttributes.Line]
  let more: Int
  let labels: GentleLiveActivityAttributes.Labels
  let tint: Color
  let stale: Bool

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
        let now = phase(line.state, labels, stale: stale)
        HStack(spacing: 6) {
          Mark(phase: now, tint: tint).font(.caption)
          Text(line.title).font(.footnote.weight(.semibold)).lineLimit(1)
          Spacer(minLength: 4)
          Text("\(now.label) · \(line.project ?? line.machine)").font(.caption2).foregroundStyle(.secondary).lineLimit(1)
        }
      }
      if more > 0 {
        Text("+\(more)").font(.caption2).foregroundStyle(.secondary)
      }
    }
  }
}

private struct LockScreenView: View {
  let context: ActivityViewContext<GentleLiveActivityAttributes>

  var body: some View {
    let attrs = context.attributes
    let state = context.state
    let tint = color(hex: attrs.tint)
    let now = phase(state, attrs.labels, stale: context.isStale)
    VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 10) {
        Mark(phase: now, tint: tint).font(.title3)
        VStack(alignment: .leading, spacing: 2) {
          Text(title(context)).font(.headline).lineLimit(1)
          Text(attrs.machine.isEmpty ? now.label : "\(now.label) · \(attrs.machine)").font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
        }
        Spacer(minLength: 0)
        Text(state.updatedAt, style: .relative)
          .font(.caption2.monospacedDigit())
          .foregroundStyle(.secondary)
          .multilineTextAlignment(.trailing)
          .frame(maxWidth: 72, alignment: .trailing)
      }
      if let lines = state.lines {
        Rows(lines: lines, more: state.more ?? 0, labels: attrs.labels, tint: tint, stale: context.isStale)
      } else if !state.detail.isEmpty {
        Text(state.detail).font(.footnote).lineLimit(2)
      }
      Tasks(state: state, labels: attrs.labels, tint: tint)
    }
    .padding(14)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text(spoken(context)))
    .accessibilityAddTraits(.isButton)
  }
}

struct GentleLiveActivityWidget: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: GentleLiveActivityAttributes.self) { context in
      LockScreenView(context: context)
        .activitySystemActionForegroundColor(color(hex: context.attributes.tint))
        .widgetURL(link(context))
    } dynamicIsland: { context in
      let attrs = context.attributes
      let state = context.state
      let tint = color(hex: attrs.tint)
      let now = phase(state, attrs.labels, stale: context.isStale)
      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          HStack(spacing: 6) {
            Mark(phase: now, tint: tint)
            Text(now.label).font(.caption.weight(.semibold)).lineLimit(1)
          }
          .accessibilityElement(children: .combine)
        }
        DynamicIslandExpandedRegion(.trailing) {
          Text(attrs.machine).font(.caption).foregroundStyle(.secondary).lineLimit(1)
        }
        DynamicIslandExpandedRegion(.center) {
          Text(title(context)).font(.headline).lineLimit(1)
        }
        DynamicIslandExpandedRegion(.bottom) {
          VStack(alignment: .leading, spacing: 6) {
            if let lines = state.lines {
              Rows(lines: Array(lines.prefix(3)), more: max(0, lines.count - 3) + (state.more ?? 0), labels: attrs.labels, tint: tint, stale: context.isStale)
            } else if !state.detail.isEmpty {
              Text(state.detail).font(.footnote).lineLimit(2)
            }
            Tasks(state: state, labels: attrs.labels, tint: tint)
            OpenButton(url: link(context), label: attrs.labels.open)
          }
        }
      } compactLeading: {
        Mark(phase: now, tint: tint)
          .accessibilityLabel(Text(spoken(context)))
      } compactTrailing: {
        Group {
          if state.total > 0 {
            Text("\(state.done)/\(state.total)").font(.caption2.monospacedDigit())
          } else {
            Text(now.label).font(.caption2).lineLimit(1).frame(maxWidth: 64)
          }
        }
        .accessibilityLabel(Text(state.total > 0 ? fill(attrs.labels.spokenTasks, ["done": String(state.done), "total": String(state.total)]) : now.label))
      } minimal: {
        Mark(phase: now, tint: tint)
          .accessibilityLabel(Text(spoken(context)))
      }
      .widgetURL(link(context))
      .keylineTint(tint)
    }
  }
}
