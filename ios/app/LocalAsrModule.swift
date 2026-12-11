import AVFoundation
import Foundation
import React

@objc(LocalAsr)
final class LocalAsrModule: NSObject {
  private let workQueue = DispatchQueue(label: "com.yk1z.yayamsg.localasr", qos: .userInitiated)

  @objc static func requiresMainQueueSetup() -> Bool {
    return false
  }

  private func tempDir() throws -> URL {
    let dir = URL(fileURLWithPath: NSTemporaryDirectory(), isDirectory: true)
      .appendingPathComponent("yaya_asr", isDirectory: true)
    if !FileManager.default.fileExists(atPath: dir.path) {
      try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    }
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
      guard !clean.isEmpty, let dir = try? self.tempDir().resolvingSymlinksInPath().path else {
        resolve(false)
        return
      }
      let target = URL(fileURLWithPath: clean).resolvingSymlinksInPath()
      guard target.path.hasPrefix(dir + "/") else {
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
    resolve([
      "totalRamMb": Int(ProcessInfo.processInfo.physicalMemory / (1024 * 1024)),
      "availRamMb": 0,
      "cpuCores": ProcessInfo.processInfo.processorCount,
      "lowMemory": false,
      "recommendedTier": "not-recommended",
      "abi": "arm64",
    ])
  }

  @objc(getPluginStatus:rejecter:)
  func getPluginStatus(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    resolve([
      "installedModels": [],
      "totalBytes": 0,
      "activeLoadedModel": "",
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
    reject("E_UNSUPPORTED", "iOS 暂不支持离线语音转文字模型，请使用云端 API 模式", nil)
  }

  @objc(cancelPluginDownload:rejecter:)
  func cancelPluginDownload(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    resolve(false)
  }

  @objc(uninstallPlugin:resolver:rejecter:)
  func uninstallPlugin(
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
    reject("E_UNSUPPORTED", "iOS 暂不支持离线语音转文字模型，请使用云端 API 模式", nil)
  }
}
