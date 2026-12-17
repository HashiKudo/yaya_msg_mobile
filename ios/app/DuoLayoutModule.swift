import AVFoundation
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
  private var barGuideProbesInstalled = false
  private var topBarGuideProbe: UIView?
  private var leftBarGuideProbe: UIView?
  private var rightBarGuideProbe: UIView?
  private var pendingReprobeWorkItems: [DispatchWorkItem] = []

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
    for item in pendingReprobeWorkItems {
      item.cancel()
    }
    pendingReprobeWorkItems.removeAll()
  }

  private func setupObservers() {
    let nc = NotificationCenter.default
    nc.addObserver(
      self,
      selector: #selector(handleStatusBarOrSceneChange),
      name: UIApplication.didChangeStatusBarFrameNotification,
      object: nil
    )
    nc.addObserver(
      self,
      selector: #selector(handleDynamicIslandTransientEvent),
      name: UIScreen.capturedDidChangeNotification,
      object: nil
    )
    nc.addObserver(
      self,
      selector: #selector(handleDynamicIslandTransientEvent),
      name: AVAudioSession.routeChangeNotification,
      object: nil
    )
    nc.addObserver(
      self,
      selector: #selector(handleDynamicIslandTransientEvent),
      name: UIApplication.didBecomeActiveNotification,
      object: nil
    )

    if #available(iOS 27.1, *) {
      installBarLayoutGuideProbes()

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
        self.setNeedsLayout()
        self.refreshNow()
      }
      addInteraction(interaction)

      var traits: [UITrait] = [
        UITraitHorizontalSizeClass.self,
        UITraitVerticalSizeClass.self,
      ]
      traits.append(contentsOf: UITraitCollection.systemTraitsAffectingVerticalBarEdge)
      traitRegistration = registerForTraitChanges(traits) { (self: DuoLayoutObserverView, _) in
        self.setNeedsLayout()
        self.refreshNow()
      }
    } else if #available(iOS 17.0, *) {
      traitRegistration = registerForTraitChanges([
        UITraitHorizontalSizeClass.self,
        UITraitVerticalSizeClass.self,
      ]) { (self: DuoLayoutObserverView, _) in
        self.setNeedsLayout()
        self.refreshNow()
      }
    }
  }

  @available(iOS 27.1, *)
  private func installBarLayoutGuideProbes() {
    guard !barGuideProbesInstalled else { return }
    barGuideProbesInstalled = true

    func makeProbe(for edge: UIRectEdge) -> UIView {
      let guide: UILayoutGuide
      if #available(iOS 27.2, *) {
        guide = layoutGuide(for: .bar(onEdge: edge))
      } else {
        guide = layoutGuide(for: .bar(onEdge: edge, extent: edge == .top ? 44 : 52))
      }
      let probe = UIView(frame: .zero)
      probe.translatesAutoresizingMaskIntoConstraints = false
      probe.isUserInteractionEnabled = false
      probe.isHidden = true
      probe.backgroundColor = .clear
      addSubview(probe)
      NSLayoutConstraint.activate([
        probe.leadingAnchor.constraint(equalTo: guide.leadingAnchor),
        probe.trailingAnchor.constraint(equalTo: guide.trailingAnchor),
        probe.topAnchor.constraint(equalTo: guide.topAnchor),
        probe.bottomAnchor.constraint(equalTo: guide.bottomAnchor),
      ])
      return probe
    }

    topBarGuideProbe = makeProbe(for: .top)
    leftBarGuideProbe = makeProbe(for: .left)
    rightBarGuideProbe = makeProbe(for: .right)
  }

  @objc private func handleStatusBarOrSceneChange() {
    setNeedsLayout()
    refreshNow()
  }

  @objc private func handleDynamicIslandTransientEvent() {
    setNeedsLayout()
    refreshNow()
    scheduleReprobes()
  }

  private func scheduleReprobes() {
    for item in pendingReprobeWorkItems {
      item.cancel()
    }
    pendingReprobeWorkItems.removeAll()
    for delay in [0.15, 0.5, 1.2] {
      let item = DispatchWorkItem { [weak self] in
        guard let self else { return }
        self.setNeedsLayout()
        self.refreshNow()
      }
      pendingReprobeWorkItems.append(item)
      DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: item)
    }
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    setNeedsLayout()
    refreshNow()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    // IMPORTANT: Do NOT early-return when bounds & safeAreaInsets are unchanged!
    // Dynamic Island / Live Activity / screen-recording expansions update UIKit's
    // .bar(onEdge:) layout guides and reservedRegions(kind: .occlusion) without
    // changing window bounds or safeAreaInsets. Reading them unconditionally inside
    // layoutSubviews() keeps UIKit's automatic invalidation loop alive, while
    // DuoLayoutTracker.handleMetrics deduplicates identical payloads by key.
    refreshNow()
  }

  override func safeAreaInsetsDidChange() {
    super.safeAreaInsetsDidChange()
    setNeedsLayout()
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
    let bottomBarBottom = safe.bottom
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

      // Query ONLY active occlusions! Passing .includeInactive on iPhone Duo unfolded inner
      // landscape returns inactive outer-screen camera/cutout regions near x≈750pt, which would
      // pull barCenterX away from the bezel and push all screen content inward by ~350pt.
      let activeOcclusions = reservedRegions(kind: .occlusion).filter { $0.isActive }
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

      let topBarRegion: UIEdgeInsets
      if #available(iOS 27.2, *) {
        topBarRegion = edgeInsets(for: .bar(onEdge: UIRectEdge.top))
      } else {
        topBarRegion = edgeInsets(for: .bar(onEdge: UIRectEdge.top, extent: 44))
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
        let hasBracketedBarRegion = (regionW >= 36 && regionW <= 76 && regionH >= 96)

        var barWidth: CGFloat = 52
        var barTop: CGFloat = max(safe.top + 8, 56)
        var barBottomMargin: CGFloat = max(safe.bottom, 12)

        if hasBracketedBarRegion {
          barWidth = min(56, max(46, regionW))
          if regionY >= 0 && regionY < bounds.height * 0.78 {
            barTop = max(regionY, 8)
          }
          let rawBottom = bounds.height - (regionY + regionH)
          if rawBottom >= 0 && rawBottom < bounds.height * 0.45 {
            barBottomMargin = max(rawBottom, 10)
          }
        } else {
          if barEdgeInsets.top > 8 && barEdgeInsets.top < bounds.height * 0.78 {
            barTop = max(barTop, barEdgeInsets.top)
          }
          if barEdgeInsets.bottom > 4 && barEdgeInsets.bottom < bounds.height * 0.45 {
            barBottomMargin = max(barBottomMargin, barEdgeInsets.bottom)
          }
          if safeSideInset >= 44 && safeSideInset <= 120 {
            barWidth = min(54, max(48, (safeSideInset * 0.64).rounded()))
          }
        }

        // Also check the live Auto Layout probe frame for this side bar in case UIKit
        // updated the layoutGuide frame directly during a Dynamic Island expansion.
        if let sideProbe = isLeading ? leftBarGuideProbe : rightBarGuideProbe,
           !sideProbe.frame.isEmpty,
           sideProbe.frame.minY > 8,
           sideProbe.frame.minY < bounds.height * 0.78 {
          barTop = max(barTop, sideProbe.frame.minY)
        }

        // Collect ONLY active occlusions strictly within the outer bezel corridor of verticalBarEdge.
        // Never allow any mid-canvas region (e.g. >116pt from the bezel) to hijack barCenterX or stripTotal.
        let barCorridor = max(safeSideInset + 24, 116)
        var edgeOcclusionInset: CGFloat = 0
        var tightCutoutCenterX: CGFloat? = nil
        for region in activeOcclusions {
          let f = region.frame
          guard !f.isEmpty, f.width > 0, f.height > 0 else { continue }
          let onBarSide = isLeading
            ? (f.maxX <= barCorridor)
            : (f.minX >= bounds.width - barCorridor)
          guard onBarSide else { continue }

          let rawSideExtent = isLeading ? f.maxX : (bounds.width - f.minX)
          if rawSideExtent <= barCorridor {
            edgeOcclusionInset = max(edgeOcclusionInset, rawSideExtent)
          }
          if f.midY < bounds.height * 0.72 {
            barTop = max(barTop, f.maxY + 8)
          } else {
            barBottomMargin = max(barBottomMargin, bounds.height - f.minY + 8)
          }

          let notFlushToBezel = isLeading ? (f.minX >= 4) : (f.maxX <= bounds.width - 4)
          let distFromBezel = isLeading ? f.midX : (bounds.width - f.midX)
          if f.minY < bounds.height * 0.45 && f.width >= 16 && f.width <= 68 && notFlushToBezel && distFromBezel <= max(safeSideInset, 72) {
            tightCutoutCenterX = f.midX
          }
        }

        var statusBarCenterX: CGFloat? = nil
        if let win = window, let rawSb = win.windowScene?.statusBarManager?.statusBarFrame, !rawSb.isEmpty {
          let sb = win.convert(rawSb, to: self)
          let isVertSb = sb.height > sb.width && sb.width >= 20 && sb.width <= 112
          let sbOnBarSide = isLeading
            ? (sb.maxX <= barCorridor)
            : (sb.minX >= bounds.width - barCorridor)
          let sbNotFlush = isLeading ? (sb.minX >= 4) : (sb.maxX <= bounds.width - 4)
          if isVertSb && sbOnBarSide {
            if sb.minY < bounds.height * 0.5 && sb.maxY < bounds.height * 0.78 {
              barTop = max(barTop, sb.maxY + 8)
            }
            let distFromBezel = isLeading ? sb.midX : (bounds.width - sb.midX)
            if sbNotFlush && sb.width <= 88 && distFromBezel <= max(safeSideInset, 72) {
              statusBarCenterX = sb.midX
            }
          }
        }

        // Never let barTop push the vertical bar off the bottom edge even under extreme Live Activity height.
        barTop = min(barTop, max(8, bounds.height - barBottomMargin - 96))

        let barCenterX: CGFloat
        if let occMid = tightCutoutCenterX {
          barCenterX = occMid
        } else if let sbMid = statusBarCenterX {
          barCenterX = sbMid
        } else if hasBracketedBarRegion {
          let regionOuterGap = isLeading ? regionX : (bounds.width - (regionX + regionW))
          let regionCenter = regionX + regionW / 2
          let regionDistFromBezel = isLeading ? regionCenter : (bounds.width - regionCenter)
          if regionOuterGap >= 10 && regionDistFromBezel <= max(safeSideInset, 76) {
            barCenterX = regionCenter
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

        // Hard-clamp bar X strictly inside the bezel corridor so it always aligns with the
        // vertical status bar & native UITabBar and can never encroach into the main canvas.
        let maxBezelMargin = max(safeSideInset, 64)
        let rawX = barCenterX - barWidth / 2
        let clampedX: CGFloat
        if isLeading {
          clampedX = min(max(4, rawX), max(4, maxBezelMargin - barWidth / 2))
        } else {
          let minTrailingX = max(4, bounds.width - maxBezelMargin - barWidth / 2)
          clampedX = max(minTrailingX, min(rawX, max(4, bounds.width - barWidth - 4)))
        }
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

        let baseTopLeft: CGFloat
        let baseTopRight: CGFloat
        if isLeading {
          let oppRight = max(safe.right, cornerH.right, minOppositeBreathing)
          contentLeft = max(contentLeft, stripTotal)
          baseTopLeft = max(topBarLeft, stripTotal)
          bottomBarLeft = max(bottomBarLeft, stripTotal)
          contentRight = max(contentRight, oppRight)
          baseTopRight = max(topBarRight, oppRight)
          bottomBarRight = max(bottomBarRight, oppRight)
        } else {
          let oppLeft = max(safe.left, cornerH.left, minOppositeBreathing)
          contentRight = max(contentRight, stripTotal)
          baseTopRight = max(topBarRight, stripTotal)
          bottomBarRight = max(bottomBarRight, stripTotal)
          contentLeft = max(contentLeft, oppLeft)
          baseTopLeft = max(topBarLeft, oppLeft)
          bottomBarLeft = max(bottomBarLeft, oppLeft)
        }
        topBarLeft = baseTopLeft
        topBarRight = baseTopRight

        // Guard top floating buttons in vertical-bar postures against an expanded Dynamic Island,
        // screen-recording pill, or Bluetooth/device banner encroaching into the top bar row.
        let topRowBottom = topBarTop + 52
        var extraTopLeft = baseTopLeft
        var extraTopRight = baseTopRight
        var topDropY: CGFloat = topBarTop
        var mustDropTopBar = false
        for region in activeOcclusions {
          let f = region.frame
          guard !f.isEmpty, f.width > 0, f.height > 0 else { continue }
          // Skip occlusions strictly contained inside the vertical bar strip (already avoided by stripTotal).
          let strictlyInVerticalStrip = isLeading
            ? (f.maxX <= stripTotal + 2)
            : (f.minX >= bounds.width - stripTotal - 2)
          if strictlyInVerticalStrip { continue }
          guard f.minY < topRowBottom && f.maxY > 0 else { continue }

          let crossesCenter = f.minX < bounds.width * 0.42 && f.maxX > bounds.width * 0.58
          if crossesCenter {
            mustDropTopBar = true
            topDropY = max(topDropY, f.maxY + 4)
          } else if f.minX >= bounds.width * 0.42 {
            extraTopRight = max(extraTopRight, bounds.width - f.minX + 10)
            topDropY = max(topDropY, f.maxY + 4)
          } else {
            extraTopLeft = max(extraTopLeft, f.maxX + 10)
            topDropY = max(topDropY, f.maxY + 4)
          }
        }
        if topBarRegion.top > topBarTop + 4 && topBarRegion.top < bounds.height * 0.35 {
          mustDropTopBar = true
          topDropY = max(topDropY, topBarRegion.top + 2)
        }
        let minTopBarUsableW: CGFloat = isUnfoldedCanvas ? 320 : 220
        if mustDropTopBar || (bounds.width - extraTopLeft - extraTopRight < minTopBarUsableW) {
          topBarTop = max(topBarTop, topDropY)
          topBarLeft = baseTopLeft
          topBarRight = baseTopRight
        } else {
          topBarLeft = extraTopLeft
          topBarRight = extraTopRight
        }
      } else {
        // Horizontal bars mode:
        // Only unfolded iPhone Duo inner screen (min(width, height) >= 600) needs corner-adapted
        // side insets and top-right status indicator clearance. Standard slab / folded iPhones
        // keep native horizontal safeAreaInsets (0 in portrait) while still dropping topBarTop
        // if an active Dynamic Island / Live Activity expands below safeArea.top.
        let isUnfoldedInner = min(bounds.width, bounds.height) >= 600
        let isUnfoldedPortrait = isUnfoldedInner && bounds.width >= 600
        let topBandScanLimit = max(safe.top, 84) + 32

        if isUnfoldedInner {
          let cornerH = edgeInsets(for: .safeArea(cornerAdaptation: .horizontal))
          let minSideCorner: CGFloat = isUnfoldedPortrait ? 8 : 0
          let baseLeft = max(contentLeft, cornerH.left, minSideCorner)
          let baseRight = max(contentRight, cornerH.right, minSideCorner)
          contentLeft = baseLeft
          contentRight = baseRight
          bottomBarLeft = max(bottomBarLeft, cornerH.left, minSideCorner)
          bottomBarRight = max(bottomBarRight, cornerH.right, minSideCorner)

          var rightStatusClearance: CGFloat = 0
          var leftStatusClearance: CGFloat = 0
          var maxActiveTopOcclusionBottom: CGFloat = 0
          var hasCenterTopOcclusion = false

          for region in activeOcclusions {
            let f = region.frame
            guard !f.isEmpty, f.width > 0, f.height > 0 else { continue }
            guard f.minY < topBandScanLimit && f.maxY > 0 else { continue }

            maxActiveTopOcclusionBottom = max(maxActiveTopOcclusionBottom, f.maxY)

            if f.minX >= bounds.width * 0.35 {
              rightStatusClearance = max(rightStatusClearance, bounds.width - f.minX + 12)
            } else if f.maxX <= bounds.width * 0.65 {
              leftStatusClearance = max(leftStatusClearance, f.maxX + 12)
            } else {
              hasCenterTopOcclusion = true
            }
          }

          if let win = window, let rawSb = win.windowScene?.statusBarManager?.statusBarFrame, !rawSb.isEmpty {
            let sb = win.convert(rawSb, to: self)
            if sb.minY < topBandScanLimit && sb.height > 0 && sb.height <= 120 {
              if sb.height > safe.top + 4 {
                maxActiveTopOcclusionBottom = max(maxActiveTopOcclusionBottom, sb.maxY)
              }
              if sb.minX >= bounds.width * 0.35 && sb.width < bounds.width * 0.65 {
                rightStatusClearance = max(rightStatusClearance, bounds.width - sb.minX + 12)
              } else if sb.maxX <= bounds.width * 0.65 && sb.width < bounds.width * 0.65 {
                leftStatusClearance = max(leftStatusClearance, sb.maxX + 12)
              } else if sb.width >= bounds.width * 0.65 && sb.height > 54 {
                hasCenterTopOcclusion = true
                maxActiveTopOcclusionBottom = max(maxActiveTopOcclusionBottom, sb.maxY)
              }
            }
          }

          // Inspect Apple's official .bar(onEdge: .top) region AND live probe frame for real-time
          // status bar + Dynamic Island / Live Activity clearance on all sides.
          if topBarRegion.right > 0 {
            if topBarRegion.right < bounds.width * 0.65 {
              rightStatusClearance = max(rightStatusClearance, topBarRegion.right + 10)
            } else {
              hasCenterTopOcclusion = true
            }
          }
          if topBarRegion.left > 0 {
            if topBarRegion.left < bounds.width * 0.45 {
              leftStatusClearance = max(leftStatusClearance, topBarRegion.left + 10)
            } else {
              hasCenterTopOcclusion = true
            }
          }
          if topBarRegion.top > safe.top + 4 && topBarRegion.top < bounds.height * 0.35 {
            maxActiveTopOcclusionBottom = max(maxActiveTopOcclusionBottom, topBarRegion.top)
          }
          if let topProbe = topBarGuideProbe, !topProbe.frame.isEmpty {
            let probeRight = bounds.width - topProbe.frame.maxX
            let probeLeft = topProbe.frame.minX
            if probeRight > 0 && probeRight < bounds.width * 0.65 {
              rightStatusClearance = max(rightStatusClearance, probeRight + 10)
            } else if probeRight >= bounds.width * 0.65 {
              hasCenterTopOcclusion = true
            }
            if probeLeft > 0 && probeLeft < bounds.width * 0.45 {
              leftStatusClearance = max(leftStatusClearance, probeLeft + 10)
            }
            if topProbe.frame.minY > safe.top + 4 && topProbe.frame.minY < bounds.height * 0.35 {
              maxActiveTopOcclusionBottom = max(maxActiveTopOcclusionBottom, topProbe.frame.minY)
            }
          }

          let candidateLeft = max(baseLeft, leftStatusClearance)
          let candidateRight = max(baseRight, rightStatusClearance, isUnfoldedPortrait ? 144 : 0)
          let availableInlineWidth = bounds.width - candidateLeft - candidateRight
          let tallerThanStatusBand = maxActiveTopOcclusionBottom > max(safe.top, 60) + 6

          // iPhone Duo unfolded inner display in portrait:
          // Keep the 44pt floating bar inline inside the top status band ONLY when Dynamic Island /
          // Live Activity stays within the status band height and leaves >= 340pt of usable width;
          // otherwise automatically drop the bar cleanly below the expanded Dynamic Island.
          if isUnfoldedPortrait && safe.top >= 44 && !hasCenterTopOcclusion && !tallerThanStatusBand && availableInlineWidth >= 340 {
            let bandH = safe.top
            let pillTop = max(10, ((bandH - 44) / 2).rounded() + 4)
            topBarTop = max(2, pillTop - 8)
            topBarLeft = candidateLeft
            topBarRight = candidateRight
          } else {
            topBarTop = max(safe.top, maxActiveTopOcclusionBottom > 0 ? (maxActiveTopOcclusionBottom + 4) : safe.top)
            topBarLeft = baseLeft
            topBarRight = baseRight
          }
        } else {
          // Compact / folded / standard iPhone in horizontal-bar posture:
          // Drop topBarTop whenever an active Dynamic Island / Live Activity / recording banner
          // extends deeper than safeAreaInsets.top so top buttons are never covered.
          var maxActiveTopBottom = safe.top
          for region in activeOcclusions {
            let f = region.frame
            guard !f.isEmpty, f.width > 0, f.height > 0 else { continue }
            guard f.minY < topBandScanLimit && f.maxY > safe.top + 1 else { continue }
            maxActiveTopBottom = max(maxActiveTopBottom, f.maxY + 4)
          }
          if topBarRegion.top > safe.top + 2 && topBarRegion.top < bounds.height * 0.35 {
            maxActiveTopBottom = max(maxActiveTopBottom, topBarRegion.top + 2)
          }
          if let topProbe = topBarGuideProbe,
             !topProbe.frame.isEmpty,
             topProbe.frame.minY > safe.top + 2,
             topProbe.frame.minY < bounds.height * 0.35 {
            maxActiveTopBottom = max(maxActiveTopBottom, topProbe.frame.minY + 2)
          }
          topBarTop = max(topBarTop, maxActiveTopBottom)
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
