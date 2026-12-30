import AVFoundation
import Foundation
import MediaPlayer
import React
import UIKit

private struct ExoQueueTrack {
  let url: String
  let trackId: String
  let title: String
  let artist: String
  let album: String
  let art: String
  let queueIndex: Int
  let volume: Float
}

@MainActor
final class RadioAudioCoordinator {
  static let shared = RadioAudioCoordinator()

  weak var exoEmitter: RadioExoModule?
  weak var serviceEmitter: RadioServiceModule?

  private var player: AVPlayer?
  private var itemStatusObs: NSKeyValueObservation?
  private var timeControlObs: NSKeyValueObservation?
  private var loadedRangesObs: NSKeyValueObservation?
  private var itemEndObserver: NSObjectProtocol?
  private var itemFailObserver: NSObjectProtocol?
  private var progressTimer: Timer?

  private var queue: [ExoQueueTrack] = []
  private var currentPosInWindow: Int = -1
  private var headers: [String: String] = [:]
  private var r2MusicUserAgent: String = ""
  private var r2MusicReferer: String = ""
  private var repeatMode: Int = 0 // 0=off, 1=single, 2=all
  private var playbackSpeed: Float = 1.0
  private var baseVolume: Float = 1.0
  private var isExoActive: Bool = false
  private var isPlayingDesired: Bool = false
  private var favoriteState: Bool = false
  private var pendingOpenFullScreen: Bool = false
  private var nextSkipHint: ExoQueueTrack?
  private var prevSkipHint: ExoQueueTrack?
  private var cacheLimitMb: Int = 300

  // Fallback RadioService metadata (e.g., room radio when RadioExo is idle)
  private var radioTitle: String = ""
  private var radioArtist: String = ""
  private var radioAlbum: String = ""
  private var radioIsPlaying: Bool = false
  private var radioPosition: Double = 0
  private var radioDuration: Double = 0
  private var radioRate: Double = 1.0
  private var radioIsLive: Bool = false
  private var radioArtwork: MPMediaItemArtwork?

  private var artworkCache: [String: MPMediaItemArtwork] = [:]
  private var remoteCommandsInstalled = false
  private var sessionObserversInstalled = false
  private var isAudioInterrupted = false

  private init() {
    installSessionObservers()
  }

  private static let audioSessionQueue = DispatchQueue(
    label: "com.yk1z.yayamsg.audiosession",
    qos: .userInitiated
  )

  private func configureAudioSession() {
    guard !isAudioInterrupted else {
      installRemoteCommandsIfNeeded()
      return
    }
    Self.audioSessionQueue.async {
      let session = AVAudioSession.sharedInstance()
      do {
        try session.setCategory(.playback, mode: .default, options: [])
        try session.setActive(true)
      } catch {
        // Best effort; simulator or locked audio route may ignore.
      }
    }
    installRemoteCommandsIfNeeded()
  }

  private func installSessionObservers() {
    guard !sessionObserversInstalled else { return }
    sessionObserversInstalled = true
    let nc = NotificationCenter.default
    nc.addObserver(
      forName: AVAudioSession.interruptionNotification,
      object: nil,
      queue: .main
    ) { [weak self] note in
      guard let self else { return }
      guard let info = note.userInfo,
            let rawType = info[AVAudioSessionInterruptionTypeKey] as? UInt,
            let type = AVAudioSession.InterruptionType(rawValue: rawType)
      else { return }
      Task { @MainActor in
        self.handleAudioInterruption(type: type, userInfo: info)
      }
    }
    nc.addObserver(
      forName: AVAudioSession.routeChangeNotification,
      object: nil,
      queue: .main
    ) { [weak self] note in
      guard let self else { return }
      guard let info = note.userInfo,
            let rawReason = info[AVAudioSessionRouteChangeReasonKey] as? UInt,
            let reason = AVAudioSession.RouteChangeReason(rawValue: rawReason)
      else { return }
      if reason == .oldDeviceUnavailable {
        Task { @MainActor in
          self.handleHeadphonesUnplugged()
        }
      }
    }
    nc.addObserver(
      forName: AVAudioSession.mediaServicesWereResetNotification,
      object: nil,
      queue: .main
    ) { [weak self] _ in
      guard let self else { return }
      Task { @MainActor in
        self.isAudioInterrupted = false
        if self.isExoActive || self.radioIsPlaying {
          self.configureAudioSession()
          if !self.isExoActive {
            self.applyRadioNowPlaying()
          }
        }
      }
    }
  }

  private func handleAudioInterruption(type: AVAudioSession.InterruptionType, userInfo: [AnyHashable: Any]) {
    switch type {
    case .began:
      isAudioInterrupted = true
      if isExoActive {
        player?.pause()
        isPlayingDesired = false
        emitProgress()
      } else if radioIsPlaying {
        serviceEmitter?.emitControl(action: "pause", value: 0)
      }
    case .ended:
      isAudioInterrupted = false
      let rawOpts = userInfo[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0
      let opts = AVAudioSession.InterruptionOptions(rawValue: rawOpts)
      if opts.contains(.shouldResume) {
        if isExoActive {
          resumePlayback()
        } else {
          serviceEmitter?.emitControl(action: "play", value: 0)
        }
      }
    @unknown default:
      break
    }
  }

  private func handleHeadphonesUnplugged() {
    if isExoActive {
      player?.pause()
      isPlayingDesired = false
      emitProgress()
    } else if radioIsPlaying {
      serviceEmitter?.emitControl(action: "pause", value: 0)
    }
  }

  private func installRemoteCommandsIfNeeded() {
    guard !remoteCommandsInstalled else { return }
    remoteCommandsInstalled = true
    let center = MPRemoteCommandCenter.shared()

    center.playCommand.isEnabled = true
    center.playCommand.addTarget { [weak self] _ in
      guard let self else { return .commandFailed }
      Task { @MainActor in
        if self.isExoActive {
          self.resumePlayback()
        } else {
          self.serviceEmitter?.emitControl(action: "play", value: 0)
        }
      }
      return .success
    }

    center.pauseCommand.isEnabled = true
    center.pauseCommand.addTarget { [weak self] _ in
      guard let self else { return .commandFailed }
      Task { @MainActor in
        if self.isExoActive {
          self.pausePlayback()
        } else {
          self.serviceEmitter?.emitControl(action: "pause", value: 0)
        }
      }
      return .success
    }

    center.togglePlayPauseCommand.isEnabled = true
    center.togglePlayPauseCommand.addTarget { [weak self] _ in
      guard let self else { return .commandFailed }
      Task { @MainActor in
        if self.isExoActive {
          if self.isCurrentlyPlaying() {
            self.pausePlayback()
          } else {
            self.resumePlayback()
          }
        } else {
          self.serviceEmitter?.emitControl(action: "play_pause", value: 0)
        }
      }
      return .success
    }

    center.nextTrackCommand.isEnabled = true
    center.nextTrackCommand.addTarget { [weak self] _ in
      guard let self else { return .commandFailed }
      Task { @MainActor in
        if self.isExoActive {
          self.skipNext()
        } else {
          self.serviceEmitter?.emitControl(action: "next", value: 0)
        }
      }
      return .success
    }

    center.previousTrackCommand.isEnabled = true
    center.previousTrackCommand.addTarget { [weak self] _ in
      guard let self else { return .commandFailed }
      Task { @MainActor in
        if self.isExoActive {
          self.skipPrev()
        } else {
          self.serviceEmitter?.emitControl(action: "prev", value: 0)
        }
      }
      return .success
    }

    center.changePlaybackPositionCommand.isEnabled = true
    center.changePlaybackPositionCommand.addTarget { [weak self] event in
      guard let self, let posEvent = event as? MPChangePlaybackPositionCommandEvent else {
        return .commandFailed
      }
      let target = max(0, posEvent.positionTime)
      Task { @MainActor in
        if self.isExoActive {
          self.seek(to: target)
        } else {
          self.serviceEmitter?.emitControl(action: "seek", value: target * 1000.0)
        }
      }
      return .success
    }
  }

  // MARK: - RadioExoModule API

  func playQueue(
    queueJson: String,
    index: Int,
    positionSec: Double,
    playing: Bool,
    headersJson: String,
    volume: Double,
    repeatMode: Int,
    speed: Double
  ) {
    let parsedQueue = Self.parseQueue(queueJson)
    guard !parsedQueue.isEmpty else { return }
    let clampedIdx = max(0, min(index, parsedQueue.count - 1))

    self.queue = parsedQueue
    self.headers = Self.parseHeaders(headersJson)
    self.baseVolume = Float(max(0.0, min(1.0, volume)))
    self.repeatMode = max(0, repeatMode)
    self.playbackSpeed = Float(max(0.5, min(2.0, speed > 0 ? speed : 1.0)))
    self.isExoActive = true
    self.isPlayingDesired = playing

    configureAudioSession()
    loadTrack(at: clampedIdx, startSec: max(0, positionSec), autoPlay: playing, emitChanged: false)
    startProgressTimer()
  }

  func control(cmd: String, value: Double) {
    switch cmd {
    case "pause":
      pausePlayback()
    case "resume":
      resumePlayback()
    case "seek":
      seek(to: max(0, value))
    case "stop":
      stopPlayback()
    case "next":
      skipNext()
    case "prev":
      skipPrev()
    case "repeat":
      repeatMode = max(0, Int(value))
    case "speed":
      let nextSpeed = Float(max(0.5, min(2.0, value > 0 ? value : 1.0)))
      playbackSpeed = nextSpeed
      if isCurrentlyPlaying() {
        player?.rate = nextSpeed
      }
      updateNowPlayingInfo()
    case "volume":
      baseVolume = Float(max(0.0, min(1.0, value)))
      applyCurrentVolume()
    default:
      break
    }
  }

  func setSkipHints(nextJson: String?, prevJson: String?) {
    nextSkipHint = nextJson.flatMap { Self.parseSingleTrack($0) }
    prevSkipHint = prevJson.flatMap { Self.parseSingleTrack($0) }
  }

  func updateArt(trackId: String, artPath: String) {
    guard !artPath.isEmpty else { return }
    loadArtwork(from: artPath) { [weak self] art in
      guard let self, let art else { return }
      self.artworkCache[trackId] = art
      if let cur = self.currentTrack(), cur.trackId == trackId || trackId.isEmpty {
        self.updateNowPlayingInfo()
      }
    }
  }

  func playbackSnapshot() -> [String: Any] {
    guard isExoActive, let cur = currentTrack() else {
      return [
        "active": false,
        "url": "",
        "trackId": "",
        "title": "",
        "artist": "",
        "album": "",
        "position": 0.0,
        "buffered": 0.0,
        "buffering": false,
        "duration": 0.0,
        "playing": false,
        "speed": Double(playbackSpeed),
        "queueIndex": -1,
      ]
    }
    let pos = currentPositionSeconds()
    let dur = currentDurationSeconds()
    let buf = currentBufferedSeconds()
    let playing = isCurrentlyPlaying()
    let buffering = isCurrentlyBuffering()
    return [
      "active": true,
      "url": cur.url,
      "trackId": cur.trackId,
      "title": cur.title,
      "artist": cur.artist,
      "album": cur.album,
      "position": pos,
      "buffered": buf,
      "buffering": buffering,
      "duration": dur,
      "playing": playing,
      "speed": Double(playbackSpeed),
      "queueIndex": cur.queueIndex,
    ]
  }

  func getCacheStats() -> [String: Any] {
    return [
      "usedBytes": Double(URLCache.shared.currentDiskUsage),
      "limitMb": cacheLimitMb,
    ]
  }

  func getCachedMusicSnapshot() -> [String: Any] {
    return [
      "usedBytes": Double(URLCache.shared.currentDiskUsage),
      "limitMb": cacheLimitMb,
      "fullyCachedUrls": [String](),
      "partialUrls": [String](),
      "activeUrl": "",
      "queuedCount": 0,
    ]
  }

  func precacheTracks(urlsJson: String, headersJson: String) -> [String: Any] {
    let urls: [String]
    if let data = urlsJson.data(using: .utf8),
       let arr = try? JSONSerialization.jsonObject(with: data) as? [Any] {
      urls = arr.compactMap { ($0 as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
    } else {
      urls = []
    }
    return [
      "queued": 0,
      "skipped": urls.count,
    ]
  }

  func removeCachedTrack(url: String) -> [String: Any] {
    let trimmed = url.trimmingCharacters(in: .whitespacesAndNewlines)
    if let parsed = URL(string: trimmed) {
      URLCache.shared.removeCachedResponse(for: URLRequest(url: parsed))
    }
    return getCachedMusicSnapshot()
  }

  func setCacheLimitMb(_ mb: Int) {
    cacheLimitMb = max(100, min(1024, mb))
  }

  func setR2MusicHeaders(userAgent: String, referer: String) {
    r2MusicUserAgent = Self.sanitizeHeaderValue(userAgent, maxLen: 200)
    r2MusicReferer = Self.sanitizeHeaderValue(referer, maxLen: 256)
  }

  private static func sanitizeHeaderValue(_ raw: String, maxLen: Int) -> String {
    guard maxLen > 0 else { return "" }
    let filtered = raw.unicodeScalars.filter { scalar in
      scalar.value >= 0x20 && scalar.value != 0x7f
    }
    let trimmed = String(String.UnicodeScalarView(filtered)).trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.count <= maxLen { return trimmed }
    return String(trimmed.prefix(maxLen))
  }

  private static func isR2MusicUrl(_ url: URL) -> Bool {
    guard let host = url.host?.lowercased(), !host.isEmpty else { return false }
    return host == "music.gnz.hk"
      || host == "gnz.hk"
      || host.hasSuffix(".r2.dev")
      || host.hasSuffix(".r2.cloudflarestorage.com")
  }

  private func resolvedHeaders(for url: URL) -> [String: String] {
    guard Self.isR2MusicUrl(url) else {
      return headers
    }
    var out: [String: String] = [:]
    var fallbackUa = ""
    for (k, v) in headers {
      let lower = k.lowercased()
      if lower == "user-agent" {
        fallbackUa = v
        continue
      }
      if lower == "referer" || lower == "origin" {
        continue
      }
      out[k] = v
    }
    let effectiveUa = !r2MusicUserAgent.isEmpty ? r2MusicUserAgent : fallbackUa
    if !effectiveUa.isEmpty {
      out["User-Agent"] = effectiveUa
    }
    if !r2MusicReferer.isEmpty {
      out["Referer"] = r2MusicReferer
    }
    return out
  }

  func clearCache() -> [String: Any] {
    URLCache.shared.removeAllCachedResponses()
    artworkCache.removeAll()
    return [
      "usedBytes": Double(URLCache.shared.currentDiskUsage),
      "limitMb": cacheLimitMb,
    ]
  }

  func consumePendingOpenFullScreen() -> Bool {
    let val = pendingOpenFullScreen
    pendingOpenFullScreen = false
    return val
  }

  // MARK: - RadioServiceModule API (fallback lock-screen controls for Room Radio)

  func setFavoriteState(_ active: Bool) {
    favoriteState = active
    MPRemoteCommandCenter.shared().likeCommand.isActive = active
  }

  func setRadioPlaybackMeta(rate: Double, isLive: Bool) {
    radioRate = max(0.25, rate)
    radioIsLive = isLive
    guard !isExoActive else { return }
    applyRadioNowPlaying()
  }

  func updateRadioMedia(
    title: String,
    cover: String,
    artist: String,
    album: String,
    isPlaying: Bool,
    position: Double,
    duration: Double
  ) {
    guard !isExoActive else { return }
    if isPlaying {
      configureAudioSession()
    } else {
      installRemoteCommandsIfNeeded()
    }
    radioTitle = title
    radioArtist = artist
    radioAlbum = album
    radioIsPlaying = isPlaying
    radioPosition = max(0, position)
    radioDuration = max(0, duration)
    if !cover.isEmpty {
      loadArtwork(from: cover) { [weak self] art in
        guard let self, let art else { return }
        self.radioArtwork = art
        if !self.isExoActive {
          self.applyRadioNowPlaying()
        }
      }
    }
    applyRadioNowPlaying()
  }

  func syncRadioPosition(_ position: Double) {
    guard !isExoActive else { return }
    radioPosition = max(0, position)
    applyRadioNowPlaying()
  }

  func updateRadioLyric(_ text: String) {
    guard !isExoActive else { return }
    if !text.isEmpty {
      radioArtist = text
      applyRadioNowPlaying()
    }
  }

  func endRadioService() {
    guard !isExoActive else { return }
    isAudioInterrupted = false
    radioIsPlaying = false
    radioTitle = ""
    radioArtist = ""
    radioAlbum = ""
    radioArtwork = nil
    MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
  }

  private func applyRadioNowPlaying() {
    var info: [String: Any] = [
      MPMediaItemPropertyTitle: radioTitle.isEmpty ? "牙牙消息" : radioTitle,
      MPMediaItemPropertyArtist: radioArtist,
      MPMediaItemPropertyAlbumTitle: radioAlbum,
      MPNowPlayingInfoPropertyElapsedPlaybackTime: radioPosition,
      MPNowPlayingInfoPropertyDefaultPlaybackRate: 1.0,
      MPNowPlayingInfoPropertyPlaybackRate: radioIsPlaying ? max(0.25, radioRate) : 0.0,
      MPNowPlayingInfoPropertyIsLiveStream: radioIsLive || radioDuration <= 0,
    ]
    if radioDuration > 0 {
      info[MPMediaItemPropertyPlaybackDuration] = radioDuration
    }
    if let art = radioArtwork {
      info[MPMediaItemPropertyArtwork] = art
    }
    MPNowPlayingInfoCenter.default().nowPlayingInfo = info
  }

  // MARK: - Internal AVPlayer Lifecycle

  private func currentTrack() -> ExoQueueTrack? {
    guard currentPosInWindow >= 0, currentPosInWindow < queue.count else { return nil }
    return queue[currentPosInWindow]
  }

  private func loadTrack(at windowIdx: Int, startSec: Double, autoPlay: Bool, emitChanged: Bool) {
    guard windowIdx >= 0, windowIdx < queue.count else { return }
    clearItemObservers()
    currentPosInWindow = windowIdx
    let track = queue[windowIdx]

    guard let url = URL(string: track.url) else {
      exoEmitter?.emitEvent(type: "track_error", extra: [
        "url": track.url,
        "trackId": track.trackId,
        "message": "Invalid audio URL",
      ])
      return
    }

    let reqHeaders = resolvedHeaders(for: url)
    var options: [String: Any] = [:]
    if !reqHeaders.isEmpty {
      options["AVURLAssetHTTPHeaderFieldsKey"] = reqHeaders
    }
    let asset = AVURLAsset(url: url, options: options.isEmpty ? nil : options)
    let item = AVPlayerItem(asset: asset)

    if player == nil {
      let avPlayer = AVPlayer(playerItem: item)
      avPlayer.automaticallyWaitsToMinimizeStalling = true
      player = avPlayer
    } else {
      player?.replaceCurrentItem(with: item)
    }

    applyCurrentVolume()
    installItemObservers(for: item, track: track)

    if startSec > 0.25 {
      let cm = CMTime(seconds: startSec, preferredTimescale: 1000)
      player?.seek(to: cm, toleranceBefore: .zero, toleranceAfter: .zero)
    }

    isPlayingDesired = autoPlay
    if autoPlay {
      player?.playImmediately(atRate: playbackSpeed)
    } else {
      player?.pause()
    }

    if !track.art.isEmpty {
      loadArtwork(from: track.art) { [weak self] art in
        guard let self, let art else { return }
        self.artworkCache[track.trackId] = art
        self.updateNowPlayingInfo()
      }
    }

    if emitChanged {
      exoEmitter?.emitEvent(type: "track_changed", extra: [
        "index": track.queueIndex,
        "url": track.url,
        "trackId": track.trackId,
        "title": track.title,
        "artist": track.artist,
        "album": track.album,
        "reason": 1,
      ])
    }
    updateNowPlayingInfo()
    emitProgress()
  }

  private func installItemObservers(for item: AVPlayerItem, track: ExoQueueTrack) {
    itemStatusObs = item.observe(\.status, options: [.new]) { [weak self] observed, _ in
      guard let self else { return }
      Task { @MainActor in
        switch observed.status {
        case .readyToPlay:
          self.updateNowPlayingInfo()
          self.emitProgress()
        case .failed:
          let msg = observed.error?.localizedDescription ?? "AVPlayerItem failed"
          self.exoEmitter?.emitEvent(type: "track_error", extra: [
            "url": track.url,
            "trackId": track.trackId,
            "message": msg,
          ])
        default:
          break
        }
      }
    }

    timeControlObs = player?.observe(\.timeControlStatus, options: [.new]) { [weak self] _, _ in
      guard let self else { return }
      Task { @MainActor in
        self.updateNowPlayingInfo()
        self.emitProgress()
      }
    }

    loadedRangesObs = item.observe(\.loadedTimeRanges, options: [.new]) { [weak self] _, _ in
      guard let self else { return }
      Task { @MainActor in
        self.emitProgress()
      }
    }

    itemEndObserver = NotificationCenter.default.addObserver(
      forName: .AVPlayerItemDidPlayToEndTime,
      object: item,
      queue: .main
    ) { [weak self] _ in
      guard let self else { return }
      Task { @MainActor in
        self.handleTrackEnded()
      }
    }

    itemFailObserver = NotificationCenter.default.addObserver(
      forName: .AVPlayerItemFailedToPlayToEndTime,
      object: item,
      queue: .main
    ) { [weak self] note in
      guard let self else { return }
      let err = note.userInfo?[AVPlayerItemFailedToPlayToEndTimeErrorKey] as? Error
      let msg = err?.localizedDescription ?? "playback failed"
      Task { @MainActor in
        self.exoEmitter?.emitEvent(type: "track_error", extra: [
          "url": track.url,
          "trackId": track.trackId,
          "message": msg,
        ])
      }
    }
  }

  private func clearItemObservers() {
    itemStatusObs?.invalidate()
    itemStatusObs = nil
    timeControlObs?.invalidate()
    timeControlObs = nil
    loadedRangesObs?.invalidate()
    loadedRangesObs = nil
    if let endObs = itemEndObserver {
      NotificationCenter.default.removeObserver(endObs)
      itemEndObserver = nil
    }
    if let failObs = itemFailObserver {
      NotificationCenter.default.removeObserver(failObs)
      itemFailObserver = nil
    }
  }

  private func handleTrackEnded() {
    guard isExoActive else { return }
    if repeatMode == 1 {
      // Single-track loop
      seek(to: 0)
      player?.playImmediately(atRate: playbackSpeed)
      return
    }
    if currentPosInWindow + 1 < queue.count {
      loadTrack(at: currentPosInWindow + 1, startSec: 0, autoPlay: true, emitChanged: true)
      return
    }
    if repeatMode == 2 && !queue.isEmpty {
      loadTrack(at: 0, startSec: 0, autoPlay: true, emitChanged: true)
      return
    }
    isPlayingDesired = false
    exoEmitter?.emitEvent(type: "ended", extra: [:])
    updateNowPlayingInfo()
  }

  private func pausePlayback() {
    isPlayingDesired = false
    player?.pause()
    updateNowPlayingInfo()
    emitProgress()
  }

  private func resumePlayback() {
    guard isExoActive else { return }
    configureAudioSession()
    isPlayingDesired = true
    player?.playImmediately(atRate: playbackSpeed)
    updateNowPlayingInfo()
    emitProgress()
  }

  private func seek(to seconds: Double) {
    let target = max(0, seconds)
    let cm = CMTime(seconds: target, preferredTimescale: 1000)
    player?.seek(to: cm, toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
      guard let self else { return }
      Task { @MainActor in
        self.updateNowPlayingInfo()
        self.emitProgress()
      }
    }
  }

  private func skipNext() {
    if currentPosInWindow + 1 < queue.count {
      loadTrack(at: currentPosInWindow + 1, startSec: 0, autoPlay: true, emitChanged: true)
    } else if let hint = nextSkipHint, !hint.url.isEmpty {
      queue = [hint]
      loadTrack(at: 0, startSec: 0, autoPlay: true, emitChanged: false)
      exoEmitter?.emitEvent(type: "skipped", extra: [
        "index": hint.queueIndex,
        "url": hint.url,
        "trackId": hint.trackId,
        "title": hint.title,
        "artist": hint.artist,
        "album": hint.album,
      ])
    } else {
      exoEmitter?.emitEvent(type: "cmd", extra: ["cmd": "next"])
    }
  }

  private func skipPrev() {
    if currentPosInWindow > 0 {
      loadTrack(at: currentPosInWindow - 1, startSec: 0, autoPlay: true, emitChanged: true)
    } else if let hint = prevSkipHint, !hint.url.isEmpty {
      queue = [hint]
      loadTrack(at: 0, startSec: 0, autoPlay: true, emitChanged: false)
      exoEmitter?.emitEvent(type: "skipped", extra: [
        "index": hint.queueIndex,
        "url": hint.url,
        "trackId": hint.trackId,
        "title": hint.title,
        "artist": hint.artist,
        "album": hint.album,
      ])
    } else {
      exoEmitter?.emitEvent(type: "cmd", extra: ["cmd": "prev"])
    }
  }

  private func stopPlayback() {
    stopProgressTimer()
    clearItemObservers()
    player?.pause()
    player?.replaceCurrentItem(with: nil)
    isExoActive = false
    isPlayingDesired = false
    queue.removeAll()
    currentPosInWindow = -1
    MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
  }

  private func applyCurrentVolume() {
    let trackVol = currentTrack()?.volume ?? 1.0
    player?.volume = max(0.0, min(1.0, baseVolume * trackVol))
  }

  private func startProgressTimer() {
    stopProgressTimer()
    progressTimer = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in
      guard let self else { return }
      Task { @MainActor in
        self.emitProgress()
      }
    }
  }

  private func stopProgressTimer() {
    progressTimer?.invalidate()
    progressTimer = nil
  }

  private func isCurrentlyPlaying() -> Bool {
    guard let p = player else { return false }
    return p.timeControlStatus == .playing || (isPlayingDesired && p.timeControlStatus == .waitingToPlayAtSpecifiedRate)
  }

  private func isCurrentlyBuffering() -> Bool {
    guard let p = player else { return false }
    return p.timeControlStatus == .waitingToPlayAtSpecifiedRate
  }

  private func currentPositionSeconds() -> Double {
    guard let t = player?.currentTime() else { return 0 }
    let s = CMTimeGetSeconds(t)
    return s.isFinite && s >= 0 ? s : 0
  }

  private func currentDurationSeconds() -> Double {
    guard let d = player?.currentItem?.duration else { return 0 }
    let s = CMTimeGetSeconds(d)
    return s.isFinite && s > 0 ? s : 0
  }

  private func currentBufferedSeconds() -> Double {
    guard let ranges = player?.currentItem?.loadedTimeRanges, let first = ranges.first?.timeRangeValue else {
      return 0
    }
    let end = CMTimeGetSeconds(CMTimeAdd(first.start, first.duration))
    return end.isFinite && end > 0 ? end : 0
  }

  private func emitProgress() {
    guard isExoActive, let cur = currentTrack() else { return }
    exoEmitter?.emitEvent(type: "progress", extra: [
      "url": cur.url,
      "trackId": cur.trackId,
      "title": cur.title,
      "artist": cur.artist,
      "album": cur.album,
      "position": currentPositionSeconds(),
      "buffered": currentBufferedSeconds(),
      "buffering": isCurrentlyBuffering(),
      "duration": currentDurationSeconds(),
      "playing": isCurrentlyPlaying(),
      "speed": Double(playbackSpeed),
      "index": cur.queueIndex,
    ])
  }

  private func updateNowPlayingInfo() {
    guard isExoActive, let cur = currentTrack() else { return }
    var info: [String: Any] = [
      MPMediaItemPropertyTitle: cur.title.isEmpty ? "音乐" : cur.title,
      MPMediaItemPropertyArtist: cur.artist,
      MPMediaItemPropertyAlbumTitle: cur.album,
      MPNowPlayingInfoPropertyElapsedPlaybackTime: currentPositionSeconds(),
      MPNowPlayingInfoPropertyPlaybackRate: isCurrentlyPlaying() ? Double(playbackSpeed) : 0.0,
    ]
    let dur = currentDurationSeconds()
    if dur > 0 {
      info[MPMediaItemPropertyPlaybackDuration] = dur
    }
    if let art = artworkCache[cur.trackId] {
      info[MPMediaItemPropertyArtwork] = art
    }
    MPNowPlayingInfoCenter.default().nowPlayingInfo = info
  }

  private func loadArtwork(from path: String, completion: @escaping (MPMediaItemArtwork?) -> Void) {
    let trimmed = path.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty else {
      completion(nil)
      return
    }
    if trimmed.hasPrefix("file://"), let url = URL(string: trimmed) {
      DispatchQueue.global(qos: .utility).async {
        let img = UIImage(contentsOfFile: url.path)
        let art = img.map { image in
          MPMediaItemArtwork(boundsSize: image.size) { _ in image }
        }
        DispatchQueue.main.async { completion(art) }
      }
      return
    }
    guard let url = URL(string: trimmed), trimmed.hasPrefix("http") else {
      completion(nil)
      return
    }
    let hostLower = (url.host ?? "").lowercased()
    if hostLower == "music.gnz.hk" || hostLower == "gnz.hk" ||
      hostLower.hasSuffix(".r2.dev") || hostLower.hasSuffix(".r2.cloudflarestorage.com")
    {
      completion(nil)
      return
    }
    var req = URLRequest(url: url)
    if hostLower.hasSuffix("48.cn") || hostLower.hasSuffix("snh48.com") {
      req.setValue("https://h5.48.cn/", forHTTPHeaderField: "Referer")
    }
    URLSession.shared.dataTask(with: req) { data, response, error in
      if let http = response as? HTTPURLResponse, !(200...299).contains(http.statusCode) {
        DispatchQueue.main.async { completion(nil) }
        return
      }
      guard error == nil, let data, let img = UIImage(data: data) else {
        DispatchQueue.main.async { completion(nil) }
        return
      }
      let art = MPMediaItemArtwork(boundsSize: img.size) { _ in img }
      DispatchQueue.main.async { completion(art) }
    }.resume()
  }

  private static func parseQueue(_ json: String) -> [ExoQueueTrack] {
    guard let data = json.data(using: .utf8),
          let arr = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]]
    else { return [] }
    return arr.compactMap { parseTrackDict($0) }
  }

  private static func parseSingleTrack(_ json: String) -> ExoQueueTrack? {
    guard let data = json.data(using: .utf8),
          let dict = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    else { return nil }
    return parseTrackDict(dict)
  }

  private static func parseTrackDict(_ d: [String: Any]) -> ExoQueueTrack? {
    guard let url = d["url"] as? String, !url.isEmpty else { return nil }
    let idx = (d["queueIndex"] as? NSNumber)?.intValue ?? (d["index"] as? NSNumber)?.intValue ?? -1
    let vol = (d["volume"] as? NSNumber)?.floatValue ?? 1.0
    return ExoQueueTrack(
      url: url,
      trackId: (d["trackId"] as? String) ?? "",
      title: (d["title"] as? String) ?? "音乐",
      artist: (d["artist"] as? String) ?? "",
      album: (d["album"] as? String) ?? "",
      art: (d["art"] as? String) ?? "",
      queueIndex: idx,
      volume: max(0.0, min(1.0, vol))
    )
  }

  private static func parseHeaders(_ json: String) -> [String: String] {
    guard let data = json.data(using: .utf8),
          let dict = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    else { return [:] }
    var out: [String: String] = [:]
    for (k, v) in dict {
      if let s = v as? String { out[k] = s }
    }
    return out
  }
}

@objc(RadioExoModule)
final class RadioExoModule: RCTEventEmitter {
  private var hasListeners = false

  override init() {
    super.init()
    Task { @MainActor in
      RadioAudioCoordinator.shared.exoEmitter = self
    }
  }

  override static func requiresMainQueueSetup() -> Bool {
    return true
  }

  override func supportedEvents() -> [String]! {
    return ["YayaExoEvent", "OpenFullScreenMusic"]
  }

  override func startObserving() {
    hasListeners = true
  }

  override func stopObserving() {
    hasListeners = false
  }

  func emitEvent(type: String, extra: [String: Any]) {
    guard hasListeners else { return }
    var body = extra
    body["type"] = type
    sendEvent(withName: "YayaExoEvent", body: body)
  }

  @objc(playQueue:index:positionSec:playing:headersJson:volume:repeat:speed:)
  func playQueue(
    _ queueJson: String?,
    index: Int,
    positionSec: Double,
    playing: Bool,
    headersJson: String?,
    volume: Double,
    repeat repeatMode: Int,
    speed: Double
  ) {
    Task { @MainActor in
      RadioAudioCoordinator.shared.exoEmitter = self
      RadioAudioCoordinator.shared.playQueue(
        queueJson: queueJson ?? "[]",
        index: index,
        positionSec: positionSec,
        playing: playing,
        headersJson: headersJson ?? "{}",
        volume: volume,
        repeatMode: repeatMode,
        speed: speed
      )
    }
  }

  @objc(control:value:)
  func control(_ cmd: String?, value: Double) {
    guard let cmd else { return }
    Task { @MainActor in
      RadioAudioCoordinator.shared.control(cmd: cmd, value: value)
    }
  }

  @objc(getPlaybackSnapshot:rejecter:)
  func getPlaybackSnapshot(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    Task { @MainActor in
      resolve(RadioAudioCoordinator.shared.playbackSnapshot())
    }
  }

  @objc(setSkipHints:prevJson:)
  func setSkipHints(_ nextJson: String?, prevJson: String?) {
    Task { @MainActor in
      RadioAudioCoordinator.shared.setSkipHints(nextJson: nextJson, prevJson: prevJson)
    }
  }

  @objc(updateArt:artPath:)
  func updateArt(_ trackId: String?, artPath: String?) {
    guard let artPath, !artPath.isEmpty else { return }
    Task { @MainActor in
      RadioAudioCoordinator.shared.updateArt(trackId: trackId ?? "", artPath: artPath)
    }
  }

  @objc(getMusicCacheStats:rejecter:)
  func getMusicCacheStats(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    Task { @MainActor in
      resolve(RadioAudioCoordinator.shared.getCacheStats())
    }
  }

  @objc(getCachedMusicSnapshot:rejecter:)
  func getCachedMusicSnapshot(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    Task { @MainActor in
      resolve(RadioAudioCoordinator.shared.getCachedMusicSnapshot())
    }
  }

  @objc(precacheTracks:headersJson:resolver:rejecter:)
  func precacheTracks(
    _ urlsJson: String?,
    headersJson: String?,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    Task { @MainActor in
      resolve(RadioAudioCoordinator.shared.precacheTracks(urlsJson: urlsJson ?? "[]", headersJson: headersJson ?? "{}"))
    }
  }

  @objc(removeCachedTrack:resolver:rejecter:)
  func removeCachedTrack(
    _ url: String?,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    Task { @MainActor in
      resolve(RadioAudioCoordinator.shared.removeCachedTrack(url: url ?? ""))
    }
  }

  @objc(setMusicCacheLimitMb:)
  func setMusicCacheLimitMb(_ mb: Int) {
    Task { @MainActor in
      RadioAudioCoordinator.shared.setCacheLimitMb(mb)
    }
  }

  @objc(setR2MusicHeaders:referer:)
  func setR2MusicHeaders(_ userAgent: String?, referer: String?) {
    let ua = userAgent ?? ""
    let ref = referer ?? ""
    Task { @MainActor in
      RadioAudioCoordinator.shared.setR2MusicHeaders(userAgent: ua, referer: ref)
    }
  }

  @objc(clearMusicCache:rejecter:)
  func clearMusicCache(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    Task { @MainActor in
      resolve(RadioAudioCoordinator.shared.clearCache())
    }
  }

  @objc(consumePendingOpenFullScreen:rejecter:)
  func consumePendingOpenFullScreen(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    Task { @MainActor in
      resolve(RadioAudioCoordinator.shared.consumePendingOpenFullScreen())
    }
  }
}

@objc(RadioServiceModule)
final class RadioServiceModule: RCTEventEmitter {
  private var hasListeners = false

  override init() {
    super.init()
    Task { @MainActor in
      RadioAudioCoordinator.shared.serviceEmitter = self
    }
  }

  override static func requiresMainQueueSetup() -> Bool {
    return true
  }

  override func supportedEvents() -> [String]! {
    return ["RadioControlRequested", "RadioStopRequested"]
  }

  override func startObserving() {
    hasListeners = true
  }

  override func stopObserving() {
    hasListeners = false
  }

  func emitControl(action: String, value: Double) {
    guard hasListeners else { return }
    sendEvent(withName: "RadioControlRequested", body: [
      "action": action,
      "value": value,
    ])
  }

  @objc(setFavoriteState:)
  func setFavoriteState(_ active: Bool) {
    Task { @MainActor in
      RadioAudioCoordinator.shared.setFavoriteState(active)
    }
  }

  @objc(setPlaybackMeta:isLive:)
  func setPlaybackMeta(_ rate: Double, isLive: Bool) {
    Task { @MainActor in
      RadioAudioCoordinator.shared.setRadioPlaybackMeta(rate: rate, isLive: isLive)
    }
  }

  @objc(syncPosition:)
  func syncPosition(_ position: Double) {
    Task { @MainActor in
      RadioAudioCoordinator.shared.syncRadioPosition(position)
    }
  }

  @objc(updateMedia:cover:isPlaying:position:duration:)
  func updateMedia(
    _ title: String?,
    cover: String?,
    isPlaying: Bool,
    position: Double,
    duration: Double
  ) {
    updateMediaEx(title, cover: cover, artist: "", album: "", isPlaying: isPlaying, position: position, duration: duration)
  }

  @objc(updateMediaEx:cover:artist:album:isPlaying:position:duration:)
  func updateMediaEx(
    _ title: String?,
    cover: String?,
    artist: String?,
    album: String?,
    isPlaying: Bool,
    position: Double,
    duration: Double
  ) {
    Task { @MainActor in
      RadioAudioCoordinator.shared.serviceEmitter = self
      RadioAudioCoordinator.shared.updateRadioMedia(
        title: title ?? "",
        cover: cover ?? "",
        artist: artist ?? "",
        album: album ?? "",
        isPlaying: isPlaying,
        position: position,
        duration: duration
      )
    }
  }

  @objc(updateLyric:)
  func updateLyric(_ text: String?) {
    Task { @MainActor in
      RadioAudioCoordinator.shared.updateRadioLyric(text ?? "")
    }
  }

  @objc(begin:)
  func begin(_ title: String?) {
    updateMedia(title, cover: "", isPlaying: false, position: 0, duration: 0)
  }

  @objc(end)
  func end() {
    Task { @MainActor in
      RadioAudioCoordinator.shared.endRadioService()
    }
  }
}
