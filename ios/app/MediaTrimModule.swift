import AVFoundation
import Foundation
import React

@objc(MediaTrim)
final class MediaTrimModule: NSObject {
  private let workQueue = DispatchQueue(label: "com.yk1z.yayamsg.mediatrim", qos: .userInitiated)

  @objc static func requiresMainQueueSetup() -> Bool {
    return false
  }

  private func resolveAppFile(_ sourceUri: String) throws -> URL {
    let trimmed = sourceUri.trimmingCharacters(in: .whitespacesAndNewlines)
    let url: URL
    if trimmed.hasPrefix("file://"), let parsed = URL(string: trimmed) {
      url = parsed.standardizedFileURL
    } else if !trimmed.contains("://"), !trimmed.isEmpty {
      url = URL(fileURLWithPath: trimmed).standardizedFileURL
    } else {
      throw NSError(domain: "MediaTrim", code: -1, userInfo: [NSLocalizedDescriptionKey: "仅支持裁剪本地已下载的视频文件"])
    }

    let resolved = url.resolvingSymlinksInPath()
    let fm = FileManager.default
    let allowedRoots = [
      fm.urls(for: .documentDirectory, in: .userDomainMask).first,
      fm.urls(for: .cachesDirectory, in: .userDomainMask).first,
      URL(fileURLWithPath: NSTemporaryDirectory(), isDirectory: true),
    ].compactMap { $0?.resolvingSymlinksInPath().path }

    let allowed = allowedRoots.contains { root in
      resolved.path == root || resolved.path.hasPrefix(root + "/")
    }
    guard allowed, fm.fileExists(atPath: resolved.path) else {
      throw NSError(domain: "MediaTrim", code: -2, userInfo: [NSLocalizedDescriptionKey: "源视频文件不存在或无权访问"])
    }
    return resolved
  }

  private func sanitizeFileName(_ displayName: String) -> String {
    let invalid = CharacterSet(charactersIn: "\\/:*?\"<>|#%{}^~[]`\0")
    let cleaned = displayName
      .components(separatedBy: invalid)
      .joined(separator: "_")
      .trimmingCharacters(in: .whitespacesAndNewlines)
    let base = cleaned.isEmpty ? "clip_\(Int(Date().timeIntervalSince1970))" : String(cleaned.prefix(96))
    return base.lowercased().hasSuffix(".mp4") ? base : "\(base).mp4"
  }

  private func publicDownloadsDir() throws -> URL {
    guard let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first else {
      throw NSError(domain: "MediaTrim", code: -3, userInfo: [NSLocalizedDescriptionKey: "无法访问文档目录"])
    }
    let dir = docs.appendingPathComponent("牙牙消息", isDirectory: true)
    if !FileManager.default.fileExists(atPath: dir.path) {
      try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    }
    return dir
  }

  private func cacheTrimDir() throws -> URL {
    let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first
      ?? URL(fileURLWithPath: NSTemporaryDirectory(), isDirectory: true)
    let dir = caches.appendingPathComponent("yaya_trimmed", isDirectory: true)
    if !FileManager.default.fileExists(atPath: dir.path) {
      try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    }
    return dir
  }

  @objc(trimMp4:startMs:endMs:displayName:resolver:rejecter:)
  func trimMp4(
    _ sourceUri: String,
    startMs: Double,
    endMs: Double,
    displayName: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    workQueue.async {
      do {
        let sourceUrl = try self.resolveAppFile(sourceUri)
        let asset = AVURLAsset(url: sourceUrl)
        let totalSec = CMTimeGetSeconds(asset.duration)
        guard totalSec.isFinite, totalSec > 0 else {
          throw NSError(domain: "MediaTrim", code: -4, userInfo: [NSLocalizedDescriptionKey: "无法读取视频时长"])
        }

        let startSec = max(0.0, startMs / 1000.0)
        let endSec = min(totalSec, endMs / 1000.0)
        let clipSec = endSec - startSec
        guard clipSec >= 0.5 else {
          throw NSError(domain: "MediaTrim", code: -5, userInfo: [NSLocalizedDescriptionKey: "切片区间过短（至少 0.5 秒）"])
        }

        let fileName = self.sanitizeFileName(displayName)
        let cacheDir = try self.cacheTrimDir()
        let cacheUrl = cacheDir.appendingPathComponent("\(Int(Date().timeIntervalSince1970 * 1000))_\(fileName)")
        if FileManager.default.fileExists(atPath: cacheUrl.path) {
          try? FileManager.default.removeItem(at: cacheUrl)
        }

        let preset = AVAssetExportSession.exportPresets(compatibleWith: asset).contains(AVAssetExportPresetPassthrough)
          ? AVAssetExportPresetPassthrough
          : AVAssetExportPresetHighestQuality

        guard let exporter = AVAssetExportSession(asset: asset, presetName: preset) else {
          throw NSError(domain: "MediaTrim", code: -6, userInfo: [NSLocalizedDescriptionKey: "无法初始化系统视频裁剪器"])
        }

        exporter.outputURL = cacheUrl
        exporter.outputFileType = .mp4
        exporter.shouldOptimizeForNetworkUse = true
        let startTime = CMTime(seconds: startSec, preferredTimescale: 600)
        let durationTime = CMTime(seconds: clipSec, preferredTimescale: 600)
        exporter.timeRange = CMTimeRange(start: startTime, duration: durationTime)

        exporter.exportAsynchronously {
          switch exporter.status {
          case .completed:
            do {
              let attrs = try FileManager.default.attributesOfItem(atPath: cacheUrl.path)
              let sizeBytes = (attrs[.size] as? NSNumber)?.int64Value ?? 0
              guard sizeBytes > 0 else {
                throw NSError(domain: "MediaTrim", code: -7, userInfo: [NSLocalizedDescriptionKey: "裁剪输出文件为空"])
              }

              let pubDir = try self.publicDownloadsDir()
              var pubUrl = pubDir.appendingPathComponent(fileName)
              if FileManager.default.fileExists(atPath: pubUrl.path) {
                let base = (fileName as NSString).deletingPathExtension
                let ext = (fileName as NSString).pathExtension
                var counter = 1
                while FileManager.default.fileExists(atPath: pubUrl.path) && counter < 999 {
                  let cand = ext.isEmpty ? "\(base)_\(counter)" : "\(base)_\(counter).\(ext)"
                  pubUrl = pubDir.appendingPathComponent(cand)
                  counter += 1
                }
              }
              try FileManager.default.copyItem(at: cacheUrl, to: pubUrl)
              resolve([
                "cacheUri": cacheUrl.absoluteString,
                "publicUri": pubUrl.absoluteString,
                "fileName": pubUrl.lastPathComponent,
                "durationMs": Int(round(clipSec * 1000.0)),
                "sizeBytes": sizeBytes,
              ])
            } catch {
              try? FileManager.default.removeItem(at: cacheUrl)
              reject("E_MEDIA_TRIM", error.localizedDescription, error)
            }
          case .failed, .cancelled:
            try? FileManager.default.removeItem(at: cacheUrl)
            let msg = exporter.error?.localizedDescription ?? "视频裁剪失败"
            reject("E_MEDIA_TRIM", msg, exporter.error)
          default:
            try? FileManager.default.removeItem(at: cacheUrl)
            reject("E_MEDIA_TRIM", "视频裁剪未完成", nil)
          }
        }
      } catch {
        reject("E_MEDIA_TRIM", error.localizedDescription, error)
      }
    }
  }
}
