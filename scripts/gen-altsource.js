#!/usr/bin/env node
/**
 * 生成 / 更新 SideStore / AltStore 兼容的 AltSource v2 订阅源（docs/altsource/apps.json）。
 *
 * 用法：
 *   node scripts/gen-altsource.js
 *   node scripts/gen-altsource.js --ipa dist/ios/yaya-msg-mobile-v2.10.0-ios-arm64.ipa \
 *     --download-url https://github.com/Xenia0922/yaya_msg_mobile/releases/download/v2.10.0/yaya-msg-mobile-v2.10.0-ios-arm64.ipa \
 *     --notes "iOS & iPhone Duo 适配版"
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const projectRoot = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
const appJson = JSON.parse(fs.readFileSync(path.join(projectRoot, 'app.json'), 'utf8'));

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const eq = token.indexOf('=');
    if (eq > 0) {
      args[token.slice(2, eq)] = token.slice(eq + 1);
    } else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
      args[token.slice(2)] = argv[i + 1];
      i += 1;
    } else {
      args[token.slice(2)] = 'true';
    }
  }
  return args;
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function generateAltSource(options = {}) {
  const expo = appJson.expo || {};
  const ios = expo.ios || {};
  const infoPlist = ios.infoPlist || {};
  const version = String(expo.version || pkg.version || '1.0.0');
  const buildVersion = String(ios.buildNumber || expo.android?.versionCode || '1');
  const bundleIdentifier = String(ios.bundleIdentifier || 'com.yk1z.yayamsg');
  const repoUrl = String(pkg.homepage || 'https://github.com/Xenia0922/yaya_msg_mobile').replace(
    /\/+$/,
    '',
  );
  const rawBase = repoUrl.replace('https://github.com/', 'https://raw.githubusercontent.com/');

  const defaultIpaName = `yaya-msg-mobile-v${version}-ios-arm64.ipa`;
  const defaultIpaPath = path.join(projectRoot, 'dist', 'ios', defaultIpaName);
  const ipaPath = options.ipa ? path.resolve(projectRoot, options.ipa) : defaultIpaPath;
  const ipaExists = fs.existsSync(ipaPath);

  const size =
    options.size != null
      ? Number(options.size)
      : ipaExists
        ? fs.statSync(ipaPath).size
        : 0;
  const sha256 =
    options.sha256 || (ipaExists ? sha256File(ipaPath) : undefined);

  const downloadURL =
    options.downloadUrl ||
    process.env.YAYA_IPA_DOWNLOAD_URL ||
    `${repoUrl}/releases/download/v${version}/${path.basename(ipaPath)}`;

  const releaseDate = options.date || new Date().toISOString().slice(0, 10);
  const releaseNotes =
    options.notes ||
    process.env.YAYA_IOS_RELEASE_NOTES ||
    `牙牙消息 v${version} (Build ${buildVersion})\n• iOS 原生支持与 iPhone Duo 折叠屏（外屏液态玻璃纵向栏、内屏双栏、半折叠悬停模式）\n• 原生 HLS 直播与画中画播放、后台电台锁屏播控、Keychain 安全存储与文件导出`;

  const outPath = path.resolve(
    projectRoot,
    options.output || 'docs/altsource/apps.json',
  );

  let existingVersions = [];
  if (fs.existsSync(outPath)) {
    try {
      const prev = JSON.parse(fs.readFileSync(outPath, 'utf8'));
      const prevApp = Array.isArray(prev?.apps)
        ? prev.apps.find((a) => a.bundleIdentifier === bundleIdentifier)
        : null;
      if (Array.isArray(prevApp?.versions)) {
        existingVersions = prevApp.versions.filter(
          (v) => !(v.version === version && String(v.buildVersion || '') === buildVersion),
        );
      }
    } catch {
      existingVersions = [];
    }
  }

  const versionEntry = {
    version,
    buildVersion,
    date: releaseDate,
    localizedDescription: releaseNotes,
    downloadURL,
    size,
    ...(sha256 ? { sha256 } : {}),
    minOSVersion: '15.1',
  };

  const privacy = {};
  for (const key of [
    'NSCameraUsageDescription',
    'NSMicrophoneUsageDescription',
    'NSPhotoLibraryUsageDescription',
    'NSPhotoLibraryAddUsageDescription',
  ]) {
    if (infoPlist[key]) privacy[key] = infoPlist[key];
  }

  const sourceDoc = {
    name: '牙牙消息 iOS 源',
    identifier: `${bundleIdentifier}.source`,
    subtitle: '口袋48 第三方 iOS / iPhone Duo 客户端',
    description:
      '适用于 SideStore / AltStore 的牙牙消息官方自签分发源，支持 iPhone 与 iPhone Duo 折叠形态。',
    iconURL: `${rawBase}/main/assets/icon.png`,
    headerURL: `${rawBase}/main/assets/splash-icon.png`,
    website: repoUrl,
    tintColor: '#FF6F91',
    featuredApps: [bundleIdentifier],
    apps: [
      {
        name: String(expo.name || '牙牙消息'),
        bundleIdentifier,
        developerName: String(pkg.author || 'Xenia'),
        subtitle: '口袋48 房间消息、直播回放、私信与电台客户端',
        localizedDescription:
          '牙牙消息是口袋48 第三方开源移动客户端，支持关注房间实时消息、成员直播与回放（支持画中画）、私信与翻牌、公演直播、语音电台后台播放，并针对 iPhone Duo 折叠屏提供外屏液态玻璃纵向操作栏、内屏双栏及半折叠悬停模式。',
        iconURL: `${rawBase}/main/assets/icon.png`,
        tintColor: '#FF6F91',
        category: 'social',
        screenshots: [],
        appPermissions: {
          entitlements: [],
          privacy,
        },
        versions: [versionEntry, ...existingVersions],
      },
    ],
    news: [
      {
        title: `牙牙消息 v${version} iOS 版发布`,
        identifier: `yaya-ios-${version}-${buildVersion}`,
        caption: '支持 SideStore / AltStore 自签安装与 iPhone Duo 折叠屏完整适配',
        date: releaseDate,
        tintColor: '#FF6F91',
        appID: bundleIdentifier,
        notify: true,
      },
    ],
  };

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(sourceDoc, null, 2)}\n`, 'utf8');
  return { outPath, version, buildVersion, size, sha256, downloadURL, ipaExists };
}

if (require.main === module) {
  const args = parseArgs(process.argv.slice(2));
  const res = generateAltSource({
    ipa: args.ipa,
    downloadUrl: args['download-url'],
    notes: args.notes,
    date: args.date,
    output: args.output,
    size: args.size,
    sha256: args.sha256,
  });
  console.log(
    `✅ [altsource] 已生成 ${path.relative(projectRoot, res.outPath)} (v${res.version} #${res.buildVersion}, size=${res.size}${res.sha256 ? `, sha256=${res.sha256.slice(0, 12)}…` : ''})`,
  );
  if (!res.ipaExists && !args.size) {
    console.log(
      'ℹ️  未检测到本地 IPA，size 当前为 0；构建 IPA 后执行 npm run gen:altsource 或 --update-source 会自动回填实际大小与 SHA-256。',
    );
  }
}

module.exports = { generateAltSource, sha256File };
