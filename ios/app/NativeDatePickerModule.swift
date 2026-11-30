import Foundation
import React
import UIKit

@objc(NativeDatePicker)
final class NativeDatePickerModule: NSObject, UIAdaptivePresentationControllerDelegate {
  private var activeResolve: RCTPromiseResolveBlock?
  private weak var activePicker: UIDatePicker?
  private weak var activeNav: UINavigationController?

  @objc
  static func requiresMainQueueSetup() -> Bool {
    return true
  }

  private static func ymdFormatter() -> DateFormatter {
    let f = DateFormatter()
    f.calendar = Calendar(identifier: .gregorian)
    f.locale = Locale(identifier: "en_US_POSIX")
    f.dateFormat = "yyyy-MM-dd"
    return f
  }

  private func finish(with value: Any?) {
    guard let resolve = activeResolve else { return }
    activeResolve = nil
    activePicker = nil
    activeNav = nil
    resolve(value)
  }

  @objc(open:resolver:rejecter:)
  func open(
    _ initialYmd: String?,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async { [weak self] in
      guard let self = self else {
        resolve(NSNull())
        return
      }
      if self.activeResolve != nil {
        self.finish(with: NSNull())
      }

      guard let presenter = Self.topViewController() else {
        reject("NO_PRESENTER", "Unable to locate root view controller", nil)
        return
      }

      self.activeResolve = resolve

      let vc = UIViewController()
      vc.view.backgroundColor = .systemBackground
      vc.title = "选择日期"

      let picker = UIDatePicker()
      picker.datePickerMode = .date
      picker.preferredDatePickerStyle = .inline
      picker.locale = Locale.current
      picker.maximumDate = Date()
      picker.tintColor = UIColor(red: 1.0, green: 0.435, blue: 0.569, alpha: 1.0)
      if let raw = initialYmd, !raw.isEmpty, let parsed = Self.ymdFormatter().date(from: raw) {
        picker.date = parsed
      }
      picker.translatesAutoresizingMaskIntoConstraints = false
      vc.view.addSubview(picker)
      NSLayoutConstraint.activate([
        picker.topAnchor.constraint(equalTo: vc.view.safeAreaLayoutGuide.topAnchor, constant: 4),
        picker.leadingAnchor.constraint(equalTo: vc.view.safeAreaLayoutGuide.leadingAnchor, constant: 12),
        picker.trailingAnchor.constraint(equalTo: vc.view.safeAreaLayoutGuide.trailingAnchor, constant: -12),
      ])
      self.activePicker = picker

      let cancelBtn = UIBarButtonItem(
        title: "取消",
        style: .plain,
        target: self,
        action: #selector(self.handleCancel)
      )
      let todayBtn = UIBarButtonItem(
        title: "今天",
        style: .plain,
        target: self,
        action: #selector(self.handleToday)
      )
      let doneBtn = UIBarButtonItem(
        title: "确定",
        style: .done,
        target: self,
        action: #selector(self.handleConfirm)
      )
      doneBtn.tintColor = UIColor(red: 1.0, green: 0.435, blue: 0.569, alpha: 1.0)
      vc.navigationItem.leftBarButtonItem = cancelBtn
      vc.navigationItem.rightBarButtonItems = [doneBtn, todayBtn]

      let nav = UINavigationController(rootViewController: vc)
      nav.presentationController?.delegate = self
      if let sheet = nav.sheetPresentationController {
        sheet.detents = [.medium(), .large()]
        sheet.prefersGrabberVisible = true
        sheet.preferredCornerRadius = 28
      }
      self.activeNav = nav
      presenter.present(nav, animated: true)
    }
  }

  @objc private func handleCancel() {
    activeNav?.dismiss(animated: true) { [weak self] in
      self?.finish(with: NSNull())
    }
  }

  @objc private func handleToday() {
    let today = Self.ymdFormatter().string(from: Date())
    activeNav?.dismiss(animated: true) { [weak self] in
      self?.finish(with: today)
    }
  }

  @objc private func handleConfirm() {
    let date = activePicker?.date ?? Date()
    let formatted = Self.ymdFormatter().string(from: date)
    activeNav?.dismiss(animated: true) { [weak self] in
      self?.finish(with: formatted)
    }
  }

  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
    finish(with: NSNull())
  }

  private static func topViewController() -> UIViewController? {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    let window =
      scenes.first(where: { $0.activationState == .foregroundActive })?.windows.first(where: { $0.isKeyWindow })
      ?? scenes.flatMap(\.windows).first(where: { $0.isKeyWindow })
      ?? scenes.flatMap(\.windows).first
    var current = window?.rootViewController
    while let presented = current?.presentedViewController {
      current = presented
    }
    return current
  }
}
