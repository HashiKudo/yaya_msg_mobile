import Foundation
import React
import UIKit

@MainActor
final class NativeSegmentedControlView: UIView {
  private let segmented = UISegmentedControl()
  private var currentValues: [String] = []
  private var pendingSelectedIndex: Int = 0
  private var currentTheme: String = "light"
  private var currentTintHex: String = "#FF6F91"
  private var currentFontSize: CGFloat = 14
  private var isSyncingFromJS = false

  @objc var onSegmentChange: RCTDirectEventBlock?

  @objc var values: NSArray = [] {
    didSet {
      let next = values.compactMap { $0 as? String }
      applyValues(next)
    }
  }

  @objc var selectedIndex: NSInteger = 0 {
    didSet {
      pendingSelectedIndex = selectedIndex
      applySelectedIndex(selectedIndex)
    }
  }

  @objc var tintColorHex: NSString? {
    didSet {
      let next = (tintColorHex as String?) ?? "#FF6F91"
      if next != currentTintHex {
        currentTintHex = next
        applyAppearance()
      }
    }
  }

  @objc var theme: NSString? {
    didSet {
      let next = (theme as String?) ?? "light"
      if next != currentTheme {
        currentTheme = next
        applyAppearance()
      }
    }
  }

  @objc var fontSize: CGFloat = 14 {
    didSet {
      let clamped = max(11, min(20, fontSize))
      if abs(clamped - currentFontSize) > 0.1 {
        currentFontSize = clamped
        applyAppearance()
      }
    }
  }

  @objc var apportionWidths: Bool = false {
    didSet {
      if segmented.apportionsSegmentWidthsByContent != apportionWidths {
        segmented.apportionsSegmentWidthsByContent = apportionWidths
        setNeedsLayout()
      }
    }
  }

  override init(frame: CGRect) {
    super.init(frame: frame)
    backgroundColor = .clear
    clipsToBounds = false
    segmented.clipsToBounds = false
    segmented.addTarget(self, action: #selector(handleValueChanged), for: .valueChanged)
    addSubview(segmented)
    applyAppearance()
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    if segmented.frame != bounds {
      segmented.frame = bounds
    }
  }

  private static func parseHexColor(_ raw: String) -> UIColor {
    var hex = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    if hex.hasPrefix("#") { hex.removeFirst() }
    guard hex.count == 6 || hex.count == 8, let val = UInt64(hex, radix: 16) else {
      return UIColor(red: 1.0, green: 0.435, blue: 0.569, alpha: 1.0)
    }
    if hex.count == 6 {
      let r = CGFloat((val >> 16) & 0xFF) / 255.0
      let g = CGFloat((val >> 8) & 0xFF) / 255.0
      let b = CGFloat(val & 0xFF) / 255.0
      return UIColor(red: r, green: g, blue: b, alpha: 1.0)
    }
    let r = CGFloat((val >> 24) & 0xFF) / 255.0
    let g = CGFloat((val >> 16) & 0xFF) / 255.0
    let b = CGFloat((val >> 8) & 0xFF) / 255.0
    let a = CGFloat(val & 0xFF) / 255.0
    return UIColor(red: r, green: g, blue: b, alpha: a)
  }

  private func applyValues(_ next: [String]) {
    if next == currentValues && segmented.numberOfSegments == next.count {
      return
    }
    isSyncingFromJS = true
    defer { isSyncingFromJS = false }
    currentValues = next
    segmented.removeAllSegments()
    for (idx, title) in next.enumerated() {
      segmented.insertSegment(withTitle: title, at: idx, animated: false)
    }
    applySelectedIndex(pendingSelectedIndex)
    setNeedsLayout()
  }

  private func applySelectedIndex(_ idx: Int) {
    guard segmented.numberOfSegments > 0 else { return }
    let clamped = max(0, min(segmented.numberOfSegments - 1, idx))
    if segmented.selectedSegmentIndex == clamped { return }
    isSyncingFromJS = true
    defer { isSyncingFromJS = false }
    segmented.selectedSegmentIndex = clamped
  }

  private func applyAppearance() {
    let isDark = currentTheme == "dark"
    overrideUserInterfaceStyle = isDark ? .dark : .light
    segmented.overrideUserInterfaceStyle = isDark ? .dark : .light

    let tint = Self.parseHexColor(currentTintHex)
    tintColor = tint
    segmented.tintColor = tint

    let normalColor = isDark
      ? UIColor.white.withAlphaComponent(0.88)
      : UIColor.label.withAlphaComponent(0.88)
    let normalFont = UIFont.systemFont(ofSize: currentFontSize, weight: .semibold)
    let selectedFont = UIFont.systemFont(ofSize: currentFontSize, weight: .bold)

    segmented.setTitleTextAttributes(
      [.font: normalFont, .foregroundColor: normalColor],
      for: .normal
    )
    segmented.setTitleTextAttributes(
      [.font: selectedFont, .foregroundColor: tint],
      for: .selected
    )
  }

  @objc private func handleValueChanged() {
    guard !isSyncingFromJS else { return }
    let idx = segmented.selectedSegmentIndex
    guard idx >= 0 else { return }
    pendingSelectedIndex = idx
    let feedback = UISelectionFeedbackGenerator()
    feedback.selectionChanged()
    onSegmentChange?(["selectedIndex": idx])
  }
}

@objc(NativeSegmentedControlManager)
final class NativeSegmentedControlManager: RCTViewManager {
  override static func requiresMainQueueSetup() -> Bool {
    return true
  }

  override func view() -> UIView! {
    return NativeSegmentedControlView()
  }
}

/// Invisible helper view mounted inside a React Native Modal (`presentationStyle="formSheet"` / `"pageSheet"`)
/// to configure UIKit's native `UISheetPresentationController` with a content-fitted detent, native grabber,
/// and iOS 26/27 native Liquid Glass sheet chrome — with zero height jump.
@MainActor
final class NativeSheetDetentView: UIView {
  private var currentDetentHeight: CGFloat = 300
  private var currentTheme: String = "light"
  private var currentGrabberVisible: Bool = true
  private weak var configuredSheet: UISheetPresentationController?
  private var lastAppliedHeight: CGFloat = 0

  @objc var detentHeight: CGFloat = 300 {
    didSet {
      let clamped = max(180, detentHeight)
      if abs(clamped - currentDetentHeight) > 1 {
        currentDetentHeight = clamped
        applySheetConfig()
      }
    }
  }

  @objc var theme: NSString? {
    didSet {
      let next = (theme as String?) ?? "light"
      if next != currentTheme {
        currentTheme = next
        applySheetConfig()
      }
    }
  }

  @objc var grabberVisible: Bool = true {
    didSet {
      if grabberVisible != currentGrabberVisible {
        currentGrabberVisible = grabberVisible
        applySheetConfig()
      }
    }
  }

  override init(frame: CGRect) {
    super.init(frame: frame)
    isUserInteractionEnabled = false
    backgroundColor = .clear
    isHidden = true
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  override func didMoveToSuperview() {
    super.didMoveToSuperview()
    applySheetConfig()
  }

  override func willMove(toWindow newWindow: UIWindow?) {
    super.willMove(toWindow: newWindow)
    if newWindow != nil {
      applySheetConfig()
    }
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil {
      applySheetConfig()
    }
  }

  private func enclosingModalViewController() -> UIViewController? {
    var responder: UIResponder? = next
    while let cur = responder {
      if let vc = cur as? UIViewController {
        let cls = String(describing: type(of: vc))
        if vc.presentingViewController != nil || cls.contains("Modal") {
          return vc
        }
        return nil
      }
      responder = cur.next
    }
    return nil
  }

  private func applySheetConfig() {
    guard let vc = enclosingModalViewController() else { return }
    let isDark = currentTheme == "dark"
    vc.overrideUserInterfaceStyle = isDark ? .dark : .light
    if #available(iOS 26.0, *) {
      vc.view.backgroundColor = .clear
    } else {
      vc.view.backgroundColor = isDark
        ? UIColor(red: 0.11, green: 0.11, blue: 0.13, alpha: 1.0)
        : UIColor.systemBackground
    }

    let targetH = max(180, currentDetentHeight)
    vc.preferredContentSize = CGSize(width: 440, height: targetH)

    guard let sheet = vc.sheetPresentationController else { return }
    sheet.prefersGrabberVisible = currentGrabberVisible
    sheet.prefersScrollingExpandsWhenScrolledToEdge = false
    sheet.prefersEdgeAttachedInCompactHeight = true
    sheet.widthFollowsPreferredContentSizeWhenEdgeAttached = true

    if #available(iOS 16.0, *) {
      let detentId = UISheetPresentationController.Detent.Identifier("yaya_compact_sheet")
      let customDetent = UISheetPresentationController.Detent.custom(identifier: detentId) { ctx in
        min(targetH, ctx.maximumDetentValue)
      }
      if configuredSheet === sheet {
        if abs(lastAppliedHeight - targetH) > 2 {
          lastAppliedHeight = targetH
          sheet.animateChanges {
            sheet.detents = [customDetent]
          }
        }
      } else {
        configuredSheet = sheet
        lastAppliedHeight = targetH
        sheet.detents = [customDetent]
        sheet.selectedDetentIdentifier = detentId
      }
    } else {
      sheet.detents = [.medium()]
    }
  }
}

@objc(NativeSheetDetentManager)
final class NativeSheetDetentManager: RCTViewManager {
  override static func requiresMainQueueSetup() -> Bool {
    return true
  }

  override func view() -> UIView! {
    return NativeSheetDetentView()
  }
}
