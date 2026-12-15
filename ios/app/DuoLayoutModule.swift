import Foundation
import React
import UIKit

@MainActor
final class DuoLayoutTracker {
  static let shared = DuoLayoutTracker()

  private weak var observerView: DuoLayoutObserverView?
  private var listeners: [(NSDictionary) -> Void] = []
  private var lastPayloadKey: String = ""
  private var latestPayload: NSDictionary = DuoLayoutTracker.emptyPayload()

  private init() {}

  static func emptyPayload() -> NSDictionary {
    return [
      "width": 0,
      "height": 0,
      "safeArea": ["top": 0, "bottom": 0, "left": 0, "right": 0],
      "contentSafeArea": ["top": 0, "bottom": 0, "left": 0, "right": 0],
      "topBar": ["top": 0, "left": 0, "right": 0],
      "bottomBar": ["bottom": 0, "left": 0, "right": 0],
      "verticalBar": [
        "edge": "none",
        "x": 0,
        "y": 0,
        "width": 0,
        "height": 0,
        "stripInset": 0,
      ],
      "verticalBarEdge": "none",
      "hingeStatus": "unknown",
      "hingeAngle": 0,
      "occlusions": [],
      "divisions": [],
    ]
  }

  func attach(to window: UIWindow) {
    guard let hostView = window.rootViewController?.view ?? window as UIView? else { return }
    if let existing = observerView, existing.superview === hostView {
      existing.refreshNow()
      return
    }
    observerView?.removeFromSuperview()
    let observer = DuoLayoutObserverView(frame: hostView.bounds)
    observer.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    observer.isUserInteractionEnabled = false
    observer.backgroundColor = .clear
    observer.onMetricsChange = { [weak self] payload, key in
      self?.handleMetrics(payload: payload, key: key)
    }
    hostView.addSubview(observer)
    observerView = observer
    observer.refreshNow()
  }

  func currentPayload() -> NSDictionary {
    if let observer = observerView {
      observer.refreshNow()
    } else if let window = activeKeyWindow() {
      attach(to: window)
    }
    return latestPayload
  }

  func addListener(_ listener: @escaping (NSDictionary) -> Void) {
    listeners.append(listener)
    let payload = currentPayload()
    listener(payload)
  }

  func clearListeners() {
    listeners.removeAll()
  }

  private func handleMetrics(payload: NSDictionary, key: String) {
    latestPayload = payload
    guard key != lastPayloadKey else { return }
    lastPayloadKey = key
    for listener in listeners {
      listener(payload)
    }
  }

  private func activeKeyWindow() -> UIWindow? {
    for scene in UIApplication.shared.connectedScenes {
      guard let windowScene = scene as? UIWindowScene else { continue }
      if let key = windowScene.windows.first(where: { $0.isKeyWindow }) {
        return key
      }
      if let first = windowScene.windows.first {
        return first
      }
    }
    return nil
  }
}

@MainActor
private final class DuoLayoutObserverView: UIView {
  var onMetricsChange: ((NSDictionary, String) -> Void)?
  private var hingeStatus: String = "unknown"
  private var hingeAngle: Double = 0
  private var traitRegistration: AnyObject?
  private var lastLayoutBounds: CGRect = .zero
  private var lastLayoutSafeArea: UIEdgeInsets = .zero

  override init(frame: CGRect) {
    super.init(frame: frame)
    setupObservers()
  }

  required init?(coder: NSCoder) {
    super.init(coder: coder)
    setupObservers()
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
  }

  private func setupObservers() {
    NotificationCenter.default.addObserver(
      self,
      selector: #selector(handleStatusBarOrSceneChange),
      name: UIApplication.didChangeStatusBarFrameNotification,
      object: nil
    )

    if #available(iOS 27.1, *) {
      let interaction = UIHingeInteraction { [weak self] _, update in
        guard let self else { return }
        if let hinge = update.hinge {
          switch hinge.status {
          case .closed:
            self.hingeStatus = "closed"
          case .partiallyOpen:
            self.hingeStatus = "partiallyOpen"
          case .fullyOpen:
            self.hingeStatus = "fullyOpen"
          default:
            self.hingeStatus = "unknown"
          }
          self.hingeAngle = Double(hinge.angle)
        } else {
          self.hingeStatus = "unknown"
          self.hingeAngle = 0
        }
        self.refreshNow()
      }
      addInteraction(interaction)

      var traits: [UITrait] = [
        UITraitHorizontalSizeClass.self,
        UITraitVerticalSizeClass.self,
      ]
      traits.append(contentsOf: UITraitCollection.systemTraitsAffectingVerticalBarEdge)
      traitRegistration = registerForTraitChanges(traits) { (self: DuoLayoutObserverView, _) in
        self.refreshNow()
      }
    } else if #available(iOS 17.0, *) {
      traitRegistration = registerForTraitChanges([
        UITraitHorizontalSizeClass.self,
        UITraitVerticalSizeClass.self,
      ]) { (self: DuoLayoutObserverView, _) in
        self.refreshNow()
      }
    }
  }

  @objc private func handleStatusBarOrSceneChange() {
    refreshNow()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    refreshNow()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    if bounds.equalTo(lastLayoutBounds) && safeAreaInsets == lastLayoutSafeArea {
      return
    }
    lastLayoutBounds = bounds
    lastLayoutSafeArea = safeAreaInsets
    refreshNow()
  }

  override func safeAreaInsetsDidChange() {
    super.safeAreaInsetsDidChange()
    lastLayoutBounds = bounds
    lastLayoutSafeArea = safeAreaInsets
    refreshNow()
  }

  func refreshNow() {
    guard bounds.width > 0, bounds.height > 0 else { return }

    let safe = safeAreaInsets
    var contentLeft = safe.left
    var contentRight = safe.right
    var topBarTop = safe.top
    var topBarLeft = safe.left
    var topBarRight = safe.right
    var bottomBarBottom = safe.bottom
    var bottomBarLeft = safe.left
    var bottomBarRight = safe.right

    var verticalBarEdge = "none"
    var verticalBarX: CGFloat = 0
    var verticalBarY: CGFloat = 0
    var verticalBarW: CGFloat = 0
    var verticalBarH: CGFloat = 0
    var verticalBarStripInset: CGFloat = 0

    var occlusions: [[String: Double]] = []
    var divisions: [[String: Double]] = []

    if #available(iOS 27.1, *) {
      switch traitCollection.verticalBarEdge {
      case .leading:
        verticalBarEdge = "leading"
      case .trailing:
        verticalBarEdge = "trailing"
      default:
        verticalBarEdge = "none"
      }

      let allOcclusions = reservedRegions(kind: .occlusion)
      let activeOcclusions = allOcclusions.filter { $0.isActive }
      for region in activeOcclusions {
        let f = region.frame
        guard !f.isEmpty, f.width > 0, f.height > 0 else { continue }
        occlusions.append([
          "x": Double(f.origin.x),
          "y": Double(f.origin.y),
          "width": Double(f.size.width),
          "height": Double(f.size.height),
        ])
      }

      let activeDivisions = reservedRegions(kind: .division).filter { $0.isActive }
      for region in activeDivisions {
        let f = region.frame
        guard !f.isEmpty, f.width > 0, f.height > 0 else { continue }
        divisions.append([
          "x": Double(f.origin.x),
          "y": Double(f.origin.y),
          "width": Double(f.size.width),
          "height": Double(f.size.height),
        ])
      }

      if verticalBarEdge != "none" {
        // Apple HIG (iPhone Duo): toolbars and tab bars sit OUTSIDE the safe area along
        // verticalBarEdge, directly below and strictly centered on the outer camera & vertical status bar.
        let isLeading = (verticalBarEdge == "leading")
        let rectEdge: UIRectEdge = isLeading ? .left : .right
        let barEdgeInsets: UIEdgeInsets
        if #available(iOS 27.2, *) {
          barEdgeInsets = edgeInsets(for: .bar(onEdge: rectEdge))
        } else {
          barEdgeInsets = edgeInsets(for: .bar(onEdge: rectEdge, extent: 52))
        }

        let regionX = barEdgeInsets.left
        let regionY = barEdgeInsets.top
        let regionW = bounds.width - barEdgeInsets.left - barEdgeInsets.right
        let regionH = bounds.height - barEdgeInsets.top - barEdgeInsets.bottom

        let safeSideInset = isLeading ? safe.left : safe.right
        let hasBracketedBarRegion = (regionW >= 36 && regionW <= 76 && regionH >= 120)

        var barWidth: CGFloat = 52
        var barTop: CGFloat = max(safe.top + 8, 56)
        var barBottomMargin: CGFloat = max(safe.bottom, 12)

        if hasBracketedBarRegion {
          barWidth = min(56, max(46, regionW))
          if regionY >= 0 && regionY < bounds.height * 0.65 {
            barTop = max(regionY, 8)
          }
          let rawBottom = bounds.height - (regionY + regionH)
          if rawBottom >= 0 && rawBottom < bounds.height * 0.4 {
            barBottomMargin = max(rawBottom, 10)
          }
        } else {
          if barEdgeInsets.top > 8 && barEdgeInsets.top < bounds.height * 0.65 {
            barTop = max(barTop, barEdgeInsets.top)
          }
          if barEdgeInsets.bottom > 4 && barEdgeInsets.bottom < bounds.height * 0.4 {
            barBottomMargin = max(barBottomMargin, barEdgeInsets.bottom)
          }
          if safeSideInset >= 44 && safeSideInset <= 120 {
            barWidth = min(54, max(48, (safeSideInset * 0.64).rounded()))
          }
        }

        // Collect occlusions (both active and hardware cutouts) on the bar side.
        var edgeOcclusionInset: CGFloat = 0
        var tightCutoutCenterX: CGFloat? = nil
        for region in allOcclusions {
          let f = region.frame
          guard !f.isEmpty, f.width > 0, f.height > 0 else { continue }
          let onBarSide = isLeading
            ? (f.minX < bounds.width * 0.4)
            : (f.maxX > bounds.width * 0.6)
          guard onBarSide else { continue }

          if region.isActive {
            edgeOcclusionInset = max(
              edgeOcclusionInset,
              isLeading ? f.maxX : (bounds.width - f.minX)
            )
            if f.minY < bounds.height * 0.45 {
              barTop = max(barTop, f.maxY + 8)
            } else if f.maxY > bounds.height * 0.55 {
              barBottomMargin = max(barBottomMargin, bounds.height - f.minY + 8)
            }
          }

          let notFlushToBezel = isLeading ? (f.minX >= 4) : (f.maxX <= bounds.width - 4)
          if f.minY < bounds.height * 0.45 && f.width >= 16 && f.width <= 68 && notFlushToBezel {
            tightCutoutCenterX = f.midX
          }
        }

        var statusBarCenterX: CGFloat? = nil
        if let win = window, let rawSb = win.windowScene?.statusBarManager?.statusBarFrame, !rawSb.isEmpty {
          let sb = win.convert(rawSb, to: self)
          let isVertSb = sb.height > sb.width && sb.width >= 20 && sb.width <= 88
          let sbOnBarSide = isLeading
            ? (sb.minX < bounds.width * 0.4)
            : (sb.maxX > bounds.width * 0.6)
          let sbNotFlush = isLeading ? (sb.minX >= 4) : (sb.maxX <= bounds.width - 4)
          if isVertSb && sbOnBarSide {
            if sb.maxY < bounds.height * 0.45 {
              barTop = max(barTop, sb.maxY + 8)
            }
            if sbNotFlush {
              statusBarCenterX = sb.midX
            }
          }
        }

        let barCenterX: CGFloat
        if let occMid = tightCutoutCenterX {
          barCenterX = occMid
        } else if let sbMid = statusBarCenterX {
          barCenterX = sbMid
        } else if hasBracketedBarRegion {
          let regionOuterGap = isLeading ? regionX : (bounds.width - (regionX + regionW))
          if regionOuterGap >= 10 {
            barCenterX = regionX + regionW / 2
          } else {
            let fromOuter = max(barWidth / 2 + 10, safeSideInset * 0.565)
            barCenterX = isLeading ? fromOuter : (bounds.width - fromOuter)
          }
        } else {
          let barSideInset = isLeading ? barEdgeInsets.left : barEdgeInsets.right
          if barSideInset >= 10 && barSideInset <= 34 && barSideInset < safeSideInset - 26 {
            barCenterX = isLeading
              ? (barSideInset + barWidth / 2)
              : (bounds.width - barSideInset - barWidth / 2)
          } else {
            let fromOuter = max(barWidth / 2 + 10, safeSideInset * 0.565)
            barCenterX = isLeading ? fromOuter : (bounds.width - fromOuter)
          }
        }

        let rawX = barCenterX - barWidth / 2
        let clampedX = min(max(4, rawX), max(4, bounds.width - barWidth - 4))
        let barSpan = isLeading
          ? (clampedX + barWidth + 8)
          : (bounds.width - clampedX + 8)

        // Single vertical bar strip inset (NEVER safeSideInset + barWidth!).
        let stripTotal = max(safeSideInset, edgeOcclusionInset, barSpan)
        verticalBarW = barWidth
        verticalBarY = barTop
        verticalBarH = max(0, bounds.height - barTop - barBottomMargin)
        verticalBarX = clampedX
        verticalBarStripInset = stripTotal

        // Corner-adapted safe area + balanced breathing room on the opposite (non-bar) edge
        // and top-left corner so inner-landscape rounded corners and outer-screen hinge edges
        // never clip or crowd content or floating header pills.
        let cornerH = edgeInsets(for: .safeArea(cornerAdaptation: .horizontal))
        let cornerV = edgeInsets(for: .safeArea(cornerAdaptation: .vertical))
        let isUnfoldedCanvas = bounds.width >= 600
        let minTopBreathing: CGFloat = isUnfoldedCanvas ? 12 : 8
        let minOppositeBreathing: CGFloat = isUnfoldedCanvas ? 16 : 8

        topBarTop = max(topBarTop, cornerV.top, minTopBreathing)

        if isLeading {
          let oppRight = max(safe.right, cornerH.right, minOppositeBreathing)
          contentLeft = max(contentLeft, stripTotal)
          topBarLeft = max(topBarLeft, stripTotal)
          bottomBarLeft = max(bottomBarLeft, stripTotal)
          contentRight = max(contentRight, oppRight)
          topBarRight = max(topBarRight, oppRight)
          bottomBarRight = max(bottomBarRight, oppRight)
        } else {
          let oppLeft = max(safe.left, cornerH.left, minOppositeBreathing)
          contentRight = max(contentRight, stripTotal)
          topBarRight = max(topBarRight, stripTotal)
          bottomBarRight = max(bottomBarRight, stripTotal)
          contentLeft = max(contentLeft, oppLeft)
          topBarLeft = max(topBarLeft, oppLeft)
          bottomBarLeft = max(bottomBarLeft, oppLeft)
        }
      } else {
        // Horizontal bars mode:
        // Only unfolded iPhone Duo inner screen (min(width, height) >= 600) needs corner-adapted
        // side insets and top-right status indicator clearance. Standard slab iPhones use their
        // native safeAreaInsets directly (0 on left/right in portrait) so every screen's built-in
        // horizontal padding matches the bottom native UITabBar width without extra outer margins.
        let isUnfoldedInner = min(bounds.width, bounds.height) >= 600
        let isUnfoldedPortrait = isUnfoldedInner && bounds.width >= 600
        if isUnfoldedInner {
          let cornerH = edgeInsets(for: .safeArea(cornerAdaptation: .horizontal))
          let minSideCorner: CGFloat = isUnfoldedPortrait ? 8 : 0
          contentLeft = max(contentLeft, cornerH.left, minSideCorner)
          contentRight = max(contentRight, cornerH.right, minSideCorner)
          topBarLeft = max(topBarLeft, cornerH.left, minSideCorner)
          topBarRight = max(topBarRight, cornerH.right, minSideCorner)
          bottomBarLeft = max(bottomBarLeft, cornerH.left, minSideCorner)
          bottomBarRight = max(bottomBarRight, cornerH.right, minSideCorner)

          // Query Apple's official .bar(onEdge: .top) region for real-time status bar + Live Activity clearance.
          let topBarRegion: UIEdgeInsets
          if #available(iOS 27.2, *) {
            topBarRegion = edgeInsets(for: .bar(onEdge: UIRectEdge.top))
          } else {
            topBarRegion = edgeInsets(for: .bar(onEdge: UIRectEdge.top, extent: 44))
          }

          let topBandScanLimit = max(safe.top, 84) + 24
          var rightStatusClearance: CGFloat = 0
          var leftStatusClearance: CGFloat = 0
          var hasCenterTopOcclusion = false

          for region in allOcclusions {
            let f = region.frame
            guard !f.isEmpty, f.width > 0, f.height > 0 else { continue }
            guard f.minY < topBandScanLimit && f.maxY > 0 else { continue }
            guard region.isActive || f.maxY <= topBandScanLimit else { continue }

            if f.minX >= bounds.width * 0.32 {
              rightStatusClearance = max(rightStatusClearance, bounds.width - f.minX + 10)
            } else if f.maxX <= bounds.width * 0.68 {
              leftStatusClearance = max(leftStatusClearance, f.maxX + 10)
            } else {
              hasCenterTopOcclusion = true
              topBarTop = max(topBarTop, f.maxY)
            }
          }

          if let win = window, let rawSb = win.windowScene?.statusBarManager?.statusBarFrame, !rawSb.isEmpty {
            let sb = win.convert(rawSb, to: self)
            if sb.minY < topBandScanLimit && sb.height > 0 && sb.height <= 96 {
              if sb.minX >= bounds.width * 0.32 && sb.width < bounds.width * 0.68 {
                rightStatusClearance = max(rightStatusClearance, bounds.width - sb.minX + 10)
              } else if sb.maxX <= bounds.width * 0.68 && sb.width < bounds.width * 0.68 {
                leftStatusClearance = max(leftStatusClearance, sb.maxX + 10)
              }
            }
          }

          if topBarRegion.right > 0 && topBarRegion.right < bounds.width * 0.65 {
            rightStatusClearance = max(rightStatusClearance, topBarRegion.right + 8)
          }
          if topBarRegion.left > 0 && topBarRegion.left < bounds.width * 0.45 {
            leftStatusClearance = max(leftStatusClearance, topBarRegion.left + 8)
          }

          topBarLeft = max(topBarLeft, leftStatusClearance)
          topBarRight = max(topBarRight, rightStatusClearance)

          // iPhone Duo unfolded inner display in portrait:
          // Place the 44pt floating bar vertically centered inside the top horizontal status band,
          // automatically reserving trailing clearance for the status indicator & any active Live Activity.
          if isUnfoldedPortrait && safe.top >= 44 && !hasCenterTopOcclusion {
            let bandH = safe.top
            let pillTop = max(10, ((bandH - 44) / 2).rounded() + 4)
            topBarTop = max(2, pillTop - 8)
            topBarRight = max(topBarRight, 144)
          }
        }
      }
    }

    let r = { (v: CGFloat) -> Double in (Double(v) * 10).rounded() / 10 }
    let payload: NSDictionary = [
      "width": r(bounds.width),
      "height": r(bounds.height),
      "safeArea": [
        "top": r(safe.top),
        "bottom": r(safe.bottom),
        "left": r(safe.left),
        "right": r(safe.right),
      ],
      "contentSafeArea": [
        "top": r(safe.top),
        "bottom": r(safe.bottom),
        "left": r(contentLeft),
        "right": r(contentRight),
      ],
      "topBar": [
        "top": r(topBarTop),
        "left": r(topBarLeft),
        "right": r(topBarRight),
      ],
      "bottomBar": [
        "bottom": r(bottomBarBottom),
        "left": r(bottomBarLeft),
        "right": r(bottomBarRight),
      ],
      "verticalBar": [
        "edge": verticalBarEdge,
        "x": r(verticalBarX),
        "y": r(verticalBarY),
        "width": r(verticalBarW),
        "height": r(verticalBarH),
        "stripInset": r(verticalBarStripInset),
      ],
      "verticalBarEdge": verticalBarEdge,
      "hingeStatus": hingeStatus,
      "hingeAngle": (hingeAngle * 1000).rounded() / 1000,
      "occlusions": occlusions,
      "divisions": divisions,
    ]

    let occKey = occlusions.map {
      "\(Int($0["x"] ?? 0)),\(Int($0["y"] ?? 0)),\(Int($0["width"] ?? 0)),\(Int($0["height"] ?? 0))"
    }.joined(separator: ";")
    let divKey = divisions.map {
      "\(Int($0["x"] ?? 0)),\(Int($0["y"] ?? 0)),\(Int($0["width"] ?? 0)),\(Int($0["height"] ?? 0))"
    }.joined(separator: ";")
    let key =
      "\(r(bounds.width))x\(r(bounds.height))|" +
      "\(r(safe.top)),\(r(safe.bottom)),\(r(safe.left)),\(r(safe.right))|" +
      "\(r(contentLeft)),\(r(contentRight))|" +
      "\(r(topBarTop)),\(r(topBarLeft)),\(r(topBarRight))|" +
      "\(verticalBarEdge):\(r(verticalBarX)),\(r(verticalBarY)),\(r(verticalBarW)),\(r(verticalBarH)),\(r(verticalBarStripInset))|" +
      "\(hingeStatus)|\(occKey)|\(divKey)"

    onMetricsChange?(payload, key)
  }
}

@objc(DuoLayoutModule)
class DuoLayoutModule: RCTEventEmitter {
  private var hasListeners = false
  private let selectionFeedback = UISelectionFeedbackGenerator()

  override static func requiresMainQueueSetup() -> Bool {
    return true
  }

  override func supportedEvents() -> [String]! {
    return ["DuoLayout:change"]
  }

  override func startObserving() {
    hasListeners = true
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      DuoLayoutTracker.shared.clearListeners()
      DuoLayoutTracker.shared.addListener { [weak self] payload in
        guard let self, self.hasListeners else { return }
        self.sendEvent(withName: "DuoLayout:change", body: payload)
      }
    }
  }

  override func stopObserving() {
    hasListeners = false
    DispatchQueue.main.async {
      DuoLayoutTracker.shared.clearListeners()
    }
  }

  @objc(getMetrics:rejecter:)
  func getMetrics(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async {
      resolve(DuoLayoutTracker.shared.currentPayload())
    }
  }

  @objc(triggerSelectionHaptic)
  func triggerSelectionHaptic() {
    DispatchQueue.main.async { [weak self] in
      self?.selectionFeedback.selectionChanged()
      self?.selectionFeedback.prepare()
    }
  }
}
