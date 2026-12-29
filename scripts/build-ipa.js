#!/usr/bin/env node
/**
 * 构建 iOS Release .ipa（支持 SideStore / AltStore 无签名分发包 & Xcode 签名 Archive 导出）。
 *
 * 默认模式（--unsigned，推荐用于 SideStore / AltStore / Sideloadly / TrollStore）：
 *   1. 写入构建渠道（public / plus，finally 自动恢复）
 *   2. 使用 xcodebuild 构建 Release iphoneos (arm64) 无签名 .app（内嵌生产 JS Bundle + Hermes）
 *   3. 按标准 Payload/app.app 结构使用 ditto 打包为 dist/ios/yaya-msg-mobile-v<ver>-ios-arm64.ipa
 *   4. 输出 SHA256SUMS-<ver>-ios.txt，并在传入 --update-source 时同步刷新 docs/altsource/apps.json
 *
 * 签名导出模式（--signed）：
 *   使用 xcodebuild archive + -exportArchive 导出已签名 .ipa（需要本机已配置 Apple Team 与描述文件）。
 *   可通过 --method=development|ad-hoc|release-testing 与 --team=<TEAM_ID> 指定导出方式。
 */
'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { generateAltSource, sha256File } = require('./gen-altsource');
const { writeBuildChannel, detectFlavor, channelFile } = require('./write-build-channel');

const projectRoot = path.join(__dirname, '..');
const iosDir = path.join(projectRoot, 'ios');
const workspacePath = path.join(iosDir, 'app.xcworkspace');
const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
const appJson = JSON.parse(fs.readFileSync(path.join(projectRoot, 'app.json'), 'utf8'));

function parseArgs(argv) {
  const flags = {
    signed: argv.includes('--signed'),
    updateSource: argv.includes('--update-source'),
    skipClean: argv.includes('--skip-clean'),
    method: 'development',
    team: process.env.YAYA_IOS_TEAM || '',
    outputDir: process.env.YAYA_IPA_OUTPUT || path.join(projectRoot, 'dist', 'ios'),
    downloadUrl: process.env.YAYA_IPA_DOWNLOAD_URL || '',
    notes: process.env.YAYA_IOS_RELEASE_NOTES || '',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--method=')) flags.method = token.slice('--method='.length);
    else if (token.startsWith('--team=')) flags.team = token.slice('--team='.length);
    else if (token.startsWith('--out=')) flags.outputDir = path.resolve(projectRoot, token.slice('--out='.length));
    else if (token.startsWith('--download-url=')) flags.downloadUrl = token.slice('--download-url='.length);
    else if (token.startsWith('--notes=')) flags.notes = token.slice('--notes='.length);
  }
  return flags;
}

function detectTeamFromPbxproj() {
  try {
    const pbx = fs.readFileSync(path.join(iosDir, 'app.xcodeproj', 'project.pbxproj'), 'utf8');
    const m = pbx.match(/DEVELOPMENT_TEAM\s*=\s*([A-Z0-9]{10});/);
    return m ? m[1] : '';
  } catch {
    return '';
  }
}

function run(cmd, args, opts = {}) {
  console.log(`$ ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, {
    stdio: 'inherit',
    ...opts,
  });
}

function main() {
  if (process.platform !== 'darwin') {
    console.error('❌ 构建 iOS .ipa 需要在 macOS 上运行 Xcode。');
    process.exit(1);
  }
  if (!fs.existsSync(workspacePath)) {
    console.error('❌ 未找到 ios/app.xcworkspace，请先在 ios/ 目录执行 pod install。');
    process.exit(1);
  }

  const flags = parseArgs(process.argv.slice(2));
  const requestedFlavor = detectFlavor();
  if (!['plus', 'public'].includes(requestedFlavor)) {
    throw new Error('YAYA_FLAVOR 必须为 plus 或 public');
  }
  const flavorSuffix = requestedFlavor === 'plus' ? '-plus' : '';
  const version = String(appJson?.expo?.version || pkg.version);
  const ipaName = `yaya-msg-mobile${flavorSuffix}-v${version}-ios-arm64.ipa`;
  const outputDir = path.resolve(flags.outputDir);
  const finalIpaPath = path.join(outputDir, ipaName);
  const derivedDataPath = path.join(iosDir, 'DerivedDataRelease');
  const originalChannel = fs.readFileSync(channelFile, 'utf8');

  if (requestedFlavor === 'plus') {
    console.warn('\n⚠️  当前产物为 plus 内部构建版，不得公开分发。\n');
  }

  fs.mkdirSync(outputDir, { recursive: true });
  let buildFailed = false;

  try {
    console.log(`🔨 Building iOS Release IPA (${flags.signed ? 'signed archive' : 'unsigned SideStore/AltStore'})...`);
    console.log(`   渠道写入 buildChannel.ts ← ${writeBuildChannel(requestedFlavor)}`);

    const buildEnv = {
      ...process.env,
      NODE_ENV: 'production',
      RCT_NO_LAUNCH_PACKAGER: '1',
    };

    if (flags.signed) {
      const teamID = flags.team || detectTeamFromPbxproj();
      const archivePath = path.join(outputDir, `app-v${version}.xcarchive`);
      const exportDir = path.join(outputDir, `export-v${version}`);
      const exportPlistPath = path.join(os.tmpdir(), `yaya-export-${Date.now()}.plist`);

      fs.rmSync(archivePath, { recursive: true, force: true });
      fs.rmSync(exportDir, { recursive: true, force: true });

      run(
        'xcodebuild',
        [
          '-workspace',
          workspacePath,
          '-scheme',
          'app',
          '-configuration',
          'Release',
          '-sdk',
          'iphoneos',
          '-destination',
          'generic/platform=iOS',
          '-derivedDataPath',
          derivedDataPath,
          '-archivePath',
          archivePath,
          'ARCHS=arm64',
          'ONLY_ACTIVE_ARCH=NO',
          ...(teamID ? [`DEVELOPMENT_TEAM=${teamID}`] : []),
          'archive',
        ],
        { cwd: iosDir, env: buildEnv },
      );

      const exportPlist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key>
  <string>${flags.method}</string>
  <key>signingStyle</key>
  <string>automatic</string>
  <key>compileBitcode</key>
  <false/>
  <key>stripSwiftSymbols</key>
  <true/>
  ${teamID ? `<key>teamID</key>\n  <string>${teamID}</string>` : ''}
</dict>
</plist>
`;
      fs.writeFileSync(exportPlistPath, exportPlist, 'utf8');
      try {
        run(
          'xcodebuild',
          [
            '-exportArchive',
            '-archivePath',
            archivePath,
            '-exportPath',
            exportDir,
            '-exportOptionsPlist',
            exportPlistPath,
            '-allowProvisioningUpdates',
          ],
          { cwd: iosDir, env: buildEnv },
        );
      } finally {
        fs.rmSync(exportPlistPath, { force: true });
      }

      const exportedIpa = fs
        .readdirSync(exportDir)
        .find((f) => f.toLowerCase().endsWith('.ipa'));
      if (!exportedIpa) {
        throw new Error(`未在导出目录找到 .ipa：${exportDir}`);
      }
      fs.copyFileSync(path.join(exportDir, exportedIpa), finalIpaPath);
      fs.rmSync(exportDir, { recursive: true, force: true });
    } else {
      // Unsigned Release iphoneos build → standard Payload/app.app .ipa for SideStore / AltStore
      if (!flags.skipClean) {
        fs.rmSync(
          path.join(derivedDataPath, 'Build', 'Products', 'Release-iphoneos', 'app.app'),
          { recursive: true, force: true },
        );
      }
      run(
        'xcodebuild',
        [
          '-workspace',
          workspacePath,
          '-scheme',
          'app',
          '-configuration',
          'Release',
          '-sdk',
          'iphoneos',
          '-destination',
          'generic/platform=iOS',
          '-derivedDataPath',
          derivedDataPath,
          'ARCHS=arm64',
          'ONLY_ACTIVE_ARCH=NO',
          'CODE_SIGNING_ALLOWED=NO',
          'CODE_SIGNING_REQUIRED=NO',
          'CODE_SIGN_IDENTITY=',
          'EXPANDED_CODE_SIGN_IDENTITY=',
          'build',
        ],
        { cwd: iosDir, env: buildEnv },
      );

      const appBundlePath = path.join(
        derivedDataPath,
        'Build',
        'Products',
        'Release-iphoneos',
        'app.app',
      );
      if (!fs.existsSync(appBundlePath)) {
        throw new Error(`未找到编译产物：${appBundlePath}`);
      }

      const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yaya-ipa-'));
      try {
        const payloadDir = path.join(stageDir, 'Payload');
        fs.mkdirSync(payloadDir, { recursive: true });
        const stagedApp = path.join(payloadDir, 'app.app');
        run('ditto', [appBundlePath, stagedApp]);
        // Strip all stray _CodeSignature dirs (including embedded Frameworks like SherpaOnnxC /
        // ZegoExpressEngine) and remove any prebuilt LC_CODE_SIGNATURE load commands so SideStore /
        // AltStore / TrollStore can re-sign cleanly.
        const removeCodeSigDirs = (dir) => {
          for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) {
              if (entry.name === '_CodeSignature') {
                fs.rmSync(full, { recursive: true, force: true });
              } else {
                removeCodeSigDirs(full);
              }
            }
          }
        };
        removeCodeSigDirs(stagedApp);
        const stripBinarySig = (binPath) => {
          if (!fs.existsSync(binPath)) return;
          try {
            const info = execFileSync('file', [binPath], { encoding: 'utf8' });
            if (info.includes('universal binary')) {
              const thinPath = `${binPath}.arm64`;
              run('lipo', ['-thin', 'arm64', binPath, '-output', thinPath]);
              fs.renameSync(thinPath, binPath);
            }
          } catch {}
          try {
            execFileSync('codesign', ['--remove-signature', binPath], { stdio: 'ignore' });
          } catch {}
          try {
            fs.chmodSync(binPath, 0o755);
          } catch {}
        };
        stripBinarySig(path.join(stagedApp, 'app'));
        const frameworksDir = path.join(stagedApp, 'Frameworks');
        if (fs.existsSync(frameworksDir)) {
          for (const entry of fs.readdirSync(frameworksDir, { withFileTypes: true })) {
            if (!entry.isDirectory() || !entry.name.endsWith('.framework')) continue;
            const fwName = entry.name.slice(0, -'.framework'.length);
            stripBinarySig(path.join(frameworksDir, entry.name, fwName));
          }
        }
        fs.rmSync(finalIpaPath, { force: true });
        run('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', payloadDir, finalIpaPath]);
      } finally {
        fs.rmSync(stageDir, { recursive: true, force: true });
      }
    }
  } catch (err) {
    console.error('❌ iOS IPA build failed:', err instanceof Error ? err.message : String(err));
    buildFailed = true;
  } finally {
    fs.writeFileSync(channelFile, originalChannel);
  }

  if (buildFailed) process.exit(1);

  const bytes = fs.statSync(finalIpaPath).size;
  const sizeMB = (bytes / 1024 / 1024).toFixed(1);
  const sha256 = sha256File(finalIpaPath);
  const checksumPath = path.join(outputDir, `SHA256SUMS-${version}-ios.txt`);
  fs.writeFileSync(checksumPath, `${sha256}  ${path.basename(finalIpaPath)}\n`, 'utf8');

  console.log(`\n✅ iOS IPA 已生成：${finalIpaPath} (${sizeMB} MB)`);
  console.log(`   SHA-256: ${sha256}`);
  console.log(`   校验文件：${checksumPath}`);

  if (flags.updateSource) {
    const res = generateAltSource({
      ipa: finalIpaPath,
      downloadUrl: flags.downloadUrl || undefined,
      notes: flags.notes || undefined,
      size: bytes,
      sha256,
    });
    console.log(`✅ 已同步更新 AltSource：${path.relative(projectRoot, res.outPath)}`);
  }
}

main();
