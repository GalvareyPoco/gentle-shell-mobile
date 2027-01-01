import ExpoModulesCore
import Foundation

struct ExpectedFile: Record {
  @Field var bytes: Double = 0
  @Field var sha256: String = ""
}

public class GentleTinyasrModule: Module {
  private let recognizers = Recognizers()
  private let control = DispatchQueue(label: "com.gentlemobile.tinyasr.control", qos: .userInitiated)
  private let work = DispatchQueue(label: "com.gentlemobile.tinyasr.work", qos: .userInitiated, attributes: .concurrent)

  public func definition() -> ModuleDefinition {
    Name("GentleTinyasr")

    OnDestroy {
      self.work.async { [recognizers = self.recognizers] in recognizers.destroy() }
    }

    AsyncFunction("load") { (modelPath: String, promise: Promise) in
      self.settle(promise) { recognizers in
        try recognizers.load(modelPath: modelPath, vadPath: try GentleTinyasrModule.vadPath())
      }
    }.runOnQueue(control)

    AsyncFunction("transcribe") { (context: Int, wavPath: String, languages: [String], promise: Promise) in
      GentleTinyasrModule.rejecting(promise) {
        try self.recognizers.begin(context)
        self.settle(promise) { recognizers in
          try recognizers.run(context, wavPath: wavPath, languages: languages)
        }
      }
    }.runOnQueue(control)

    AsyncFunction("stop") { (context: Int) -> Void in
      self.recognizers.stop(context)
    }.runOnQueue(control)

    AsyncFunction("release") { (context: Int, promise: Promise) in
      self.settle(promise) { recognizers in
        recognizers.release(context)
        return nil
      }
    }.runOnQueue(control)

    AsyncFunction("unpack") { (gzipPath: String, destinationPath: String, installOnlyIf: ExpectedFile, promise: Promise) in
      let expected = FileFacts(bytes: Int(exactly: installOnlyIf.bytes) ?? -1, sha256: installOnlyIf.sha256.lowercased())
      self.settle(promise) { _ in
        let unpacked = try Unpacker.unpack(gzipPath: gzipPath, destinationPath: destinationPath, installOnlyIf: expected)
        return [
          "outcome": unpacked.installed ? "installed" : "mismatch-and-removed",
          "written": ["bytes": Double(unpacked.written.bytes), "sha256": unpacked.written.sha256] as [String: Any],
        ] as [String: Any]
      }
    }.runOnQueue(control)
  }

  private func settle(_ promise: Promise, _ body: @escaping (Recognizers) throws -> Any?) {
    work.async { [recognizers = self.recognizers] in
      GentleTinyasrModule.rejecting(promise) {
        promise.resolve(try body(recognizers))
      }
    }
  }

  private static func rejecting(_ promise: Promise, _ step: () throws -> Void) {
    do {
      try step()
    } catch let error as Exception {
      promise.reject(error)
    } catch {
      promise.reject(tinyasrError("ERR_ENGINE", error.localizedDescription))
    }
  }

  private static func vadPath() throws -> String {
    let owner = Bundle(for: GentleTinyasrModule.self)
    guard let folder = owner.url(forResource: "GentleTinyasrAssets", withExtension: "bundle"),
      let vad = Bundle(url: folder)?.path(forResource: "silero_vad", ofType: "onnx")
    else {
      throw tinyasrError("ERR_MODEL", "The voice detector is missing from the app")
    }
    return vad
  }
}
