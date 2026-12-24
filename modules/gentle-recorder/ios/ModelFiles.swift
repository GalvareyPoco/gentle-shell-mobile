import Darwin
import Foundation

enum ModelFiles {
  static func directory() throws -> URL {
    var folder = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
      .appendingPathComponent("voice-models", isDirectory: true)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    try folder.setResourceValues(values)
    return folder
  }

  static func install(_ fromUri: String, _ name: String) throws -> URL {
    guard isSafe(name) else { throw recorderError("ERR_MODEL_NAME", "Invalid model file name") }
    let caches = try FileManager.default.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
    guard let uri = URL(string: fromUri), uri.isFileURL,
      let source = canonicalPath(uri.path), let cache = canonicalPath(caches.path),
      source.hasPrefix(cache + "/"), isRegularFile(source)
    else {
      throw recorderError("ERR_MODEL_SOURCE", "The model must be a file in the app's cache folder")
    }
    let target = try directory().appendingPathComponent(name, isDirectory: false)
    guard rename(source, target.path) == 0 else {
      throw recorderError("ERR_MODEL_INSTALL", "Could not move the model into place")
    }
    return target
  }

  private static func isSafe(_ name: String) -> Bool {
    !name.isEmpty && !name.hasPrefix(".") && name.utf8.allSatisfy { byte in
      switch byte {
      case UInt8(ascii: "A")...UInt8(ascii: "Z"), UInt8(ascii: "a")...UInt8(ascii: "z"), UInt8(ascii: "0")...UInt8(ascii: "9"),
        UInt8(ascii: "."), UInt8(ascii: "_"), UInt8(ascii: "-"):
        return true
      default:
        return false
      }
    }
  }

  private static func canonicalPath(_ path: String) -> String? {
    guard let resolved = realpath(path, nil) else { return nil }
    defer { free(resolved) }
    return String(cString: resolved)
  }

  private static func isRegularFile(_ path: String) -> Bool {
    let type = try? FileManager.default.attributesOfItem(atPath: path)[.type] as? FileAttributeType
    return type == .typeRegular
  }
}
