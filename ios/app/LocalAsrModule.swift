import AVFoundation
import Foundation
import React
import Speech

@objc(LocalAsr)
final class LocalAsrModule: RCTEventEmitter {
  private static let engineId = "apple-speech-native"
  private let workQueue = DispatchQueue(label: "com.yk1z.yayamsg.localasr", qos: .userInitiated)
  private let listenersLock = NSLock()
  private var hasListeners = false

  @objc
  override static func requiresMainQueueSetup() -> Bool {
    return false
  }

  override func supportedEvents() -> [String] {
    return ["AsrPluginProgress", "AsrTranscribeProgress"]
  }

  override func startObserving() {
    listenersLock.lock()
    hasListeners = true
    listenersLock.unlock()
  }

  override func stopObserving() {
    listenersLock.lock()
    hasListeners = false
    listenersLock.unlock()
  }

  private func emitProgress(audioUrl: String, phase: String, partialText: String = "") {
    listenersLock.lock()
    let listening = hasListeners
    listenersLock.unlock()
    guard listening else { return }
    sendEvent(withName: "AsrTranscribeProgress", body: [
      "audioUrl": audioUrl,
      "phase": phase,
      "chunkIndex": 1,
      "totalChunks": 1,
      "partialText": partialText,
    ])
  }

  private func tempDir() throws -> URL {
    let dir = URL(fileURLWithPath: NSTemporaryDirectory(), isDirectory: true)
      .appendingPathComponent("yaya_asr", isDirectory: true)
    if !FileManager.default.fileExists(atPath: dir.path) {
      try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    }
    return dir
  }

  private func cacheTmpDir() -> URL {
    let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first
      ?? URL(fileURLWithPath: NSTemporaryDirectory(), isDirectory: true)
    let dir = caches.appendingPathComponent("yaya_asr_tmp", isDirectory: true)
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir
  }

  private func buildWavData(pcmData: Data, sampleRate: UInt32, channels: UInt16, bitsPerSample: UInt16) -> Data {
    var header = Data()
    let dataSize = UInt32(pcmData.count)
    let chunkSize = UInt32(36) &+ dataSize
    let byteRate = sampleRate * UInt32(channels) * UInt32(bitsPerSample / 8)
    let blockAlign = channels * (bitsPerSample / 8)

    func appendLE<T: FixedWidthInteger>(_ value: T) {
      var le = value.littleEndian
      withUnsafeBytes(of: &le) { header.append(contentsOf: $0) }
    }

    header.append(contentsOf: [0x52, 0x49, 0x46, 0x46]) // RIFF
    appendLE(chunkSize)
    header.append(contentsOf: [0x57, 0x41, 0x56, 0x45]) // WAVE
    header.append(contentsOf: [0x66, 0x6D, 0x74, 0x20]) // fmt
    appendLE(UInt32(16)) // PCM subchunk size
    appendLE(UInt16(1))  // Linear PCM
    appendLE(channels)
    appendLE(sampleRate)
    appendLE(byteRate)
    appendLE(blockAlign)
    appendLE(bitsPerSample)
    header.append(contentsOf: [0x64, 0x61, 0x74, 0x61]) // data
    appendLE(dataSize)

    var wav = Data(capacity: header.count + pcmData.count)
    wav.append(header)
    wav.append(pcmData)
    return wav
  }

  private func transcodeTo16kMonoWav(sourceUrl: URL, outputUrl: URL) throws -> Int64 {
    let asset = AVURLAsset(url: sourceUrl)
    guard let track = asset.tracks(withMediaType: .audio).first else {
      throw NSError(domain: "LocalAsr", code: -2, userInfo: [NSLocalizedDescriptionKey: "音频文件中不包含音轨"])
    }
    let reader = try AVAssetReader(asset: asset)
    let outputSettings: [String: Any] = [
      AVFormatIDKey: kAudioFormatLinearPCM,
      AVSampleRateKey: 16000.0,
      AVNumberOfChannelsKey: 1,
      AVLinearPCMBitDepthKey: 16,
      AVLinearPCMIsFloatKey: false,
      AVLinearPCMIsBigEndianKey: false,
      AVLinearPCMIsNonInterleaved: false,
    ]
    let trackOutput = AVAssetReaderTrackOutput(track: track, outputSettings: outputSettings)
    trackOutput.alwaysCopiesSampleData = false
    guard reader.canAdd(trackOutput) else {
      throw NSError(domain: "LocalAsr", code: -3, userInfo: [NSLocalizedDescriptionKey: "无法解码该音频格式"])
    }
    reader.add(trackOutput)
    guard reader.startReading() else {
      throw reader.error ?? NSError(domain: "LocalAsr", code: -4, userInfo: [NSLocalizedDescriptionKey: "音频解码启动失败"])
    }

    var pcm = Data()
    while let sampleBuffer = trackOutput.copyNextSampleBuffer() {
      if let blockBuffer = CMSampleBufferGetDataBuffer(sampleBuffer) {
        let len = CMBlockBufferGetDataLength(blockBuffer)
        if len > 0 {
          var chunk = Data(count: len)
          chunk.withUnsafeMutableBytes { ptr in
            if let base = ptr.baseAddress {
              CMBlockBufferCopyDataBytes(blockBuffer, atOffset: 0, dataLength: len, destination: base)
            }
          }
          pcm.append(chunk)
        }
      }
      CMSampleBufferInvalidate(sampleBuffer)
    }

    if reader.status == .failed {
      throw reader.error ?? NSError(domain: "LocalAsr", code: -5, userInfo: [NSLocalizedDescriptionKey: "音频转码失败"])
    }
    guard !pcm.isEmpty else {
      throw NSError(domain: "LocalAsr", code: -6, userInfo: [NSLocalizedDescriptionKey: "解码后的音频为空"])
    }

    let wavData = buildWavData(pcmData: pcm, sampleRate: 16000, channels: 1, bitsPerSample: 16)
    try wavData.write(to: outputUrl, options: .atomic)
    return Int64(wavData.count)
  }

  private func downloadToTemp(audioUrl: String, headers: [String: String], completion: @escaping (Result<URL, Error>) -> Void) {
    let trimmed = audioUrl.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.hasPrefix("file://"), let fileURL = URL(string: trimmed) {
      completion(.success(fileURL))
      return
    }
    if trimmed.hasPrefix("/") {
      completion(.success(URL(fileURLWithPath: trimmed)))
      return
    }
    guard let url = URL(string: trimmed) else {
      completion(.failure(NSError(domain: "LocalAsr", code: -1, userInfo: [NSLocalizedDescriptionKey: "无效的音频链接"])))
      return
    }
    var req = URLRequest(url: url, timeoutInterval: 30)
    for (k, v) in headers { req.setValue(v, forHTTPHeaderField: k) }

    URLSession.shared.downloadTask(with: req) { tmpURL, _, err in
      if let err {
        completion(.failure(err))
        return
      }
      guard let tmpURL else {
        completion(.failure(NSError(domain: "LocalAsr", code: -2, userInfo: [NSLocalizedDescriptionKey: "音频下载为空"])))
        return
      }
      let ext = url.pathExtension.isEmpty ? "m4a" : url.pathExtension
      let dir = self.cacheTmpDir()
      let dest = dir.appendingPathComponent("asr_\(UUID().uuidString).\(ext)")
      do {
        try FileManager.default.moveItem(at: tmpURL, to: dest)
        completion(.success(dest))
      } catch {
        completion(.failure(error))
      }
    }.resume()
  }

  private func preparePlayableAudioIfNeeded(_ fileURL: URL, completion: @escaping (URL, Bool) -> Void) {
    guard fileURL.pathExtension.lowercased() == "amr" else {
      completion(fileURL, false)
      return
    }
    let asset = AVURLAsset(url: fileURL)
    guard let exporter = AVAssetExportSession(asset: asset, presetName: AVAssetExportPresetAppleM4A) else {
      completion(fileURL, false)
      return
    }
    let dir = cacheTmpDir()
    let m4aURL = dir.appendingPathComponent("amr_\(UUID().uuidString).m4a")
    exporter.outputURL = m4aURL
    exporter.outputFileType = .m4a
    exporter.exportAsynchronously {
      if exporter.status == .completed && FileManager.default.fileExists(atPath: m4aURL.path) {
        completion(m4aURL, true)
      } else {
        try? FileManager.default.removeItem(at: m4aURL)
        completion(fileURL, false)
      }
    }
  }

  private func runRecognition(
    recognizer: SFSpeechRecognizer,
    fileURL: URL,
    preferOnDevice: Bool,
    allowOnlineFallback: Bool,
    completion: @escaping (Result<SFSpeechRecognitionResult, Error>) -> Void
  ) {
    let req = SFSpeechURLRecognitionRequest(url: fileURL)
    req.shouldReportPartialResults = false
    if #available(iOS 16.0, *) {
      req.addsPunctuation = true
    }
    let useOnDevice = preferOnDevice && recognizer.supportsOnDeviceRecognition
    req.requiresOnDeviceRecognition = useOnDevice

    var settled = false
    recognizer.recognitionTask(with: req) { [weak self] taskResult, taskErr in
      if settled { return }
      if let taskErr = taskErr {
        settled = true
        if useOnDevice && allowOnlineFallback, let self = self {
          self.runRecognition(
            recognizer: recognizer,
            fileURL: fileURL,
            preferOnDevice: false,
            allowOnlineFallback: false,
            completion: completion
          )
          return
        }
        completion(.failure(taskErr))
        return
      }
      guard let taskResult = taskResult, taskResult.isFinal else { return }
      settled = true
      completion(.success(taskResult))
    }
  }

  @objc(prepareAudioForCloud:headers:resolver:rejecter:)
  func prepareAudioForCloud(
    _ audioUrl: String,
    headers: NSDictionary?,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    workQueue.async {
      let cleanUrl = audioUrl.trimmingCharacters(in: .whitespacesAndNewlines)
      guard !cleanUrl.isEmpty else {
        reject("E_ASR_PARAM", "缺少音频地址", nil)
        return
      }
      do {
        let dir = try self.tempDir()
        var downloadedSource: URL?
        let inputUrl: URL

        if cleanUrl.hasPrefix("file://"), let local = URL(string: cleanUrl) {
          inputUrl = local
        } else if !cleanUrl.contains("://") {
          inputUrl = URL(fileURLWithPath: cleanUrl)
        } else if let remote = URL(string: cleanUrl) {
          var req = URLRequest(url: remote, timeoutInterval: 30)
          if let dict = headers as? [String: Any] {
            for (k, v) in dict {
              req.setValue(String(describing: v), forHTTPHeaderField: k)
            }
          }
          let sem = DispatchSemaphore(value: 0)
          var fetchedData: Data?
          var fetchedErr: Error?
          var statusCode = 200
          let task = URLSession.shared.dataTask(with: req) { data, resp, err in
            fetchedData = data
            fetchedErr = err
            if let http = resp as? HTTPURLResponse { statusCode = http.statusCode }
            sem.signal()
          }
          task.resume()
          sem.wait()

          if let fetchedErr {
            throw fetchedErr
          }
          guard (200...299).contains(statusCode), let bytes = fetchedData, !bytes.isEmpty else {
            throw NSError(domain: "LocalAsr", code: statusCode, userInfo: [NSLocalizedDescriptionKey: "下载语音失败 (\(statusCode))"])
          }
          let ext = remote.pathExtension.isEmpty ? "amr" : remote.pathExtension
          let srcTmp = dir.appendingPathComponent("src_\(UUID().uuidString).\(ext)")
          try bytes.write(to: srcTmp, options: .atomic)
          downloadedSource = srcTmp
          inputUrl = srcTmp
        } else {
          throw NSError(domain: "LocalAsr", code: -1, userInfo: [NSLocalizedDescriptionKey: "无效的音频地址"])
        }

        defer {
          if let src = downloadedSource {
            try? FileManager.default.removeItem(at: src)
          }
        }

        let fileName = "asr_\(UUID().uuidString).wav"
        let outUrl = dir.appendingPathComponent(fileName)
        let sizeBytes = try self.transcodeTo16kMonoWav(sourceUrl: inputUrl, outputUrl: outUrl)
        resolve([
          "fileUri": outUrl.absoluteString,
          "filePath": outUrl.path,
          "mimeType": "audio/wav",
          "fileName": fileName,
          "sizeBytes": sizeBytes,
        ])
      } catch {
        reject("E_ASR_PREPARE", error.localizedDescription, error)
      }
    }
  }

  @objc(cleanupTempFile:resolver:rejecter:)
  func cleanupTempFile(
    _ filePath: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    workQueue.async {
      let clean = filePath.trimmingCharacters(in: .whitespacesAndNewlines)
      let rawPath = clean.hasPrefix("file://") ? (URL(string: clean)?.path ?? clean) : clean
      guard !rawPath.isEmpty else {
        resolve(false)
        return
      }
      let target = URL(fileURLWithPath: rawPath).resolvingSymlinksInPath()
      var allowedDirs: [String] = []
      if let d = try? self.tempDir().resolvingSymlinksInPath().path {
        allowedDirs.append(d)
      }
      allowedDirs.append(self.cacheTmpDir().resolvingSymlinksInPath().path)
      guard allowedDirs.contains(where: { target.path.hasPrefix($0 + "/") }) else {
        resolve(false)
        return
      }
      if FileManager.default.fileExists(atPath: target.path) {
        try? FileManager.default.removeItem(at: target)
        resolve(true)
      } else {
        resolve(false)
      }
    }
  }

  @objc(getDeviceAsrProfile:rejecter:)
  func getDeviceAsrProfile(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let totalMb = Int(ProcessInfo.processInfo.physicalMemory / (1024 * 1024))
    let cores = ProcessInfo.processInfo.processorCount
    resolve([
      "totalRamMb": totalMb,
      "availRamMb": max(512, totalMb / 2),
      "cpuCores": cores,
      "lowMemory": totalMb < 3072,
      "recommendedTier": "sensevoice-int8",
      "abi": "arm64",
    ])
  }

  @objc(getPluginStatus:rejecter:)
  func getPluginStatus(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    resolve([
      "installedModels": [
        ["id": "sensevoice-int8", "ready": true, "sizeBytes": 0],
        ["id": Self.engineId, "ready": true, "sizeBytes": 0],
      ],
      "totalBytes": 0,
      "activeLoadedModel": Self.engineId,
      "partialDownloads": [:],
    ])
  }

  @objc(downloadPlugin:url:expectedSha256:resolver:rejecter:)
  func downloadPlugin(
    _ modelId: String,
    url: String,
    expectedSha256: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    listenersLock.lock()
    let listening = hasListeners
    listenersLock.unlock()
    if listening {
      sendEvent(withName: "AsrPluginProgress", body: [
        "modelId": modelId,
        "phase": "ready",
        "bytesRead": 0,
        "totalBytes": 0,
        "progress": 1.0,
      ])
    }
    resolve(["id": modelId.isEmpty ? Self.engineId : modelId, "ready": true, "sizeBytes": 0])
  }

  @objc(cancelPluginDownload:rejecter:)
  func cancelPluginDownload(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    resolve(true)
  }

  @objc(uninstallPlugin:resolver:rejecter:)
  func uninstallPlugin(
    _ modelId: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    resolve(["freedBytes": 0])
  }

  @objc(clearPartialDownload:resolver:rejecter:)
  func clearPartialDownload(
    _ modelId: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    resolve(["freedBytes": 0])
  }

  @objc(transcribeLocal:engineType:audioUrl:headers:options:resolver:rejecter:)
  func transcribeLocal(
    _ modelId: String,
    engineType: String,
    audioUrl: String,
    headers: NSDictionary?,
    options: NSDictionary?,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let startMs = Date().timeIntervalSince1970 * 1000.0
    var hdrMap: [String: String] = [:]
    if let dict = headers as? [String: Any] {
      for (k, v) in dict {
        hdrMap[k] = String(describing: v)
      }
    }
    let langRaw = (options?["language"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    let localeId: String
    switch langRaw.lowercased() {
    case "en", "en-us": localeId = "en-US"
    case "ja", "ja-jp": localeId = "ja-JP"
    case "ko", "ko-kr": localeId = "ko-KR"
    default: localeId = "zh-CN"
    }

    SFSpeechRecognizer.requestAuthorization { [weak self] authStatus in
      guard let self = self else {
        reject("E_CANCELLED", "模块已销毁", nil)
        return
      }
      guard authStatus == .authorized else {
        reject("E_PERMISSION", "未获得 iOS 语音识别权限，请在系统设置中开启语音识别", nil)
        return
      }
      guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: localeId)), recognizer.isAvailable else {
        reject("E_UNAVAILABLE", "当前系统语音识别服务暂不可用", nil)
        return
      }
      self.emitProgress(audioUrl: audioUrl, phase: "downloading")
      let trimmedUrl = audioUrl.trimmingCharacters(in: .whitespacesAndNewlines)
      let isRemote = trimmedUrl.hasPrefix("http://") || trimmedUrl.hasPrefix("https://")
      self.downloadToTemp(audioUrl: audioUrl, headers: hdrMap) { [weak self] result in
        guard let self = self else {
          if case .success(let localFileURL) = result, isRemote {
            try? FileManager.default.removeItem(at: localFileURL)
          }
          reject("E_CANCELLED", "模块已销毁", nil)
          return
        }
        switch result {
        case .failure(let err):
          reject("E_DOWNLOAD", err.localizedDescription, err)
        case .success(let localFileURL):
          let cleanupLocal = {
            if isRemote { try? FileManager.default.removeItem(at: localFileURL) }
          }
          self.preparePlayableAudioIfNeeded(localFileURL) { [weak self] playableURL, isTranscoded in
            let cleanupAll = {
              cleanupLocal()
              if isTranscoded { try? FileManager.default.removeItem(at: playableURL) }
            }
            guard let self = self else {
              cleanupAll()
              reject("E_CANCELLED", "模块已销毁", nil)
              return
            }
            self.emitProgress(audioUrl: audioUrl, phase: "transcribing")
            let preferOnDevice = recognizer.supportsOnDeviceRecognition
            self.runRecognition(
              recognizer: recognizer,
              fileURL: playableURL,
              preferOnDevice: preferOnDevice,
              allowOnlineFallback: preferOnDevice
            ) { recResult in
              cleanupAll()
              switch recResult {
              case .failure(let taskErr):
                reject("E_ASR", taskErr.localizedDescription, taskErr)
              case .success(let taskResult):
                let text = taskResult.bestTranscription.formattedString
                let segments: [[String: Any]] = taskResult.bestTranscription.segments.map { seg in
                  [
                    "startSec": seg.timestamp,
                    "endSec": seg.timestamp + seg.duration,
                    "text": seg.substring,
                  ]
                }
                let elapsedMs = max(1, Int((Date().timeIntervalSince1970 * 1000.0) - startMs))
                resolve([
                  "text": text,
                  "modelId": modelId.isEmpty ? Self.engineId : modelId,
                  "elapsedMs": elapsedMs,
                  "segments": segments,
                ])
              }
            }
          }
        }
      }
    }
  }
}
