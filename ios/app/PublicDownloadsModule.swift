import Foundation
import React
import UIKit

@objc(PublicDownloads)
final class PublicDownloadsModule: NSObject {
  private let ioQueue = DispatchQueue(label: "com.yk1z.yayamsg.downloads", qos: .utility)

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

  private func resolveAppPrivateFile(_ sourceUri: String) throws -> URL {
    let url: URL
    if sourceUri.hasPrefix("file://"), let parsed = URL(string: sourceUri) {
      url = parsed.standardizedFileURL
    } else if !sourceUri.contains("://") {
      url = URL(fileURLWithPath: sourceUri).standardizedFileURL
    } else {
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
    let name = (value ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    guard !name.isEmpty, name.count <= 128 else {
      throw NSError(domain: "PublicDownloads", code: -4, userInfo: [NSLocalizedDescriptionKey: "文件名无效"])
    }
    if name == "." || name == ".." || name.contains("/") || name.contains("\\") || name.contains("\0") {
      throw NSError(domain: "PublicDownloads", code: -5, userInfo: [NSLocalizedDescriptionKey: "文件名不能包含路径分隔符"])
    }
    return name
  }

  private func isOwnDownloadURL(_ url: URL) -> Bool {
    guard url.isFileURL, let dir = try? publicDownloadsDir().resolvingSymlinksInPath().path else {
      return false
    }
    let path = url.resolvingSymlinksInPath().path
    return path.hasPrefix(dir + "/")
  }

  @objc(saveToDownloads:filename:mimeType:resolver:rejecter:)
  func saveToDownloads(
    _ sourceUri: String,
    filename: String,
    mimeType: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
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
      guard let url = URL(string: uri), self.isOwnDownloadURL(url) else {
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
    guard let url = URL(string: uri), isOwnDownloadURL(url),
          FileManager.default.fileExists(atPath: url.path)
    else {
      reject("PUBLIC_DOWNLOAD_OPEN_FAILED", "只能打开本 App 导出的下载文件", nil)
      return
    }
    DispatchQueue.main.async {
      guard let presenter = Self.topViewController() else {
        reject("PUBLIC_DOWNLOAD_OPEN_FAILED", "无法获取当前界面控制器", nil)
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
