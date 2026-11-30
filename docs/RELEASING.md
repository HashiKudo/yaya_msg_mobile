# Release Checklist

1. 更新版本号：
   - `package.json`
   - `package-lock.json`
   - `app.json`（`expo.version` / `expo.android.versionCode` / `expo.ios.buildNumber`）
   - `android/app/build.gradle`（`versionName` / `versionCode`）
   - `ios/app/Info.plist`（`CFBundleShortVersionString` / `CFBundleVersion`）与 `ios/app.xcodeproj/project.pbxproj`（`MARKETING_VERSION` / `CURRENT_PROJECT_VERSION`）
   - `src/constants/index.ts`（`APP_VERSION`）
2. 运行 `npm run verify:version`。
3. 运行质量门禁：
   ```sh
   npm run typecheck
   npm run lint
   npm run format:check
   npm run test:core
   npm run check
   ```
4. **Android 构建与验证**：
   - 使用发布 keystore 构建公开版：`arm64-v8a` / `x86_64`（需要时额外构建 universal）。
   - 用 `apksigner verify --print-certs` 校验签名，确认证书仍为 `CN=Android Debug`。
   - 生成 `SHA256SUMS-<version>.txt`。
   - 在 MuMu（x86_64）或真机安装验证，确认启动、主要 tab、房间消息、播放器和设置页正常。
5. **iOS 构建与 SideStore / AltStore 分发**：
   - 在 macOS 上执行 `npm run build:ios:ipa`（生成供 SideStore / AltStore / Sideloadly 自签安装的无签名 `dist/ios/yaya-msg-mobile-v<version>-ios-arm64.ipa` 与 `SHA256SUMS-<version>-ios.txt`，并自动更新 `docs/altsource/apps.json`）。
   - 若持有 Apple 开发者签名证书并需导出已签名包，可执行 `npm run build:ios:ipa:signed -- --method=ad-hoc`（或 `development`）。
   - 在 iPhone / iPhone Duo 真机通过 SideStore 或 Xcode 安装验证：外屏液态玻璃纵向栏、内屏双栏、半折叠悬停模式、HLS 直播与画中画、房间消息与后台电台播控。
   - SideStore / AltStore 订阅源地址（需将 `docs/altsource/apps.json` 推送至 GitHub 或 GitHub Pages）：
     `https://raw.githubusercontent.com/<owner>/yaya_msg_mobile/main/docs/altsource/apps.json`
6. 在 GitHub Releases 上传 APK、IPA、校验和与发布说明，不要上传 keystore、`.mobileprovision`、`.p12` 或构建缓存。
