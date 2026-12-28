internal import Expo
import ObjectiveC.runtime
import React
import ReactAppDependencyProvider
import UIKit

@main
class AppDelegate: ExpoAppDelegate {
  var window: UIWindow?

  var reactNativeDelegate: ExpoReactNativeFactoryDelegate?
  var reactNativeFactory: RCTReactNativeFactory?
  var launchOptions: [UIApplication.LaunchOptionsKey: Any]?

  func ensureReactNativeFactory() -> RCTReactNativeFactory {
    if let existing = reactNativeFactory {
      return existing
    }
    let delegate = ReactNativeDelegate()
    let factory = ExpoReactNativeFactory(delegate: delegate)
    delegate.dependencyProvider = RCTAppDependencyProvider()
    reactNativeDelegate = delegate
    reactNativeFactory = factory
    return factory
  }

  public override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    LiquidGlassMaterializationGuard.installIfNeeded()
    self.launchOptions = launchOptions
    _ = ensureReactNativeFactory()
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  public func application(
    _ application: UIApplication,
    configurationForConnecting connectingSceneSession: UISceneSession,
    options: UIScene.ConnectionOptions
  ) -> UISceneConfiguration {
    let config = UISceneConfiguration(
      name: "Default Configuration",
      sessionRole: connectingSceneSession.role
    )
    config.delegateClass = SceneDelegate.self
    return config
  }

  // Linking API
  public override func application(
    _ app: UIApplication,
    open url: URL,
    options: [UIApplication.OpenURLOptionsKey: Any] = [:]
  ) -> Bool {
    return super.application(app, open: url, options: options)
      || RCTLinkingManager.application(app, open: url, options: options)
  }

  // Universal Links
  public override func application(
    _ application: UIApplication,
    continue userActivity: NSUserActivity,
    restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void
  ) -> Bool {
    let result = RCTLinkingManager.application(
      application,
      continue: userActivity,
      restorationHandler: restorationHandler
    )
    return super.application(
      application,
      continue: userActivity,
      restorationHandler: restorationHandler
    ) || result
  }

  public override func application(
    _ application: UIApplication,
    supportedInterfaceOrientationsFor window: UIWindow?
  ) -> UIInterfaceOrientationMask {
    let mask = super.application(application, supportedInterfaceOrientationsFor: window)
    return mask.isEmpty ? .allButUpsideDown : mask
  }
}

@objc(SceneDelegate)
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  private var appDelegate: AppDelegate? {
    UIApplication.shared.delegate as? AppDelegate
  }

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene else { return }

    let window = UIWindow(windowScene: windowScene)
    self.window = window

    if let appDelegate = appDelegate {
      appDelegate.window = window
      let factory = appDelegate.ensureReactNativeFactory()
      factory.startReactNative(
        withModuleName: "main",
        in: window,
        launchOptions: appDelegate.launchOptions
      )
      DuoLayoutTracker.shared.attach(to: window)
    }

    if !connectionOptions.urlContexts.isEmpty {
      self.scene(scene, openURLContexts: connectionOptions.urlContexts)
    }
    for activity in connectionOptions.userActivities {
      self.scene(scene, continue: activity)
    }
  }

  func sceneDidBecomeActive(_ scene: UIScene) {
    appDelegate?.applicationDidBecomeActive(UIApplication.shared)
  }

  func sceneWillResignActive(_ scene: UIScene) {
    appDelegate?.applicationWillResignActive(UIApplication.shared)
  }

  func sceneWillEnterForeground(_ scene: UIScene) {
    appDelegate?.applicationWillEnterForeground(UIApplication.shared)
  }

  func sceneDidEnterBackground(_ scene: UIScene) {
    appDelegate?.applicationDidEnterBackground(UIApplication.shared)
  }

  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    let app = UIApplication.shared
    for context in URLContexts {
      _ = appDelegate?.application(app, open: context.url, options: [:])
    }
  }

  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    let app = UIApplication.shared
    _ = appDelegate?.application(app, continue: userActivity, restorationHandler: { _ in })
  }
}

class ReactNativeDelegate: ExpoReactNativeFactoryDelegate {
  // Extension point for config-plugins

  override func sourceURL(for bridge: RCTBridge) -> URL? {
    // needed to return the correct URL for expo-dev-client.
    bridge.bundleURL ?? bundleURL()
  }

  override func bundleURL() -> URL? {
#if DEBUG
    return RCTBundleURLProvider.sharedSettings().jsBundleURL(
      forBundleRoot: ".expo/.virtual-metro-entry"
    )
#else
    return Bundle.main.url(forResource: "main", withExtension: "jsbundle")
#endif
  }
}

/// Ensures iOS 26+ UIGlassEffect views mounted in Fabric lists/transitions always materialize their
/// live glass backdrop once attached to a window with non-empty bounds, and clears stale effects
/// during Fabric view recycling.
private enum LiquidGlassMaterializationGuard {
  private static var installed = false
  private static var materializedKey: UInt8 = 0

  static func installIfNeeded() {
    guard !installed else { return }
    installed = true

    guard #available(iOS 26.0, *) else { return }
    guard let cls: AnyClass = NSClassFromString("LiquidGlassmorphismView") else { return }

    // 1) Hook didMoveToWindow (added directly on LiquidGlassmorphismView without mutating UIView).
    let moveSel = #selector(UIView.didMoveToWindow)
    if let superCls = class_getSuperclass(cls),
       let superMethod = class_getInstanceMethod(superCls, moveSel) {
      typealias VoidIMP = @convention(c) (AnyObject, Selector) -> Void
      let origMethod = class_getInstanceMethod(cls, moveSel)
      let superImp = unsafeBitCast(method_getImplementation(superMethod), to: VoidIMP.self)
      let block: @convention(block) (UIView) -> Void = { view in
        superImp(view, moveSel)
        ensureInteractiveOverflow(view)
        handleStateChange(view)
      }
      let imp = imp_implementationWithBlock(block)
      if !class_addMethod(cls, moveSel, imp, method_getTypeEncoding(superMethod)),
         let existing = origMethod {
        let existingImp = unsafeBitCast(method_getImplementation(existing), to: VoidIMP.self)
        let wrapBlock: @convention(block) (UIView) -> Void = { view in
          existingImp(view, moveSel)
          ensureInteractiveOverflow(view)
          handleStateChange(view)
        }
        method_setImplementation(existing, imp_implementationWithBlock(wrapBlock))
      }
    }

    // 2) Hook setClipsToBounds: on LiquidGlassmorphismView so `self.clipsToBounds = YES` in
    // LiquidGlassmorphismView.updateProps: never clips UIKit's interactive UIGlassEffect press
    // expansion & white luminous highlight bloom to the resting bounds.
    let clipsSel = #selector(setter: UIView.clipsToBounds)
    if let superCls = class_getSuperclass(cls),
       let superMethod = class_getInstanceMethod(superCls, clipsSel) {
      typealias SetBoolIMP = @convention(c) (AnyObject, Selector, ObjCBool) -> Void
      let origMethod = class_getInstanceMethod(cls, clipsSel)
      let superImp = unsafeBitCast(method_getImplementation(superMethod), to: SetBoolIMP.self)
      let block: @convention(block) (UIView, ObjCBool) -> Void = { view, clips in
        if clips.boolValue && shouldAllowGlassOverflow(view) {
          superImp(view, clipsSel, ObjCBool(false))
        } else {
          superImp(view, clipsSel, clips)
        }
      }
      let imp = imp_implementationWithBlock(block)
      if !class_addMethod(cls, clipsSel, imp, method_getTypeEncoding(superMethod)),
         let existing = origMethod {
        let existingImp = unsafeBitCast(method_getImplementation(existing), to: SetBoolIMP.self)
        let wrapBlock: @convention(block) (UIView, ObjCBool) -> Void = { view, clips in
          if clips.boolValue && shouldAllowGlassOverflow(view) {
            existingImp(view, clipsSel, ObjCBool(false))
          } else {
            existingImp(view, clipsSel, clips)
          }
        }
        method_setImplementation(existing, imp_implementationWithBlock(wrapBlock))
      }
    }

    // 3) Hook layoutSubviews on LiquidGlassmorphismView directly.
    let layoutSel = #selector(UIView.layoutSubviews)
    if let layoutMethod = class_getInstanceMethod(cls, layoutSel) {
      typealias VoidIMP = @convention(c) (AnyObject, Selector) -> Void
      let origImp = unsafeBitCast(method_getImplementation(layoutMethod), to: VoidIMP.self)
      let block: @convention(block) (UIView) -> Void = { view in
        origImp(view, layoutSel)
        ensureInteractiveOverflow(view)
        handleStateChange(view)
      }
      method_setImplementation(layoutMethod, imp_implementationWithBlock(block))
    }

    // 4) Ensure LiquidGlassContainer never clips expanding interactive glass children.
    if let containerCls: AnyClass = NSClassFromString("LiquidGlassContainer"),
       let containerLayoutMethod = class_getInstanceMethod(containerCls, layoutSel) {
      typealias VoidIMP = @convention(c) (AnyObject, Selector) -> Void
      let origImp = unsafeBitCast(method_getImplementation(containerLayoutMethod), to: VoidIMP.self)
      let block: @convention(block) (UIView) -> Void = { view in
        origImp(view, layoutSel)
        if view.clipsToBounds {
          view.clipsToBounds = false
        }
        for subview in view.subviews {
          if let ev = subview as? UIVisualEffectView {
            if ev.clipsToBounds { ev.clipsToBounds = false }
            if ev.contentView.clipsToBounds { ev.contentView.clipsToBounds = false }
          }
        }
      }
      method_setImplementation(containerLayoutMethod, imp_implementationWithBlock(block))
    }

    // 5) Hook prepareForRecycle to clear stale UIGlassEffect & reset materialization state.
    let recycleSel = NSSelectorFromString("prepareForRecycle")
    if let recycleMethod = class_getInstanceMethod(cls, recycleSel) {
      typealias VoidIMP = @convention(c) (AnyObject, Selector) -> Void
      let origImp = unsafeBitCast(method_getImplementation(recycleMethod), to: VoidIMP.self)
      let block: @convention(block) (UIView) -> Void = { view in
        setMaterialized(view, false)
        for subview in view.subviews {
          if let ev = subview as? UIVisualEffectView {
            ev.effect = nil
          }
        }
        origImp(view, recycleSel)
      }
      method_setImplementation(recycleMethod, imp_implementationWithBlock(block))
    }
  }

  private static func shouldAllowGlassOverflow(_ view: UIView) -> Bool {
    guard view.layer.mask == nil else { return false }
    guard #available(iOS 26.0, *) else { return false }
    guard let ev = findPrimaryGlassEffectView(in: view),
          let glass = ev.effect as? UIGlassEffect else {
      return false
    }
    return glass.isInteractive
  }

  private static func ensureInteractiveOverflow(_ view: UIView) {
    guard view.layer.mask == nil else { return }
    guard #available(iOS 26.0, *) else { return }
    guard let ev = findPrimaryGlassEffectView(in: view),
          let glass = ev.effect as? UIGlassEffect,
          glass.isInteractive else {
      return
    }
    if view.clipsToBounds {
      view.clipsToBounds = false
    }
    if view.layer.masksToBounds {
      view.layer.masksToBounds = false
    }
    if ev.clipsToBounds {
      ev.clipsToBounds = false
    }
    if ev.contentView.clipsToBounds {
      ev.contentView.clipsToBounds = false
    }
  }

  private static func isMaterialized(_ view: UIView) -> Bool {
    (objc_getAssociatedObject(view, &materializedKey) as? NSNumber)?.boolValue ?? false
  }

  private static func setMaterialized(_ view: UIView, _ value: Bool) {
    objc_setAssociatedObject(
      view,
      &materializedKey,
      NSNumber(value: value),
      .OBJC_ASSOCIATION_RETAIN_NONATOMIC
    )
  }

  private static func findPrimaryGlassEffectView(in view: UIView) -> UIVisualEffectView? {
    for subview in view.subviews.reversed() {
      if let ev = subview as? UIVisualEffectView, let effect = ev.effect {
        let name = NSStringFromClass(type(of: effect))
        if name.contains("Glass") {
          return ev
        }
      }
    }
    return nil
  }

  private static func handleStateChange(_ view: UIView) {
    guard view.window != nil else {
      setMaterialized(view, false)
      return
    }
    guard !view.bounds.isEmpty else { return }
    guard !isMaterialized(view) else { return }
    guard let initialEv = findPrimaryGlassEffectView(in: view) else { return }
    // Never tear down/re-assign interactive UIGlassEffect views — re-assigning `effect` on
    // interactive glass corrupts UIKit's interactive highlight/bloom sublayers on iOS 26/27.
    // Non-interactive FlatList cards are the only views susceptible to zero-bounds backdrop loss.
    if #available(iOS 26.0, *), let glass = initialEv.effect as? UIGlassEffect, glass.isInteractive {
      setMaterialized(view, true)
      return
    }

    setMaterialized(view, true)
    DispatchQueue.main.async { [weak view] in
      guard let view = view, view.window != nil, !view.bounds.isEmpty else { return }
      guard let ev = findPrimaryGlassEffectView(in: view), let current = ev.effect else { return }
      if #available(iOS 26.0, *), let glass = current as? UIGlassEffect, glass.isInteractive {
        return
      }
      let fresh = (current.copy() as? UIVisualEffect) ?? current
      UIView.performWithoutAnimation {
        ev.frame = view.bounds
        ev.effect = nil
        ev.effect = fresh
        ev.setNeedsLayout()
        ev.layoutIfNeeded()
      }
    }
  }
}
