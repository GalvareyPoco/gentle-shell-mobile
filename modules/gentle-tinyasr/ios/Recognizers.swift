import ExpoModulesCore
import Foundation

func tinyasrError(_ code: String, _ message: String) -> Exception {
  Exception(name: "TinyasrException", description: message, code: code)
}

private struct Reply {
  let context: Int32
  let code: String?
  let text: String
  let language: String?

  init(_ reply: gentle_tinyasr_reply) {
    context = reply.context
    code = reply.code.map { String(cString: $0) }
    text = reply.text.map { String(cString: $0) } ?? ""
    language = reply.language.map { String(cString: $0) }
    gentle_tinyasr_free(reply)
  }

  func orThrow() throws -> Reply {
    if let code { throw tinyasrError(code, text) }
    return self
  }
}

final class Recognizers: @unchecked Sendable {
  private let lock = NSLock()
  private var open: Set<Int32> = []
  private var destroyed = false

  func load(modelPath: String, vadPath: String) throws -> Int {
    let context = try Reply(gentle_tinyasr_load(modelPath, vadPath)).orThrow().context
    guard keep(context) else {
      gentle_tinyasr_release(context)
      throw tinyasrError("ERR_RELEASED", "The app closed while the model was loading")
    }
    return Int(context)
  }

  func begin(_ context: Int) throws {
    _ = try Reply(gentle_tinyasr_begin(Int32(truncatingIfNeeded: context))).orThrow()
  }

  func run(_ context: Int, wavPath: String, languages: [String]) throws -> [String: Any] {
    let reply = Reply(gentle_tinyasr_run(Int32(truncatingIfNeeded: context), wavPath, languages.joined(separator: "\n")))
    if reply.code == "STOPPED" { return ["stopped": true] }
    _ = try reply.orThrow()
    return ["stopped": false, "text": reply.text, "language": reply.language as Any? ?? NSNull()]
  }

  func stop(_ context: Int) {
    gentle_tinyasr_stop(Int32(truncatingIfNeeded: context))
  }

  func release(_ context: Int) {
    let context = Int32(truncatingIfNeeded: context)
    lock.lock()
    open.remove(context)
    lock.unlock()
    gentle_tinyasr_release(context)
  }

  func destroy() {
    lock.lock()
    destroyed = true
    let left = open
    open = []
    lock.unlock()
    for context in left { gentle_tinyasr_release(context) }
  }

  private func keep(_ context: Int32) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    if !destroyed { open.insert(context) }
    return !destroyed
  }
}
