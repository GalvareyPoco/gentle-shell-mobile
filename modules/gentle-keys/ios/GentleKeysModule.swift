// Shortcuts as UIKeyCommands on the root view controller: the responder chain reaches them even
// while a text field has focus.

import ExpoModulesCore
import UIKit

private struct Chord {
  let input: String
  let flags: UIKeyModifierFlags
  let key: String
  let code: String
  var title: String?
  var priority = true
}

private func letter(_ c: String, _ flags: UIKeyModifierFlags, _ title: String? = nil) -> Chord {
  Chord(input: c, flags: flags, key: flags.contains(.shift) ? c.uppercased() : c, code: "Key\(c.uppercased())", title: title)
}

private func digit(_ n: Int, _ flags: UIKeyModifierFlags, _ title: String? = nil) -> Chord {
  Chord(input: "\(n)", flags: flags, key: "\(n)", code: "Digit\(n)", title: title)
}

private let commandChords: [Chord] = [
  letter("k", .command, "Command Palette"),
  letter("k", [.command, .control], "Switch Workspace"),
  letter("t", .command, "New Agent Tab"),
  letter("n", .command, "New Session"),
  letter("w", .command, "Close Pane"),
  letter("w", [.command, .shift], "Close Tab"),
  Chord(input: "\t", flags: .control, key: "Tab", code: "Tab", title: "Next Tab"),
  Chord(input: "\t", flags: [.control, .shift], key: "Tab", code: "Tab", title: "Previous Tab"),
] + (1...8).map { digit($0, .command, "Go to Tab \($0)") } + [
  digit(9, .command, "Go to Last Tab"),
  letter("b", .command, "Toggle Files Sidebar"),
  Chord(input: "`", flags: .control, key: "`", code: "Backquote", title: "Toggle Floating Terminal"),
  letter("o", [.command, .shift], "Sessions"),
  Chord(input: ",", flags: .command, key: ",", code: "Comma", title: "Settings"),
  letter("a", [.command, .shift], "Toggle Agents Panel"),
  Chord(input: " ", flags: .control, key: " ", code: "Space", title: "Leader"),
  // ⌃⇧Space: the composer's dictation; Shift keeps it apart from the leader.
  Chord(input: " ", flags: [.control, .shift], key: " ", code: "Space", title: "Dictate"),
]

/// The palette's keys: plain, so only while it shows.
private let paletteChords: [Chord] = [
  Chord(input: UIKeyCommand.inputUpArrow, flags: [], key: "ArrowUp", code: "ArrowUp"),
  Chord(input: UIKeyCommand.inputDownArrow, flags: [], key: "ArrowDown", code: "ArrowDown"),
  Chord(input: UIKeyCommand.inputLeftArrow, flags: [], key: "ArrowLeft", code: "ArrowLeft", priority: false),
  Chord(input: UIKeyCommand.inputRightArrow, flags: [], key: "ArrowRight", code: "ArrowRight", priority: false),
  Chord(input: "\r", flags: [], key: "Enter", code: "Enter"),
  Chord(input: "\t", flags: [], key: "Tab", code: "Tab"),
  Chord(input: "\t", flags: .shift, key: "Tab", code: "Tab"),
  Chord(input: UIKeyCommand.inputEscape, flags: [], key: "Escape", code: "Escape"),
  letter("n", .control),
  letter("p", .control),
]

private let leaderChords: [Chord] = [
  letter("b", []), letter("b", .shift), letter("n", []), letter("p", []),
  letter("c", []), letter("x", []), letter("w", .shift),
  Chord(input: ";", flags: .shift, key: ":", code: "Semicolon"),
] + (1...9).map { digit($0, []) }

/// The review's keys: plain, so only while a review asks and nothing edits.
private let reviewChords: [Chord] = [
  letter("j", []), letter("k", []), letter("a", []), letter("a", .shift), letter("r", []), letter("r", .shift), letter("c", []),
].map { chord -> Chord in
  var plain = chord
  plain.priority = false
  return plain
} + [
  Chord(input: UIKeyCommand.inputEscape, flags: [], key: "Escape", code: "Escape"),
]

/// The first responder of now, found by sending an action down the chain (no private API).
private enum FirstResponder {
  static weak var found: UIResponder?

  static func current() -> UIResponder? {
    found = nil
    UIApplication.shared.sendAction(#selector(UIResponder.gentleKeysFindFirstResponder(_:)), to: nil, from: nil, for: nil)
    return found
  }
}

extension UIResponder {
  @objc func gentleKeysFindFirstResponder(_ sender: Any?) {
    FirstResponder.found = self
  }
}

private let leaderWindow: TimeInterval = 2

public class GentleKeysModule: Module {
  fileprivate static weak var shared: GentleKeysModule?

  private var observing = false
  private var paletteKeys = false
  private var reviewKeys = false
  private var editing = false
  private var editingObservers: [NSObjectProtocol] = []
  private var leading = false
  private var leaderEnd: DispatchWorkItem?
  private weak var host: UIViewController?
  private var installed: [UIKeyCommand] = []
  private var keyWindowObserver: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("GentleKeys")

    Events("onKey")

    OnCreate {
      GentleKeysModule.shared = self
    }

    OnStartObserving("onKey") {
      DispatchQueue.main.async {
        self.observing = true
        self.watchKeyWindow()
        self.watchEditing()
        self.install()
      }
    }

    OnStopObserving("onKey") {
      DispatchQueue.main.async {
        self.observing = false
        self.endLeader(notify: false)
        self.install()
      }
    }

    OnDestroy {
      DispatchQueue.main.async {
        self.observing = false
        self.install()
        if let observer = self.keyWindowObserver {
          NotificationCenter.default.removeObserver(observer)
        }
        for observer in self.editingObservers {
          NotificationCenter.default.removeObserver(observer)
        }
      }
    }

    AsyncFunction("setPaletteKeys") { (on: Bool) in
      self.paletteKeys = on
      self.install()
    }.runOnQueue(.main)

    AsyncFunction("setReviewKeys") { (on: Bool) in
      self.reviewKeys = on
      self.install()
    }.runOnQueue(.main)
  }

  /// The key window's root view controller: the end of every focused view's responder chain, modals included.
  private func rootController() -> UIViewController? {
    let windows = UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .flatMap { $0.windows }
    return (windows.first { $0.isKeyWindow } ?? windows.first)?.rootViewController
  }

  private func watchKeyWindow() {
    guard keyWindowObserver == nil else { return }
    keyWindowObserver = NotificationCenter.default.addObserver(forName: UIWindow.didBecomeKeyNotification, object: nil, queue: .main) { [weak self] _ in
      self?.install()
    }
  }

  private func watchEditing() {
    guard editingObservers.isEmpty else { return }
    let center = NotificationCenter.default
    let edits: [(Notification.Name, Bool)] = [
      (UITextField.textDidBeginEditingNotification, true),
      (UITextField.textDidEndEditingNotification, false),
      (UITextView.textDidBeginEditingNotification, true),
      (UITextView.textDidEndEditingNotification, false),
    ]
    editingObservers = edits.map { name, on in
      center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
        guard let self = self, self.editing != on else { return }
        self.editing = on
        if self.reviewKeys { self.install() }
      }
    }
  }

  private func command(_ chord: Chord) -> UIKeyCommand {
    let command = UIKeyCommand(
      title: chord.title ?? "",
      action: #selector(UIViewController.gentleKeysPressed(_:)),
      input: chord.input,
      modifierFlags: chord.flags,
      propertyList: ["key": chord.key, "code": chord.code],
      discoverabilityTitle: chord.title
    )
    command.wantsPriorityOverSystemBehavior = chord.priority
    return command
  }

  /// The commands for now (none while JS does not listen), on the root controller of now. Main thread.
  private func install() {
    if let host = host {
      for command in installed {
        host.removeKeyCommand(command)
      }
    }
    installed = []
    host = nil
    guard observing, let target = rootController() else { return }
    var chords = commandChords
    if paletteKeys { chords += paletteChords }
    // Esc once: the palette's already catches it.
    let typing = editing || FirstResponder.current() is UITextInput
    if reviewKeys && !typing { chords += reviewChords.filter { !paletteKeys || $0.code != "Escape" } }
    if leading { chords += leaderChords }
    installed = chords.map(command)
    for command in installed {
      target.addKeyCommand(command)
    }
    host = target
  }

  private func startLeader() {
    leading = true
    install()
    let end = DispatchWorkItem { [weak self] in self?.endLeader(notify: true) }
    leaderEnd = end
    DispatchQueue.main.asyncAfter(deadline: .now() + leaderWindow, execute: end)
  }

  private func endLeader(notify: Bool) {
    leaderEnd?.cancel()
    leaderEnd = nil
    guard leading else { return }
    leading = false
    install()
    if notify && observing {
      send(key: "Unidentified", code: "", flags: [])
    }
  }

  private func send(key: String, code: String, flags: UIKeyModifierFlags) {
    sendEvent("onKey", [
      "key": key,
      "code": code,
      "meta": flags.contains(.command),
      "ctrl": flags.contains(.control),
      "alt": flags.contains(.alternate),
      "shift": flags.contains(.shift),
      "repeat": false,
    ])
  }

  fileprivate func pressed(_ command: UIKeyCommand) {
    guard observing,
      let info = command.propertyList as? [String: String],
      let key = info["key"], let code = info["code"]
    else { return }
    let flags = command.modifierFlags.intersection([.command, .control, .alternate, .shift])
    // Any key ends the leader (JS's router reads it as the leader's or none).
    let wasLeading = leading
    endLeader(notify: false)
    if !wasLeading && code == "Space" && flags == .control {
      startLeader()
    }
    send(key: key, code: code, flags: flags)
  }
}

extension UIViewController {
  /// Every view controller answers the module's key commands, so the first one in the focused view's chain (the root, or a modal above it) sends them.
  @objc func gentleKeysPressed(_ sender: UIKeyCommand) {
    GentleKeysModule.shared?.pressed(sender)
  }
}
