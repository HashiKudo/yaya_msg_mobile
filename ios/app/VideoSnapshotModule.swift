import AVFoundation
import CryptoKit
import Foundation
import ImageIO
import Photos
import React
import UIKit

@objc(VideoSnapshot)
final class VideoSnapshotModule: NSObject, RCTBridgeModule {
  @objc var bridge: RCTBridge!

  @objc static func moduleName() -> String! {
    return "VideoSnapshot"
  }

  @objc static func requiresMainQueueSetup() -> Bool {
    return true
  }

  private func sanitizeHint(_ hint: String) -> String {
    let invalid = CharacterSet(charactersIn: "\\/:*?\"<>|#%{}^~[]`\0 ")
    let cleaned = hint
      .components(separatedBy: invalid)
      .joined(separator: "_")
      .trimmingCharacters(in: .whitespacesAndNewlines)
    return cleaned.isEmpty ? "yaya_shot" : String(cleaned.prefix(48))
  }

  private func shotsDir() throws -> URL {
    let dir = URL(fileURLWithPath: NSTemporaryDirectory(), isDirectory: true)
      .appendingPathComponent("yaya_shots", isDirectory: true)
    if !FileManager.default.fileExists(atPath: dir.path) {
      try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    }
    return dir
  }

  private func findPlayerLayer(in view: UIView) -> (AVPlayerLayer, UIView)? {
    if let playerLayer = view.layer as? AVPlayerLayer, playerLayer.player != nil {
      return (playerLayer, view)
    }
    if let sublayers = view.layer.sublayers {
      for sub in sublayers {
        if let playerLayer = sub as? AVPlayerLayer, playerLayer.player != nil {
          return (playerLayer, view)
        }
      }
    }
    for subview in view.subviews {
      if let found = findPlayerLayer(in: subview) {
        return found
      }
    }
    return nil
  }

  @MainActor
  private func keyWindowRootView() -> UIView? {
    for scene in UIApplication.shared.connectedScenes {
      guard let ws = scene as? UIWindowScene else { continue }
      if let win = ws.windows.first(where: { $0.isKeyWindow }) ?? ws.windows.first {
        return win.rootViewController?.view ?? win
      }
    }
    return nil
  }

  private func renderViewToImage(_ view: UIView) -> UIImage? {
    let bounds = view.bounds
    guard bounds.width > 1, bounds.height > 1 else { return nil }
    let format = UIGraphicsImageRendererFormat.default()
    format.opaque = false
    format.scale = UIScreen.main.scale
    let renderer = UIGraphicsImageRenderer(bounds: bounds, format: format)
    return renderer.image { ctx in
      if !view.drawHierarchy(in: bounds, afterScreenUpdates: false) {
        view.layer.render(in: ctx.cgContext)
      }
    }
  }

  private func saveImageResult(
    _ image: UIImage,
    filenameHint: String,
    saveToGallery: Bool,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.global(qos: .userInitiated).async {
      do {
        guard let pngData = image.pngData() else {
          throw NSError(domain: "VideoSnapshot", code: -3, userInfo: [NSLocalizedDescriptionKey: "生成截图图像失败"])
        }
        let dir = try self.shotsDir()
        let filename = "\(self.sanitizeHint(filenameHint))_\(Int(Date().timeIntervalSince1970 * 1000)).png"
        let fileUrl = dir.appendingPathComponent(filename)
        try pngData.write(to: fileUrl, options: .atomic)

        let pixelW = Int(round(image.size.width * image.scale))
        let pixelH = Int(round(image.size.height * image.scale))

        let finish: (String) -> Void = { contentUri in
          resolve([
            "fileUri": fileUrl.absoluteString,
            "contentUri": contentUri,
            "filename": filename,
            "width": pixelW,
            "height": pixelH,
          ])
        }

        if !saveToGallery {
          finish(fileUrl.absoluteString)
          return
        }

        let saveToPhotos = {
          var localId: String?
          PHPhotoLibrary.shared().performChanges({
            let req = PHAssetChangeRequest.creationRequestForAssetFromImage(atFileURL: fileUrl)
            localId = req?.placeholderForCreatedAsset?.localIdentifier
          }) { success, _ in
            if success, let lid = localId, !lid.isEmpty {
              finish("ph://\(lid)")
            } else {
              finish(fileUrl.absoluteString)
            }
          }
        }

        let status = PHPhotoLibrary.authorizationStatus(for: .addOnly)
        if status == .authorized || status == .limited {
          saveToPhotos()
        } else if status == .notDetermined {
          PHPhotoLibrary.requestAuthorization(for: .addOnly) { nextStatus in
            if nextStatus == .authorized || nextStatus == .limited {
              saveToPhotos()
            } else {
              finish(fileUrl.absoluteString)
            }
          }
        } else {
          finish(fileUrl.absoluteString)
        }
      } catch {
        reject("E_SNAPSHOT", error.localizedDescription, error)
      }
    }
  }

  @objc(captureVideoFrame:filenameHint:resolver:rejecter:)
  func captureVideoFrame(
    _ viewTag: NSNumber,
    filenameHint: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      let rootView: UIView?
      if viewTag.intValue > 0, let tagged = self.bridge?.uiManager?.view(forReactTag: viewTag) {
        rootView = tagged
      } else {
        rootView = self.keyWindowRootView()
      }
      guard let targetView = rootView else {
        reject("E_SNAPSHOT_VIEW", "找不到视频视图", nil)
        return
      }

      if let (playerLayer, hostView) = self.findPlayerLayer(in: targetView),
         let player = playerLayer.player,
         let item = player.currentItem
      {
        let currentTime = player.currentTime()
        let fallbackImage = self.renderViewToImage(hostView)
        DispatchQueue.global(qos: .userInitiated).async {
          let generator = AVAssetImageGenerator(asset: item.asset)
          generator.appliesPreferredTrackTransform = true
          generator.requestedTimeToleranceBefore = CMTime(seconds: 0.25, preferredTimescale: 600)
          generator.requestedTimeToleranceAfter = CMTime(seconds: 0.25, preferredTimescale: 600)
          if let cgImg = try? generator.copyCGImage(at: currentTime, actualTime: nil) {
            let image = UIImage(cgImage: cgImg)
            self.saveImageResult(
              image,
              filenameHint: filenameHint,
              saveToGallery: true,
              resolve: resolve,
              reject: reject
            )
            return
          }
          if let fallbackImage {
            self.saveImageResult(
              fallbackImage,
              filenameHint: filenameHint,
              saveToGallery: true,
              resolve: resolve,
              reject: reject
            )
            return
          }
          reject("E_SNAPSHOT_FRAME", "未能捕获当前视频帧", nil)
        }
        return
      }

      guard let image = self.renderViewToImage(targetView) else {
        reject("E_SNAPSHOT_FRAME", "当前视图尚未就绪", nil)
        return
      }
      self.saveImageResult(
        image,
        filenameHint: filenameHint,
        saveToGallery: true,
        resolve: resolve,
        reject: reject
      )
    }
  }

  @objc(captureViewBitmap:filenameHint:saveToGallery:resolver:rejecter:)
  func captureViewBitmap(
    _ viewTag: NSNumber,
    filenameHint: String,
    saveToGallery: Bool,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      guard viewTag.intValue > 0, let targetView = self.bridge?.uiManager?.view(forReactTag: viewTag) else {
        reject("E_SNAPSHOT_VIEW", "视图尚未就绪", nil)
        return
      }
      guard let image = self.renderViewToImage(targetView) else {
        reject("E_SNAPSHOT_RENDER", "未能截取目标视图", nil)
        return
      }
      self.saveImageResult(
        image,
        filenameHint: filenameHint,
        saveToGallery: saveToGallery,
        resolve: resolve,
        reject: reject
      )
    }
  }

  private func thumbCacheDir() throws -> URL {
    let base = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first
      ?? URL(fileURLWithPath: NSTemporaryDirectory(), isDirectory: true)
    let dir = base.appendingPathComponent("yaya_video_thumbs", isDirectory: true)
    if !FileManager.default.fileExists(atPath: dir.path) {
      try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    }
    return dir
  }

  @objc(generateVideoThumbnail:resolver:rejecter:)
  func generateVideoThumbnail(
    _ videoUri: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let raw = videoUri.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !raw.isEmpty else {
      resolve("")
      return
    }
    DispatchQueue.global(qos: .userInitiated).async { [weak self] in
      guard let self else { return }
      do {
        let dir = try self.thumbCacheDir()
        let digest = SHA256.hash(data: Data(raw.utf8))
        let hashHex = digest.map { String(format: "%02x", $0) }.joined()
        let outUrl = dir.appendingPathComponent("\(hashHex).jpg")
        if FileManager.default.fileExists(atPath: outUrl.path) {
          resolve(outUrl.absoluteString)
          return
        }

        let assetUrl: URL?
        if raw.hasPrefix("file://") {
          assetUrl = URL(string: raw) ?? URL(fileURLWithPath: String(raw.dropFirst("file://".count)))
        } else if raw.hasPrefix("/") {
          assetUrl = URL(fileURLWithPath: raw)
        } else {
          assetUrl = URL(string: raw)
        }
        guard let url = assetUrl else {
          resolve("")
          return
        }
        if url.isFileURL && !FileManager.default.fileExists(atPath: url.path) {
          resolve("")
          return
        }

        var assetOptions: [String: Any]? = nil
        if !url.isFileURL {
          assetOptions = [
            "AVURLAssetHTTPHeaderFieldsKey": [
              "User-Agent": "PocketFans201807/7.1.0",
              "Referer": "https://h5.48.cn/",
            ]
          ]
        }
        let asset = AVURLAsset(url: url, options: assetOptions)
        let generator = AVAssetImageGenerator(asset: asset)
        generator.appliesPreferredTrackTransform = true
        generator.maximumSize = CGSize(width: 480, height: 480)
        generator.requestedTimeToleranceBefore = .zero
        generator.requestedTimeToleranceAfter = CMTime(seconds: 2.0, preferredTimescale: 600)

        let times = [0.1, 0.0, 0.5].map { CMTime(seconds: $0, preferredTimescale: 600) }
        self.extractFirstFrameAsync(generator: generator, candidateTimes: times) { [weak self] cgImage in
          guard let self, let cg = cgImage else {
            resolve("")
            return
          }
          DispatchQueue.global(qos: .userInitiated).async {
            do {
              let uiImage = UIImage(cgImage: cg)
              guard let jpeg = uiImage.jpegData(compressionQuality: 0.82) else {
                resolve("")
                return
              }
              try jpeg.write(to: outUrl, options: .atomic)
              self.pruneCacheDirectory(dir, maxFiles: 200, extensionFilter: "jpg")
              resolve(outUrl.absoluteString)
            } catch {
              resolve("")
            }
          }
        }
      } catch {
        resolve("")
      }
    }
  }

  private func extractFirstFrameAsync(
    generator: AVAssetImageGenerator,
    candidateTimes: [CMTime],
    completion: @escaping (CGImage?) -> Void
  ) {
    guard !candidateTimes.isEmpty else {
      completion(nil)
      return
    }
    let values = candidateTimes.map { NSValue(time: $0) }
    let stateLock = NSLock()
    var remaining = values.count
    var settled = false
    generator.generateCGImagesAsynchronously(forTimes: values) { _, image, _, result, _ in
      stateLock.lock()
      if settled {
        stateLock.unlock()
        return
      }
      if result == .succeeded, let image {
        settled = true
        stateLock.unlock()
        generator.cancelAllCGImageGeneration()
        completion(image)
        return
      }
      remaining -= 1
      let done = remaining <= 0
      if done {
        settled = true
      }
      stateLock.unlock()
      if done {
        completion(nil)
      }
    }
  }

  private func sha256Hex(_ input: String) -> String {
    let digest = SHA256.hash(data: Data(input.utf8))
    return digest.map { String(format: "%02x", $0) }.joined()
  }

  private func readImageDimensions(at fileURL: URL) -> (width: Int, height: Int)? {
    guard let source = CGImageSourceCreateWithURL(fileURL as CFURL, nil),
          let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
          let width = (props[kCGImagePropertyPixelWidth] as? NSNumber)?.intValue,
          let height = (props[kCGImagePropertyPixelHeight] as? NSNumber)?.intValue,
          width > 0,
          height > 0 else {
      return nil
    }
    return (width, height)
  }

  private func pruneCacheDirectory(_ dir: URL, maxFiles: Int, extensionFilter: String? = nil) {
    let fm = FileManager.default
    let keys: [URLResourceKey] = [.isRegularFileKey, .contentModificationDateKey]
    guard let urls = try? fm.contentsOfDirectory(
      at: dir,
      includingPropertiesForKeys: keys,
      options: [.skipsHiddenFiles]
    ) else {
      return
    }
    let files = urls.filter { url in
      if let ext = extensionFilter, url.pathExtension.lowercased() != ext {
        return false
      }
      let values = try? url.resourceValues(forKeys: Set(keys))
      return values?.isRegularFile == true
    }
    guard files.count > maxFiles else { return }
    let sorted = files.sorted { a, b in
      let da = (try? a.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate ?? .distantPast
      let db = (try? b.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate ?? .distantPast
      return da > db
    }
    for url in sorted.dropFirst(maxFiles) {
      try? fm.removeItem(at: url)
    }
  }

  @objc(extractVideoThumbnail:resolver:rejecter:)
  func extractVideoThumbnail(
    _ videoUrl: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter _reject: @escaping RCTPromiseRejectBlock
  ) {
    let trimmed = videoUrl.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty, let url = URL(string: trimmed) else {
      resolve(nil)
      return
    }
    DispatchQueue.global(qos: .userInitiated).async { [weak self] in
      guard let self else {
        resolve(nil)
        return
      }
      let fm = FileManager.default
      guard let baseDir = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
              ?? fm.urls(for: .cachesDirectory, in: .userDomainMask).first else {
        resolve(nil)
        return
      }
      var thumbDir = baseDir.appendingPathComponent("yaya_video_thumbs", isDirectory: true)
      try? fm.createDirectory(at: thumbDir, withIntermediateDirectories: true)
      var rv = URLResourceValues()
      rv.isExcludedFromBackup = true
      try? thumbDir.setResourceValues(rv)

      let fileURL = thumbDir.appendingPathComponent("\(self.sha256Hex(trimmed)).jpg")
      if fm.fileExists(atPath: fileURL.path),
         let dims = self.readImageDimensions(at: fileURL) {
        try? fm.setAttributes([.modificationDate: Date()], ofItemAtPath: fileURL.path)
        resolve(["uri": fileURL.absoluteString, "width": dims.width, "height": dims.height])
        return
      }

      var headers: [String: String] = [
        "User-Agent": "PocketFans201807/7.1.45 (iPhone; iOS 17.5; Scale/3.00)",
      ]
      if let host = url.host?.lowercased(),
         host == "48.cn" || host.hasSuffix(".48.cn") || host == "snh48.com" || host.hasSuffix(".snh48.com") {
        headers["Referer"] = "https://h5.48.cn/"
      }

      let asset = AVURLAsset(url: url, options: ["AVURLAssetHTTPHeaderFieldsKey": headers])
      let gen = AVAssetImageGenerator(asset: asset)
      gen.appliesPreferredTrackTransform = true
      gen.maximumSize = CGSize(width: 480, height: 480)
      gen.requestedTimeToleranceBefore = .positiveInfinity
      gen.requestedTimeToleranceAfter = .positiveInfinity
      let times = [CMTime.zero, CMTime(seconds: 0.1, preferredTimescale: 600)]
      self.extractFirstFrameAsync(generator: gen, candidateTimes: times) { [weak self] cgImage in
        guard let self, let cgImage else {
          resolve(nil)
          return
        }
        DispatchQueue.global(qos: .userInitiated).async {
          do {
            let uiImage = UIImage(cgImage: cgImage)
            guard let jpegData = uiImage.jpegData(compressionQuality: 0.82) else {
              resolve(nil)
              return
            }
            try jpegData.write(to: fileURL, options: .atomic)
            self.pruneCacheDirectory(thumbDir, maxFiles: 200, extensionFilter: "jpg")
            resolve([
              "uri": fileURL.absoluteString,
              "width": cgImage.width,
              "height": cgImage.height,
            ])
          } catch {
            resolve(nil)
          }
        }
      }
    }
  }
}
