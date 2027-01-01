import CryptoKit
import ExpoModulesCore
import Foundation
import zlib

struct FileFacts: Equatable {
  let bytes: Int
  let sha256: String
}

private let chunkBytes = 256 * 1024
private let gzipWindowBits: Int32 = 16 + 15

private func gzipError(_ reason: String) -> Exception {
  tinyasrError("ERR_GZIP", "The compressed model cannot be read: \(reason)")
}

private func storageError(_ reason: String) -> Exception {
  tinyasrError("ERR_STORAGE", "Could not write the unpacked model: \(reason)")
}

enum Unpacker {
  private static let lock = NSLock()

  static func unpack(gzipPath: String, destinationPath: String, installOnlyIf: FileFacts) throws -> (installed: Bool, written: FileFacts) {
    lock.lock()
    defer { lock.unlock() }
    let partPath = destinationPath + ".part"
    defer { unlink(partPath) }
    let input: FileHandle
    do {
      input = try FileHandle(forReadingFrom: URL(fileURLWithPath: gzipPath))
    } catch {
      throw gzipError(error.localizedDescription)
    }
    defer { try? input.close() }
    let part = try Part(path: partPath)
    defer { part.close() }
    try inflateGzip(input, into: part, upTo: installOnlyIf.bytes)
    let written = try part.finish()
    guard written == installOnlyIf else { return (false, written) }
    guard rename(partPath, destinationPath) == 0 else { throw storageError(String(cString: strerror(errno))) }
    return (true, written)
  }

  private static func inflateGzip(_ input: FileHandle, into part: Part, upTo expectedBytes: Int) throws {
    var stream = z_stream()
    guard inflateInit2_(&stream, gzipWindowBits, ZLIB_VERSION, Int32(MemoryLayout<z_stream>.size)) == Z_OK else {
      throw gzipError("no memory to unpack it")
    }
    defer { inflateEnd(&stream) }
    var output = [UInt8](repeating: 0, count: chunkBytes)
    var ended = false
    while !ended && part.bytes <= expectedBytes {
      try autoreleasepool {
        var compressed = try read(input)
        let available = compressed.count
        try compressed.withUnsafeMutableBytes { raw in
          stream.next_in = raw.bindMemory(to: UInt8.self).baseAddress
          stream.avail_in = UInt32(available)
          repeat {
            ended = try inflateChunk(&stream, &output, into: part)
          } while !ended && stream.avail_out == 0 && part.bytes <= expectedBytes
        }
      }
    }
  }

  private static func read(_ input: FileHandle) throws -> Data {
    let data: Data?
    do {
      data = try input.read(upToCount: chunkBytes)
    } catch {
      throw gzipError(error.localizedDescription)
    }
    guard let data, !data.isEmpty else { throw gzipError("it ends too soon") }
    return data
  }

  private static func inflateChunk(_ stream: inout z_stream, _ output: inout [UInt8], into part: Part) throws -> Bool {
    let capacity = output.count
    let status = output.withUnsafeMutableBufferPointer { buffer -> Int32 in
      stream.next_out = buffer.baseAddress
      stream.avail_out = UInt32(capacity)
      return inflate(&stream, Z_NO_FLUSH)
    }
    guard status == Z_OK || status == Z_STREAM_END || status == Z_BUF_ERROR else { throw gzipError("it is damaged") }
    try part.write(Data(output[0..<(capacity - Int(stream.avail_out))]))
    return status == Z_STREAM_END
  }
}

private final class Part {
  private(set) var bytes = 0
  private var digest = SHA256()
  private let handle: FileHandle

  init(path: String) throws {
    let descriptor = open(path, O_WRONLY | O_CREAT | O_TRUNC, 0o600)
    guard descriptor >= 0 else { throw storageError(String(cString: strerror(errno))) }
    handle = FileHandle(fileDescriptor: descriptor, closeOnDealloc: false)
  }

  func write(_ data: Data) throws {
    do {
      try handle.write(contentsOf: data)
    } catch {
      throw storageError(error.localizedDescription)
    }
    digest.update(data: data)
    bytes += data.count
  }

  func finish() throws -> FileFacts {
    do {
      try handle.synchronize()
    } catch {
      throw storageError(error.localizedDescription)
    }
    return FileFacts(bytes: bytes, sha256: digest.finalize().map { String(format: "%02x", $0) }.joined())
  }

  func close() {
    try? handle.close()
  }
}
