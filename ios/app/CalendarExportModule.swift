import EventKit
import EventKitUI
import Foundation
import React
import UIKit

@objc(CalendarExport)
final class CalendarExportModule: NSObject, EKEventEditViewDelegate {
  private lazy var eventStore = EKEventStore()
  private var pendingResolve: RCTPromiseResolveBlock?
  private var pendingReject: RCTPromiseRejectBlock?

  @objc static func requiresMainQueueSetup() -> Bool {
    return false
  }

  @objc(insertEvent:startMs:endMs:location:description:allDay:resolver:rejecter:)
  func insertEvent(
    _ title: String,
    startMs: Double,
    endMs: Double,
    location: String,
    description: String,
    allDay: Bool,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let cleanTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !cleanTitle.isEmpty, startMs > 0 else {
      reject("E_CALENDAR_PARAM", "日程标题或时间无效", nil)
      return
    }

    let requestAccess: (@escaping (Bool, Error?) -> Void) -> Void = { completion in
      if #available(iOS 17.0, *) {
        self.eventStore.requestWriteOnlyAccessToEvents(completion: completion)
      } else {
        self.eventStore.requestAccess(to: .event, completion: completion)
      }
    }

    requestAccess { [weak self] granted, error in
      DispatchQueue.main.async {
        guard let self else { return }
        if let error {
          reject("E_CALENDAR_PERMISSION", error.localizedDescription, error)
          return
        }
        guard granted else {
          reject("E_CALENDAR_DENIED", "未授予系统日历写入权限，请在系统设置中开启", nil)
          return
        }
        guard let presenter = Self.topViewController() else {
          reject("E_CALENDAR_UI", "无法获取当前界面控制器", nil)
          return
        }

        if let prevResolve = self.pendingResolve {
          self.pendingResolve = nil
          self.pendingReject = nil
          prevResolve(false)
        }

        let event = EKEvent(eventStore: self.eventStore)
        event.title = cleanTitle
        let startDate = Date(timeIntervalSince1970: startMs / 1000.0)
        let rawEndMs = endMs > startMs ? endMs : startMs + 2 * 60 * 60 * 1000
        let endDate = Date(timeIntervalSince1970: rawEndMs / 1000.0)
        event.startDate = startDate
        event.endDate = allDay ? max(startDate, endDate) : max(startDate.addingTimeInterval(60), endDate)
        event.isAllDay = allDay
        let cleanLoc = location.trimmingCharacters(in: .whitespacesAndNewlines)
        if !cleanLoc.isEmpty { event.location = cleanLoc }
        let cleanNotes = description.trimmingCharacters(in: .whitespacesAndNewlines)
        if !cleanNotes.isEmpty { event.notes = cleanNotes }
        event.calendar = self.eventStore.defaultCalendarForNewEvents

        let editor = EKEventEditViewController()
        editor.eventStore = self.eventStore
        editor.event = event
        editor.editViewDelegate = self

        self.pendingResolve = resolve
        self.pendingReject = reject
        presenter.present(editor, animated: true)
      }
    }
  }

  func eventEditViewController(
    _ controller: EKEventEditViewController,
    didCompleteWith action: EKEventEditViewAction
  ) {
    controller.dismiss(animated: true) { [weak self] in
      guard let self else { return }
      let res = self.pendingResolve
      self.pendingResolve = nil
      self.pendingReject = nil
      res?(action == .saved)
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
