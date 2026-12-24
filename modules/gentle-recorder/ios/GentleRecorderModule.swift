import AVFoundation
import ExpoModulesCore

public class GentleRecorderModule: Module {
  private let recorder = Recorder()

  public func definition() -> ModuleDefinition {
    Name("GentleRecorder")

    Events("onLevel", "onEnded")

    OnCreate {
      self.recorder.onLevel = { [weak self] level in self?.sendEvent("onLevel", ["level": level]) }
      self.recorder.onEnded = { [weak self] reason in self?.sendEvent("onEnded", ["reason": reason]) }
    }

    OnAppEntersBackground {
      self.recorder.enterBackground()
    }

    OnAppEntersForeground {
      self.recorder.enterForeground()
    }

    OnDestroy {
      self.recorder.destroy()
    }

    AsyncFunction("getPermission") { () -> [String: Bool] in
      GentleRecorderModule.permission
    }

    AsyncFunction("requestPermission") { (promise: Promise) in
      AVAudioSession.sharedInstance().requestRecordPermission { _ in
        promise.resolve(GentleRecorderModule.permission)
      }
    }

    AsyncFunction("start") { () throws -> Void in
      try self.recorder.start()
    }.runOnQueue(recorder.queue)

    AsyncFunction("stop") { () throws -> [String: Any] in
      let recording = try self.recorder.stop()
      return ["uri": recording.url.absoluteString, "durationMs": recording.durationMs, "peak": recording.peak]
    }.runOnQueue(recorder.queue)

    AsyncFunction("abort") { () -> Void in
      self.recorder.abort()
    }.runOnQueue(recorder.queue)

    AsyncFunction("clean") { () throws -> Void in
      try self.recorder.clean()
    }.runOnQueue(recorder.queue)

    Function("hardware") { () -> [String: Any] in
      let process = ProcessInfo.processInfo
      return [
        "totalMemory": Double(process.physicalMemory),
        "cores": process.processorCount,
        "arch": GentleRecorderModule.arch,
        "lowRam": false,
      ]
    }

    Function("modelsDirectory") { () throws -> String in
      URL(fileURLWithPath: try ModelFiles.directory().path, isDirectory: false).absoluteString
    }

    AsyncFunction("installModel") { (fromUri: String, name: String) throws -> String in
      try ModelFiles.install(fromUri, name).absoluteString
    }
  }

  private static var permission: [String: Bool] {
    let status = AVAudioSession.sharedInstance().recordPermission
    return ["granted": status == .granted, "canAskAgain": status != .denied]
  }

  private static var arch: String {
    #if arch(arm64)
    return "arm64"
    #elseif arch(x86_64)
    return "x86_64"
    #else
    return "other"
    #endif
  }
}
