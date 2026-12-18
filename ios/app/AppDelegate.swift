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

    // 0) Hook makeEffectWithTint:explicitTint: so UIGlassEffect never enables UIKit's
    // interactive touch-spotlight recognizer inside React Native Fabric (where RCTSurfaceTouchHandler
    // can cancel/interrupt touch-up and leave an opaque circular press blob + bloated glass bridge
    // stuck on buttons across the app).
    let makeEffectSel = NSSelectorFromString("makeEffectWithTint:explicitTint:")
    if let makeMethod = class_getInstanceMethod(cls, makeEffectSel) {
      typealias MakeIMP = @convention(c) (AnyObject, Selector, UIColor?, ObjCBool) -> UIVisualEffect?
      let origImp = unsafeBitCast(method_getImplementation(makeMethod), to: MakeIMP.self)
      let block: @convention(block) (UIView, UIColor?, ObjCBool) -> UIVisualEffect? = {
        view, tint, explicitTint in
        let effect = origImp(view, makeEffectSel, tint, explicitTint)
        if #available(iOS 26.0, *), let glass = effect as? UIGlassEffect {
          glass.isInteractive = false
        }
        return effect
      }
      method_setImplementation(makeMethod, imp_implementationWithBlock(block))
    }

    // 1) Hook didMoveToWindow (added directly on LiquidGlassmorphismView without mutating UIView).
    let moveSel = #selector(UIView.didMoveToWindow)
    if let superCls = class_getSuperclass(cls),
       let superMethod = class_getInstanceMethod(superCls, moveSel) {
      typealias VoidIMP = @convention(c) (AnyObject, Selector) -> Void
      let origMethod = class_getInstanceMethod(cls, moveSel)
      let superImp = unsafeBitCast(method_getImplementation(superMethod), to: VoidIMP.self)
      let block: @convention(block) (UIView) -> Void = { view in
        superImp(view, moveSel)
        handleStateChange(view)
      }
      let imp = imp_implementationWithBlock(block)
      if !class_addMethod(cls, moveSel, imp, method_getTypeEncoding(superMethod)),
         let existing = origMethod {
        let existingImp = unsafeBitCast(method_getImplementation(existing), to: VoidIMP.self)
        let wrapBlock: @convention(block) (UIView) -> Void = { view in
          existingImp(view, moveSel)
          handleStateChange(view)
        }
        method_setImplementation(existing, imp_implementationWithBlock(wrapBlock))
      }
    }

    // 2) Hook layoutSubviews on LiquidGlassmorphismView directly.
    let layoutSel = #selector(UIView.layoutSubviews)
    if let layoutMethod = class_getInstanceMethod(cls, layoutSel) {
      typealias VoidIMP = @convention(c) (AnyObject, Selector) -> Void
      let origImp = unsafeBitCast(method_getImplementation(layoutMethod), to: VoidIMP.self)
      let block: @convention(block) (UIView) -> Void = { view in
        origImp(view, layoutSel)
        handleStateChange(view)
      }
      method_setImplementation(layoutMethod, imp_implementationWithBlock(block))
    }

    // 3) Hook prepareForRecycle to clear stale UIGlassEffect & reset materialization state.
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
    guard findPrimaryGlassEffectView(in: view) != nil else { return }

    setMaterialized(view, true)
    DispatchQueue.main.async { [weak view] in
      guard let view = view, view.window != nil, !view.bounds.isEmpty else { return }
      guard let ev = findPrimaryGlassEffectView(in: view), let current = ev.effect else { return }
      let fresh = (current.copy() as? UIVisualEffect) ?? current
      if #available(iOS 26.0, *), let glass = fresh as? UIGlassEffect {
        glass.isInteractive = false
      }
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
