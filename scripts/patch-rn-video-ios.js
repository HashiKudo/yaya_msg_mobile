#!/usr/bin/env node
/**
 * Patch react-native-video iOS native sources to eliminate Xcode AVFoundation Hang Risk:
 *   1. RCTVideo.swift: avoid synchronous `_playerItem.asset.duration` and `videoTrack.naturalSize`
 *      access on the main actor inside `handleReadyToPlay()`; prefer `_playerItem.duration` or
 *      async `try? await asset.load(.duration)` / `videoTrack.load(.naturalSize)` on iOS 15+.
 *   2. NowPlayingInfoCenterManager.swift: avoid synchronous `currentItem.asset.duration` and
 *      unloaded `currentItem.asset.commonMetadata` access on the main thread.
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

if (rctVideoRes.changed || nowPlayingRes.changed) {
  console.log(
    `[patch-rn-video-ios] patched (RCTVideo=${rctVideoRes.changed}, NowPlaying=${nowPlayingRes.changed})`,
  );
}
