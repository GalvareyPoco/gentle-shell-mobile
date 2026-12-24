import AVFoundation
import ExpoModulesCore

func recorderError(_ code: String, _ message: String) -> Exception {
  Exception(name: "RecorderException", description: message, code: code)
}

private final class Capture {
  let sink: WavSink
  private(set) var ended = false
  private(set) var recording: Recording?
  private let session: AVAudioSession
  private let category: AVAudioSession.Category
  private let mode: AVAudioSession.Mode
  private let options: AVAudioSession.CategoryOptions
  private var engine: AVAudioEngine?
  private var observers: [NSObjectProtocol] = []

  init(url: URL) throws {
    let session = AVAudioSession.sharedInstance()
    self.session = session
    sink = try WavSink(url: url)
    category = session.category
    mode = session.mode
    options = session.categoryOptions
  }

  func open(onLevel: @escaping (Double) -> Void, onEnd: @escaping (String) -> Void) throws {
    try session.setCategory(.record, mode: .default, options: [])
    try session.setActive(true)
    guard session.isInputAvailable else { throw recorderError("ERR_CAPTURE", "No microphone is available") }
    let engine = AVAudioEngine()
    self.engine = engine
    let input = engine.inputNode
    let format = input.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else {
      throw recorderError("ERR_CAPTURE", "The microphone is busy")
    }
    input.installTap(onBus: 0, bufferSize: 4096, format: nil) { [sink] buffer, _ in
      let outcome = sink.write(buffer)
      if let level = outcome.level { onLevel(level) }
      if let reason = outcome.ended { onEnd(reason) }
    }
    engine.prepare()
    try engine.start()
    observe(engine, onEnd)
    guard engine.isRunning else { throw recorderError("ERR_CAPTURE", "The microphone stopped") }
  }

  func close() {
    guard !ended else { return }
    ended = true
    for observer in observers {
      NotificationCenter.default.removeObserver(observer)
    }
    observers = []
    if let engine {
      engine.stop()
      engine.inputNode.removeTap(onBus: 0)
    }
    engine = nil
    recording = sink.finish()
    try? session.setActive(false, options: .notifyOthersOnDeactivation)
    try? session.setCategory(category, mode: mode, options: options)
  }

  func discard() {
    close()
    try? FileManager.default.removeItem(at: sink.url)
  }

  private func observe(_ engine: AVAudioEngine, _ onEnd: @escaping (String) -> Void) {
    let center = NotificationCenter.default
    observers = [
      center.addObserver(forName: AVAudioSession.interruptionNotification, object: session, queue: nil) { note in
        let type = (note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt).flatMap(AVAudioSession.InterruptionType.init(rawValue:))
        if type == .began { onEnd("interrupted") }
      },
      center.addObserver(forName: AVAudioSession.routeChangeNotification, object: session, queue: nil) { note in
        let reason = (note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt).flatMap(AVAudioSession.RouteChangeReason.init(rawValue:))
        if reason == .oldDeviceUnavailable || reason == .noSuitableRouteForCategory { onEnd("interrupted") }
      },
      center.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: nil) { [weak engine] _ in
        if engine?.isRunning == false { onEnd("interrupted") }
      },
      center.addObserver(forName: AVAudioSession.mediaServicesWereResetNotification, object: session, queue: nil) { _ in
        onEnd("failed")
      },
    ]
  }
}

final class Recorder {
  let queue = DispatchQueue(label: "com.gentlemobile.recorder", qos: .userInitiated)
  var onLevel: (Double) -> Void = { _ in }
  var onEnded: (String) -> Void = { _ in }

  private var capture: Capture?
  private var background = false
  private var destroyed = false

  func start() throws {
    guard AVAudioSession.sharedInstance().recordPermission == .granted else {
      throw recorderError("ERR_PERMISSION", "The microphone permission is missing")
    }
    if let capture, !capture.ended { throw recorderError("ERR_BUSY", "Already recording") }
    abort()
    guard !background, !destroyed else { throw recorderError("ERR_CAPTURE", "The app is not in the foreground") }
    let next: Capture
    do {
      next = try Capture(url: try folder().appendingPathComponent("\(UUID().uuidString).wav"))
    } catch {
      throw recorderError("ERR_CAPTURE", "Could not create the recording: \(error.localizedDescription)")
    }
    do {
      try next.open(
        onLevel: { [weak self] level in self?.onLevel(level) },
        onEnd: { [weak self, weak next] reason in
          self?.queue.async {
            guard let self, let next else { return }
            self.end(next, reason)
          }
        }
      )
    } catch {
      next.discard()
      throw recorderError("ERR_CAPTURE", "Could not open the microphone: \(error.localizedDescription)")
    }
    capture = next
  }

  func stop() throws -> Recording {
    guard let current = capture else { throw recorderError("ERR_NOT_RECORDING", "Nothing is being recorded") }
    capture = nil
    current.close()
    guard let recording = current.recording else {
      current.discard()
      throw recorderError("ERR_CAPTURE", "Could not save the recording")
    }
    return recording
  }

  func abort() {
    capture?.discard()
    capture = nil
  }

  func clean() throws {
    let kept = capture?.sink.url.lastPathComponent
    for file in try FileManager.default.contentsOfDirectory(at: folder(), includingPropertiesForKeys: nil) where file.lastPathComponent != kept {
      try? FileManager.default.removeItem(at: file)
    }
  }

  func enterBackground() {
    queue.async { [self] in
      background = true
      if let capture { end(capture, "interrupted") }
    }
    ProcessInfo.processInfo.performExpiringActivity(withReason: "Stop dictation") { [queue] expired in
      if !expired { queue.sync {} }
    }
  }

  func enterForeground() {
    queue.async { [self] in background = false }
  }

  func destroy() {
    queue.async { [self] in
      destroyed = true
      abort()
    }
  }

  private func end(_ ending: Capture, _ reason: String) {
    guard capture === ending, !ending.ended else { return }
    ending.close()
    onEnded(reason)
  }

  private func folder() throws -> URL {
    let folder = try FileManager.default.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
      .appendingPathComponent("dictation", isDirectory: true)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    return folder
  }
}
