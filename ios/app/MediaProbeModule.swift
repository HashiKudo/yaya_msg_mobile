import AudioToolbox
import AVFoundation
import CryptoKit
import Foundation
import Network
import React

@objc(MediaProbe)
final class MediaProbeModule: NSObject {
  private let queue = DispatchQueue(
    label: "com.yk1z.yayamsg.mediaprobe",
    qos: .userInitiated,
    attributes: .concurrent
  )

  @objc static func requiresMainQueueSetup() -> Bool {
    return false
  }

  @objc(getDurationSeconds:headers:resolver:rejecter:)
  func getDurationSeconds(
    _ urlString: String?,
    headers: NSDictionary?,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    guard let raw = urlString?.trimmingCharacters(in: .whitespacesAndNewlines),
          !raw.isEmpty,
          let url = URL(string: raw)
    else {
      resolve(0.0)
      return
    }

    var httpHeaders: [String: String] = [:]
    if let headers {
      for (k, v) in headers {
        if let ks = k as? String, let vs = v as? String {
          httpHeaders[ks] = vs
        }
      }
    }

    queue.async { [weak self] in
      guard let self else { return }
      var options: [String: Any] = [:]
      if !httpHeaders.isEmpty {
        options["AVURLAssetHTTPHeaderFieldsKey"] = httpHeaders
      }
      let asset = AVURLAsset(url: url, options: options.isEmpty ? nil : options)
      let lock = NSLock()
      var settled = false

      let timeoutWork = DispatchWorkItem {
        lock.lock()
        let first = !settled
        settled = true
        lock.unlock()
        guard first else { return }
        asset.cancelLoading()
        reject("EPROBE", "probe timeout", nil)
      }
      self.queue.asyncAfter(deadline: .now() + 12.0, execute: timeoutWork)

      asset.loadValuesAsynchronously(forKeys: ["duration"]) {
        lock.lock()
        let first = !settled
        settled = true
        lock.unlock()
        guard first else { return }
        timeoutWork.cancel()

        var err: NSError?
        let status = asset.statusOfValue(forKey: "duration", error: &err)
        if status == .loaded {
          let seconds = CMTimeGetSeconds(asset.duration)
          if seconds.isFinite && seconds > 0 {
            resolve(seconds)
          } else {
            resolve(0.0)
          }
        } else {
          reject("EPROBE", err?.localizedDescription ?? "probe failed", err)
        }
      }
    }
  }
}

/// Dedicated native iOS voice-message player for Pocket48 / NetEase NIM audio clips.
/// Downloads small voice files into a local cache with magic-byte extension sniffing
/// (.aac / .m4a / .mp3 / .wav / .amr) so extensionless NetEase NIM CDN URLs and
/// application/octet-stream responses play reliably via AVAudioPlayer / AVPlayer.
@objc(NativeVoicePlayer)
final class NativeVoicePlayerModule: RCTEventEmitter, AVAudioPlayerDelegate {
  private var hasListeners = false
  private var audioPlayer: AVAudioPlayer?
  private var avPlayer: AVPlayer?
  private var avTimeObserver: Any?
  private var avEndObserver: NSObjectProtocol?
  private var avStatusObs: NSKeyValueObservation?
  private var progressTimer: Timer?
  private var currentUrl: String = ""
  private var currentRate: Float = 1.0
  private var playSeq: Int = 0
  private var downloadTask: URLSessionDataTask?

  private lazy var cacheDir: URL = {
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent(
      "yaya_voice_cache",
      isDirectory: true
    )
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir
  }()

  override static func requiresMainQueueSetup() -> Bool {
    return true
  }

  override func supportedEvents() -> [String]! {
    return ["NativeVoicePlayer:event"]
  }

  override func startObserving() {
    hasListeners = true
  }

  override func stopObserving() {
    hasListeners = false
  }

  private func emit(_ payload: [String: Any]) {
    guard hasListeners else { return }
    DispatchQueue.main.async { [weak self] in
      guard let self, self.hasListeners else { return }
      self.sendEvent(withName: "NativeVoicePlayer:event", body: payload)
    }
  }

  private static func cacheKey(for urlString: String) -> String {
    let digest = SHA256.hash(data: Data(urlString.utf8))
    return digest.prefix(16).map { String(format: "%02x", $0) }.joined()
  }

  private static func sniffAudioExtension(data: Data, urlString: String, mimeType: String?) -> String {
    let bytes = [UInt8](data.prefix(16))
    if bytes.count >= 6 {
      if bytes[0] == 0x23 && bytes[1] == 0x21 && bytes[2] == 0x41 && bytes[3] == 0x4D && bytes[4] == 0x52 {
        return "amr"
      }
    }
    if bytes.count >= 12 {
      // ISO BMFF (M4A / MP4 / 3GP): bytes 4..7 == "ftyp"
      if bytes[4] == 0x66 && bytes[5] == 0x74 && bytes[6] == 0x79 && bytes[7] == 0x70 {
        return "m4a"
      }
      // RIFF WAVE
      if bytes[0] == 0x52 && bytes[1] == 0x49 && bytes[2] == 0x46 && bytes[3] == 0x46 {
        return "wav"
      }
    }
    if bytes.count >= 4 {
      // ID3 tag (MP3)
      if bytes[0] == 0x49 && bytes[1] == 0x44 && bytes[2] == 0x33 {
        return "mp3"
      }
      // ADTS AAC syncword: 12 bits 0xFFF, layer bits (bits 1..2 of byte 1) == 00
      if bytes[0] == 0xFF && (bytes[1] & 0xF6) == 0xF0 {
        return "aac"
      }
      // MPEG Layer III frame sync (MP3 without ID3)
      if bytes[0] == 0xFF && (bytes[1] & 0xE0) == 0xE0 {
        return "mp3"
      }
      // OggS
      if bytes[0] == 0x4F && bytes[1] == 0x67 && bytes[2] == 0x67 && bytes[3] == 0x53 {
        return "ogg"
      }
    }
    let lowerUrl = urlString.lowercased()
    for ext in ["aac", "m4a", "mp3", "wav", "amr", "mp4"] {
      if lowerUrl.contains(".\(ext)") {
        return ext
      }
    }
    if let mime = mimeType?.lowercased() {
      if mime.contains("aac") { return "aac" }
      if mime.contains("mp4") || mime.contains("m4a") { return "m4a" }
      if mime.contains("mpeg") || mime.contains("mp3") { return "mp3" }
      if mime.contains("wav") { return "wav" }
      if mime.contains("amr") { return "amr" }
    }
    return "aac"
  }

  private static func fileTypeHint(for ext: String) -> String? {
    switch ext {
    case "aac": return AVFileType.ac3.rawValue // fallback handled by extension; prefer nil for ADTS
    case "m4a", "mp4": return AVFileType.m4a.rawValue
    case "mp3": return AVFileType.mp3.rawValue
    case "wav": return AVFileType.wav.rawValue
    case "amr": return AVFileType.amr.rawValue
    default: return nil
    }
  }

  private static let audioSessionQueue = DispatchQueue(
    label: "com.yk1z.yayamsg.voice.audiosession",
    qos: .userInitiated
  )

  private func tearDownPlayers() {
    progressTimer?.invalidate()
    progressTimer = nil
    if let oldPlayer = audioPlayer {
      oldPlayer.delegate = nil
      audioPlayer = nil
      Self.audioSessionQueue.async {
        oldPlayer.stop()
      }
    }
    if let obs = avTimeObserver, let player = avPlayer {
      player.removeTimeObserver(obs)
    }
    avTimeObserver = nil
    if let endObs = avEndObserver {
      NotificationCenter.default.removeObserver(endObs)
    }
    avEndObserver = nil
    avStatusObs?.invalidate()
    avStatusObs = nil
    avPlayer?.pause()
    avPlayer = nil
  }

  private func cachedFileUrl(for urlString: String) -> URL? {
    let key = Self.cacheKey(for: urlString)
    for ext in ["aac", "m4a", "mp3", "wav", "amr"] {
      let candidate = cacheDir.appendingPathComponent("\(key).\(ext)")
      if FileManager.default.fileExists(atPath: candidate.path) {
        return candidate
      }
    }
    return nil
  }

  private func startPlayback(localUrl: URL, ext: String, originalUrl: String, seekSeconds: Double, rate: Float, seq: Int) {
    DispatchQueue.main.async { [weak self] in
      guard let self, self.playSeq == seq else { return }
      self.tearDownPlayers()

      // Run AVAudioSession activation, AVAudioPlayer decoding, prepareToPlay() and play()
      // completely off the main thread to avoid AVAudioSession Hang Risk warnings.
      Self.audioSessionQueue.async { [weak self] in
        guard let self else { return }
        do {
          let session = AVAudioSession.sharedInstance()
          try session.setCategory(.playback, mode: .default, options: [])
          try session.setActive(true)
        } catch {}

        var preparedPlayer: AVAudioPlayer?
        var started = false
        var durationSec: Double = 0
        if let p = try? AVAudioPlayer(contentsOf: localUrl) {
          preparedPlayer = p
        } else if let data = try? Data(contentsOf: localUrl) {
          let hint = (ext == "aac") ? nil : Self.fileTypeHint(for: ext)
          preparedPlayer = try? AVAudioPlayer(data: data, fileTypeHint: hint)
        }
        if let p = preparedPlayer, p.prepareToPlay() {
          p.enableRate = true
          p.rate = max(0.5, min(2.0, rate))
          durationSec = p.duration.isFinite ? p.duration : 0
          if seekSeconds > 0.05 && durationSec > 0 {
            p.currentTime = min(seekSeconds, max(0, durationSec - 0.05))
          }
          started = p.play()
        }

        DispatchQueue.main.async { [weak self] in
          guard let self else {
            if let p = preparedPlayer, started {
              Self.audioSessionQueue.async { p.stop() }
            }
            return
          }
          guard self.playSeq == seq else {
            if let p = preparedPlayer, started {
              Self.audioSessionQueue.async { p.stop() }
            }
            return
          }

          if let p = preparedPlayer, started {
            p.delegate = self
            self.audioPlayer = p
            self.emit([
              "type": "loaded",
              "url": originalUrl,
              "duration": durationSec,
            ])
            self.progressTimer = Timer.scheduledTimer(withTimeInterval: 0.12, repeats: true) { [weak self] _ in
              guard let self, let ap = self.audioPlayer, self.currentUrl == originalUrl else { return }
              self.emit([
                "type": "progress",
                "url": originalUrl,
                "position": ap.currentTime,
              ])
            }
            return
          }

          // Fallback to AVPlayer on the local file (handles additional container variants).
          let item = AVPlayerItem(url: localUrl)
          let avp = AVPlayer(playerItem: item)
          avp.automaticallyWaitsToMinimizeStalling = false
          self.avPlayer = avp

          self.avStatusObs = item.observe(\.status, options: [.new, .initial]) { [weak self] observed, _ in
            DispatchQueue.main.async {
              guard let self, self.playSeq == seq else { return }
              switch observed.status {
              case .readyToPlay:
                let dur = CMTimeGetSeconds(observed.duration)
                if seekSeconds > 0.05 && dur.isFinite && dur > 0 {
                  avp.seek(to: CMTime(seconds: min(seekSeconds, max(0, dur - 0.05)), preferredTimescale: 600))
                }
                avp.rate = max(0.5, min(2.0, rate))
                self.emit([
                  "type": "loaded",
                  "url": originalUrl,
                  "duration": dur.isFinite && dur > 0 ? dur : 0,
                ])
              case .failed:
                let msg = observed.error?.localizedDescription ?? "playback failed"
                self.emit([
                  "type": "error",
                  "url": originalUrl,
                  "message": msg,
                ])
              default:
                break
              }
            }
          }

          self.avEndObserver = NotificationCenter.default.addObserver(
            forName: .AVPlayerItemDidPlayToEndTime,
            object: item,
            queue: .main
          ) { [weak self] _ in
            guard let self, self.playSeq == seq else { return }
            self.emit(["type": "ended", "url": originalUrl])
          }

          self.avTimeObserver = avp.addPeriodicTimeObserver(
            forInterval: CMTime(seconds: 0.12, preferredTimescale: 600),
            queue: .main
          ) { [weak self] time in
            guard let self, self.playSeq == seq else { return }
            let sec = CMTimeGetSeconds(time)
            if sec.isFinite && sec >= 0 {
              self.emit(["type": "progress", "url": originalUrl, "position": sec])
            }
          }
          avp.play()
        }
      }
    }
  }

  private static func buildFallbackCandidates(for urlString: String) -> [String] {
    var result: [String] = [urlString]
    func appendUnique(_ candidate: String) {
      if !candidate.isEmpty && !result.contains(candidate) {
        result.append(candidate)
      }
    }
    guard let comps = URLComponents(string: urlString),
          let host = comps.host?.lowercased() else {
      return result
    }
    let scheme = (comps.scheme ?? "https").lowercased()
    func makeUrl(scheme s: String, host h: String) -> String {
      var copy = comps
      copy.scheme = s
      copy.host = h
      return copy.string ?? ""
    }
    if host == "mp4.48.cn" {
      if scheme == "https" {
        appendUnique(makeUrl(scheme: "http", host: "mp4.48.cn"))
      }
      appendUnique(makeUrl(scheme: "https", host: "source.48.cn"))
      appendUnique(makeUrl(scheme: "https", host: "source1.48.cn"))
      appendUnique(makeUrl(scheme: "http", host: "source.48.cn"))
    } else if host == "source.48.cn" {
      appendUnique(makeUrl(scheme: "https", host: "source1.48.cn"))
      appendUnique(makeUrl(scheme: "https", host: "mp4.48.cn"))
      appendUnique(makeUrl(scheme: "http", host: "mp4.48.cn"))
      if scheme == "https" {
        appendUnique(makeUrl(scheme: "http", host: "source.48.cn"))
      }
    } else if host == "source1.48.cn" || host == "source2.48.cn" || host == "source3.48.cn" {
      appendUnique(makeUrl(scheme: "https", host: "source.48.cn"))
      appendUnique(makeUrl(scheme: "https", host: "source1.48.cn"))
      appendUnique(makeUrl(scheme: "https", host: "mp4.48.cn"))
      appendUnique(makeUrl(scheme: "http", host: "mp4.48.cn"))
    }
    return result
  }

  private func fetchAndPlay(
    originalUrl: String,
    candidates: [String],
    candidateIndex: Int,
    headers: [String: String],
    originalHeaders: [String: String],
    seekSeconds: Double,
    rate: Float,
    seq: Int,
    allowHeaderlessRetry: Bool
  ) {
    guard candidateIndex < candidates.count else {
      emit(["type": "error", "url": originalUrl, "message": "无法连接服务器"])
      return
    }
    let fetchUrlString = candidates[candidateIndex]
    guard let url = URL(string: fetchUrlString) else {
      if candidateIndex + 1 < candidates.count {
        fetchAndPlay(
          originalUrl: originalUrl,
          candidates: candidates,
          candidateIndex: candidateIndex + 1,
          headers: originalHeaders,
          originalHeaders: originalHeaders,
          seekSeconds: seekSeconds,
          rate: rate,
          seq: seq,
          allowHeaderlessRetry: true
        )
      } else {
        emit(["type": "error", "url": originalUrl, "message": "invalid url"])
      }
      return
    }
    var req = URLRequest(url: url, cachePolicy: .returnCacheDataElseLoad, timeoutInterval: 15)
    // Only attach 48.cn Referer/Origin for 48.cn hosts; third-party CDNs (NetEase NIM) work best with plain GET.
    let host = (url.host ?? "").lowercased()
    if host.contains("48.cn") {
      for (k, v) in headers {
        req.setValue(v, forHTTPHeaderField: k)
      }
    } else if let ua = headers["User-Agent"] {
      req.setValue(ua, forHTTPHeaderField: "User-Agent")
    }

    let task = URLSession.shared.dataTask(with: req) { [weak self] data, response, error in
      guard let self, self.playSeq == seq else { return }
      let statusCode = (response as? HTTPURLResponse)?.statusCode ?? 0
      if let error {
        if candidateIndex + 1 < candidates.count {
          self.fetchAndPlay(
            originalUrl: originalUrl,
            candidates: candidates,
            candidateIndex: candidateIndex + 1,
            headers: originalHeaders,
            originalHeaders: originalHeaders,
            seekSeconds: seekSeconds,
            rate: rate,
            seq: seq,
            allowHeaderlessRetry: true
          )
          return
        }
        self.emit(["type": "error", "url": originalUrl, "message": error.localizedDescription])
        return
      }
      if statusCode >= 400 || data == nil || (data?.isEmpty ?? true) {
        if allowHeaderlessRetry && !headers.isEmpty {
          self.fetchAndPlay(
            originalUrl: originalUrl,
            candidates: candidates,
            candidateIndex: candidateIndex,
            headers: [:],
            originalHeaders: originalHeaders,
            seekSeconds: seekSeconds,
            rate: rate,
            seq: seq,
            allowHeaderlessRetry: false
          )
          return
        }
        if candidateIndex + 1 < candidates.count {
          self.fetchAndPlay(
            originalUrl: originalUrl,
            candidates: candidates,
            candidateIndex: candidateIndex + 1,
            headers: originalHeaders,
            originalHeaders: originalHeaders,
            seekSeconds: seekSeconds,
            rate: rate,
            seq: seq,
            allowHeaderlessRetry: true
          )
          return
        }
        self.emit(["type": "error", "url": originalUrl, "message": "HTTP \(statusCode)"])
        return
      }
      guard let payload = data else { return }
      let ext = Self.sniffAudioExtension(
        data: payload,
        urlString: fetchUrlString,
        mimeType: response?.mimeType
      )
      let key = Self.cacheKey(for: originalUrl)
      let dest = self.cacheDir.appendingPathComponent("\(key).\(ext)")
      do {
        try payload.write(to: dest, options: .atomic)
        self.startPlayback(
          localUrl: dest,
          ext: ext,
          originalUrl: originalUrl,
          seekSeconds: seekSeconds,
          rate: rate,
          seq: seq
        )
      } catch {
        self.emit(["type": "error", "url": originalUrl, "message": error.localizedDescription])
      }
    }
    self.downloadTask = task
    task.resume()
  }

  @objc(play:headers:seekSeconds:rate:)
  func play(_ urlString: String, headers: NSDictionary?, seekSeconds: Double, rate: Double) {
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      self.downloadTask?.cancel()
      self.downloadTask = nil
      self.playSeq += 1
      let seq = self.playSeq
      self.currentUrl = urlString
      self.currentRate = Float(max(0.5, min(2.0, rate)))

      if let cached = self.cachedFileUrl(for: urlString) {
        self.startPlayback(
          localUrl: cached,
          ext: cached.pathExtension,
          originalUrl: urlString,
          seekSeconds: seekSeconds,
          rate: self.currentRate,
          seq: seq
        )
        return
      }

      self.emit(["type": "buffering", "url": urlString, "buffering": true])
      var headerDict: [String: String] = [:]
      if let headers {
        for (k, v) in headers {
          if let ks = k as? String, let vs = v as? String {
            headerDict[ks] = vs
          }
        }
      }
      let candidates = Self.buildFallbackCandidates(for: urlString)
      self.fetchAndPlay(
        originalUrl: urlString,
        candidates: candidates,
        candidateIndex: 0,
        headers: headerDict,
        originalHeaders: headerDict,
        seekSeconds: seekSeconds,
        rate: self.currentRate,
        seq: seq,
        allowHeaderlessRetry: true
      )
    }
  }

  @objc(pause)
  func pause() {
    DispatchQueue.main.async { [weak self] in
      self?.audioPlayer?.pause()
      self?.avPlayer?.pause()
    }
  }

  @objc(resume)
  func resume() {
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      let ap = self.audioPlayer
      let avp = self.avPlayer
      let rate = self.currentRate
      Self.audioSessionQueue.async {
        do {
          let session = AVAudioSession.sharedInstance()
          try session.setCategory(.playback, mode: .default, options: [])
          try session.setActive(true)
        } catch {}
        if let ap {
          ap.rate = rate
          ap.play()
        } else if let avp {
          DispatchQueue.main.async {
            avp.rate = rate
          }
        }
      }
    }
  }

  @objc(seek:)
  func seek(_ seconds: Double) {
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      let sec = max(0, seconds)
      if let ap = self.audioPlayer {
        ap.currentTime = ap.duration > 0 ? min(sec, max(0, ap.duration - 0.05)) : sec
      } else if let avp = self.avPlayer {
        avp.seek(to: CMTime(seconds: sec, preferredTimescale: 600))
      }
    }
  }

  @objc(setRate:)
  func setRate(_ rate: Double) {
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      self.currentRate = Float(max(0.5, min(2.0, rate)))
      if let ap = self.audioPlayer {
        ap.rate = self.currentRate
      } else if let avp = self.avPlayer, avp.rate > 0 {
        avp.rate = self.currentRate
      }
    }
  }

  @objc(stop)
  func stop() {
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      self.downloadTask?.cancel()
      self.downloadTask = nil
      self.playSeq += 1
      self.currentUrl = ""
      self.tearDownPlayers()
    }
  }

  func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
    let finishedUrl = currentUrl
    progressTimer?.invalidate()
    progressTimer = nil
    if !finishedUrl.isEmpty {
      emit(["type": "ended", "url": finishedUrl])
    }
  }

  func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: Error?) {
    let failedUrl = currentUrl
    progressTimer?.invalidate()
    progressTimer = nil
    if !failedUrl.isEmpty {
      emit([
        "type": "error",
        "url": failedUrl,
        "message": error?.localizedDescription ?? "decode error",
      ])
    }
  }
}

// MARK: - Native iOS RTMP / HTTP-FLV Live Audio Engine (AudioToolbox)

private func liveAudioStreamPropertyCallback(
  inClientData: UnsafeMutableRawPointer,
  inAudioFileStream: AudioFileStreamID,
  inPropertyID: AudioFileStreamPropertyID,
  ioFlags: UnsafeMutablePointer<AudioFileStreamPropertyFlags>
) {
  let session = Unmanaged<LiveAudioSession>.fromOpaque(inClientData).takeUnretainedValue()
  session.handleStreamProperty(streamID: inAudioFileStream, propertyID: inPropertyID)
}

private func liveAudioStreamPacketsCallback(
  inClientData: UnsafeMutableRawPointer,
  inNumberBytes: UInt32,
  inNumberPackets: UInt32,
  inInputData: UnsafeRawPointer,
  inPacketDescriptions: UnsafeMutablePointer<AudioStreamPacketDescription>?
) {
  let session = Unmanaged<LiveAudioSession>.fromOpaque(inClientData).takeUnretainedValue()
  session.handleStreamPackets(
    numBytes: inNumberBytes,
    numPackets: inNumberPackets,
    data: inInputData,
    descriptions: inPacketDescriptions
  )
}

private func liveAudioQueueOutputCallback(
  inUserData: UnsafeMutableRawPointer?,
  inAQ: AudioQueueRef,
  inBuffer: AudioQueueBufferRef
) {
  guard let inUserData else { return }
  let session = Unmanaged<LiveAudioSession>.fromOpaque(inUserData).takeUnretainedValue()
  session.recycleBuffer(inBuffer)
}

private final class LiveAudioSession: NSObject, URLSessionDataDelegate {
  private struct ChunkStreamState {
    var timestamp: UInt32 = 0
    var timestampDelta: UInt32 = 0
    var messageLength: Int = 0
    var messageTypeId: UInt8 = 0
    var messageStreamId: UInt32 = 0
    var hasExtendedTimestamp: Bool = false
    var payload = Data()
  }

  private struct AacAdtsConfig {
    var profile: UInt8
    var freqIdx: UInt8
    var chanCfg: UInt8
  }

  private enum AmfValue {
    case number(Double)
    case boolean(Bool)
    case string(String)
    case object([String: AmfValue])
    case null
    case undefined
    case array([AmfValue])
  }

  private enum RtmpStage {
    case handshakeWaitServer
    case active
  }

  let sessionId: Int
  let originalUrl: String
  private let onEvent: ([String: Any]) -> Void
  private let queue = DispatchQueue(label: "com.yk1z.yayamsg.liveaudio.session", qos: .userInitiated)

  private var stopped = false
  private var paused = false
  private var muted: Bool
  private var redirectCount = 0
  private var timeoutWork: DispatchWorkItem?

  // RTMP state
  private var nwConnection: NWConnection?
  private var rtmpStage: RtmpStage = .handshakeWaitServer
  private var rxBuffer = Data()
  private var inChunkSize = 128
  private var chunkStreams: [Int: ChunkStreamState] = [:]
  private var bytesReceivedTotal: UInt32 = 0
  private var lastAckSent: UInt32 = 0
  private var peerWindowAckSize: UInt32 = 2_500_000
  private var currentApp = ""
  private var currentStreamName = ""
  private var currentTcUrl = ""
  private var playSent = false

  // HTTP-FLV state
  private var httpSession: URLSession?
  private var httpTask: URLSessionDataTask?
  private var flvBuffer = Data()
  private var flvHeaderParsed = false

  // AudioToolbox state
  private var aacConfig: AacAdtsConfig?
  private var audioFileStream: AudioFileStreamID?
  private var currentFileType: AudioFileTypeID = 0
  private var audioQueue: AudioQueueRef?
  private var queueStarted = false
  private var enqueuedCount = 0
  private var hasEmittedPlaying = false
  private let bufferLock = NSLock()
  private var freeBuffers: [AudioQueueBufferRef] = []
  private var isDisposingAudio = false

  init(sessionId: Int, url: String, muted: Bool, onEvent: @escaping ([String: Any]) -> Void) {
    self.sessionId = sessionId
    self.originalUrl = url
    self.muted = muted
    self.onEvent = onEvent
    super.init()
  }

  func start() {
    queue.async { [weak self] in
      guard let self, !self.stopped else { return }
      self.emit(["type": "buffering", "buffering": true])
      self.scheduleStartupTimeout()
      self.connect(urlString: self.originalUrl)
    }
  }

  func setPaused(_ nextPaused: Bool) {
    queue.async { [weak self] in
      guard let self, !self.stopped else { return }
      guard self.paused != nextPaused else { return }
      self.paused = nextPaused
      guard let aq = self.audioQueue else { return }
      if nextPaused {
        AudioQueuePause(aq)
      } else {
        // Reset buffered live packets so audio resumes at the live edge without lag.
        AudioQueueReset(aq)
        self.queueStarted = false
        self.enqueuedCount = 0
        self.activateAudioSession()
        AudioQueueSetParameter(aq, kAudioQueueParam_Volume, self.muted ? 0.0 : 1.0)
        AudioQueueStart(aq, nil)
        self.queueStarted = true
      }
    }
  }

  func setMuted(_ nextMuted: Bool) {
    queue.async { [weak self] in
      guard let self, !self.stopped else { return }
      self.muted = nextMuted
      if let aq = self.audioQueue {
        AudioQueueSetParameter(aq, kAudioQueueParam_Volume, nextMuted ? 0.0 : 1.0)
      }
    }
  }

  func handleInterruptionResume() {
    queue.async { [weak self] in
      guard let self, !self.stopped, !self.paused, let aq = self.audioQueue else { return }
      self.activateAudioSession()
      AudioQueueReset(aq)
      AudioQueueSetParameter(aq, kAudioQueueParam_Volume, self.muted ? 0.0 : 1.0)
      AudioQueueStart(aq, nil)
      self.queueStarted = true
    }
  }

  func stop() {
    queue.async { [weak self] in
      self?.tearDownLocked()
    }
  }

  private func emit(_ extra: [String: Any]) {
    var payload: [String: Any] = [
      "sessionId": sessionId,
      "url": originalUrl,
    ]
    for (k, v) in extra {
      payload[k] = v
    }
    onEvent(payload)
  }

  private func fail(_ message: String) {
    guard !stopped else { return }
    tearDownLocked()
    emit(["type": "error", "message": message])
  }

  private func finishEnded() {
    guard !stopped else { return }
    tearDownLocked()
    emit(["type": "ended"])
  }

  private func scheduleStartupTimeout() {
    timeoutWork?.cancel()
    let work = DispatchWorkItem { [weak self] in
      guard let self, !self.stopped, !self.hasEmittedPlaying else { return }
      self.fail("Live audio connection timed out")
    }
    timeoutWork = work
    queue.asyncAfter(deadline: .now() + 18.0, execute: work)
  }

  private func tearDownNetworkLocked() {
    timeoutWork?.cancel()
    timeoutWork = nil
    nwConnection?.stateUpdateHandler = nil
    nwConnection?.cancel()
    nwConnection = nil
    httpTask?.cancel()
    httpTask = nil
    httpSession?.invalidateAndCancel()
    httpSession = nil
  }

  private func tearDownAudioLocked() {
    bufferLock.lock()
    isDisposingAudio = true
    bufferLock.unlock()

    if let aq = audioQueue {
      AudioQueueStop(aq, true)
      AudioQueueDispose(aq, true)
      audioQueue = nil
    }

    bufferLock.lock()
    freeBuffers.removeAll()
    isDisposingAudio = false
    bufferLock.unlock()

    if let stream = audioFileStream {
      AudioFileStreamClose(stream)
      audioFileStream = nil
    }
    currentFileType = 0
    queueStarted = false
    enqueuedCount = 0
  }

  private func tearDownLocked() {
    guard !stopped else { return }
    stopped = true
    tearDownNetworkLocked()
    tearDownAudioLocked()
    rxBuffer.removeAll(keepingCapacity: false)
    flvBuffer.removeAll(keepingCapacity: false)
    chunkStreams.removeAll()
  }

  private func activateAudioSession() {
    do {
      let session = AVAudioSession.sharedInstance()
      try session.setCategory(.playback, mode: .default, options: [])
      try session.setActive(true)
    } catch {}
  }

  // MARK: - Transport Dispatch

  private func connect(urlString: String) {
    let trimmed = urlString.trimmingCharacters(in: .whitespacesAndNewlines)
    let lower = trimmed.lowercased()
    if lower.hasPrefix("rtmp://") || lower.hasPrefix("rtmps://") {
      connectRtmp(urlString: trimmed)
    } else if lower.hasPrefix("http://") || lower.hasPrefix("https://") {
      connectHttpFlv(urlString: trimmed)
    } else {
      fail("Unsupported live audio URL scheme")
    }
  }

  // MARK: - HTTP-FLV Transport

  private func connectHttpFlv(urlString: String) {
    guard let url = URL(string: urlString) else {
      fail("Invalid FLV URL")
      return
    }
    flvBuffer.removeAll(keepingCapacity: false)
    flvHeaderParsed = false

    let config = URLSessionConfiguration.default
    config.timeoutIntervalForRequest = 20
    config.timeoutIntervalForResource = 0
    let opQueue = OperationQueue()
    opQueue.underlyingQueue = queue
    opQueue.maxConcurrentOperationCount = 1
    let session = URLSession(configuration: config, delegate: self, delegateQueue: opQueue)
    httpSession = session

    var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
    req.setValue("Pocket48/7.1.0 (iPhone; iOS)", forHTTPHeaderField: "User-Agent")
    if (url.host ?? "").lowercased().contains("48.cn") {
      req.setValue("https://h5.48.cn/", forHTTPHeaderField: "Referer")
    }
    let task = session.dataTask(with: req)
    httpTask = task
    task.resume()
  }

  func urlSession(
    _ session: URLSession,
    dataTask: URLSessionDataTask,
    didReceive response: URLResponse,
    completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
  ) {
    guard !stopped else {
      completionHandler(.cancel)
      return
    }
    if let httpResp = response as? HTTPURLResponse, httpResp.statusCode >= 400 {
      completionHandler(.cancel)
      fail("HTTP \(httpResp.statusCode)")
      return
    }
    completionHandler(.allow)
  }

  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
    guard !stopped else { return }
    flvBuffer.append(data)
    parseHttpFlvBuffer()
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    guard !stopped else { return }
    if let error {
      let nsErr = error as NSError
      if nsErr.domain == NSURLErrorDomain && nsErr.code == NSURLErrorCancelled {
        return
      }
      fail(error.localizedDescription)
    } else if hasEmittedPlaying {
      finishEnded()
    } else {
      fail("Stream closed before audio started")
    }
  }

  private func parseHttpFlvBuffer() {
    if !flvHeaderParsed {
      guard flvBuffer.count >= 9 else { return }
      let b0 = flvBuffer[flvBuffer.startIndex]
      let b1 = flvBuffer[flvBuffer.startIndex + 1]
      let b2 = flvBuffer[flvBuffer.startIndex + 2]
      guard b0 == 0x46 && b1 == 0x4C && b2 == 0x56 else { // "FLV"
        fail("Invalid FLV stream header")
        return
      }
      let headerSize = Int(readUInt32BE(flvBuffer, offset: 5))
      let totalSkip = max(9, headerSize) + 4 // FLV header + PreviousTagSize0
      guard flvBuffer.count >= totalSkip else { return }
      flvBuffer.removeFirst(totalSkip)
      flvHeaderParsed = true
    }

    var offset = 0
    let count = flvBuffer.count
    let base = flvBuffer.startIndex
    while offset + 11 <= count {
      let tagType = flvBuffer[base + offset] & 0x1F
      let dataSize =
        (Int(flvBuffer[base + offset + 1]) << 16)
        | (Int(flvBuffer[base + offset + 2]) << 8)
        | Int(flvBuffer[base + offset + 3])
      let totalTagLen = 11 + dataSize + 4
      if offset + totalTagLen > count {
        break
      }
      if tagType == 8 && dataSize > 0 {
        let audioSlice = flvBuffer[(base + offset + 11)..<(base + offset + 11 + dataSize)]
        handleFlvAudioTag(audioSlice)
      }
      offset += totalTagLen
    }
    if offset > 0 {
      flvBuffer.removeFirst(offset)
    }
  }

  // MARK: - RTMP 1.0 Transport (Network.framework)

  private func parseRtmpUrl(_ urlString: String) -> (
    scheme: String, host: String, port: UInt16, app: String, streamName: String, tcUrl: String
  )? {
    guard let comp = URLComponents(string: urlString),
          let rawScheme = comp.scheme?.lowercased(),
          (rawScheme == "rtmp" || rawScheme == "rtmps"),
          let host = comp.host,
          !host.isEmpty
    else {
      return nil
    }
    let isTls = rawScheme == "rtmps"
    let defaultPort: UInt16 = isTls ? 443 : 1935
    let port = comp.port.map { UInt16(clamping: $0) } ?? defaultPort
    let explicitPort = comp.port.map { ":\($0)" } ?? ""

    let rawPath = comp.percentEncodedPath
    let segments = rawPath.split(separator: "/").map(String.init)
    guard segments.count >= 2 else {
      return nil
    }
    let app = segments[0]
    let playPathBase = segments.dropFirst().joined(separator: "/")
    let encodedQuery = comp.percentEncodedQuery ?? ""
    let streamName = encodedQuery.isEmpty ? playPathBase : "\(playPathBase)?\(encodedQuery)"
    let tcUrl = "\(rawScheme)://\(host)\(explicitPort)/\(app)"
    return (rawScheme, host, port, app, streamName, tcUrl)
  }

  private func connectRtmp(urlString: String) {
    guard let parsed = parseRtmpUrl(urlString) else {
      fail("Invalid RTMP URL")
      return
    }
    tearDownNetworkLocked()
    scheduleStartupTimeout()

    rxBuffer.removeAll(keepingCapacity: false)
    chunkStreams.removeAll()
    inChunkSize = 128
    bytesReceivedTotal = 0
    lastAckSent = 0
    peerWindowAckSize = 2_500_000
    rtmpStage = .handshakeWaitServer
    playSent = false
    currentApp = parsed.app
    currentStreamName = parsed.streamName
    currentTcUrl = parsed.tcUrl

    let params: NWParameters = parsed.scheme == "rtmps" ? .tls : .tcp
    guard let nwPort = NWEndpoint.Port(rawValue: parsed.port) else {
      fail("Invalid RTMP port")
      return
    }
    let conn = NWConnection(host: NWEndpoint.Host(parsed.host), port: nwPort, using: params)
    nwConnection = conn

    conn.stateUpdateHandler = { [weak self] state in
      guard let self, !self.stopped else { return }
      switch state {
      case .ready:
        self.sendRtmpHandshakeC0C1()
        self.receiveRtmpLoop()
      case .failed(let err):
        self.fail("RTMP connection failed: \(err.localizedDescription)")
      case .waiting(let err):
        // Keep waiting until timeout or network recovers unless permanently refused.
        _ = err
      default:
        break
      }
    }
    conn.start(queue: queue)
  }

  private func sendRaw(_ data: Data) {
    guard !stopped, let conn = nwConnection else { return }
    conn.send(content: data, completion: .contentProcessed { [weak self] err in
      if let err, let self, !self.stopped {
        self.fail("RTMP write error: \(err.localizedDescription)")
      }
    })
  }

  private func sendRtmpHandshakeC0C1() {
    var c0c1 = Data(capacity: 1537)
    c0c1.append(0x03) // RTMP version 3
    var zeros = [UInt8](repeating: 0, count: 8)
    c0c1.append(&zeros, count: 8)
    var randomBytes = [UInt8](repeating: 0, count: 1528)
    for i in 0..<randomBytes.count {
      randomBytes[i] = UInt8.random(in: 0...255)
    }
    c0c1.append(&randomBytes, count: randomBytes.count)
    sendRaw(c0c1)
  }

  private func receiveRtmpLoop() {
    guard !stopped, let conn = nwConnection else { return }
    conn.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] content, _, isComplete, error in
      guard let self, !self.stopped else { return }
      if let content, !content.isEmpty {
        self.rxBuffer.append(content)
        self.bytesReceivedTotal &+= UInt32(content.count)
        self.processRtmpRxBuffer()
        self.maybeSendWindowAck()
      }
      if let error {
        self.fail("RTMP read error: \(error.localizedDescription)")
        return
      }
      if isComplete {
        if self.hasEmittedPlaying {
          self.finishEnded()
        } else {
          self.fail("RTMP stream closed")
        }
        return
      }
      self.receiveRtmpLoop()
    }
  }

  private func maybeSendWindowAck() {
    guard rtmpStage == .active, peerWindowAckSize > 0 else { return }
    let threshold = max(UInt32(250_000), peerWindowAckSize / 2)
    if bytesReceivedTotal &- lastAckSent >= threshold {
      lastAckSent = bytesReceivedTotal
      var payload = Data(capacity: 4)
      appendUInt32BE(&payload, bytesReceivedTotal)
      sendRtmpMessage(csid: 2, typeId: 3, msid: 0, payload: payload)
    }
  }

  private func processRtmpRxBuffer() {
    if rtmpStage == .handshakeWaitServer {
      guard rxBuffer.count >= 3073 else { return }
      let s0 = rxBuffer[rxBuffer.startIndex]
      guard s0 == 0x03 else {
        fail("Unsupported RTMP server version \(s0)")
        return
      }
      let s1 = Data(rxBuffer[(rxBuffer.startIndex + 1)..<(rxBuffer.startIndex + 1537)])
      rxBuffer.removeFirst(3073)
      rtmpStage = .active
      // Send C2 (echo S1), WindowAckSize, and AMF0 connect.
      sendRaw(s1)
      sendWindowAckSize(2_500_000)
      sendRtmpConnect()
    }

    while !stopped {
      guard let consumed = tryReadOneRtmpChunk() else { break }
      if consumed > 0 {
        rxBuffer.removeFirst(consumed)
      }
    }
  }

  private func tryReadOneRtmpChunk() -> Int? {
    let total = rxBuffer.count
    guard total >= 1 else { return nil }
    let base = rxBuffer.startIndex
    var pos = 0

    let b0 = rxBuffer[base]
    pos += 1
    let fmt = (b0 >> 6) & 0x03
    let csidRaw = b0 & 0x3F
    let csid: Int
    if csidRaw == 0 {
      guard total >= pos + 1 else { return nil }
      csid = 64 + Int(rxBuffer[base + pos])
      pos += 1
    } else if csidRaw == 1 {
      guard total >= pos + 2 else { return nil }
      csid = 64 + Int(rxBuffer[base + pos]) + 256 * Int(rxBuffer[base + pos + 1])
      pos += 2
    } else {
      csid = Int(csidRaw)
    }

    var state = chunkStreams[csid] ?? ChunkStreamState()
    var nextTs = state.timestamp
    var nextDelta = state.timestampDelta
    var nextLen = state.messageLength
    var nextType = state.messageTypeId
    var nextMsid = state.messageStreamId
    var nextExt = state.hasExtendedTimestamp

    switch fmt {
    case 0:
      guard total >= pos + 11 else { return nil }
      let rawTs = readUInt24BE(rxBuffer, offset: pos)
      nextLen = Int(readUInt24BE(rxBuffer, offset: pos + 3))
      nextType = rxBuffer[base + pos + 6]
      nextMsid = readUInt32LE(rxBuffer, offset: pos + 7)
      pos += 11
      if rawTs == 0xFFFFFF {
        guard total >= pos + 4 else { return nil }
        nextTs = readUInt32BE(rxBuffer, offset: pos)
        pos += 4
        nextExt = true
      } else {
        nextTs = rawTs
        nextExt = false
      }
      nextDelta = 0
    case 1:
      guard total >= pos + 7 else { return nil }
      let rawDelta = readUInt24BE(rxBuffer, offset: pos)
      nextLen = Int(readUInt24BE(rxBuffer, offset: pos + 3))
      nextType = rxBuffer[base + pos + 6]
      pos += 7
      if rawDelta == 0xFFFFFF {
        guard total >= pos + 4 else { return nil }
        nextDelta = readUInt32BE(rxBuffer, offset: pos)
        pos += 4
        nextExt = true
      } else {
        nextDelta = rawDelta
        nextExt = false
      }
      nextTs &+= nextDelta
    case 2:
      guard total >= pos + 3 else { return nil }
      let rawDelta = readUInt24BE(rxBuffer, offset: pos)
      pos += 3
      if rawDelta == 0xFFFFFF {
        guard total >= pos + 4 else { return nil }
        nextDelta = readUInt32BE(rxBuffer, offset: pos)
        pos += 4
        nextExt = true
      } else {
        nextDelta = rawDelta
        nextExt = false
      }
      nextTs &+= nextDelta
    default: // fmt == 3
      if nextExt {
        guard total >= pos + 4 else { return nil }
        let extVal = readUInt32BE(rxBuffer, offset: pos)
        pos += 4
        if state.payload.isEmpty {
          nextTs = extVal
        }
      } else if state.payload.isEmpty {
        nextTs &+= nextDelta
      }
    }

    if nextLen < 0 || nextLen > 16 * 1024 * 1024 {
      fail("Invalid RTMP message length")
      return nil
    }
    let remaining = max(0, nextLen - state.payload.count)
    let chunkDataLen = min(remaining, max(1, inChunkSize))
    guard total >= pos + chunkDataLen else { return nil }

    state.timestamp = nextTs
    state.timestampDelta = nextDelta
    state.messageLength = nextLen
    state.messageTypeId = nextType
    state.messageStreamId = nextMsid
    state.hasExtendedTimestamp = nextExt

    if chunkDataLen > 0 {
      state.payload.append(rxBuffer[(base + pos)..<(base + pos + chunkDataLen)])
    }
    pos += chunkDataLen

    if state.payload.count >= state.messageLength {
      let completePayload = state.payload
      state.payload = Data()
      chunkStreams[csid] = state
      handleRtmpMessage(
        typeId: state.messageTypeId,
        msid: state.messageStreamId,
        payload: completePayload
      )
    } else {
      chunkStreams[csid] = state
    }
    return pos
  }

  private func sendRtmpMessage(csid: UInt8, typeId: UInt8, msid: UInt32, payload: Data) {
    let outChunkSize = 128
    var frame = Data()
    let totalLen = payload.count
    var offset = 0
    var firstChunk = true

    while offset < totalLen || (firstChunk && totalLen == 0) {
      if firstChunk {
        frame.append(csid & 0x3F) // fmt 0
        frame.append(0); frame.append(0); frame.append(0) // timestamp 0
        frame.append(UInt8((totalLen >> 16) & 0xFF))
        frame.append(UInt8((totalLen >> 8) & 0xFF))
        frame.append(UInt8(totalLen & 0xFF))
        frame.append(typeId)
        appendUInt32LE(&frame, msid)
        firstChunk = false
      } else {
        frame.append(0xC0 | (csid & 0x3F)) // fmt 3 continuation
      }
      let n = min(outChunkSize, totalLen - offset)
      if n > 0 {
        let start = payload.startIndex + offset
        frame.append(payload[start..<(start + n)])
      }
      offset += n
      if totalLen == 0 { break }
    }
    sendRaw(frame)
  }

  private func sendWindowAckSize(_ size: UInt32) {
    var payload = Data(capacity: 4)
    appendUInt32BE(&payload, size)
    sendRtmpMessage(csid: 2, typeId: 5, msid: 0, payload: payload)
  }

  private func sendSetBufferLength(streamId: UInt32, bufferMs: UInt32) {
    var payload = Data(capacity: 10)
    appendUInt16BE(&payload, 3) // Event 3 = SetBufferLength
    appendUInt32BE(&payload, streamId)
    appendUInt32BE(&payload, bufferMs)
    sendRtmpMessage(csid: 2, typeId: 4, msid: 0, payload: payload)
  }

  private func sendRtmpConnect() {
    var payload = Data()
    amfWriteString(&payload, "connect")
    amfWriteNumber(&payload, 1.0)
    amfWriteObjectStart(&payload)
    amfWriteProperty(&payload, key: "app") { amfWriteString(&$0, currentApp) }
    amfWriteProperty(&payload, key: "flashVer") {
      amfWriteString(&$0, "FMLE/3.0 (compatible; Lavf58.76.100)")
    }
    amfWriteProperty(&payload, key: "tcUrl") { amfWriteString(&$0, currentTcUrl) }
    amfWriteProperty(&payload, key: "fpad") { amfWriteBool(&$0, false) }
    amfWriteProperty(&payload, key: "capabilities") { amfWriteNumber(&$0, 15.0) }
    amfWriteProperty(&payload, key: "audioCodecs") { amfWriteNumber(&$0, 3191.0) }
    amfWriteProperty(&payload, key: "videoCodecs") { amfWriteNumber(&$0, 252.0) }
    amfWriteProperty(&payload, key: "videoFunction") { amfWriteNumber(&$0, 1.0) }
    amfWriteProperty(&payload, key: "objectEncoding") { amfWriteNumber(&$0, 0.0) }
    amfWriteObjectEnd(&payload)
    sendRtmpMessage(csid: 3, typeId: 20, msid: 0, payload: payload)
  }

  private func sendCreateStream() {
    var payload = Data()
    amfWriteString(&payload, "createStream")
    amfWriteNumber(&payload, 2.0)
    amfWriteNull(&payload)
    sendRtmpMessage(csid: 3, typeId: 20, msid: 0, payload: payload)
  }

  private func sendPlay(streamId: UInt32) {
    guard !playSent else { return }
    playSent = true
    var payload = Data()
    amfWriteString(&payload, "play")
    amfWriteNumber(&payload, 0.0)
    amfWriteNull(&payload)
    amfWriteString(&payload, currentStreamName)
    amfWriteNumber(&payload, -2000.0)
    sendRtmpMessage(csid: 8, typeId: 20, msid: streamId, payload: payload)
    sendSetBufferLength(streamId: streamId, bufferMs: 1000)
  }

  private func handleRtmpMessage(typeId: UInt8, msid: UInt32, payload: Data) {
    switch typeId {
    case 1: // SetChunkSize
      if payload.count >= 4 {
        let size = Int(readUInt32BE(payload, offset: 0) & 0x7FFF_FFFF)
        if size > 0 && size <= 16 * 1024 * 1024 {
          inChunkSize = size
        }
      }
    case 4: // UserControl
      if payload.count >= 6 {
        let eventType = readUInt16BE(payload, offset: 0)
        if eventType == 6 { // PingRequest -> reply PingResponse (7)
          var resp = Data(capacity: 6)
          appendUInt16BE(&resp, 7)
          let base = payload.startIndex
          resp.append(payload[(base + 2)..<(base + 6)])
          sendRtmpMessage(csid: 2, typeId: 4, msid: 0, payload: resp)
        }
      }
    case 5: // WindowAckSize
      if payload.count >= 4 {
        let sz = readUInt32BE(payload, offset: 0)
        if sz > 0 {
          peerWindowAckSize = sz
        }
      }
    case 8: // Audio FLV Tag
      handleFlvAudioTag(payload)
    case 17: // AMF3 Command (skip leading 0x00 format byte -> AMF0)
      if payload.count > 1 {
        handleAmf0Command(Data(payload.dropFirst()))
      }
    case 20: // AMF0 Command
      handleAmf0Command(payload)
    case 22: // Aggregate Message (sequence of FLV tags)
      handleAggregateMessage(payload)
    default:
      break
    }
  }

  private func handleAggregateMessage(_ payload: Data) {
    let base = payload.startIndex
    let count = payload.count
    var offset = 0
    while offset + 11 <= count {
      let subType = payload[base + offset]
      let dataSize =
        (Int(payload[base + offset + 1]) << 16)
        | (Int(payload[base + offset + 2]) << 8)
        | Int(payload[base + offset + 3])
      let nextPos = offset + 11 + dataSize + 4
      if nextPos > count { break }
      if subType == 8 && dataSize > 0 {
        handleFlvAudioTag(payload[(base + offset + 11)..<(base + offset + 11 + dataSize)])
      }
      offset = nextPos
    }
  }

  private func handleAmf0Command(_ payload: Data) {
    let values = decodeAmf0Sequence(payload)
    guard case .string(let cmd) = values.first else { return }
    let txId: Double = {
      if values.count > 1, case .number(let n) = values[1] { return n }
      return 0
    }()

    switch cmd {
    case "_result":
      if Int(txId) == 1 {
        sendCreateStream()
      } else if Int(txId) == 2 {
        var streamId: UInt32 = 1
        if values.count > 3, case .number(let n) = values[3], n >= 0 {
          streamId = UInt32(n)
        }
        sendPlay(streamId: streamId)
      }
    case "_error":
      if let redirectUrl = extractRedirectUrl(from: values), redirectCount < 3 {
        redirectCount += 1
        connect(urlString: redirectUrl)
        return
      }
      let desc = extractStatusField(from: values, key: "description")
        ?? extractStatusField(from: values, key: "code")
        ?? "RTMP command rejected"
      fail(desc)
    case "onStatus":
      let code = extractStatusField(from: values, key: "code") ?? ""
      if code == "NetStream.Play.Stop" || code == "NetStream.Play.UnpublishNotify" {
        finishEnded()
      } else if code.contains("Failed")
        || code.contains("Rejected")
        || code.contains("NotFound")
        || code.contains("StreamNotFound")
      {
        let desc = extractStatusField(from: values, key: "description") ?? code
        fail(desc)
      }
    case "close":
      if hasEmittedPlaying {
        finishEnded()
      } else {
        fail("RTMP server closed connection")
      }
    default:
      break
    }
  }

  private func extractStatusField(from values: [AmfValue], key: String) -> String? {
    for v in values {
      if case .object(let dict) = v, case .string(let s) = dict[key], !s.isEmpty {
        return s
      }
    }
    return nil
  }

  private func extractRedirectUrl(from values: [AmfValue]) -> String? {
    for v in values {
      if case .object(let dict) = v {
        if case .object(let ex) = dict["ex"], case .string(let redirect) = ex["redirect"],
          !redirect.isEmpty
        {
          return redirect
        }
      }
    }
    return nil
  }

  // MARK: - FLV Audio Tag -> AudioFileStream + AudioQueue

  private func handleFlvAudioTag(_ slice: Data) {
    guard !stopped, slice.count >= 2 else { return }
    let base = slice.startIndex
    let flags = slice[base]
    let soundFormat = (flags >> 4) & 0x0F
    let soundType = flags & 0x01 // 0 = mono, 1 = stereo

    if soundFormat == 10 { // AAC
      let aacPacketType = slice[base + 1]
      if aacPacketType == 0 {
        guard slice.count >= 4 else { return }
        let b0 = slice[base + 2]
        let b1 = slice[base + 3]
        var aot = (b0 >> 3) & 0x1F
        var freqIdx = ((b0 & 0x07) << 1) | ((b1 >> 7) & 0x01)
        var chanCfg = (b1 >> 3) & 0x0F
        if aot == 31 && slice.count >= 5 {
          aot = 32 + (((b0 & 0x07) << 3) | ((b1 >> 5) & 0x07))
        }
        if freqIdx == 15 {
          freqIdx = 4 // fallback to 44100 Hz
        }
        if chanCfg == 0 {
          chanCfg = soundType == 1 ? 2 : 1
        }
        // ADTS profile is 2-bit (aot - 1); HE-AAC / SBR (5/29) uses AAC-LC (1) in ADTS header.
        let profile: UInt8 = (aot == 5 || aot == 29 || aot == 0) ? 1 : UInt8((Int(aot) - 1) & 0x03)
        aacConfig = AacAdtsConfig(profile: profile, freqIdx: freqIdx, chanCfg: chanCfg)
        ensureAudioFileStream(fileType: kAudioFileAAC_ADTSType)
      } else if aacPacketType == 1 {
        let rawLen = slice.count - 2
        guard rawLen > 0 else { return }
        let cfg = aacConfig ?? AacAdtsConfig(profile: 1, freqIdx: 4, chanCfg: soundType == 1 ? 2 : 1)
        ensureAudioFileStream(fileType: kAudioFileAAC_ADTSType)
        guard let streamID = audioFileStream else { return }

        let frameLen = rawLen + 7
        var adts = Data(capacity: frameLen)
        let h0: UInt8 = 0xFF
        let h1: UInt8 = 0xF1
        let h2: UInt8 = ((cfg.profile & 0x03) << 6) | ((cfg.freqIdx & 0x0F) << 2) | ((cfg.chanCfg >> 2) & 0x01)
        let h3: UInt8 = ((cfg.chanCfg & 0x03) << 6) | UInt8((frameLen >> 11) & 0x03)
        let h4: UInt8 = UInt8((frameLen >> 3) & 0xFF)
        let h5: UInt8 = UInt8(((frameLen & 0x07) << 5) | 0x1F)
        let h6: UInt8 = 0xFC
        adts.append(contentsOf: [h0, h1, h2, h3, h4, h5, h6])
        adts.append(slice[(base + 2)..<(base + 2 + rawLen)])

        adts.withUnsafeBytes { rawBuf in
          guard let ptr = rawBuf.baseAddress else { return }
          _ = AudioFileStreamParseBytes(streamID, UInt32(adts.count), ptr, [])
        }
      }
    } else if soundFormat == 2 { // MP3
      let rawLen = slice.count - 1
      guard rawLen > 0 else { return }
      ensureAudioFileStream(fileType: kAudioFileMP3Type)
      guard let streamID = audioFileStream else { return }
      let mp3Data = Data(slice[(base + 1)..<(base + 1 + rawLen)])
      mp3Data.withUnsafeBytes { rawBuf in
        guard let ptr = rawBuf.baseAddress else { return }
        _ = AudioFileStreamParseBytes(streamID, UInt32(mp3Data.count), ptr, [])
      }
    }
  }

  private func ensureAudioFileStream(fileType: AudioFileTypeID) {
    if audioFileStream != nil && currentFileType == fileType {
      return
    }
    if audioFileStream != nil {
      tearDownAudioLocked()
    }
    var streamID: AudioFileStreamID?
    let status = AudioFileStreamOpen(
      Unmanaged.passUnretained(self).toOpaque(),
      liveAudioStreamPropertyCallback,
      liveAudioStreamPacketsCallback,
      fileType,
      &streamID
    )
    if status == noErr, let opened = streamID {
      audioFileStream = opened
      currentFileType = fileType
    }
  }

  fileprivate func handleStreamProperty(streamID: AudioFileStreamID, propertyID: AudioFileStreamPropertyID) {
    guard !stopped else { return }
    guard propertyID == kAudioFileStreamProperty_ReadyToProducePackets else { return }

    var asbd = AudioStreamBasicDescription()
    var asbdSize = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
    let fmtStatus = AudioFileStreamGetProperty(
      streamID,
      kAudioFileStreamProperty_DataFormat,
      &asbdSize,
      &asbd
    )
    guard fmtStatus == noErr else {
      fail("Audio format error (\(fmtStatus))")
      return
    }

    if let existing = audioQueue {
      bufferLock.lock()
      isDisposingAudio = true
      bufferLock.unlock()
      AudioQueueStop(existing, true)
      AudioQueueDispose(existing, true)
      audioQueue = nil
      bufferLock.lock()
      freeBuffers.removeAll()
      isDisposingAudio = false
      bufferLock.unlock()
      queueStarted = false
      enqueuedCount = 0
    }

    var newQueue: AudioQueueRef?
    let qStatus = AudioQueueNewOutput(
      &asbd,
      liveAudioQueueOutputCallback,
      Unmanaged.passUnretained(self).toOpaque(),
      nil,
      nil,
      0,
      &newQueue
    )
    guard qStatus == noErr, let aq = newQueue else {
      fail("AudioQueue creation failed (\(qStatus))")
      return
    }

    // Attach optional magic cookie if provided by AudioFileStream.
    var cookieSize: UInt32 = 0
    var writable: DarwinBoolean = false
    if AudioFileStreamGetPropertyInfo(streamID, kAudioFileStreamProperty_MagicCookieData, &cookieSize, &writable) == noErr,
      cookieSize > 0
    {
      var cookie = Data(count: Int(cookieSize))
      let gotCookie = cookie.withUnsafeMutableBytes { buf -> OSStatus in
        guard let ptr = buf.baseAddress else { return -1 }
        return AudioFileStreamGetProperty(streamID, kAudioFileStreamProperty_MagicCookieData, &cookieSize, ptr)
      }
      if gotCookie == noErr {
        cookie.withUnsafeBytes { buf in
          guard let ptr = buf.baseAddress else { return }
          _ = AudioQueueSetProperty(aq, kAudioQueueProperty_MagicCookie, ptr, cookieSize)
        }
      }
    }

    AudioQueueSetParameter(aq, kAudioQueueParam_Volume, muted ? 0.0 : 1.0)

    var allocated: [AudioQueueBufferRef] = []
    allocated.reserveCapacity(48)
    for _ in 0..<48 {
      var buf: AudioQueueBufferRef?
      if AudioQueueAllocateBuffer(aq, 16384, &buf) == noErr, let b = buf {
        allocated.append(b)
      }
    }

    bufferLock.lock()
    freeBuffers = allocated
    bufferLock.unlock()
    audioQueue = aq
  }

  fileprivate func handleStreamPackets(
    numBytes: UInt32,
    numPackets: UInt32,
    data: UnsafeRawPointer,
    descriptions: UnsafeMutablePointer<AudioStreamPacketDescription>?
  ) {
    guard !stopped, !paused, numBytes > 0, let aq = audioQueue else { return }

    bufferLock.lock()
    let maybeBuf = freeBuffers.isEmpty ? nil : freeBuffers.removeFirst()
    bufferLock.unlock()

    guard var buf = maybeBuf else {
      // Ring full under burst; drop packet to stay near live edge.
      return
    }

    if numBytes > buf.pointee.mAudioDataBytesCapacity {
      AudioQueueFreeBuffer(aq, buf)
      var bigger: AudioQueueBufferRef?
      guard AudioQueueAllocateBuffer(aq, numBytes, &bigger) == noErr, let b = bigger else {
        return
      }
      buf = b
    }

    memcpy(buf.pointee.mAudioData, data, Int(numBytes))
    buf.pointee.mAudioDataByteSize = numBytes

    let descCount: UInt32 = descriptions != nil ? numPackets : 0
    let eqStatus = AudioQueueEnqueueBuffer(aq, buf, descCount, descriptions)
    if eqStatus != noErr {
      recycleBuffer(buf)
      return
    }

    enqueuedCount += 1
    if !queueStarted && enqueuedCount >= 3 {
      activateAudioSession()
      AudioQueueSetParameter(aq, kAudioQueueParam_Volume, muted ? 0.0 : 1.0)
      let startStatus = AudioQueueStart(aq, nil)
      if startStatus == noErr {
        queueStarted = true
        if !hasEmittedPlaying {
          hasEmittedPlaying = true
          timeoutWork?.cancel()
          timeoutWork = nil
          emit(["type": "buffering", "buffering": false])
          emit(["type": "playing"])
        }
      } else {
        fail("AudioQueueStart failed (\(startStatus))")
      }
    }
  }

  fileprivate func recycleBuffer(_ buffer: AudioQueueBufferRef) {
    bufferLock.lock()
    if !isDisposingAudio {
      freeBuffers.append(buffer)
    }
    bufferLock.unlock()
  }

  // MARK: - Binary & AMF0 Helpers

  private func readUInt16BE(_ data: Data, offset: Int) -> UInt16 {
    let i = data.startIndex + offset
    return (UInt16(data[i]) << 8) | UInt16(data[i + 1])
  }

  private func readUInt24BE(_ data: Data, offset: Int) -> UInt32 {
    let i = data.startIndex + offset
    return (UInt32(data[i]) << 16) | (UInt32(data[i + 1]) << 8) | UInt32(data[i + 2])
  }

  private func readUInt32BE(_ data: Data, offset: Int) -> UInt32 {
    let i = data.startIndex + offset
    return (UInt32(data[i]) << 24)
      | (UInt32(data[i + 1]) << 16)
      | (UInt32(data[i + 2]) << 8)
      | UInt32(data[i + 3])
  }

  private func readUInt32LE(_ data: Data, offset: Int) -> UInt32 {
    let i = data.startIndex + offset
    return UInt32(data[i])
      | (UInt32(data[i + 1]) << 8)
      | (UInt32(data[i + 2]) << 16)
      | (UInt32(data[i + 3]) << 24)
  }

  private func appendUInt16BE(_ data: inout Data, _ val: UInt16) {
    data.append(UInt8((val >> 8) & 0xFF))
    data.append(UInt8(val & 0xFF))
  }

  private func appendUInt32BE(_ data: inout Data, _ val: UInt32) {
    data.append(UInt8((val >> 24) & 0xFF))
    data.append(UInt8((val >> 16) & 0xFF))
    data.append(UInt8((val >> 8) & 0xFF))
    data.append(UInt8(val & 0xFF))
  }

  private func appendUInt32LE(_ data: inout Data, _ val: UInt32) {
    data.append(UInt8(val & 0xFF))
    data.append(UInt8((val >> 8) & 0xFF))
    data.append(UInt8((val >> 16) & 0xFF))
    data.append(UInt8((val >> 24) & 0xFF))
  }

  private func amfWriteNumber(_ data: inout Data, _ value: Double) {
    data.append(0x00)
    var bits = value.bitPattern.bigEndian
    withUnsafeBytes(of: &bits) { data.append(contentsOf: $0) }
  }

  private func amfWriteBool(_ data: inout Data, _ value: Bool) {
    data.append(0x01)
    data.append(value ? 0x01 : 0x00)
  }

  private func amfWriteString(_ data: inout Data, _ value: String) {
    let utf8 = Data(value.utf8)
    data.append(0x02)
    appendUInt16BE(&data, UInt16(clamping: utf8.count))
    data.append(utf8)
  }

  private func amfWriteNull(_ data: inout Data) {
    data.append(0x05)
  }

  private func amfWriteObjectStart(_ data: inout Data) {
    data.append(0x03)
  }

  private func amfWriteProperty(_ data: inout Data, key: String, writeValue: (inout Data) -> Void) {
    let utf8 = Data(key.utf8)
    appendUInt16BE(&data, UInt16(clamping: utf8.count))
    data.append(utf8)
    writeValue(&data)
  }

  private func amfWriteObjectEnd(_ data: inout Data) {
    data.append(0x00)
    data.append(0x00)
    data.append(0x09)
  }

  private func decodeAmf0Sequence(_ data: Data) -> [AmfValue] {
    var pos = 0
    var out: [AmfValue] = []
    while pos < data.count {
      guard let v = decodeAmf0Value(data, pos: &pos, depth: 0) else { break }
      out.append(v)
    }
    return out
  }

  private func decodeAmf0Value(_ data: Data, pos: inout Int, depth: Int) -> AmfValue? {
    guard depth < 8, pos < data.count else { return nil }
    let base = data.startIndex
    let marker = data[base + pos]
    pos += 1
    switch marker {
    case 0x00: // Number
      guard pos + 8 <= data.count else { return nil }
      var bits: UInt64 = 0
      for i in 0..<8 {
        bits = (bits << 8) | UInt64(data[base + pos + i])
      }
      pos += 8
      return .number(Double(bitPattern: bits))
    case 0x01: // Boolean
      guard pos + 1 <= data.count else { return nil }
      let b = data[base + pos] != 0
      pos += 1
      return .boolean(b)
    case 0x02: // String
      guard pos + 2 <= data.count else { return nil }
      let len = Int(readUInt16BE(data, offset: pos))
      pos += 2
      guard pos + len <= data.count else { return nil }
      let s = String(data: data[(base + pos)..<(base + pos + len)], encoding: .utf8) ?? ""
      pos += len
      return .string(s)
    case 0x03: // Object
      return decodeAmf0Object(data, pos: &pos, depth: depth + 1)
    case 0x05: // Null
      return .null
    case 0x06: // Undefined
      return .undefined
    case 0x08: // ECMA Array
      guard pos + 4 <= data.count else { return nil }
      pos += 4 // skip count
      return decodeAmf0Object(data, pos: &pos, depth: depth + 1)
    case 0x0A: // Strict Array
      guard pos + 4 <= data.count else { return nil }
      let len = Int(readUInt32BE(data, offset: pos))
      pos += 4
      var arr: [AmfValue] = []
      for _ in 0..<min(len, 256) {
        guard let item = decodeAmf0Value(data, pos: &pos, depth: depth + 1) else { break }
        arr.append(item)
      }
      return .array(arr)
    case 0x0C: // Long String
      guard pos + 4 <= data.count else { return nil }
      let len = Int(readUInt32BE(data, offset: pos))
      pos += 4
      guard pos + len <= data.count else { return nil }
      let s = String(data: data[(base + pos)..<(base + pos + len)], encoding: .utf8) ?? ""
      pos += len
      return .string(s)
    default:
      return nil
    }
  }

  private func decodeAmf0Object(_ data: Data, pos: inout Int, depth: Int) -> AmfValue {
    let base = data.startIndex
    var dict: [String: AmfValue] = [:]
    while pos + 3 <= data.count {
      let keyLen = Int(readUInt16BE(data, offset: pos))
      pos += 2
      if keyLen == 0 && pos < data.count && data[base + pos] == 0x09 {
        pos += 1
        break
      }
      guard pos + keyLen <= data.count else { break }
      let key = String(data: data[(base + pos)..<(base + pos + keyLen)], encoding: .utf8) ?? ""
      pos += keyLen
      guard let val = decodeAmf0Value(data, pos: &pos, depth: depth + 1) else { break }
      dict[key] = val
    }
    return .object(dict)
  }
}

/// Native iOS live RTMP / HTTP-FLV audio player for Pocket48 on-mic ("上麦") streams.
/// Apple AVPlayer does not support rtmp:// or .flv; this module demuxes RTMP/FLV natively
/// and feeds ADTS AAC / MP3 frames into CoreAudio (AudioFileStream + AudioQueue).
@objc(NativeLiveAudio)
final class NativeLiveAudioModule: RCTEventEmitter {
  private var hasListeners = false
  private var activeSession: LiveAudioSession?
  private var interruptionObserver: NSObjectProtocol?

  override init() {
    super.init()
    interruptionObserver = NotificationCenter.default.addObserver(
      forName: AVAudioSession.interruptionNotification,
      object: nil,
      queue: .main
    ) { [weak self] note in
      guard let self,
            let typeVal = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
            let type = AVAudioSession.InterruptionType(rawValue: typeVal),
            type == .ended
      else { return }
      let optVal = note.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0
      let opts = AVAudioSession.InterruptionOptions(rawValue: optVal)
      if opts.contains(.shouldResume) {
        self.activeSession?.handleInterruptionResume()
      }
    }
  }

  deinit {
    if let obs = interruptionObserver {
      NotificationCenter.default.removeObserver(obs)
    }
    activeSession?.stop()
    activeSession = nil
  }

  override static func requiresMainQueueSetup() -> Bool {
    return true
  }

  override func supportedEvents() -> [String]! {
    return ["NativeLiveAudio:event"]
  }

  override func startObserving() {
    hasListeners = true
  }

  override func stopObserving() {
    hasListeners = false
  }

  private func emit(_ payload: [String: Any]) {
    guard hasListeners else { return }
    DispatchQueue.main.async { [weak self] in
      guard let self, self.hasListeners else { return }
      self.sendEvent(withName: "NativeLiveAudio:event", body: payload)
    }
  }

  @objc(play:url:muted:)
  func play(_ sessionId: NSInteger, url: String, muted: Bool) {
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      self.activeSession?.stop()
      self.activeSession = nil

      let trimmed = url.trimmingCharacters(in: .whitespacesAndNewlines)
      guard !trimmed.isEmpty else { return }

      let session = LiveAudioSession(sessionId: sessionId, url: trimmed, muted: muted) { [weak self] payload in
        self?.emit(payload)
      }
      self.activeSession = session
      session.start()
    }
  }

  @objc(setPaused:paused:)
  func setPaused(_ sessionId: NSInteger, paused: Bool) {
    DispatchQueue.main.async { [weak self] in
      guard let self, let session = self.activeSession, session.sessionId == sessionId else { return }
      session.setPaused(paused)
    }
  }

  @objc(setMuted:muted:)
  func setMuted(_ sessionId: NSInteger, muted: Bool) {
    DispatchQueue.main.async { [weak self] in
      guard let self, let session = self.activeSession, session.sessionId == sessionId else { return }
      session.setMuted(muted)
    }
  }

  @objc(stop:)
  func stop(_ sessionId: NSInteger) {
    DispatchQueue.main.async { [weak self] in
      guard let self, let session = self.activeSession else { return }
      if sessionId <= 0 || session.sessionId == sessionId {
        session.stop()
        self.activeSession = nil
      }
    }
  }
}
