import Foundation
import QuickLook
import React
import UIKit

private final class QuickLookPreviewHelper: NSObject, QLPreviewControllerDataSource, QLPreviewControllerDelegate {
  let previewItem: NSURL
  private let onDismiss: () -> Void

  init(fileURL: URL, onDismiss: @escaping () -> Void) {
    self.previewItem = fileURL as NSURL
    self.onDismiss = onDismiss
    super.init()
  }

  func numberOfPreviewItems(in controller: QLPreviewController) -> Int {
    return 1
  }

  func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
    return previewItem
  }

  func previewControllerDidDismiss(_ controller: QLPreviewController) {
    onDismiss()
  }
}

@objc(PublicDownloads)
final class PublicDownloadsModule: NSObject {
  private let ioQueue = DispatchQueue(label: "com.yk1z.yayamsg.downloads", qos: .utility)
  private var activePreviewHelpers: [ObjectIdentifier: QuickLookPreviewHelper] = [:]

  @objc static func requiresMainQueueSetup() -> Bool {
    return false
  }

  private func publicDownloadsDir() throws -> URL {
    guard let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first else {
      throw NSError(domain: "PublicDownloads", code: -1, userInfo: [NSLocalizedDescriptionKey: "无法访问文档目录"])
    }
    let dir = docs.appendingPathComponent("牙牙消息", isDirectory: true)
    if !FileManager.default.fileExists(atPath: dir.path) {
      try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    }
    return dir
  }

  private func legacyDownloadsDir() -> URL? {
    guard let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first else {
      return nil
    }
    return docs.appendingPathComponent("Downloads", isDirectory: true)
  }

  private func parseFileURL(_ raw: String) -> URL? {
    let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty else { return nil }
    if trimmed.hasPrefix("file://") {
      if let url = URL(string: trimmed), url.isFileURL {
        return url.standardizedFileURL
      }
      let rawPath = String(trimmed.dropFirst("file://".count))
      let decoded = rawPath.removingPercentEncoding ?? rawPath
      return URL(fileURLWithPath: decoded).standardizedFileURL
    }
    if !trimmed.contains("://") {
      return URL(fileURLWithPath: trimmed).standardizedFileURL
    }
    return nil
  }

  /// Resolves an exported download URI, transparently migrating stale iOS sandbox container UUIDs
  /// across app upgrades when the file still resides in `Documents/牙牙消息` or `Documents/Downloads`.
  private func resolveExportedDownloadURL(_ raw: String) -> URL? {
    guard let parsed = parseFileURL(raw) else { return nil }
    let fm = FileManager.default
    if fm.fileExists(atPath: parsed.path) {
      return parsed
    }
    let parent = parsed.deletingLastPathComponent()
    let grandParent = parent.deletingLastPathComponent()
    let parentName = parent.lastPathComponent
    if grandParent.lastPathComponent == "Documents" && (parentName == "牙牙消息" || parentName == "Downloads") {
      let fileName = parsed.lastPathComponent
      if !fileName.isEmpty && fileName != "/" && fileName != "." && fileName != ".." {
        if let currentDir = try? publicDownloadsDir() {
          let migrated = currentDir.appendingPathComponent(fileName).standardizedFileURL
          if fm.fileExists(atPath: migrated.path) {
            return migrated
          }
        }
        if let legacyDir = legacyDownloadsDir() {
          let migratedLegacy = legacyDir.appendingPathComponent(fileName).standardizedFileURL
          if fm.fileExists(atPath: migratedLegacy.path) {
            return migratedLegacy
          }
        }
      }
    }
    return parsed
  }

  private func resolveAppPrivateFile(_ sourceUri: String) throws -> URL {
    guard let url = parseFileURL(sourceUri) else {
      throw NSError(domain: "PublicDownloads", code: -2, userInfo: [NSLocalizedDescriptionKey: "下载文件尚未保存到本地"])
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
    guard allowed else {
      throw NSError(domain: "PublicDownloads", code: -3, userInfo: [NSLocalizedDescriptionKey: "不允许导出 App 私有目录之外的文件"])
    }
    return resolved
  }

  private func sanitizeDownloadName(_ value: String?) throws -> String {
    let raw = (value ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let name = raw.replacingOccurrences(of: #"[/\\:*?"<>|\0]"#, with: "_", options: .regularExpression)
    guard !name.isEmpty, name.count <= 128 else {
      throw NSError(domain: "PublicDownloads", code: -4, userInfo: [NSLocalizedDescriptionKey: "文件名无效"])
    }
    if name == "." || name == ".." {
      throw NSError(domain: "PublicDownloads", code: -5, userInfo: [NSLocalizedDescriptionKey: "文件名无效"])
    }
    return name
  }

  private func isOwnDownloadURL(_ url: URL) -> Bool {
    guard url.isFileURL else { return false }
    let path = url.resolvingSymlinksInPath().path
    if let dir = try? publicDownloadsDir().resolvingSymlinksInPath().path,
       path.hasPrefix(dir + "/") {
      return true
    }
    if let legacy = legacyDownloadsDir()?.resolvingSymlinksInPath().path,
       path.hasPrefix(legacy + "/") {
      return true
    }
    return false
  }

  @objc(saveToDownloads:filename:mimeType:resolver:rejecter:)
  func saveToDownloads(
    _ sourceUri: String,
    filename: String,
    mimeType: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    // Serial ioQueue guarantees concurrent exports never race on filename collision checks or copyItem.
    ioQueue.async {
      do {
        let safeName = try self.sanitizeDownloadName(filename)
        let source = try self.resolveAppPrivateFile(sourceUri)
        let attrs = try FileManager.default.attributesOfItem(atPath: source.path)
        let size = (attrs[.size] as? NSNumber)?.int64Value ?? 0
        guard size > 0 else {
          throw NSError(domain: "PublicDownloads", code: -6, userInfo: [NSLocalizedDescriptionKey: "下载文件不存在或为空"])
        }

        let dir = try self.publicDownloadsDir()
        var dest = dir.appendingPathComponent(safeName)
        if source.standardizedFileURL == dest.standardizedFileURL {
          resolve(dest.absoluteString)
          return
        }
        if FileManager.default.fileExists(atPath: dest.path) {
          let base = (safeName as NSString).deletingPathExtension
          let ext = (safeName as NSString).pathExtension
          var counter = 1
          while FileManager.default.fileExists(atPath: dest.path) && counter < 999 {
            let candidate = ext.isEmpty ? "\(base)_\(counter)" : "\(base)_\(counter).\(ext)"
            dest = dir.appendingPathComponent(candidate)
            counter += 1
          }
        }
        try FileManager.default.copyItem(at: source, to: dest)
        resolve(dest.absoluteString)
      } catch {
        reject("PUBLIC_DOWNLOADS_FAILED", error.localizedDescription, error)
      }
    }
  }

  @objc(deletePublicDownload:resolver:rejecter:)
  func deletePublicDownload(
    _ uri: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    ioQueue.async {
      guard let url = self.resolveExportedDownloadURL(uri), self.isOwnDownloadURL(url) else {
        reject("PUBLIC_DOWNLOAD_DELETE_FAILED", "只能删除本 App 导出的下载文件", nil)
        return
      }
      do {
        if FileManager.default.fileExists(atPath: url.path) {
          try FileManager.default.removeItem(at: url)
          resolve(true)
        } else {
          resolve(false)
        }
      } catch {
        reject("PUBLIC_DOWNLOAD_DELETE_FAILED", error.localizedDescription, error)
      }
    }
  }

  @objc(openPublicDownload:mimeType:resolver:rejecter:)
  func openPublicDownload(
    _ uri: String,
    mimeType: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    guard let url = resolveExportedDownloadURL(uri),
          isOwnDownloadURL(url),
          FileManager.default.fileExists(atPath: url.path)
    else {
      reject("PUBLIC_DOWNLOAD_OPEN_FAILED", "只能打开本 App 导出的下载文件", nil)
      return
    }
    DispatchQueue.main.async { [weak self] in
      guard let self else {
        reject("PUBLIC_DOWNLOAD_OPEN_FAILED", "模块已销毁", nil)
        return
      }
      guard let presenter = Self.topViewController() else {
        reject("PUBLIC_DOWNLOAD_OPEN_FAILED", "无法获取当前界面控制器", nil)
        return
      }
      if QLPreviewController.canPreview(url as QLPreviewItem) {
        let preview = QLPreviewController()
        let key = ObjectIdentifier(preview)
        let helper = QuickLookPreviewHelper(fileURL: url) { [weak self] in
          self?.activePreviewHelpers.removeValue(forKey: key)
        }
        self.activePreviewHelpers[key] = helper
        preview.dataSource = helper
        preview.delegate = helper
        presenter.present(preview, animated: true) {
          resolve(true)
        }
        return
      }

      let activity = UIActivityViewController(activityItems: [url], applicationActivities: nil)
      if let pop = activity.popoverPresentationController {
        pop.sourceView = presenter.view
        pop.sourceRect = CGRect(
          x: presenter.view.bounds.midX,
          y: presenter.view.bounds.midY,
          width: 1,
          height: 1
        )
        pop.permittedArrowDirections = []
      }
      presenter.present(activity, animated: true)
      resolve(true)
    }
  }

  @MainActor
  private static func topViewController() -> UIViewController? {
    for scene in UIApplication.shared.connectedScenes {
      guard let ws = scene as? UIWindowScene else { continue }
      let win = ws.windows.first(where: { $0.isKeyWindow }) ?? ws.windows.first
      guard var top = win?.rootViewController else { continue }
      while let next = top.presentedViewController {
        top = next
      }
      return top
    }
    return nil
  }
}
