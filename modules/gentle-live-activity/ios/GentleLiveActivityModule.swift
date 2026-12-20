// Local Live Activities only; cards left from an earlier run are ended as stale.

import ExpoModulesCore
import Foundation

#if canImport(ActivityKit)
import ActivityKit
#endif

internal final class LiveActivitiesUnsupportedException: Exception {
  override var reason: String {
    "Live Activities need iOS 16.2 and a build with the Live Activity extension."
  }
}

internal final class LiveActivitiesDisabledException: Exception {
  override var reason: String {
    "Live Activities are turned off for Gentle Shell in Settings."
  }
}

internal final class LiveActivityNotFoundException: Exception {
  override var reason: String {
    "That Live Activity has already gone."
  }
}

internal final class LiveActivityBadContentException: Exception {
  override var reason: String {
    "The Live Activity's content is incomplete."
  }
}

public class GentleLiveActivityModule: Module {
  public func definition() -> ModuleDefinition {
    Name("GentleLiveActivity")

    Function("isSupported") { () -> Bool in
      return GentleLiveActivityModule.supported()
    }

    AsyncFunction("start") { (attributes: [String: Any], content: [String: Any], staleAfterSeconds: Double) async throws -> String in
      #if canImport(ActivityKit)
      if #available(iOS 16.2, *), GentleLiveActivityModule.supported() {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { throw LiveActivitiesDisabledException() }
        guard let attrs = GentleLiveActivityModule.attributes(attributes), let state = GentleLiveActivityModule.state(content) else { throw LiveActivityBadContentException() }
        let activity = try Activity<GentleLiveActivityAttributes>.request(
          attributes: attrs,
          content: ActivityContent(state: state, staleDate: GentleLiveActivityModule.staleDate(staleAfterSeconds)),
          pushType: nil
        )
        return activity.id
      }
      #endif
      throw LiveActivitiesUnsupportedException()
    }

    AsyncFunction("update") { (id: String, content: [String: Any], staleAfterSeconds: Double) async throws in
      #if canImport(ActivityKit)
      if #available(iOS 16.2, *) {
        guard let activity = GentleLiveActivityModule.find(id) else { throw LiveActivityNotFoundException() }
        guard let state = GentleLiveActivityModule.state(content) else { throw LiveActivityBadContentException() }
        await activity.update(ActivityContent(state: state, staleDate: GentleLiveActivityModule.staleDate(staleAfterSeconds)))
        return
      }
      #endif
      throw LiveActivitiesUnsupportedException()
    }

    // Ended cards stay on the Lock Screen until `dismissAfterSeconds` (the final state for up to 15
    // minutes); 0 dismisses at once.
    AsyncFunction("end") { (id: String, content: [String: Any]?, dismissAfterSeconds: Double) async throws in
      #if canImport(ActivityKit)
      if #available(iOS 16.2, *) {
        guard let activity = GentleLiveActivityModule.find(id) else { return }
        let final = content.flatMap { GentleLiveActivityModule.state($0) }.map { ActivityContent(state: $0, staleDate: nil) }
        let policy: ActivityUIDismissalPolicy = dismissAfterSeconds > 0 ? .after(Date().addingTimeInterval(dismissAfterSeconds)) : .immediate
        await activity.end(final, dismissalPolicy: policy)
        return
      }
      #endif
      throw LiveActivitiesUnsupportedException()
    }

    AsyncFunction("list") { () -> [[String: Any]] in
      #if canImport(ActivityKit)
      if #available(iOS 16.2, *) {
        return Activity<GentleLiveActivityAttributes>.activities.map { activity in
          [
            "id": activity.id,
            "key": activity.attributes.key,
            "status": GentleLiveActivityModule.status(activity.activityState),
            "content": GentleLiveActivityModule.dictionary(activity.content.state),
          ]
        }
      }
      #endif
      return []
    }

    // On launch and when the app comes back: a card this run doesn't hold (an earlier run's, or one
    // iOS ended and left frozen) goes at once.
    AsyncFunction("endStale") { (keep: [String]) async -> Int in
      #if canImport(ActivityKit)
      if #available(iOS 16.2, *) {
        var ended = 0
        for activity in Activity<GentleLiveActivityAttributes>.activities where !keep.contains(activity.id) {
          await activity.end(nil, dismissalPolicy: .immediate)
          ended += 1
        }
        return ended
      }
      #endif
      return 0
    }
  }

  private static func supported() -> Bool {
    #if canImport(ActivityKit)
    if #available(iOS 16.2, *) {
      return (Bundle.main.object(forInfoDictionaryKey: "NSSupportsLiveActivities") as? Bool) == true
    }
    #endif
    return false
  }

  private static func staleDate(_ seconds: Double) -> Date? {
    seconds > 0 ? Date().addingTimeInterval(seconds) : nil
  }

  #if canImport(ActivityKit)
  @available(iOS 16.2, *)
  private static func find(_ id: String) -> Activity<GentleLiveActivityAttributes>? {
    Activity<GentleLiveActivityAttributes>.activities.first { $0.id == id }
  }

  @available(iOS 16.2, *)
  private static func status(_ state: ActivityState) -> String {
    switch state {
    case .active: return "active"
    case .ended: return "ended"
    case .dismissed: return "dismissed"
    case .stale: return "stale"
    @unknown default: return "unknown"
    }
  }

  @available(iOS 16.1, *)
  private static func state(_ raw: [String: Any]) -> GentleLiveActivityAttributes.ContentState? {
    guard let state = raw["state"] as? String else { return nil }
    let detail = raw["detail"] as? String ?? ""
    let done = (raw["done"] as? NSNumber)?.intValue ?? 0
    let total = (raw["total"] as? NSNumber)?.intValue ?? 0
    let ms = (raw["updatedAt"] as? NSNumber)?.doubleValue ?? Date().timeIntervalSince1970 * 1000
    // The combined card's rows, at most a handful: ActivityKit keeps a card's state small.
    let lines = (raw["lines"] as? [[String: Any]])?.prefix(8).compactMap { line -> GentleLiveActivityAttributes.Line? in
      guard let state = line["state"] as? String else { return nil }
      let project = (line["project"] as? String).flatMap { $0.isEmpty ? nil : String($0.prefix(40)) }
      return GentleLiveActivityAttributes.Line(title: String((line["title"] as? String ?? "").prefix(80)), machine: String((line["machine"] as? String ?? "").prefix(40)), state: state, project: project)
    }
    return GentleLiveActivityAttributes.ContentState(
      state: state,
      detail: detail,
      done: max(0, done),
      total: max(0, total),
      updatedAt: Date(timeIntervalSince1970: ms / 1000),
      title: raw["title"] as? String,
      lines: lines,
      more: (raw["more"] as? NSNumber).map { max(0, $0.intValue) },
      url: (raw["url"] as? String).flatMap { $0.isEmpty ? nil : $0 }
    )
  }

  @available(iOS 16.1, *)
  private static func dictionary(_ state: GentleLiveActivityAttributes.ContentState) -> [String: Any] {
    var out: [String: Any] = [
      "state": state.state,
      "detail": state.detail,
      "done": state.done,
      "total": state.total,
      "updatedAt": state.updatedAt.timeIntervalSince1970 * 1000,
    ]
    if let title = state.title { out["title"] = title }
    if let lines = state.lines {
      out["lines"] = lines.map { line -> [String: Any] in
        var row: [String: Any] = ["title": line.title, "machine": line.machine, "state": line.state]
        if let project = line.project { row["project"] = project }
        return row
      }
    }
    if let more = state.more { out["more"] = more }
    if let url = state.url { out["url"] = url }
    return out
  }

  @available(iOS 16.1, *)
  private static func attributes(_ raw: [String: Any]) -> GentleLiveActivityAttributes? {
    guard let key = raw["key"] as? String, let url = raw["url"] as? String, let labels = raw["labels"] as? [String: Any] else { return nil }
    func label(_ name: String) -> String { labels[name] as? String ?? "" }
    return GentleLiveActivityAttributes(
      machine: raw["machine"] as? String ?? "",
      sessionTitle: raw["sessionTitle"] as? String ?? "",
      key: key,
      url: url,
      tint: raw["tint"] as? String ?? "",
      labels: GentleLiveActivityAttributes.Labels(
        working: label("working"),
        needsApproval: label("needsApproval"),
        needsInput: label("needsInput"),
        done: label("done"),
        failed: label("failed"),
        stale: label("stale"),
        open: label("open"),
        tasks: label("tasks"),
        spoken: label("spoken"),
        spokenTasks: label("spokenTasks")
      )
    )
  }
  #endif
}
