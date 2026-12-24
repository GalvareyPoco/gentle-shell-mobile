import AVFoundation

let sampleRate = 16_000
private let maxFrames = sampleRate * 60 * 5
private let headerBytes = 44
private let bytesPerFrame = 2
private let levelInterval: TimeInterval = 0.08
private let floorDb = 60.0

struct Recording {
  let url: URL
  let durationMs: Int
  let peak: Double
}

private struct ConversionFailed: Error {}

private final class Feed {
  let buffer: AVAudioPCMBuffer?
  private var used = false

  init(_ buffer: AVAudioPCMBuffer?) {
    self.buffer = buffer
  }

  func next(_ status: UnsafeMutablePointer<AVAudioConverterInputStatus>) -> AVAudioBuffer? {
    guard let buffer else {
      status.pointee = .endOfStream
      return nil
    }
    if used {
      status.pointee = .noDataNow
      return nil
    }
    used = true
    status.pointee = .haveData
    return buffer
  }
}

final class WavSink {
  struct Outcome {
    var level: Double?
    var ended: String?
  }

  let url: URL
  private let lock = NSLock()
  private let handle: FileHandle
  private let format: AVAudioFormat
  private var converter: AVAudioConverter?
  private var frames = 0
  private var loudest = 0
  private var done = false
  private var squares = 0.0
  private var measured = 0
  private var lastLevelAt = -Double.infinity

  init(url: URL) throws {
    guard let format = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: Double(sampleRate), channels: 1, interleaved: true) else {
      throw ConversionFailed()
    }
    try Self.header(frames: 0).write(to: url)
    self.url = url
    self.format = format
    handle = try FileHandle(forWritingTo: url)
    try handle.seekToEnd()
  }

  func write(_ buffer: AVAudioPCMBuffer) -> Outcome {
    lock.lock()
    defer { lock.unlock() }
    guard !done, buffer.frameLength > 0 else { return Outcome() }
    do {
      if converter?.inputFormat != buffer.format {
        try flush()
        converter = AVAudioConverter(from: buffer.format, to: format)
      }
      guard let converter else { throw ConversionFailed() }
      try convert(Feed(buffer), with: converter)
    } catch {
      done = true
      return Outcome(ended: "failed")
    }
    if frames >= maxFrames {
      done = true
      return Outcome(ended: "limit")
    }
    return Outcome(level: takeLevel())
  }

  func finish() -> Recording? {
    lock.lock()
    defer { lock.unlock() }
    if !done { try? flush() }
    done = true
    defer { try? handle.close() }
    do {
      try handle.truncate(atOffset: UInt64(headerBytes + frames * bytesPerFrame))
      try handle.seek(toOffset: 0)
      try handle.write(contentsOf: Self.header(frames: frames))
    } catch {
      return nil
    }
    return Recording(url: url, durationMs: frames * 1000 / sampleRate, peak: Double(loudest) / 32768)
  }

  private func flush() throws {
    guard let converter else { return }
    try convert(Feed(nil), with: converter)
    self.converter = nil
  }

  private func convert(_ feed: Feed, with converter: AVAudioConverter) throws {
    while true {
      guard let output = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 4096) else { throw ConversionFailed() }
      var failure: NSError?
      let status = converter.convert(to: output, error: &failure) { _, inputStatus in feed.next(inputStatus) }
      if status == .error { throw (failure as Error?) ?? ConversionFailed() }
      try append(output)
      if status != .haveData || output.frameLength == 0 { return }
    }
  }

  private func append(_ output: AVAudioPCMBuffer) throws {
    let count = min(Int(output.frameLength), maxFrames - frames)
    guard count > 0, let samples = output.int16ChannelData?[0] else { return }
    try handle.write(contentsOf: Data(bytes: samples, count: count * bytesPerFrame))
    frames += count
    for i in 0..<count {
      let sample = Int(samples[i])
      loudest = max(loudest, abs(sample))
      squares += Double(sample * sample)
    }
    measured += count
  }

  private func takeLevel() -> Double? {
    let now = ProcessInfo.processInfo.systemUptime
    guard measured > 0, now - lastLevelAt >= levelInterval else { return nil }
    let rms = (squares / Double(measured)).squareRoot() / 32768
    squares = 0
    measured = 0
    lastLevelAt = now
    return rms > 0 ? min(max((20 * log10(rms) + floorDb) / floorDb, 0), 1) : 0
  }

  private static func header(frames: Int) -> Data {
    let dataBytes = UInt32(frames * bytesPerFrame)
    var data = Data()
    func put<T: FixedWidthInteger>(_ value: T) {
      withUnsafeBytes(of: value.littleEndian) { data.append(contentsOf: $0) }
    }
    data.append(contentsOf: Array("RIFF".utf8))
    put(UInt32(headerBytes - 8) + dataBytes)
    data.append(contentsOf: Array("WAVEfmt ".utf8))
    put(UInt32(16))
    put(UInt16(1))
    put(UInt16(1))
    put(UInt32(sampleRate))
    put(UInt32(sampleRate * bytesPerFrame))
    put(UInt16(bytesPerFrame))
    put(UInt16(16))
    data.append(contentsOf: Array("data".utf8))
    put(dataBytes)
    return data
  }
}
