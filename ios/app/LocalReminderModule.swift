import Foundation
import React
import UserNotifications

@objc(LocalReminder)
final class LocalReminderModule: NSObject {
  private static let idPrefix = "yaya_flip_reminder_"

  @objc static func requiresMainQueueSetup() -> Bool {
    return false
  }

  private func notificationId(for rawId: String) -> String {
    let trimmed = rawId.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.hasPrefix(Self.idPrefix) { return trimmed }
    return Self.idPrefix + trimmed
  }

  @objc(scheduleReminder:triggerAtMs:title:body:resolver:rejecter:)
  func scheduleReminder(
    _ id: String,
    triggerAtMs: Double,
    title: String,
    body: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let cleanId = id.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !cleanId.isEmpty else {
      resolve(false)
      return
    }
    let delaySec = (triggerAtMs / 1000.0) - Date().timeIntervalSince1970
    guard delaySec > 1.0 else {
      resolve(false)
      return
    }

    let center = UNUserNotificationCenter.current()
    center.getNotificationSettings { settings in
      let enqueue = {
        let content = UNMutableNotificationContent()
        content.title = title.isEmpty ? "翻牌到期提醒" : title
        content.body = body
        content.sound = .default

        let trigger = UNTimeIntervalNotificationTrigger(
          timeInterval: max(1.0, delaySec),
          repeats: false
        )
        let reqId = self.notificationId(for: cleanId)
        center.removePendingNotificationRequests(withIdentifiers: [reqId])
        let req = UNNotificationRequest(identifier: reqId, content: content, trigger: trigger)
        center.add(req) { error in
          if let error {
            reject("E_REMINDER_SCHEDULE", error.localizedDescription, error)
          } else {
            resolve(true)
          }
        }
      }

      switch settings.authorizationStatus {
      case .authorized, .provisional, .ephemeral:
        enqueue()
      case .notDetermined:
        center.requestAuthorization(options: [.alert, .sound, .badge]) { granted, _ in
          if granted {
            enqueue()
          } else {
            resolve(false)
          }
        }
      default:
        resolve(false)
      }
    }
  }

  @objc(cancelReminder:resolver:rejecter:)
  func cancelReminder(
    _ id: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let cleanId = id.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !cleanId.isEmpty else {
      resolve(true)
      return
    }
    let reqId = notificationId(for: cleanId)
    let center = UNUserNotificationCenter.current()
    center.removePendingNotificationRequests(withIdentifiers: [reqId])
    center.removeDeliveredNotifications(withIdentifiers: [reqId])
    resolve(true)
  }

  @objc(cancelAllReminders:rejecter:)
  func cancelAllReminders(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let center = UNUserNotificationCenter.current()
    center.getPendingNotificationRequests { requests in
      let ids = requests
        .map { $0.identifier }
        .filter { $0.hasPrefix(Self.idPrefix) }
      if !ids.isEmpty {
        center.removePendingNotificationRequests(withIdentifiers: ids)
      }
      center.getDeliveredNotifications { delivered in
        let deliveredIds = delivered
          .map { $0.request.identifier }
          .filter { $0.hasPrefix(Self.idPrefix) }
        if !deliveredIds.isEmpty {
          center.removeDeliveredNotifications(withIdentifiers: deliveredIds)
        }
        resolve(true)
      }
    }
  }
}
