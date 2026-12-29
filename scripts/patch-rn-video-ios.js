#!/usr/bin/env node
/**
 * Patch react-native-video iOS native sources to fix:
 *   1. RCTVideo.swift:
 *      - Eliminate Xcode AVFoundation Hang Risk by avoiding synchronous `_playerItem.asset.duration`
 *        and `videoTrack.naturalSize` access on the main actor inside `handleReadyToPlay()`.
 *      - Fix iOS auto-PiP entry & tap-to-restore reliability:
 *        * Track `willStartPictureInPicture` / `failedToStart` / `willStop` / `willRestore` so
 *          `applicationDidEnterBackground` never detaches `_playerLayer?.player = nil` while
 *          auto-PiP is starting or active.
 *        * Avoid disrupting an active PiP restore transition in `applicationWillEnterForeground`.
 *        * Reattach `_playerLayer?.player`, re-layout, and resume playback if iOS paused `_player`
 *          on PiP exit / foreground return while `!_paused`.
 *   2. RCTPictureInPicture.swift & RCTPlayerObserver.swift:
 *      - Store `_restoreUserInterfaceForPIPStopCompletionHandler` BEFORE invoking JS callbacks.
 *      - Complete immediately when no JS listener is registered, and add a token-scoped 80ms safety
 *        fallback so iOS `AVPictureInPictureController` restore never hangs if JS/Fabric drops or
 *        deduplicates the `restoreUserInterfaceForPIPStopCompletionHandler` boolean prop (e.g. on
 *        repeated PiP restores or busy foreground wakeup).
 *   3. AudioSessionManager.swift:
 *      - Never add `.mixWithOthers` when any registered player has PiP enabled or active (required
 *        by Apple AVKit so brief buffering/pauses don't break PiP).
 *   4. RCTVideoManager.swift:
 *      - Unwrap Fabric LegacyViewManagerInterop container subviews in `performOnVideoView`.
 *   5. NowPlayingInfoCenterManager.swift:
 *      - Avoid synchronous `currentItem.asset.duration` and unloaded `commonMetadata` access on
 *        the main thread.
 *
 * Idempotent: safe to run repeatedly via `npm postinstall` and `ios/Podfile` `post_install`.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const projectRoot = path.join(__dirname, '..');
const videoDir = path.join(projectRoot, 'node_modules', 'react-native-video', 'ios', 'Video');

function patchFile(filePath, replacements) {
  if (!fs.existsSync(filePath)) return { skipped: true, changed: false };
  const original = fs.readFileSync(filePath, 'utf8');
  let next = original;
  for (const { marker, target, replacement } of replacements) {
    if (next.includes(marker)) continue;
    if (next.includes(target)) {
      next = next.replace(target, replacement);
    } else {
      console.warn(`[patch-rn-video-ios] target not found in ${path.basename(filePath)} for marker: ${marker}`);
    }
  }
  if (next === original) return { skipped: false, changed: false };
  fs.writeFileSync(filePath, next, 'utf8');
  return { skipped: false, changed: true };
}

const rctVideoPath = path.join(videoDir, 'RCTVideo.swift');
const rctVideoRes = patchFile(rctVideoPath, [
  {
    marker: 'await _playerItem.asset.load(.duration)',
    target: '                var duration = Float(CMTimeGetSeconds(_playerItem.asset.duration))',
    replacement: [
      '                let loadedDuration: CMTime',
      '                if _playerItem.duration.isValid && !_playerItem.duration.isIndefinite {',
      '                    loadedDuration = _playerItem.duration',
      '                } else if #available(iOS 15.0, tvOS 15.0, visionOS 1.0, *) {',
      '                    loadedDuration = (try? await _playerItem.asset.load(.duration)) ?? _playerItem.duration',
      '                } else {',
      '                    loadedDuration = _playerItem.asset.duration',
      '                }',
      '                var duration = Float(CMTimeGetSeconds(loadedDuration))',
    ].join('\n'),
  },
  {
    marker: 'await videoTrack.load(.naturalSize)',
    target: '                    let naturalSize = videoTrack.naturalSize',
    replacement: [
      '                    let naturalSize: CGSize',
      '                    if #available(iOS 15.0, tvOS 15.0, visionOS 1.0, *) {',
      '                        naturalSize = (try? await videoTrack.load(.naturalSize)) ?? .zero',
      '                    } else {',
      '                        naturalSize = videoTrack.naturalSize',
      '                    }',
    ].join('\n'),
  },
  {
    marker: 'private var _isRestoringFromPictureInPicture = false',
    target: [
      '    private var _pip: RCTPictureInPicture?',
      '    private var _isPictureInPictureActive = false',
    ].join('\n'),
    replacement: [
      '    private var _pip: RCTPictureInPicture?',
      '    private var _isPictureInPictureActive = false',
      '    private var _isPictureInPictureStarting = false',
      '    private var _isRestoringFromPictureInPicture = false',
      '    private var _wasPlayingBeforePipStop = false',
    ].join('\n'),
  },
  {
    marker: 'func isPictureInPictureActiveOrStarting() -> Bool',
    target: [
      '    func handlePictureInPictureEnter() {',
      '        _isPictureInPictureActive = true',
      '        onPictureInPictureStatusChanged?(["isActive": NSNumber(value: true)])',
      '    }',
      '',
      '    func handlePictureInPictureExit() {',
      '        _isPictureInPictureActive = false',
      '        onPictureInPictureStatusChanged?(["isActive": NSNumber(value: false)])',
      '',
      '        // To continue audio playback in backgroud we need to set',
      '        // player in _playerLayer & _playerViewController to nil',
      '        let appState = UIApplication.shared.applicationState',
      '        if _playInBackground && appState == .background {',
      '            _playerLayer?.player = nil',
      '            _playerViewController?.player = nil',
      '            _player?.play()',
      '        }',
      '    }',
      '',
      '    func handleRestoreUserInterfaceForPictureInPictureStop() {',
      '        onRestoreUserInterfaceForPictureInPictureStop?([:])',
      '    }',
      '',
      '    func isPictureInPictureActive() -> Bool {',
      '        #if os(iOS)',
      '            return _isPictureInPictureActive',
      '        #else',
      '            return false',
      '        #endif',
      '    }',
      '',
      '    func initPictureinPicture() {',
      '        #if os(iOS)',
      '            if _pip == nil {',
      '                _pip = RCTPictureInPicture({ [weak self] in',
      '                    self?._onPictureInPictureEnter()',
      '                }, { [weak self] in',
      '                    self?._onPictureInPictureExit()',
      '                }, { [weak self] in',
      '                    self?.onRestoreUserInterfaceForPictureInPictureStop?([:])',
      '                })',
      '            }',
    ].join('\n'),
    replacement: [
      '    func handlePictureInPictureEnter() {',
      '        _isPictureInPictureStarting = false',
      '        _isRestoringFromPictureInPicture = false',
      '        _isPictureInPictureActive = true',
      '        onPictureInPictureStatusChanged?(["isActive": NSNumber(value: true)])',
      '    }',
      '',
      '    func handlePictureInPictureExit() {',
      '        _isPictureInPictureStarting = false',
      '        _isPictureInPictureActive = false',
      '        let wasRestoring = _isRestoringFromPictureInPicture',
      '        let shouldResumeAfterRestore = !_paused && (wasRestoring || _wasPlayingBeforePipStop)',
      '        _isRestoringFromPictureInPicture = false',
      '        _wasPlayingBeforePipStop = false',
      '        onPictureInPictureStatusChanged?(["isActive": NSNumber(value: false)])',
      '',
      '        // To continue audio playback in background when PiP was closed (not restored),',
      '        // detach player from _playerLayer & _playerViewController.',
      '        let appState = UIApplication.shared.applicationState',
      '        if !wasRestoring && _playInBackground && appState == .background {',
      '            _playerLayer?.player = nil',
      '            _playerViewController?.player = nil',
      '            _player?.play()',
      '        } else {',
      '            if let player = _player {',
      '                if let layer = _playerLayer, layer.player !== player {',
      '                    layer.player = player',
      '                }',
      '                if let pvc = _playerViewController, pvc.player !== player {',
      '                    pvc.player = player',
      '                }',
      '            }',
      '            self.setNeedsLayout()',
      '            self.layoutIfNeeded()',
      '            if shouldResumeAfterRestore {',
      '                DispatchQueue.main.async { [weak self] in',
      '                    guard let self, !self._paused, let player = self._player else { return }',
      '                    if player.timeControlStatus == .paused || player.rate == 0 {',
      '                        if #available(iOS 10.0, *), !self._automaticallyWaitsToMinimizeStalling {',
      '                            player.playImmediately(atRate: self._rate)',
      '                        } else {',
      '                            player.play()',
      '                            player.rate = self._rate',
      '                        }',
      '                    }',
      '                }',
      '            }',
      '        }',
      '    }',
      '',
      '    func handleRestoreUserInterfaceForPictureInPictureStop() {',
      '        _isRestoringFromPictureInPicture = true',
      '        _wasPlayingBeforePipStop = !_paused || (_player?.rate ?? 0) > 0',
      '        if let player = _player {',
      '            if let layer = _playerLayer, layer.player !== player {',
      '                layer.player = player',
      '            }',
      '            if let pvc = _playerViewController, pvc.player !== player {',
      '                pvc.player = player',
      '            }',
      '        }',
      '        self.setNeedsLayout()',
      '        self.layoutIfNeeded()',
      '        onRestoreUserInterfaceForPictureInPictureStop?([:])',
      '    }',
      '',
      '    func isPictureInPictureActive() -> Bool {',
      '        #if os(iOS)',
      '            return _isPictureInPictureActive',
      '        #else',
      '            return false',
      '        #endif',
      '    }',
      '',
      '    func isPictureInPictureActiveOrStarting() -> Bool {',
      '        #if os(iOS)',
      '            return _isPictureInPictureActive',
      '                || _isPictureInPictureStarting',
      '                || (_pip?.isPictureInPictureActiveOrStarting == true)',
      '        #else',
      '            return false',
      '        #endif',
      '    }',
      '',
      '    func isPictureInPictureEnabledOrActive() -> Bool {',
      '        #if os(iOS)',
      '            return isPictureInPictureActiveOrStarting() || _enterPictureInPictureOnLeave',
      '        #else',
      '            return false',
      '        #endif',
      '    }',
      '',
      '    func initPictureinPicture() {',
      '        #if os(iOS)',
      '            if _pip == nil {',
      '                _pip = RCTPictureInPicture({ [weak self] in',
      '                    self?._onPictureInPictureEnter()',
      '                }, { [weak self] in',
      '                    self?._onPictureInPictureExit()',
      '                }, { [weak self] in',
      '                    self?.onRestoreUserInterfaceForPictureInPictureStop?([:])',
      '                })',
      '                _pip?.onWillStartPictureInPicture = { [weak self] in',
      '                    self?._isPictureInPictureStarting = true',
      '                }',
      '                _pip?.onFailedToStartPictureInPicture = { [weak self] in',
      '                    self?._isPictureInPictureStarting = false',
      '                }',
      '                _pip?.onWillStopPictureInPicture = { [weak self] in',
      '                    guard let self else { return }',
      '                    self._wasPlayingBeforePipStop = !self._paused || (self._player?.rate ?? 0) > 0',
      '                }',
      '                _pip?.onWillRestorePictureInPicture = { [weak self] in',
      '                    guard let self else { return }',
      '                    self._isRestoringFromPictureInPicture = true',
      '                    self._wasPlayingBeforePipStop = !self._paused || (self._player?.rate ?? 0) > 0',
      '                    if let player = self._player {',
      '                        if let layer = self._playerLayer, layer.player !== player {',
      '                            layer.player = player',
      '                        }',
      '                        if let pvc = self._playerViewController, pvc.player !== player {',
      '                            pvc.player = player',
      '                        }',
      '                    }',
      '                    self.setNeedsLayout()',
      '                    self.layoutIfNeeded()',
      '                }',
      '                _pip?.hasRestoreUserInterfaceListener = { [weak self] in',
      '                    return self?.onRestoreUserInterfaceForPictureInPictureStop != nil',
      '                }',
      '            }',
    ].join('\n'),
  },
  {
    marker: 'let autoPipPossible = _enterPictureInPictureOnLeave',
    target: [
      '    @objc',
      '    func applicationDidBecomeActive(notification _: NSNotification!) {',
      '        let isExternalPlaybackActive = getIsExternalPlaybackActive()',
      '        if _playInBackground || _playWhenInactive || !_isPlaying || isExternalPlaybackActive { return }',
      '',
      '        // Resume the player or any other tasks that should continue when the app becomes active.',
      '        _player?.play()',
      '        _player?.rate = _rate',
      '    }',
      '',
      '    @objc',
      '    func applicationDidEnterBackground(notification _: NSNotification!) {',
      '        if !_paused && isPictureInPictureActive() {',
      '            _player?.play()',
      '            _player?.rate = _rate',
      '        }',
      '        let isExternalPlaybackActive = getIsExternalPlaybackActive()',
      '        if !_playInBackground || isExternalPlaybackActive || isPictureInPictureActive() { return }',
      '        // Needed to play sound in background. See https://developer.apple.com/library/ios/qa/qa1668/_index.html',
      '        _playerLayer?.player = nil',
      '        _playerViewController?.player = nil',
      '    }',
      '',
      '    @objc',
      '    func applicationWillEnterForeground(notification _: NSNotification!) {',
      '        self.applyModifiers()',
      '        _playerLayer?.player = _player',
      '        _playerViewController?.player = _player',
      '    }',
    ].join('\n'),
    replacement: [
      '    @objc',
      '    func applicationDidBecomeActive(notification _: NSNotification!) {',
      '        if !isPictureInPictureActiveOrStarting() && !_isRestoringFromPictureInPicture {',
      '            if let player = _player {',
      '                if let layer = _playerLayer, layer.player !== player {',
      '                    layer.player = player',
      '                }',
      '                if let pvc = _playerViewController, pvc.player !== player {',
      '                    pvc.player = player',
      '                }',
      '                self.setNeedsLayout()',
      '                if !_paused && _playerItem?.status == .readyToPlay && (player.timeControlStatus == .paused || player.rate == 0) {',
      '                    if #available(iOS 10.0, *), !_automaticallyWaitsToMinimizeStalling {',
      '                        player.playImmediately(atRate: _rate)',
      '                    } else {',
      '                        player.play()',
      '                        player.rate = _rate',
      '                    }',
      '                }',
      '            }',
      '        }',
      '        let isExternalPlaybackActive = getIsExternalPlaybackActive()',
      '        if _playInBackground || _playWhenInactive || !_isPlaying || isExternalPlaybackActive { return }',
      '',
      '        // Resume the player or any other tasks that should continue when the app becomes active.',
      '        _player?.play()',
      '        _player?.rate = _rate',
      '    }',
      '',
      '    @objc',
      '    func applicationDidEnterBackground(notification _: NSNotification!) {',
      '        let pipActiveOrStarting = isPictureInPictureActiveOrStarting()',
      '        if !_paused && pipActiveOrStarting {',
      '            _player?.play()',
      '            _player?.rate = _rate',
      '        }',
      '        let isExternalPlaybackActive = getIsExternalPlaybackActive()',
      '        let autoPipPossible = _enterPictureInPictureOnLeave && (_pip?._pipController?.isPictureInPicturePossible == true)',
      '        if !_playInBackground || isExternalPlaybackActive || pipActiveOrStarting || autoPipPossible { return }',
      '        // Needed to play sound in background. See https://developer.apple.com/library/ios/qa/qa1668/_index.html',
      '        _playerLayer?.player = nil',
      '        _playerViewController?.player = nil',
      '    }',
      '',
      '    @objc',
      '    func applicationWillEnterForeground(notification _: NSNotification!) {',
      '        let pipInProgress = isPictureInPictureActiveOrStarting() || _isRestoringFromPictureInPicture',
      '        if !pipInProgress {',
      '            self.applyModifiers()',
      '        }',
      '        if let player = _player {',
      '            if let layer = _playerLayer, layer.player !== player {',
      '                layer.player = player',
      '            }',
      '            if let pvc = _playerViewController, pvc.player !== player {',
      '                pvc.player = player',
      '            }',
      '        }',
      '    }',
    ].join('\n'),
  },
]);

const pipPath = path.join(videoDir, 'Features', 'RCTPictureInPicture.swift');
const pipRes = patchFile(pipPath, [
  {
    marker: 'var isPictureInPictureActiveOrStarting: Bool',
    target: [
      '        private var _restoreUserInterfaceForPIPStopCompletionHandler: ((Bool) -> Void)?',
      '        private var _isPictureInPictureActive: Bool {',
      '            return _pipController?.isPictureInPictureActive ?? false',
      '        }',
    ].join('\n'),
    replacement: [
      '        private var _restoreUserInterfaceForPIPStopCompletionHandler: ((Bool) -> Void)?',
      '        private var _restoreToken: UInt64 = 0',
      '        private var _isStartingPictureInPicture = false',
      '        private var _isRestoringPictureInPicture = false',
      '        var onWillStartPictureInPicture: (() -> Void)?',
      '        var onFailedToStartPictureInPicture: (() -> Void)?',
      '        var onWillStopPictureInPicture: (() -> Void)?',
      '        var onWillRestorePictureInPicture: (() -> Void)?',
      '        var hasRestoreUserInterfaceListener: (() -> Bool)?',
      '        private var _isPictureInPictureActive: Bool {',
      '            return _pipController?.isPictureInPictureActive ?? false',
      '        }',
      '        var isPictureInPictureActiveOrStarting: Bool {',
      '            return _isStartingPictureInPicture || _isPictureInPictureActive',
      '        }',
    ].join('\n'),
  },
  {
    marker: 'pictureInPictureControllerWillStartPictureInPicture',
    target: [
      '        func pictureInPictureControllerDidStartPictureInPicture(_: AVPictureInPictureController) {',
      '            guard let _onPictureInPictureEnter else { return }',
      '',
      '            _onPictureInPictureEnter()',
      '        }',
      '',
      '        func pictureInPictureControllerDidStopPictureInPicture(_: AVPictureInPictureController) {',
      '            guard let _onPictureInPictureExit else { return }',
      '',
      '            _onPictureInPictureExit()',
      '        }',
      '',
      '        func pictureInPictureController(',
      '            _: AVPictureInPictureController,',
      '            restoreUserInterfaceForPictureInPictureStopWithCompletionHandler completionHandler: @escaping (Bool) -> Void',
      '        ) {',
      '            guard let _onRestoreUserInterfaceForPictureInPictureStop else { return }',
      '',
      '            _onRestoreUserInterfaceForPictureInPictureStop()',
      '',
      '            _restoreUserInterfaceForPIPStopCompletionHandler = completionHandler',
      '        }',
      '',
      '        func setRestoreUserInterfaceForPIPStopCompletionHandler(_ restore: Bool) {',
      '            guard let _restoreUserInterfaceForPIPStopCompletionHandler else { return }',
      '            _restoreUserInterfaceForPIPStopCompletionHandler(restore)',
      '            self._restoreUserInterfaceForPIPStopCompletionHandler = nil',
      '        }',
    ].join('\n'),
    replacement: [
      '        func pictureInPictureControllerWillStartPictureInPicture(_: AVPictureInPictureController) {',
      '            _isStartingPictureInPicture = true',
      '            onWillStartPictureInPicture?()',
      '        }',
      '',
      '        func pictureInPictureController(',
      '            _: AVPictureInPictureController,',
      '            failedToStartPictureInPictureWithError _: Error',
      '        ) {',
      '            _isStartingPictureInPicture = false',
      '            onFailedToStartPictureInPicture?()',
      '        }',
      '',
      '        func pictureInPictureControllerDidStartPictureInPicture(_: AVPictureInPictureController) {',
      '            _isStartingPictureInPicture = false',
      '            guard let _onPictureInPictureEnter else { return }',
      '',
      '            _onPictureInPictureEnter()',
      '        }',
      '',
      '        func pictureInPictureControllerWillStopPictureInPicture(_: AVPictureInPictureController) {',
      '            onWillStopPictureInPicture?()',
      '        }',
      '',
      '        func pictureInPictureControllerDidStopPictureInPicture(_: AVPictureInPictureController) {',
      '            _isStartingPictureInPicture = false',
      '            _isRestoringPictureInPicture = false',
      '            if let pending = _restoreUserInterfaceForPIPStopCompletionHandler {',
      '                _restoreUserInterfaceForPIPStopCompletionHandler = nil',
      '                pending(true)',
      '            }',
      '            guard let _onPictureInPictureExit else { return }',
      '',
      '            _onPictureInPictureExit()',
      '        }',
      '',
      '        func pictureInPictureController(',
      '            _: AVPictureInPictureController,',
      '            restoreUserInterfaceForPictureInPictureStopWithCompletionHandler completionHandler: @escaping (Bool) -> Void',
      '        ) {',
      '            _isRestoringPictureInPicture = true',
      '            onWillRestorePictureInPicture?()',
      '            _restoreToken &+= 1',
      '            let token = _restoreToken',
      '            _restoreUserInterfaceForPIPStopCompletionHandler = completionHandler',
      '            let hasListener = hasRestoreUserInterfaceListener?() ?? (_onRestoreUserInterfaceForPictureInPictureStop != nil)',
      '            _onRestoreUserInterfaceForPictureInPictureStop?()',
      '            if !hasListener {',
      '                setRestoreUserInterfaceForPIPStopCompletionHandler(true)',
      '            } else {',
      '                DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) { [weak self] in',
      '                    guard let self, self._restoreToken == token else { return }',
      '                    self.setRestoreUserInterfaceForPIPStopCompletionHandler(true)',
      '                }',
      '            }',
      '        }',
      '',
      '        func setRestoreUserInterfaceForPIPStopCompletionHandler(_ restore: Bool) {',
      '            guard let handler = _restoreUserInterfaceForPIPStopCompletionHandler else { return }',
      '            _restoreUserInterfaceForPIPStopCompletionHandler = nil',
      '            handler(restore)',
      '        }',
    ].join('\n'),
  },
  {
    marker: 'func deinitPipController() {\n            _isStartingPictureInPicture = false',
    target: [
      '        func deinitPipController() {',
      '            _pipController = nil',
      '        }',
    ].join('\n'),
    replacement: [
      '        func deinitPipController() {',
      '            _isStartingPictureInPicture = false',
      '            _isRestoringPictureInPicture = false',
      '            if let pending = _restoreUserInterfaceForPIPStopCompletionHandler {',
      '                _restoreUserInterfaceForPIPStopCompletionHandler = nil',
      '                pending(false)',
      '            }',
      '            _pipController = nil',
      '        }',
    ].join('\n'),
  },
  {
    marker: 'var isPictureInPictureActiveOrStarting: Bool { return false }',
    target: [
      '    class RCTPictureInPicture: NSObject {',
      '        let _pipController: NSObject? = nil',
    ].join('\n'),
    replacement: [
      '    class RCTPictureInPicture: NSObject {',
      '        let _pipController: NSObject? = nil',
      '        var isPictureInPictureActiveOrStarting: Bool { return false }',
      '        var onWillStartPictureInPicture: (() -> Void)?',
      '        var onFailedToStartPictureInPicture: (() -> Void)?',
      '        var onWillStopPictureInPicture: (() -> Void)?',
      '        var onWillRestorePictureInPicture: (() -> Void)?',
      '        var hasRestoreUserInterfaceListener: (() -> Bool)?',
    ].join('\n'),
  },
]);

const observerPath = path.join(videoDir, 'Features', 'RCTPlayerObserver.swift');
const observerRes = patchFile(observerPath, [
  {
    marker: 'private var _restoreToken: UInt64 = 0',
    target: '    private var _restoreUserInterfaceForPIPStopCompletionHandler: ((Bool) -> Void)?',
    replacement: [
      '    private var _restoreUserInterfaceForPIPStopCompletionHandler: ((Bool) -> Void)?',
      '    private var _restoreToken: UInt64 = 0',
    ].join('\n'),
  },
  {
    marker: 'self._restoreToken == token',
    target: [
      '    func playerViewController(',
      '        _: AVPlayerViewController,',
      '        restoreUserInterfaceForPictureInPictureStopWithCompletionHandler completionHandler: @escaping (Bool) -> Void',
      '    ) {',
      '        guard let _handlers else { return }',
      '',
      '        _handlers.handleRestoreUserInterfaceForPictureInPictureStop()',
      '',
      '        _restoreUserInterfaceForPIPStopCompletionHandler = completionHandler',
      '    }',
    ].join('\n'),
    replacement: [
      '    func playerViewController(',
      '        _: AVPlayerViewController,',
      '        restoreUserInterfaceForPictureInPictureStopWithCompletionHandler completionHandler: @escaping (Bool) -> Void',
      '    ) {',
      '        guard let _handlers else {',
      '            completionHandler(true)',
      '            return',
      '        }',
      '        _restoreToken &+= 1',
      '        let token = _restoreToken',
      '        _restoreUserInterfaceForPIPStopCompletionHandler = completionHandler',
      '        _handlers.handleRestoreUserInterfaceForPictureInPictureStop()',
      '        DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) { [weak self] in',
      '            guard let self, self._restoreToken == token else { return }',
      '            self.setRestoreUserInterfaceForPIPStopCompletionHandler(true)',
      '        }',
      '    }',
    ].join('\n'),
  },
  {
    marker: 'guard let handler = _restoreUserInterfaceForPIPStopCompletionHandler else { return }',
    target: [
      '    func setRestoreUserInterfaceForPIPStopCompletionHandler(_ restore: Bool) {',
      '        guard let _restoreUserInterfaceForPIPStopCompletionHandler else { return }',
      '',
      '        _restoreUserInterfaceForPIPStopCompletionHandler(restore)',
      '        self._restoreUserInterfaceForPIPStopCompletionHandler = nil',
      '    }',
    ].join('\n'),
    replacement: [
      '    func setRestoreUserInterfaceForPIPStopCompletionHandler(_ restore: Bool) {',
      '        guard let handler = _restoreUserInterfaceForPIPStopCompletionHandler else { return }',
      '        self._restoreUserInterfaceForPIPStopCompletionHandler = nil',
      '        handler(restore)',
      '    }',
    ].join('\n'),
  },
]);

const audioSessionPath = path.join(videoDir, 'AudioSessionManager.swift');
const audioSessionRes = patchFile(audioSessionPath, [
  {
    marker: 'view.isPictureInPictureEnabledOrActive()',
    target: [
      '        let anyPlayerNeedsPiP = videoViews.allObjects.contains { view in',
      '            return view.isPictureInPictureActive()',
      '        }',
    ].join('\n'),
    replacement: [
      '        let anyPlayerNeedsPiP = videoViews.allObjects.contains { view in',
      '            return view.isPictureInPictureEnabledOrActive()',
      '        }',
    ].join('\n'),
  },
  {
    marker: 'if !anyPlayerPlaying && !anyPlayerNeedsPiP {',
    target: '        if !anyPlayerPlaying {',
    replacement: '        if !anyPlayerPlaying && !anyPlayerNeedsPiP {',
  },
]);

const videoManagerPath = path.join(videoDir, 'RCTVideoManager.swift');
const videoManagerRes = patchFile(videoManagerPath, [
  {
    marker: 'view?.subviews.first(where: { $0 is RCTVideo }) as? RCTVideo',
    target: [
      '            let view = self.bridge.uiManager.view(forReactTag: reactTag)',
      '',
      '            guard let videoView = view as? RCTVideo else {',
    ].join('\n'),
    replacement: [
      '            let view = self.bridge.uiManager.view(forReactTag: reactTag)',
      '',
      '            guard let videoView = (view as? RCTVideo) ?? (view?.subviews.first(where: { $0 is RCTVideo }) as? RCTVideo) else {',
    ].join('\n'),
  },
]);

const nowPlayingPath = path.join(videoDir, 'NowPlayingInfoCenterManager.swift');
const nowPlayingRes = patchFile(nowPlayingPath, [
  {
    marker: 'statusOfValue(forKey: "commonMetadata"',
    target: '            let common = processMetadataItems(currentItem.asset.commonMetadata)',
    replacement: [
      '            let rawCommon = currentItem.asset.statusOfValue(forKey: "commonMetadata", error: nil) == .loaded',
      '                ? currentItem.asset.commonMetadata',
      '                : []',
      '            let common = processMetadataItems(rawCommon)',
    ].join('\n'),
  },
  {
    marker: 'CMTIME_IS_INDEFINITE(currentItem.duration)',
    target:
      '            MPNowPlayingInfoPropertyIsLiveStream: CMTIME_IS_INDEFINITE(currentItem.asset.duration),',
    replacement:
      '            MPNowPlayingInfoPropertyIsLiveStream: CMTIME_IS_INDEFINITE(currentItem.duration),',
  },
]);

if (
  rctVideoRes.changed ||
  pipRes.changed ||
  observerRes.changed ||
  audioSessionRes.changed ||
  videoManagerRes.changed ||
  nowPlayingRes.changed
) {
  console.log(
    `[patch-rn-video-ios] patched (RCTVideo=${rctVideoRes.changed}, PiP=${pipRes.changed}, Observer=${observerRes.changed}, AudioSession=${audioSessionRes.changed}, Manager=${videoManagerRes.changed}, NowPlaying=${nowPlayingRes.changed})`,
  );
}
