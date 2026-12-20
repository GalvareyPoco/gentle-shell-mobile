// plugins/withLiveActivity.js copies this file into the widget extension: ActivityKit matches the
// two by type name and shape.

import Foundation

#if canImport(ActivityKit)
import ActivityKit

@available(iOS 16.1, *)
public struct GentleLiveActivityAttributes: ActivityAttributes {
  public struct Line: Codable, Hashable {
    public var title: String
    public var machine: String
    public var state: String
    /// Its project, as the live module groups it: the workspace's folder name, else the machine's.
    public var project: String?

    public init(title: String, machine: String, state: String, project: String? = nil) {
      self.title = title
      self.machine = machine
      self.state = state
      self.project = project
    }
  }

  public struct ContentState: Codable, Hashable {
    /// working | needsApproval | needsInput | done | failed (an unknown one draws as stale).
    public var state: String
    public var detail: String
    public var done: Int
    public var total: Int
    public var updatedAt: Date
    /// The combined card of several sessions: its title, a row per session, how many more, and the
    /// link of the one needing you.
    public var title: String?
    public var lines: [Line]?
    public var more: Int?
    public var url: String?

    public init(state: String, detail: String, done: Int, total: Int, updatedAt: Date, title: String? = nil, lines: [Line]? = nil, more: Int? = nil, url: String? = nil) {
      self.state = state
      self.detail = detail
      self.done = done
      self.total = total
      self.updatedAt = updatedAt
      self.title = title
      self.lines = lines
      self.more = more
      self.url = url
    }
  }

  public struct Labels: Codable, Hashable {
    public var working: String
    public var needsApproval: String
    public var needsInput: String
    public var done: String
    public var failed: String
    public var stale: String
    public var open: String
    public var tasks: String
    public var spoken: String
    public var spokenTasks: String

    public init(working: String, needsApproval: String, needsInput: String, done: String, failed: String, stale: String, open: String, tasks: String, spoken: String, spokenTasks: String) {
      self.working = working
      self.needsApproval = needsApproval
      self.needsInput = needsInput
      self.done = done
      self.failed = failed
      self.stale = stale
      self.open = open
      self.tasks = tasks
      self.spoken = spoken
      self.spokenTasks = spokenTasks
    }
  }

  public var machine: String
  public var sessionTitle: String
  public var key: String
  public var url: String
  public var tint: String
  public var labels: Labels

  public init(machine: String, sessionTitle: String, key: String, url: String, tint: String, labels: Labels) {
    self.machine = machine
    self.sessionTitle = sessionTitle
    self.key = key
    self.url = url
    self.tint = tint
    self.labels = labels
  }
}
#endif
