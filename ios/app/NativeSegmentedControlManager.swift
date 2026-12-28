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

private func mapIconNameToSFSymbol(_ rawName: String?) -> String? {
  guard let raw = rawName?.trimmingCharacters(in: .whitespacesAndNewlines), !raw.isEmpty else {
    return nil
  }
  if raw.hasPrefix("sf:") {
    let trimmed = String(raw.dropFirst(3))
    return trimmed.isEmpty ? nil : trimmed
  }
  switch raw {
  case "dots-horizontal", "dots-vertical": return "ellipsis"
  case "magnify": return "magnifyingglass"
  case "folder-outline", "folder-multiple-outline", "folder-account-outline", "folder": return "folder"
  case "folder-plus-outline": return "folder.badge.plus"
  case "folder-cog-outline", "folder-cog": return "folder.badge.gearshape"
  case "trash-can-outline", "delete-outline", "delete": return "trash"
  case "heart": return "heart.fill"
  case "heart-outline": return "heart"
  case "heart-multiple-outline": return "heart.circle"
  case "filter-variant", "filter-outline", "filter-off-outline", "tune-variant", "tune": return "line.3.horizontal.decrease.circle"
  case "format-list-bulleted", "format-list-bulleted-type": return "list.bullet"
  case "format-list-checks", "checkbox-multiple-marked-outline": return "checklist"
  case "account-group-outline", "account-group", "account-multiple-outline": return "person.3"
  case "account-outline", "account-circle-outline", "account": return "person.circle"
  case "account-plus-outline", "account-plus": return "person.badge.plus"
  case "account-search-outline": return "person.crop.circle.badge.magnifyingglass"
  case "account-key-outline": return "person.badge.key"
  case "message-text-outline", "chat-outline", "message-outline", "chat-processing-outline", "chat-processing", "message-processing-outline": return "text.bubble"
  case "comment-question-outline", "comment-question", "help-circle-outline": return "questionmark.bubble"
  case "image-outline", "image-multiple-outline", "image": return "photo"
  case "video-outline", "play-circle-outline", "video": return "video"
  case "video-off-outline": return "video.slash"
  case "microphone-outline", "microphone": return "mic"
  case "text-to-speech": return "waveform"
  case "music-note", "music-note-outline", "music", "music-off", "music-note-off-outline": return "music.note"
  case "album": return "square.stack"
  case "playlist-music-outline", "playlist-play", "playlist-plus": return "music.note.list"
  case "calendar-outline", "calendar-month-outline", "calendar-plus", "calendar-clock", "calendar-blank-outline", "calendar": return "calendar"
  case "clock-outline", "timer-outline", "timer-sand", "clock-check-outline": return "clock"
  case "timer-off-outline": return "timer"
  case "bell-outline", "bell-ring-outline", "bell": return "bell"
  case "bell-ring": return "bell.badge"
  case "bell-off-outline": return "bell.slash"
  case "star-outline": return "star"
  case "star": return "star.fill"
  case "pin-outline", "pin": return "pin"
  case "pin-off-outline": return "pin.slash"
  case "share-variant-outline", "share-outline", "export-variant", "file-export-outline", "share": return "square.and.arrow.up"
  case "send-outline", "send": return "paperplane"
  case "download-outline", "tray-arrow-down", "download": return "arrow.down.circle"
  case "content-copy": return "doc.on.doc"
  case "refresh", "sync": return "arrow.clockwise"
  case "cog-outline", "cog": return "gearshape"
  case "translate", "web": return "globe"
  case "check", "check-circle-outline": return "checkmark"
  case "check-all": return "checkmark.circle"
  case "close", "close-circle-outline": return "xmark"
  case "plus", "plus-circle-outline": return "plus"
  case "pencil-outline", "pencil": return "pencil"
  case "eye-outline", "eye": return "eye"
  case "eye-off-outline": return "eye.slash"
  case "gift-outline", "gift": return "gift"
  case "trophy-outline", "crown-outline": return "trophy"
  case "radio", "broadcast", "access-point": return "dot.radiowaves.left.and.right"
  case "broadcast-off": return "antenna.radiowaves.left.and.right.slash"
  case "swap-horizontal": return "arrow.left.arrow.right"
  case "history": return "clock.arrow.circlepath"
  case "bookmark-outline": return "bookmark"
  case "bookmark": return "bookmark.fill"
  case "information-outline": return "info.circle"
  case "shield-outline", "shield-check-outline": return "shield"
  case "lock-outline": return "lock"
  case "logout": return "rectangle.portrait.and.arrow.right"
  case "broom", "eraser", "sparkles", "auto-fix": return "sparkles"
  case "sort", "sort-variant": return "arrow.up.arrow.down"
  case "arrow-up": return "arrow.up"
  case "arrow-down": return "arrow.down"
  case "view-grid-outline": return "square.grid.2x2"
  case "card-text-outline", "text-box-outline", "file-document-outline": return "doc.text"
  case "emoticon-outline": return "face.smiling"
  case "fire": return "flame"
  case "cancel", "block-helper": return "nosign"
  case "moon-waning-crescent", "weather-night": return "moon"
  case "white-balance-sunny": return "sun.max"
  case "cellphone": return "iphone"
  case "link-variant": return "link"
  case "open-in-new": return "arrow.up.right.square"
  case "volume-high": return "speaker.wave.2"
  case "volume-off": return "speaker.slash"
  case "subtitles-outline", "comment-text-outline": return "captions.bubble"
  case "speedometer": return "gauge.medium"
  case "palette-outline": return "paintpalette"
  case "database-outline": return "externaldrive"
  case "cloud-outline", "cloud-sync-outline": return "icloud"
  case "hand-wave-outline": return "hand.wave"
  case "ticket-outline", "ticket-confirmation-outline": return "ticket"
  case "map-marker-outline": return "mappin.and.ellipse"
  case "chart-bar", "chart-line": return "chart.bar"
  case "alert-circle-outline": return "exclamationmark.circle"
  case "bullhorn-outline": return "megaphone"
  case "cards-outline", "card-multiple-outline": return "rectangle.stack"
  case "tag-outline", "label-outline": return "tag"
  case "chevron-down": return "chevron.down"
  case "chevron-right": return "chevron.right"
  default:
    return raw
  }
}

@MainActor
final class NativeLiquidMenuTriggerView: UIButton {
  private var currentMenuTitle: String = ""
  private var currentItems: NSArray = []
  private var currentTheme: String = ""
  private var isMenuDisabled: Bool = false
  private var isNativeGlassEnabled: Bool = false
  private var currentGlassCornerRadius: CGFloat = -1
  private var currentGlassTintColor: UIColor?
  private var legacyBlurBackground: UIVisualEffectView?
  private var isMenuPresented: Bool = false
  private var menuSelectedInSession: Bool = false
  private var sizeChangedDuringMenu: Bool = false
  private var menuSessionToken: Int = 0
  private weak var activeMenuConfiguration: UIContextMenuConfiguration?
  private var lastBoundsSize: CGSize = .zero

  @objc var onSelectItem: RCTDirectEventBlock?

  @objc var menuTitle: NSString? {
    didSet {
      let next = (menuTitle as String?) ?? ""
      if next != currentMenuTitle {
        currentMenuTitle = next
        rebuildMenu()
      }
    }
  }

  @objc var items: NSArray = [] {
    didSet {
      currentItems = items
      rebuildMenu()
    }
  }

  @objc var theme: NSString? {
    didSet {
      let next = (theme as String?) ?? ""
      if next != currentTheme {
        currentTheme = next
        applyTheme()
      }
    }
  }

  @objc var disabled: Bool = false {
    didSet {
      isMenuDisabled = disabled
      updateEnabledState()
    }
  }

  @objc var nativeGlass: Bool = false {
    didSet {
      if nativeGlass != isNativeGlassEnabled {
        isNativeGlassEnabled = nativeGlass
        applyGlassConfiguration()
      }
    }
  }

  @objc var glassCornerRadius: CGFloat = -1 {
    didSet {
      if abs(glassCornerRadius - currentGlassCornerRadius) > 0.5 {
        currentGlassCornerRadius = glassCornerRadius
        if isNativeGlassEnabled {
          applyGlassConfiguration()
        }
      }
    }
  }

  @objc var glassTintColor: UIColor? {
    didSet {
      if currentGlassTintColor != glassTintColor {
        currentGlassTintColor = glassTintColor
        if isNativeGlassEnabled {
          applyGlassConfiguration()
        }
      }
    }
  }

  private var usesNativeGlassConfig: Bool {
    if #available(iOS 26.0, *) {
      return isNativeGlassEnabled
    }
    return false
  }

  override var isHighlighted: Bool {
    didSet {
      if !usesNativeGlassConfig && isHighlighted {
        super.isHighlighted = false
      }
    }
  }

  override var isSelected: Bool {
    didSet {
      if !usesNativeGlassConfig && isSelected {
        super.isSelected = false
      }
    }
  }

  override init(frame: CGRect) {
    super.init(frame: frame)
    configureButton()
  }

  required init?(coder: NSCoder) {
    super.init(coder: coder)
    configureButton()
  }

  private func configureButton() {
    backgroundColor = .clear
    isOpaque = false
    clipsToBounds = false
    isPointerInteractionEnabled = false
    setTitle(nil, for: .normal)
    setImage(nil, for: .normal)
    if #available(iOS 14.0, *) {
      showsMenuAsPrimaryAction = true
    }
    if #available(iOS 15.0, *) {
      changesSelectionAsPrimaryAction = false
    }
    if #available(iOS 16.0, *) {
      preferredMenuElementOrder = .fixed
    }
  }

  private func bringReactSubviewsToFront() {
    guard let lastSystemIdx = subviews.lastIndex(where: {
      !NSStringFromClass(type(of: $0)).hasPrefix("RCT")
    }) else {
      return
    }
    for (idx, sub) in subviews.enumerated() where idx < lastSystemIdx {
      if NSStringFromClass(type(of: sub)).hasPrefix("RCT") {
        bringSubviewToFront(sub)
      }
    }
  }

  private func applyGlassConfiguration() {
    if #available(iOS 26.0, *) {
      if isNativeGlassEnabled {
        legacyBlurBackground?.removeFromSuperview()
        legacyBlurBackground = nil
        var config = UIButton.Configuration.glass()
        config.contentInsets = .zero
        if currentGlassCornerRadius > 0 {
          config.cornerStyle = .fixed
          config.background.cornerRadius = currentGlassCornerRadius
        } else {
          config.cornerStyle = .capsule
        }
        if let tint = currentGlassTintColor {
          config.baseBackgroundColor = tint
        }
        configuration = config
        configurationUpdateHandler = nil
        bringReactSubviewsToFront()
        return
      }
    }
    if #available(iOS 15.0, *) {
      configuration = nil
      configurationUpdateHandler = nil
    }
    if isNativeGlassEnabled {
      let blur: UIVisualEffectView
      if let existing = legacyBlurBackground {
        blur = existing
      } else {
        blur = UIVisualEffectView(effect: UIBlurEffect(style: .systemUltraThinMaterial))
        blur.isUserInteractionEnabled = false
        blur.clipsToBounds = true
        insertSubview(blur, at: 0)
        legacyBlurBackground = blur
      }
      blur.frame = bounds
      blur.layer.cornerRadius = currentGlassCornerRadius > 0
        ? currentGlassCornerRadius
        : min(bounds.width, bounds.height) / 2
      blur.backgroundColor = currentGlassTintColor ?? .clear
      bringReactSubviewsToFront()
    } else {
      legacyBlurBackground?.removeFromSuperview()
      legacyBlurBackground = nil
    }
  }

  private func setReactContentAlpha(_ value: CGFloat) {
    for sub in subviews {
      if NSStringFromClass(type(of: sub)).hasPrefix("RCT") {
        sub.alpha = value
      }
    }
  }

  private func animateReactContentAlpha(_ value: CGFloat, duration: TimeInterval) {
    UIView.animate(
      withDuration: duration,
      delay: 0,
      options: [.beginFromCurrentState, .allowUserInteraction, .curveEaseOut],
      animations: {
        self.setReactContentAlpha(value)
      },
      completion: nil
    )
  }

  override func didAddSubview(_ subview: UIView) {
    super.didAddSubview(subview)
    if isNativeGlassEnabled {
      bringReactSubviewsToFront()
      if isMenuPresented && usesNativeGlassConfig && NSStringFromClass(type(of: subview)).hasPrefix("RCT") {
        subview.alpha = 0
      }
    }
  }

  @available(iOS 14.0, *)
  private func makeClearPillPreview() -> UITargetedPreview? {
    guard window != nil, !bounds.isEmpty else { return nil }
    let params = UIPreviewParameters()
    params.backgroundColor = .clear
    let radius = min(bounds.width, bounds.height) / 2
    params.visiblePath = UIBezierPath(roundedRect: bounds, cornerRadius: radius)
    params.shadowPath = UIBezierPath()
    return UITargetedPreview(view: self, parameters: params)
  }

  @available(iOS 14.0, *)
  override func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction,
    previewForHighlightingMenuWithConfiguration configuration: UIContextMenuConfiguration
  ) -> UITargetedPreview? {
    if usesNativeGlassConfig {
      return super.contextMenuInteraction(
        interaction,
        previewForHighlightingMenuWithConfiguration: configuration
      )
    }
    return makeClearPillPreview()
  }

  @available(iOS 14.0, *)
  override func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction,
    previewForDismissingMenuWithConfiguration configuration: UIContextMenuConfiguration
  ) -> UITargetedPreview? {
    if usesNativeGlassConfig {
      return super.contextMenuInteraction(
        interaction,
        previewForDismissingMenuWithConfiguration: configuration
      )
    }
    return makeClearPillPreview()
  }

  @available(iOS 14.0, *)
  override func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction,
    willDisplayMenuFor configuration: UIContextMenuConfiguration,
    animator: (any UIContextMenuInteractionAnimating)?
  ) {
    super.contextMenuInteraction(interaction, willDisplayMenuFor: configuration, animator: animator)
    menuSessionToken += 1
    activeMenuConfiguration = configuration
    isMenuPresented = true
    menuSelectedInSession = false
    sizeChangedDuringMenu = false
    if usesNativeGlassConfig {
      animateReactContentAlpha(0, duration: 0.06)
    }
  }

  @available(iOS 14.0, *)
  override func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction,
    willEndFor configuration: UIContextMenuConfiguration,
    animator: (any UIContextMenuInteractionAnimating)?
  ) {
    super.contextMenuInteraction(interaction, willEndFor: configuration, animator: animator)
    // Ignore stale dismiss callbacks from a previous menu session if a new menu already opened.
    if let active = activeMenuConfiguration, active !== configuration {
      return
    }
    let sessionToken = menuSessionToken
    let didSelect = menuSelectedInSession
    isMenuPresented = false
    if usesNativeGlassConfig {
      animateReactContentAlpha(1, duration: 0.12)
    }
    if let animator = animator {
      animator.addCompletion { [weak self] in
        self?.handleMenuDidEnd(didSelect: didSelect, sessionToken: sessionToken)
      }
    } else {
      handleMenuDidEnd(didSelect: didSelect, sessionToken: sessionToken)
    }
  }

  private func syncDescendantGlassFrames(in root: UIView) {
    for sub in root.subviews {
      if let effectView = sub as? UIVisualEffectView {
        if let parent = effectView.superview, effectView.frame != parent.bounds {
          effectView.frame = parent.bounds
          effectView.setNeedsLayout()
          effectView.layoutIfNeeded()
        }
      }
      syncDescendantGlassFrames(in: sub)
    }
  }

  private func refreshDescendantGlassAfterResize(in root: UIView) {
    for sub in root.subviews {
      if let effectView = sub as? UIVisualEffectView {
        if let parent = effectView.superview {
          effectView.frame = parent.bounds
        }
        if let eff = effectView.effect, let copied = eff.copy() as? UIVisualEffect {
          effectView.effect = copied
        }
        effectView.setNeedsLayout()
        effectView.layoutIfNeeded()
      }
      refreshDescendantGlassAfterResize(in: sub)
    }
  }

  private func handleMenuDidEnd(didSelect: Bool, sessionToken: Int) {
    guard sessionToken == menuSessionToken else { return }
    let shouldRefresh = !usesNativeGlassConfig && didSelect && sizeChangedDuringMenu
    activeMenuConfiguration = nil
    isMenuPresented = false
    menuSelectedInSession = false
    sizeChangedDuringMenu = false
    if usesNativeGlassConfig {
      setReactContentAlpha(1)
    } else {
      setNeedsLayout()
      layoutIfNeeded()
      syncDescendantGlassFrames(in: self)
      if shouldRefresh {
        DispatchQueue.main.async { [weak self] in
          guard let self = self, !self.isMenuPresented else { return }
          self.refreshDescendantGlassAfterResize(in: self)
        }
      }
    }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    if let blur = legacyBlurBackground {
      blur.frame = bounds
      blur.layer.cornerRadius = currentGlassCornerRadius > 0
        ? currentGlassCornerRadius
        : min(bounds.width, bounds.height) / 2
    }
    if isNativeGlassEnabled {
      bringReactSubviewsToFront()
    }
    let sizeChanged =
      abs(bounds.size.width - lastBoundsSize.width) > 0.5 ||
      abs(bounds.size.height - lastBoundsSize.height) > 0.5
    if sizeChanged {
      let hadPrevSize = lastBoundsSize.width > 0.5 && lastBoundsSize.height > 0.5
      lastBoundsSize = bounds.size
      if isMenuPresented {
        sizeChangedDuringMenu = true
      } else if hadPrevSize && !usesNativeGlassConfig {
        syncDescendantGlassFrames(in: self)
      }
    }
  }

  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    guard !isHidden, alpha > 0.01, !isMenuDisabled, isEnabled, self.point(inside: point, with: event) else {
      return super.hitTest(point, with: event)
    }
    return self
  }

  private func applyTheme() {
    if currentTheme == "dark" {
      overrideUserInterfaceStyle = .dark
    } else if currentTheme == "light" {
      overrideUserInterfaceStyle = .light
    } else {
      overrideUserInterfaceStyle = .unspecified
    }
  }

  private func updateEnabledState() {
    let hasItems = currentItems.count > 0
    isEnabled = !isMenuDisabled && hasItems
    isUserInteractionEnabled = !isMenuDisabled && hasItems
  }

  private func resolveImage(_ iconName: String?) -> UIImage? {
    guard let sfName = mapIconNameToSFSymbol(iconName) else { return nil }
    return UIImage(systemName: sfName)
  }

  private func buildElements(from rawArray: NSArray) -> [UIMenuElement] {
    var sections: [(key: String, elements: [UIMenuElement])] = []

    for entry in rawArray {
      guard let dict = entry as? NSDictionary else { continue }
      let key = (dict["key"] as? String) ?? ""
      let label = (dict["label"] as? String) ?? ""
      if label.isEmpty { continue }

      let subtitleRaw = (dict["subtitle"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
      let subtitle = (subtitleRaw?.isEmpty == false) ? subtitleRaw : nil
      let iconName = dict["icon"] as? String
      let selected = (dict["selected"] as? Bool) ?? false
      let danger = (dict["danger"] as? Bool) ?? false
      let itemDisabled = (dict["disabled"] as? Bool) ?? false
      let sectionOverride = dict["section"] as? String
      let sectionKey = sectionOverride ?? (danger ? "__danger__" : "__default__")
      let image = resolveImage(iconName)

      let element: UIMenuElement
      if let children = dict["children"] as? NSArray, children.count > 0 {
        let childElements = buildElements(from: children)
        if #available(iOS 16.0, *) {
          element = UIMenu(title: label, subtitle: subtitle, image: image, children: childElements)
        } else {
          element = UIMenu(title: label, image: image, children: childElements)
        }
      } else {
        var attributes: UIMenuElement.Attributes = []
        if danger {
          attributes.insert(.destructive)
        }
        if itemDisabled {
          attributes.insert(.disabled)
        }
        let state: UIMenuElement.State = selected ? .on : .off
        if #available(iOS 15.0, *) {
          element = UIAction(
            title: label,
            subtitle: subtitle,
            image: image,
            attributes: attributes,
            state: state
          ) { [weak self] _ in
            self?.menuSelectedInSession = true
            self?.onSelectItem?(["key": key])
          }
        } else {
          element = UIAction(
            title: label,
            image: image,
            attributes: attributes,
            state: state
          ) { [weak self] _ in
            self?.menuSelectedInSession = true
            self?.onSelectItem?(["key": key])
          }
        }
      }

      if let lastIdx = sections.indices.last, sections[lastIdx].key == sectionKey {
        sections[lastIdx].elements.append(element)
      } else {
        sections.append((key: sectionKey, elements: [element]))
      }
    }

    if sections.count <= 1 {
      return sections.first?.elements ?? []
    }
    return sections.map { group in
      UIMenu(title: "", options: .displayInline, children: group.elements)
    }
  }

  private func rebuildMenu() {
    updateEnabledState()
    if #available(iOS 14.0, *) {
      let elements = buildElements(from: currentItems)
      if elements.isEmpty {
        menu = nil
      } else {
        menu = UIMenu(title: currentMenuTitle, children: elements)
      }
    }
  }
}

@objc(NativeLiquidMenuTriggerManager)
final class NativeLiquidMenuTriggerManager: RCTViewManager {
  override static func requiresMainQueueSetup() -> Bool {
    return true
  }

  override func view() -> UIView! {
    return NativeLiquidMenuTriggerView()
  }
}
