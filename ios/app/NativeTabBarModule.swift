import Foundation
import React
import UIKit

@MainActor
private final class EmptyPassthroughTabVC: UIViewController {
  override func loadView() {
    let v = UIView()
    v.backgroundColor = .clear
    v.isUserInteractionEnabled = false
    self.view = v
  }
}

@MainActor
private final class NativeTabBarPassThroughHostView: UIView {
  weak var tabBarController: UITabBarController?

  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    guard let tbc = tabBarController else { return nil }
    if #available(iOS 18.0, *) {
      if tbc.isTabBarHidden { return nil }
    }
    if tbc.tabBar.isHidden || tbc.tabBar.alpha <= 0.01 {
      return nil
    }
    guard let hit = super.hitTest(point, with: event) else {
      return nil
    }
    if hit === self || hit === tbc.view {
      return nil
    }
    // Pass through touches landing directly on any full-screen container (including iOS 27
    // _UITabContainerView / UITransitionView / UIViewControllerWrapperView), while allowing
    // super.hitTest to reach compact floating vertical/horizontal tab bar controls inside them.
    let hitFrame = hit.convert(hit.bounds, to: self)
    if hitFrame.width >= bounds.width * 0.75 && hitFrame.height >= bounds.height * 0.75 {
      return nil
    }
    var cur: UIView? = hit
    while let v = cur, v !== self {
      if v === tbc.tabBar {
        return hit
      }
      if let selectedView = tbc.selectedViewController?.view, v === selectedView {
        return nil
      }
      let cls = NSStringFromClass(type(of: v))
      if cls.contains("TransitionView") || cls.contains("WrapperView") {
        return nil
      }
      cur = v.superview
    }
    return hit
  }
}

@MainActor
private final class NativeOverlayTabBarController: UITabBarController {
  override var supportedInterfaceOrientations: UIInterfaceOrientationMask {
    return parent?.supportedInterfaceOrientations ?? .allButUpsideDown
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .clear
    if #available(iOS 26.0, *) {
      tabBarMinimizeBehavior = .never
    }
    if #available(iOS 18.0, *) {
      mode = .tabBar
    }
  }
}

@MainActor
final class NativeTabBarCoordinator: NSObject, UITabBarControllerDelegate {
  static let shared = NativeTabBarCoordinator()

  private var tabBarController: NativeOverlayTabBarController?
  private var hostView: NativeTabBarPassThroughHostView?
  private var itemKeys: [String] = []
  private var isSyncingFromJS = false
  private var appliedTintHex: String?
  var onSelectTab: ((String) -> Void)?

  private override init() {
    super.init()
  }

  private func activeRootViewController() -> UIViewController? {
    for scene in UIApplication.shared.connectedScenes {
      guard let ws = scene as? UIWindowScene else { continue }
      if let keyWin = ws.windows.first(where: { $0.isKeyWindow }), let root = keyWin.rootViewController {
        return root
      }
      if let first = ws.windows.first?.rootViewController {
        return first
      }
    }
    return nil
  }

  private func ensureAttached() -> NativeOverlayTabBarController? {
    if let existing = tabBarController,
       let host = hostView,
       host.superview != nil,
       existing.parent != nil {
      if host.superview?.subviews.last !== host {
        host.superview?.bringSubviewToFront(host)
      }
      return existing
    }

    guard let rootVC = activeRootViewController() else {
      return nil
    }

    let tbc = tabBarController ?? NativeOverlayTabBarController()
    tbc.delegate = self

    let host = hostView ?? NativeTabBarPassThroughHostView(frame: rootVC.view.bounds)
    host.backgroundColor = .clear
    host.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    host.frame = rootVC.view.bounds
    host.tabBarController = tbc

    if tbc.parent !== rootVC {
      tbc.willMove(toParent: nil)
      tbc.view.removeFromSuperview()
      tbc.removeFromParent()

      rootVC.addChild(tbc)
      tbc.view.frame = host.bounds
      tbc.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
      host.addSubview(tbc.view)
      tbc.didMove(toParent: rootVC)
    }

    if host.superview !== rootVC.view {
      host.removeFromSuperview()
      rootVC.view.addSubview(host)
    }
    rootVC.view.bringSubviewToFront(host)

    self.tabBarController = tbc
    self.hostView = host
    return tbc
  }

  private static func parseHexColor(_ raw: String?) -> UIColor? {
    guard let raw else { return nil }
    var hex = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    if hex.hasPrefix("#") { hex.removeFirst() }
    guard hex.count == 6 || hex.count == 8, let val = UInt64(hex, radix: 16) else {
      return nil
    }
    if hex.count == 6 {
      let r = CGFloat((val >> 16) & 0xFF) / 255.0
      let g = CGFloat((val >> 8) & 0xFF) / 255.0
      let b = CGFloat(val & 0xFF) / 255.0
      return UIColor(red: r, green: g, blue: b, alpha: 1.0)
    } else {
      let r = CGFloat((val >> 24) & 0xFF) / 255.0
      let g = CGFloat((val >> 16) & 0xFF) / 255.0
      let b = CGFloat((val >> 8) & 0xFF) / 255.0
      let a = CGFloat(val & 0xFF) / 255.0
      return UIColor(red: r, green: g, blue: b, alpha: a)
    }
  }

  private static func symbolPair(for key: String, hint: String?) -> (normal: String, selected: String) {
    if let hint, !hint.isEmpty {
      let filled = hint.hasSuffix(".fill") ? hint : "\(hint).fill"
      return (hint, UIImage(systemName: filled) != nil ? filled : hint)
    }
    switch key {
    case "Home":
      return ("house", "house.fill")
    case "Media":
      return ("play.rectangle", "play.rectangle.fill")
    case "Rooms":
      return ("person.2", "person.2.fill")
    case "Settings":
      return ("gearshape", "gearshape.fill")
    default:
      return ("circle", "circle.fill")
    }
  }

  /// Render an SF Symbol into a fixed-size template UIImage so iOS 26/27 vertical UITabBar
  /// cannot override its symbol pointSize back up to its oversized default glyph scale.
  private static func tabBarTemplateIcon(
    systemName: String,
    pointSize: CGFloat = 18.0,
    weight: UIImage.SymbolWeight = .medium,
    maxGlyphDim: CGFloat = 22.0,
    canvasSize: CGFloat = 24.0
  ) -> UIImage? {
    let cfg = UIImage.SymbolConfiguration(pointSize: pointSize, weight: weight)
    guard let sym = UIImage(systemName: systemName, withConfiguration: cfg) else {
      return nil
    }
    let srcSize = sym.size
    guard srcSize.width > 0, srcSize.height > 0 else {
      return sym.withRenderingMode(.alwaysTemplate)
    }
    let maxSide = max(srcSize.width, srcSize.height)
    let scale = maxSide > maxGlyphDim ? (maxGlyphDim / maxSide) : 1.0
    let drawW = (srcSize.width * scale * 2).rounded() / 2
    let drawH = (srcSize.height * scale * 2).rounded() / 2
    let drawRect = CGRect(
      x: ((canvasSize - drawW) / 2 * 2).rounded() / 2,
      y: ((canvasSize - drawH) / 2 * 2).rounded() / 2,
      width: drawW,
      height: drawH
    )
    let format = UIGraphicsImageRendererFormat.preferred()
    format.opaque = false
    let renderer = UIGraphicsImageRenderer(
      size: CGSize(width: canvasSize, height: canvasSize),
      format: format
    )
    let rendered = renderer.image { _ in
      sym.withTintColor(.black, renderingMode: .alwaysOriginal).draw(in: drawRect)
    }
    return rendered.withRenderingMode(.alwaysTemplate)
  }

  func configure(
    items: [[String: Any]],
    activeKey: String,
    hidden: Bool,
    tintColorHex: String?,
    theme: String?
  ) {
    guard #available(iOS 26.0, *) else { return }
    guard let tbc = ensureAttached() else { return }

    isSyncingFromJS = true
    defer { isSyncingFromJS = false }

    if let theme {
      let desiredStyle: UIUserInterfaceStyle = (theme == "dark") ? .dark : .light
      if tbc.overrideUserInterfaceStyle != desiredStyle {
        tbc.overrideUserInterfaceStyle = desiredStyle
      }
    }
    if appliedTintHex != tintColorHex, let tint = Self.parseHexColor(tintColorHex) {
      appliedTintHex = tintColorHex
      hostView?.tintColor = tint
      tbc.view.tintColor = tint
      tbc.tabBar.tintColor = tint
      let appearance = UITabBarAppearance()
      appearance.configureWithDefaultBackground()
      let layouts = [
        appearance.stackedLayoutAppearance,
        appearance.inlineLayoutAppearance,
        appearance.compactInlineLayoutAppearance,
      ]
      for layout in layouts {
        layout.selected.iconColor = tint
        layout.selected.titleTextAttributes = [.foregroundColor: tint]
      }
      tbc.tabBar.standardAppearance = appearance
      tbc.tabBar.scrollEdgeAppearance = appearance
    }

    let nextKeys = items.compactMap { $0["key"] as? String }
    let structureChanged = nextKeys != itemKeys || tbc.tabs.count != nextKeys.count

    if structureChanged {
      itemKeys = nextKeys
      var builtTabs: [UITab] = []
      for item in items {
        guard let key = item["key"] as? String else { continue }
        let title = (item["label"] as? String) ?? key
        let symbolHint = item["sfSymbol"] as? String
        let badgeDot = (item["badgeDot"] as? Bool) ?? false
        let pair = Self.symbolPair(for: key, hint: symbolHint)
        let normalImg = Self.tabBarTemplateIcon(systemName: pair.normal)
        let selectedImg = Self.tabBarTemplateIcon(systemName: pair.selected)

        let tab = UITab(title: title, image: normalImg, identifier: key) { _ in
          EmptyPassthroughTabVC()
        }
        if #available(iOS 26.1, *) {
          tab.selectedImage = selectedImg
        }
        tab.badgeValue = badgeDot ? "" : nil
        builtTabs.append(tab)
      }
      tbc.tabs = builtTabs
    } else {
      var hasTabMutation = false
      for item in items {
        guard let key = item["key"] as? String,
              let tab = tbc.tab(forIdentifier: key)
        else { continue }
        let title = (item["label"] as? String) ?? key
        let badgeDot = (item["badgeDot"] as? Bool) ?? false
        let nextBadge: String? = badgeDot ? "" : nil
        if tab.title != title || tab.badgeValue != nextBadge {
          hasTabMutation = true
          break
        }
      }
      if hasTabMutation {
        let applyUpdates = {
          for item in items {
            guard let key = item["key"] as? String,
                  let tab = tbc.tab(forIdentifier: key)
            else { continue }
            let title = (item["label"] as? String) ?? key
            if tab.title != title {
              tab.title = title
            }
            let badgeDot = (item["badgeDot"] as? Bool) ?? false
            let nextBadge: String? = badgeDot ? "" : nil
            if tab.badgeValue != nextBadge {
              tab.badgeValue = nextBadge
            }
          }
        }
        if #available(iOS 27.0, *) {
          tbc.performBatchUpdates(applyUpdates)
        } else {
          applyUpdates()
        }
      }
    }

    if let target = tbc.tab(forIdentifier: activeKey), tbc.selectedTab?.identifier != target.identifier {
      tbc.selectedTab = target
    }

    let shouldHide = hidden || nextKeys.isEmpty
    if tbc.isTabBarHidden != shouldHide {
      tbc.setTabBarHidden(shouldHide, animated: true)
    }
    hostView?.isUserInteractionEnabled = !shouldHide
  }

  func tearDown() {
    guard let tbc = tabBarController else { return }
    if #available(iOS 18.0, *) {
      tbc.setTabBarHidden(true, animated: false)
    }
    hostView?.isUserInteractionEnabled = false
  }

  // MARK: - UITabBarControllerDelegate

  @available(iOS 18.0, *)
  func tabBarController(
    _ tabBarController: UITabBarController,
    didSelectTab selectedTab: UITab,
    previousTab: UITab?
  ) {
    guard !isSyncingFromJS else { return }
    let key = selectedTab.identifier
    if !key.isEmpty {
      onSelectTab?(key)
    }
  }
}

@objc(NativeTabBar)
final class NativeTabBarModule: RCTEventEmitter {
  private var hasListeners = false

  override static func requiresMainQueueSetup() -> Bool {
    return true
  }

  override func supportedEvents() -> [String]! {
    return ["NativeTabBar:select"]
  }

  override func constantsToExport() -> [AnyHashable: Any]! {
    var available = false
    if #available(iOS 26.0, *) {
      available = true
    }
    return ["available": available]
  }

  override func startObserving() {
    hasListeners = true
    DispatchQueue.main.async { [weak self] in
      NativeTabBarCoordinator.shared.onSelectTab = { [weak self] key in
        guard let self, self.hasListeners else { return }
        self.sendEvent(withName: "NativeTabBar:select", body: ["key": key])
      }
    }
  }

  override func stopObserving() {
    hasListeners = false
    DispatchQueue.main.async {
      NativeTabBarCoordinator.shared.onSelectTab = nil
    }
  }

  @objc(configure:activeKey:hidden:tintColor:theme:)
  func configure(
    _ items: NSArray,
    activeKey: String,
    hidden: Bool,
    tintColor: String?,
    theme: String?
  ) {
    let parsed = items.compactMap { $0 as? [String: Any] }
    DispatchQueue.main.async {
      NativeTabBarCoordinator.shared.configure(
        items: parsed,
        activeKey: activeKey,
        hidden: hidden,
        tintColorHex: tintColor,
        theme: theme
      )
    }
  }

  @objc(hide)
  func hide() {
    DispatchQueue.main.async {
      NativeTabBarCoordinator.shared.tearDown()
    }
  }
}
