# 上游 public v2.12 合并调查报告

调查日期：2026-12-07（首次评估：2026-11-30）
分析对象：上游 `yaya/public` 自共同祖先以来的累计更新，并单独核对旧快照 `f11ba87` 之后的增量
目标：在保留当前 iOS、Duo 双屏和原生交互适配的前提下，评估可吸收的功能、合并风险与实施顺序
报告性质：静态代码复评与只读 Git 检查，不是已经完成的合并或运行验证

本版覆盖 `v2.11`、`v2.11.1` 与 `v2.12`，上游快照固定为 `66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a`。本地 iOS/Duo 适配已保存为 `a14ec14cf6df50f9f83d0998c0e9895df6a756da`，本地与上游现为各有独有提交的分叉状态；前版的未提交适配与可快进判断不再适用于本次调查。

## 目录

1. [结论摘要](#1-结论摘要)
2. [调查基线与远端状态](#2-调查基线与远端状态)
3. [调查方法与证据边界](#3-调查方法与证据边界)
4. [本地适配保护清单](#4-本地适配保护清单)
5. [上游功能完整评估](#5-上游功能完整评估)
6. [重点功能与接口分析](#6-重点功能与接口分析)
7. [依赖版本与发布链路](#7-依赖版本与发布链路)
8. [风险与禁止事项](#8-风险与禁止事项)
9. [建议实施顺序](#9-建议实施顺序)
10. [后续验证与验收标准](#10-后续验证与验收标准)
11. [调查执行记录](#11-调查执行记录)
12. [附录：重叠文件清单](#12-附录重叠文件清单)
13. [附录：本地独有修改文件](#13-附录本地独有修改文件)
14. [尚待确认的问题](#14-尚待确认的问题)

## 1. 结论摘要

推荐采用“保留当前平台和布局实现，按功能移植上游业务逻辑”的方案，不建议直接用上游整文件覆盖本地适配。

相对首版，本轮主要变化是：本地适配已提交、上游推进到 v2.12、重叠范围扩大，并新增转写、日程、提醒、房间缓存与时间线、语音连播、录播裁剪/截图等能力。下载续传和更新检查虽有新修复，仍不能直接套用于 iOS。

### 1.1 可以优先吸收的更新

- 按 token 隔离个人资料缓存，修复多账号切换后的昵称和消息方向错乱问题。
- 翻牌截止时间计算、本地缓存、趣味档案统计、撤回与删除，以及对应的私信状态同步。
- 私信媒体类型与封面解析、跨午夜日期分组修复。
- 录播日期与成员筛选、筛选条件下自动翻页、日历数据逻辑。
- 房间成员目录、关注与搜索增强，以及成员数据请求和图片候选缓存优化。
- 音乐倒计时定时器清理、隐藏播放器卸载、进度更新与持久化节流。
- 上麦页全部/已关注筛选、大小房间选择和监听状态展示。
- 应用内自定义名称、微博反馈入口、四语言新增词条。
- v2.12 的翻牌草稿、房间缓存/日期与类型规则、批量签到规则、鸡腿榜解析和弹幕热力图/搜索数据逻辑。

以上“可以吸收”不代表可以全部直接应用补丁，也不代表运行行为已经验证。

### 1.2 必须人工整合的更新

- QChat 重连与状态查询：先补齐 iOS 原生桥，再接入上游连接管理逻辑。
- 翻牌、私信、房间、媒体等页面：移植业务逻辑，保留本地双栏、键盘和原生控件实现。
- `bottom-tabs`、Dock、分段控件与安全区：保留 iOS/Duo 的布局所有权，不能照搬上游实现。
- 播放器暂停状态与焦点恢复：保留本地 iOS HLS、PiP 和半折叠播放逻辑。
- 普通文件下载队列与重试：保留 iOS 导出能力，并单独实现符合 iOS 契约的断点续传。
- 首页更新卡片与 R2 清单：需要区分上游 APK 版本信息与本地 IPA/AltSource 分发状态。
- 房间语音连播、消息缓存/日期跳转：接入现有 iOS 语音宿主与双栏房间工作流，不直接替换状态层和整页 UI。
- 批量签到、翻牌草稿与到期提醒：保留账号隔离和受控操作；草稿可先迁移，系统提醒以真实原生能力为前提。

### 1.3 不能仅靠移植 JS 获得的 iOS 功能

| 功能 | 主要缺口 | 建议 |
| --- | --- | --- |
| HLS 录播下载 | 上游新增 Kotlin 下载、分片处理和合并模块，当前 iOS 没有对应实现 | 单独实现 iOS 下载后端，完成前禁用 HLS 下载入口 |
| 上麦录制 | 上游依赖 Android 原生流接收、音频封装和后台服务 | 与上麦筛选分开迁移，录制作为独立原生任务 |
| 完整云握手 | ZEGO 引擎、原生视频视图、权限、音频路由和 NIM 多通道信令 | API/规则可先迁移，音视频与信令需补齐 iOS 实现 |
| 本地语音转文字 | 新 `LocalAsr` 桥和模型推理只启用 Android | 独立实现 iOS 模型推理、下载校验、音频解码与进度事件 |
| 云端语音转文字 | 云请求也先调用同一 Android-only 桥转码为 WAV | 先实现 iOS 音频前处理和临时文件清理，再启用云转写 |
| 系统日历导出 | `CalendarExport` 仅启用 Android，当前 iOS 没有导出桥 | 日程浏览先迁移，导出单独接入 EventKit/EventKitUI |
| 翻牌本地通知 | `LocalReminder` 仅启用 Android | 草稿与到期计划先迁移，iOS 通知另行实现权限、调度与取消 |
| 录播无损裁剪/截图 | `MediaTrim`、`VideoSnapshot` 均限定 Android | 单独接入 iOS 媒体处理与保存，不以按钮或 JS 包装存在判断支持 |

### 1.4 不需要重复实现的内容

- 本地已经有房间相册入口，且已经接入纵向工具栏和房间页面。
- 当前共同基点已经包含音乐全屏播放器的小屏遮挡与歌词渐隐修复。
- 本地 iOS 已经有自研 NIM 通道、原生语音/电台播放与文件导出，不能把上游 Android 新增或切换的实现视为这些能力的替代品。

## 2. 调查基线与远端状态

### 2.1 仓库与分支

| 项目 | 调查时状态 |
| --- | --- |
| 当前分支 | `feat/ios-duo` |
| 当前 HEAD | `a14ec14cf6df50f9f83d0998c0e9895df6a756da` |
| 共同祖先 | `1c541c6d4257055bb6f7bd76d436727d369099df` |
| 本地版本 | `2.10.0` |
| 上游分支 | `yaya/public` |
| 上游最新提交 | `66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a` |
| 上游最新功能发布提交 | `8ce062c7d31c3449033ececcf7aafb97fab7c80d` |
| 上游展示版本 | `2.12` |
| 上游 package 版本 | `2.12.0` |
| 前版上游快照 | `f11ba878d2f930f6d738569cfc5e78f8ef3be145` |
| 分支提交距离 | 本地独有 1 个，上游独有 10 个 |
| 相对前版新增上游提交 | 6 个 |

本地在共同祖先之后新增了 `a14ec14`，已保存 iOS/Duo 适配和首版报告；上游从同一祖先发展到 v2.12。两条历史现已分叉，不能快进到上游，也不能用“工作区几乎干净”推断适配与上游兼容。本次开始时仅本报告有未提交修改，暂存区和未跟踪文件均为空。

### 2.2 远端

| 远端 | 地址 | 本次操作 |
| --- | --- | --- |
| `origin` | `https://github.com/HashiKudo/yaya_msg_mobile.git` | 保持不变 |
| `yaya` | `https://github.com/Xenia0922/yaya_msg_mobile.git` | 复用已有远端，重新抓取 `public` |

已执行：

```sh
git fetch --no-tags yaya public
```

远端添加属于 2026-11-30 首次调查的历史操作，本轮没有重复添加或修改远端。抓取将 `yaya/public` 从 `f11ba87` 更新为 `66d92a7`。

没有执行 `pull`、`merge`、`cherry-pick`、`checkout`、`switch`、`stash`、提交或创建分支。

### 2.3 上游新增提交

时间均为 UTC+8。

| 提交 | 时间 | 内容 |
| --- | --- | --- |
| [`029e0b2`](https://github.com/Xenia0922/yaya_msg_mobile/commit/029e0b2b56254d54547f7e3efe8380145c1d7fe5) | 2026-11-30 09:58:10 | `release: v2.11`，主要功能更新 |
| [`ca28931`](https://github.com/Xenia0922/yaya_msg_mobile/commit/ca28931fe3f725e10fc90946bcb765832c8b6043) | 2026-11-30 09:59:17 | 更新 banner |
| [`7c23b3f`](https://github.com/Xenia0922/yaya_msg_mobile/commit/7c23b3f8f58d41e2a8f2f9075ae458ed248c2ae5) | 2026-11-30 09:59:59 | 更新 README |
| [`f11ba87`](https://github.com/Xenia0922/yaya_msg_mobile/commit/f11ba878d2f930f6d738569cfc5e78f8ef3be145) | 2026-11-30 12:01:55 | 更新 README |
| [`8c80950`](https://github.com/Xenia0922/yaya_msg_mobile/commit/8c80950e8ca1a1922fd51f49acf9e09d07d424ab) | 2026-12-01 20:12:23 | 准备 v2.11.1：下载修复、更新检查与鸡腿榜重写 |
| [`96c445b`](https://github.com/Xenia0922/yaya_msg_mobile/commit/96c445b075cd8c26a7b9b1365eb5dc8c799ebc13) | 2026-12-02 11:30:11 | 更新 README |
| [`cedf3eb`](https://github.com/Xenia0922/yaya_msg_mobile/commit/cedf3eb4bbabeb4c7b060f95442a12858e158842) | 2026-12-02 11:30:44 | 更新 README |
| [`8ce062c`](https://github.com/Xenia0922/yaya_msg_mobile/commit/8ce062c7d31c3449033ececcf7aafb97fab7c80d) | 2026-12-02 23:18:59 | `release: v2.12`，新增转写、队列、日程、提醒、裁剪等功能 |
| [`23083e3`](https://github.com/Xenia0922/yaya_msg_mobile/commit/23083e3fe4dce0e2203fd429e29fe7f73e349870) | 2026-12-02 23:19:18 | 同步远端 public 的 banner 与 README |
| [`66d92a7`](https://github.com/Xenia0922/yaya_msg_mobile/commit/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a) | 2026-12-02 23:24:57 | 更新 banner，当前上游快照 |

v2.11 的功能仍集中在大型发布提交 `029e0b2`；本轮新增业务主要在 `8c80950` 和 `8ce062c`。它们都跨越多个业务与原生模块，不能把整提交挑选等同于按功能精准迁移。提交表按时间列出可达提交，不表示所有提交都在同一条线性父链上。

### 2.4 改动规模

| 指标 | 数量 |
| --- | --- |
| 累计上游变动文件，启用重命名识别 | 301 |
| 累计上游新增行 | 62,638 |
| 累计上游删除行 | 6,868 |
| 累计上游变动路径，不识别重命名 | 302 |
| 相对前版上游变动文件/路径 | 186 |
| 相对前版上游新增/删除行 | 25,778 / 2,369 |
| 本地已保存适配变动文件，相对共同祖先 | 134（77 个修改、57 个新增） |
| 本地已保存适配新增/删除行 | 25,071 / 3,308 |
| 当前未提交的已跟踪修改文件 | 1（本报告） |
| 当前未跟踪文件 | 0 |
| 本地已暂存文件 | 0 |
| 累计上游与已保存适配重叠路径 | 63 |
| 已保存适配中不与上游重叠的路径 | 71 |
| 重叠文件中直接补丁检查通过 | 18 |
| 重叠文件中直接补丁检查未通过 | 45 |

301 个文件与 302 个路径的差异仍来自原生包注册文件的重命名识别口径。新增/删除行采用 `--numstat -M`，本地 4 个二进制资源不计入文本行数。

累计比较使用 `共同祖先 → yaya/public`，本轮增量使用 `f11ba87 → yaya/public`，适配保护比较使用 `共同祖先 → HEAD`。不再用当前未提交差异代替本地适配清单；否则已提交的 iOS 工程与双屏改动会全部漏算。

相对首版，重叠路径增加 9 个，现为 63 个；直接补丁通过数为 18 个、未通过数为 45 个。首版的 77 个未提交修改、56 个未跟踪文件和 13/41 检查结果仅作为历史背景，不是当前状态。

## 3. 调查方法与证据边界

### 3.1 使用的方法

1. 检查分支、工作区、暂存区、远端和最近提交。
2. 确认共同祖先、提交距离，分别计算累计上游变更和 `f11ba87` 之后的增量。
3. 对比发布说明、依赖、版本、原生桥、业务服务及主要页面。
4. 交叉比较累计上游路径与已提交的本地适配路径，另行记录工作区状态。
5. 对 63 个重叠文件逐一执行 `git apply --check`，只检查共同祖先到最新上游的单文件补丁能否作用于当前工作文件。
6. 追踪 QChat 状态查询、云握手信令、HLS 下载与上麦录制的原生依赖。
7. 对照首版已读取的 Expo iOS 续传契约，复核最新下载服务；本轮 npm 文件系统依赖声明没有变化。
8. 复核调查结束时的分支和改动规模，确认未发生代码合并或覆盖。

### 3.2 如何理解补丁检查结果

- `git apply --check` 不写入工作区或索引。
- 检查通过仅说明补丁上下文能够匹配，不代表接口、状态机、平台行为或 UI 已经兼容。
- 检查未通过不等于已经出现三方合并冲突；Git 三方合并可能解决部分上下文差异。
- 没有执行真实的 merge，也没有生成最终冲突块，所以不能把 45 个未通过文件描述为“确定的 45 个 merge 冲突”。
- 未与本地修改重叠的上游文件，仍可能依赖新原生模块或新的共享 API，不能自动视为低风险。

### 3.3 没有执行的验证

本轮未运行单元测试、ESLint、类型检查、构建、开发服务器、浏览器检查、模拟器或真机验证，也没有请求业务接口来验证撤回、预约或音视频通话。

文中“风险”“可能回归”是根据调用链和接口契约得出的判断；文中“已确认”限于已经读取到的代码与 Git 状态。

上游新增文件还没有落到当前工作区。下文对这些文件使用固定提交的 GitHub 源码链接，本地现有文件使用相对链接。

## 4. 本地适配保护清单

| 保护对象 | 当前实现与入口 | 合并原则 |
| --- | --- | --- |
| Duo 布局与内容避让 | [useDuoLayout](../src/hooks/useDuoLayout.ts)、[AdaptiveSplitView](../src/components/AdaptiveSplitView.tsx)、[导航内容层](../src/navigation/index.tsx) | 保留双栏、纵向导航和内容区避让，不用手机单栏实现覆盖 |
| 原生导航与纵向工具栏 | [AppTabBar](../src/components/AppTabBar.tsx)、[DuoVerticalBar](../src/components/DuoVerticalBar.tsx)、[NativeTabBar](../src/native/NativeTabBar.ts)、[DockPortal](../src/components/DockPortal.tsx) | 保留原生栏、Duo 工具入口、显隐和布局同步 |
| 原生分段与弹层 | [GlassSegmented](../src/components/GlassSegmented.tsx)、[NativeSegmentedControl](../src/native/NativeSegmentedControl.tsx)、[NativeSheetDetent](../src/native/NativeSheetDetent.tsx) | 移植选项和状态逻辑，不移除原生控件分支 |
| 真实安全区 | [useSafeAreaInsets](../src/hooks/useSafeAreaInsets.ts) | iOS 继续使用 `SafeAreaInsetsContext`，不能退回固定 top/bottom |
| 日期选择 | [NativeDatePicker](../src/native/NativeDatePicker.ts)、[媒体页](../src/screens/MediaScreen.tsx) | 保留原生选择器，再接入新版日期筛选逻辑 |
| iOS 播放与 PiP | [NativeKernel](../src/player/core/NativeKernel.tsx)、[PlayerScreen](../src/player/PlayerScreen.tsx)、[FullscreenManager](../src/player/chrome/FullscreenManager.tsx) | 保留 HLS 类型标记、自动 PiP、恢复回调与平台分支 |
| 半折叠播放 | [TabletopDeck](../src/player/chrome/TabletopDeck.tsx)、[PlayerChrome](../src/player/chrome/PlayerChrome.tsx)、[播放器状态](../src/player/store/playerStore.ts) | 保留悬停控制区、缩放和模式状态 |
| 语音、电台与后台播控 | [VoiceAudioHost](../src/components/VoiceAudioHost.tsx)、[NativeVoicePlayer](../src/native/NativeVoicePlayer.ts)、[NativeLiveAudio](../src/native/NativeLiveAudio.ts)、[RadioExo](../src/native/RadioExo.ts) | 保留 iOS 播放宿主、音频会话和后台控制链路 |
| iOS NIM 通道 | [PocketNimModules](../ios/app/PocketNimModules.swift)、[原生导出](../ios/app/CoreNativeModules.m)、[QChat 包装](../src/native/PocketNimQChat.ts)、[聊天室包装](../src/native/PocketNimChatroom.ts) | 保留 iOS 可用性与事件订阅方式，按新契约扩展 |
| 房间页面与相册 | [FollowedRoomsScreen](../src/screens/FollowedRoomsScreen.tsx)、[RoomAlbumScreen](../src/screens/RoomAlbumScreen.tsx) | 保留双栏、纵向工具栏、已有相册入口和模式参数 |
| 文件导出与打开 | [downloads](../src/services/downloads.ts)、[PublicDownloads 原生导出](../ios/app/CoreNativeModules.m) | 保留 iOS 平台放行和能力检查，不能恢复为 Android-only |
| iOS 打包与分发 | [项目脚本](../package.json)、[IPA 构建](../scripts/build-ipa.js)、[AltSource 生成](../scripts/gen-altsource.js)、[发布约定](RELEASING.md) | 保留 IPA、签名/无签名导出与订阅源链路 |
| 应用平台配置 | [应用配置](../app.json)、[版本检查](../scripts/verify-version.js) | 保留横竖屏、平板、后台音频、文件共享、权限和 iOS 版本校验 |

## 5. 上游功能完整评估

评级含义：A 为优先移植通用逻辑；B 为需要人工整合；C 为需要新增 iOS 原生实现；D 为本地已有或主要属于 Android。

### 5.1 新增功能

| 上游公布功能 | 评级 | 调查结论 |
| --- | --- | --- |
| 实验性云握手 | B/C | 活动、预约、资格、历史和规则可先移植；完整通话需要 iOS ZEGO 与 NIM 信令支持 |
| 录播下载与断点续传 | B/C | 元数据、下载列表和队列可迁移；HLS 依赖新原生模块，普通下载续传也有 iOS 参数契约差异 |
| 上麦录制 | C | 原生录制桥明确限定 Android，当前 iOS 不可直接启用 |
| 房间内相册入口 | D | 本地已有入口及锁定成员/大小房间参数，不重复添加 |
| 自定义软件名字 | A/B | 只影响应用内显示标题，不修改桌面名称；设置弹层保留 iOS 适配 |
| 翻牌趣味档案 | A/B | 统计引擎可独立移植，报告弹窗需接入现有布局与安全区 |
| 翻牌撤回与删除 | A/B | 接口、缓存和私信同步必须一起迁移 |
| 录播日历选期筛选 | A/B | 日期与翻页逻辑优先，iOS 原生日期选择器保留 |
| 首页更新卡片与微博反馈 | B | 反馈链接较独立；更新卡片须选择正确的 iOS 分发入口 |
| 上麦全部/已关注筛选与录制状态 | A/C | 筛选和监听状态可先做；录制状态以实际平台能力为前提 |

### 5.2 优化

| 上游公布优化 | 评级 | 调查结论 |
| --- | --- | --- |
| 翻牌卡片 UI 与本地缓存 | A/B | 缓存可优先，UI 不整页替换 |
| 私信页面 | A/B | 解析与状态逻辑可迁移，保留键盘、输入栏和原生语音播放 |
| 房间列表新加关注与搜索 | A/B | 目录和搜索可迁移，保留双栏房间工作流 |
| Dock 与开关动画 | B | 与原生分段、纵向工具栏和显隐同步耦合，不能覆盖本地组件 |
| 移除云信 SDK、切换自研通道 | B/D | Android 依赖与 Kotlin 迁移；iOS 已有自研 Swift 通道，仍需补新接口 |
| bottom-tabs 与渲染优化 | A/B | 底层导航可迁移，但先解决现有 Duo 内容层与自定义 TabBar 的整合 |
| 包体精简 | D | 主要是 Android ABI、字体和原生 SDK 打包策略，不自动带来 iOS 收益 |
| 系统安全区与三键/手势导航避让 | B/D | Android 动态 inset 逻辑可吸收，iOS 继续采用真实系统安全区 |
| 四语言词典补齐 | A | 按键合并，不覆盖本地新增适配词条 |

### 5.3 修复

| 上游公布修复 | 建议 |
| --- | --- |
| 翻牌七天乐倒计时错误 | 优先移植 UTC+8 日历截止时间算法与边界用例 |
| 房间 QChat 断连发送失败 | 补 iOS `status` 桥后再迁移连接管理、重试与订阅恢复 |
| 多账号消息方向与昵称错乱 | 优先移植按 token 隔离的个人资料缓存和并发请求检查 |
| 音乐小屏遮挡与定时关闭残留 | 小屏修复已在当前基点；本次重点是定时器停止和隐藏时卸载 |
| 私信跨午夜日期与视频封面异常 | 移植日期分组、媒体解析及相关 UI 调用 |
| 播放器音频焦点锁死与空闲暂停状态 | 分离通用状态修复和 Android 焦点恢复，保留 iOS PiP 与音频会话 |
| 下载重试误删旧文件与更新无链接提示 | 旧文件保护和提示可吸收，下载续传与 iOS 更新地址单独处理 |

发布说明是累计用户可见变化，不完全等同于当前 HEAD 到上游的净新增，合并时应以实际代码差异为准。

### 5.4 本轮新增与修正：v2.11.1 / v2.12

| 上游公布功能 | 评级 | 本轮结论 |
| --- | --- | --- |
| 语音转文字、模型管理与隐私确认 | B/C | 规则、同意流程、缓存与设置可移植；本地推理和云端音频前处理均缺 iOS 桥 |
| 房间语音自动连播队列 | B | 队列规则可移植，必须对接本地原生语音播放的结束事件、手动切换与音频所有权 |
| 行程/公演日程与系统日历导出 | A/B/C | API、时间规范化和页面可迁移；导出按钮依赖 Android-only 桥，iOS 浏览不等于能导出 |
| 翻牌草稿与到期前 24 小时/3 小时提醒 | A/B/C | 草稿、截止时间和提醒计划可迁移；系统通知与切号取消需 iOS 实现 |
| 录播无损切片与视频截图 | B/C | 范围校验和操作状态可移植；原生裁剪、截图和保存不可直接移植 |
| 录播弹幕热力图、关键词搜索与跳转 | A/B | 统计与搜索可迁移，页面接入必须保留本地播放器/PiP/半折叠布局 |
| 房间消息多选类型与日期跳转 | A/B | 时间线/筛选规则可移植，搜索分页和双栏选中态需人工整合 |
| 房间消息本地缓存与配额/清理 | A/B | 缓存规则可迁移，接入时核对账号隔离、撤回删除和清理期间的写入 |
| 底部音乐栏实时歌词 | B | 接入本地原生/Duo 播放栏与显隐规则，避免高频更新导致布局跳动 |
| 多账号批量签到与启动自动签到 | A/B | 规则和调度可迁移，逐账号使用独立 token；本次不执行真实批量签到 |
| 鸡腿榜总榜/历史排名/贡献榜重写 | A/B | API 与解析可迁移；页面仍需本地安全区、宽屏和原生顶栏适配 |
| R2 架构分发与 GitHub 回退 | B | 版本缓存与回退规则可借鉴，现有资源选择/安装链路仍是 APK，不是 IPA 分发 |
| A-B 循环（代码增量，发布说明未单列） | A/B | 状态与进度触发跳转可移植，必须同步处理切源清理、手动 seek、PiP 和暂停状态 |

本轮还修复了实时媒体误判、小房间映射自愈、下载替换死锁、录播音画同步、弹幕快进抖动和上麦录制停止阻塞。通用解析与状态修复可单独移植；Kotlin 封装/后台服务修复只作用于 Android，不能视为 iOS 功能已补齐。

## 6. 重点功能与接口分析

### 6.1 多账号资料缓存

上游给个人资料缓存与进行中的请求增加 token 标记，在 token 变化时失效，并使用发起请求时的 token 检查结果是否仍属于当前账号。

核心位置：[本地 credentials](../src/services/pocketNim/credentials.ts)；[上游实现](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/src/services/pocketNim/credentials.ts)。

建议单独移植，收益明确，且不要求同时接入云握手或替换全部 NIM 通道。移植时保留“旧请求晚返回不得覆盖新账号”的检查。

### 6.2 QChat 重连与 iOS 状态桥

上游 `ensureQChatNativeLogin`、`waitForNativeQChatReady`、`ensureQChatNimConnected` 及订阅路径会调用 `qchatStatus`，用原生状态判断连接能否复用、是否等待重连或是否恢复订阅。

当前 [iOS QChat 导出](../ios/app/CoreNativeModules.m#L85) 没有对应 `status` 方法。[Swift 实现](../ios/app/PocketNimModules.swift) 的事件清单也没有新版 NIM 状态与自定义通知事件。

上游包装在缺少 `status` 时返回 `unavailable` 和 `connected: false`，并不总是抛出异常。因此调用方不能依赖 `catch` 自动恢复到旧行为。

只合并 JS 的风险：已经建立的连接仍可能被当作未连接，导致重复连接、订阅推迟或反复重试。现有轮询回退不等于实时发送链路已经正确。

建议：

1. 在 Swift 与 Objective-C 导出中补充真实状态查询，或在不具备该能力的平台明确保留旧路径。
2. 再迁移连接复用、发送重试、订阅恢复和账号切换逻辑。
3. 保留 [iOS JS 包装](../src/native/PocketNimQChat.ts) 的平台可用性和 `NativeEventEmitter`。
4. 云握手所需的 `nimStatus` 与 `customNotification` 作为额外接口处理，不与基本房间重连修复混为一项。

本轮还增加了原生连接的账号变化检查、旧连接晚返回检查、发送成功返回消息 ID，以及 `resolveQChatMessageType` 对原生媒体类型和无后缀附件的解析。解析函数可以先移植，连接与发送链路仍以前述桥契约为前提；Swift 事件中的 `type`/`msgType`、客户端/服务端 ID 也要与缓存去重规则对齐。

源码：[最新 QChat 服务](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/services/pocketNim/qchat.ts)、[原生包装](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/native/PocketNimQChat.ts)。

### 6.3 翻牌倒计时、缓存与趣味档案

上游把截止时间计算提取到独立工具，使用 UTC+8 日历日期，而不是简单以发送时刻加若干小时计算。例如代码规则下，11 月 1 日发送的翻牌在 11 月 8 日 24:00，即 11 月 9 日 00:00 UTC+8 到期。

新增缓存采用 token 派生键隔离账号，包含去重、合并、历史记录清理与容量上限。代码中的缓存 TTL 为 7 天，最多保存 1,000 条，目标数据大小上限为 750 KiB。

趣味档案统计引擎可以先移植，但其结果依赖已加载的翻牌数据，不能把局部缓存统计描述为账号全部历史。

v2.12 在切号时保留各账号独立缓存，并从当前 token 对应缓存恢复列表；不能再把旧账号缓存全部清除作为切号的通用实现。缓存内容仍需要结合撤回/删除同步记录过滤，保留旧请求晚返回不得影响新账号的约束。

建议迁移组合：截止时间工具、缓存合并工具、缓存服务、近期目标记录、统计引擎，以及页面接入。报告弹窗最后适配当前安全区、窄屏和 Duo 模式。

源码：[截止时间](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/src/utils/flipDeadline.ts)、[缓存服务](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/src/services/flipCache.ts)、[统计引擎](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/src/utils/flipStats.ts)、[报告弹窗](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/src/components/FlipFunReportModal.tsx)。

### 6.4 翻牌撤回、删除与私信同步

上游扩展翻牌列表的成员/状态过滤，并调整操作接口，支持成员 ID，同时发送 `opType` 与兼容用的 `operateType` 字段。

不能只迁移按钮或接口：操作成功后还需要更新缓存、记录已撤回/已删除状态，并使私信卡片与翻牌列表保持一致，避免刷新后重新出现旧记录。

对应模块包括 [本地 API](../src/api/pocket48.ts)、[上游操作同步服务](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/src/services/flipOperationSync.ts)、[上游私信翻牌匹配工具](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/src/utils/flipPmSync.ts)。

实际操作类型与服务端规则仍应以接口响应和受控验证为准，本次没有执行真实撤回或删除。

### 6.5 私信解析与页面优化

上游抽出独立媒体/翻牌消息解析器，扩展媒体 URL 字段识别、音视频类型判断、封面识别、消息摘要与翻牌卡片信息提取。

建议迁移解析器和 [媒体 URL 工具](../src/utils/mediaUrl.ts)，再逐块接入 [私信页面](../src/screens/PrivateMessagesScreen.tsx)，避免新旧解析规则同时维护。跨午夜日期分组仍需要同步迁移页面逻辑，不能只新增解析器就视为完成。

必须保留本地键盘避让、输入栏布局、安全区、双屏展示以及 [原生语音宿主](../src/components/VoiceAudioHost.tsx)。

源码：[上游私信解析器](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/src/utils/privateMessageParser.ts)。

### 6.6 录播日历、成员筛选与自动翻页

上游增加时间格式统一、成员 ID/昵称匹配、日期范围判断和筛选下的自动分页，避免“当前页没有匹配项”被误认为“没有结果”。

纯数据逻辑可优先迁移到 [媒体解析工具](../src/screens/media/parsing.ts)。日历组件和 [媒体页](../src/screens/MediaScreen.tsx) 则保留本地 `NativeDatePicker`、Duo 工具栏和布局。

注意区分直播与录播分页，并保留最大扫描页数，避免过滤条件触发无界请求。

源码：[上游日历工具](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/src/utils/mediaCalendar.ts)、[上游媒体解析](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/src/screens/media/parsing.ts)。

### 6.7 房间目录、搜索与相册

上游成员目录工具负责成员范围、团体/队伍归类、去重、排序和未关注搜索，可独立于房间主界面迁移。

双方都对 [房间页面](../src/screens/FollowedRoomsScreen.tsx) 做了大幅改动，属于高风险人工整合点。应保留本地选中房间、双栏、键盘和纵向工具入口，只迁移目录、搜索、关注和消息相关逻辑。

本地 [相册入口](../src/screens/FollowedRoomsScreen.tsx#L7436) 已传递 `member`、`initialMode` 和 `lockMember: true`，且已经加入纵向工具栏。无需再照搬上游同类入口。

本轮新增单成员映射刷新、失效小房间清理、已知大房间匹配和最新小房间选择；请求前后仍检查 token，成员库覆盖时也考虑已验证映射与较新小房间数据。值得先移植规则和回归用例，再接入已有大小房间入口。

房间搜索策略从前版单次最多 80 页调整到 200 页，并缩短请求间隔。不能只迁移日期/类型筛选按钮而忽略扫描、取消、错误上限和缓存合并，否则可能增加耗电或出现“当前页无结果”的误判。

源码：[成员目录](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/utils/memberCatalog.ts)、[映射自愈](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/services/roomMapCache.ts)、[成员库覆盖保护](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/services/memberData.ts)、[搜索扫描策略](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/services/roomLivePolicy.ts)。

### 6.8 音乐与视频播放器

本次增量中的音乐全屏更新主要是：倒计时到期后停止 interval；不可见或无曲目时不挂载内部控制器。小屏遮挡修复已经存在于当前基点。

音乐状态层新增合并进度更新与持久化节流，迁移时要同步调整事件调用方；保留现有存储键和持久化数据兼容性。

视频层修改了加载与暂停状态、恢复播放时的音频所有权、原生暂停回调，以及 Android 焦点异常后的恢复行为。

不能直接覆盖 [NativeKernel](../src/player/core/NativeKernel.tsx)，否则会丢失：

- iOS HLS URL 的类型标记。
- Android-only 的 `viewType` 分支。
- iOS 自动 PiP、状态事件和恢复 UI 回调。
- 半折叠模式与 `tabletopFill` 缩放行为。

建议先迁移 [PlayerCore](../src/player/core/PlayerCore.tsx) 的通用状态修复，再把原生焦点重试限定到适用平台。iOS 的电话/系统打断、锁屏播控与 PiP 恢复需要后续真机验证。

v2.12 还新增底部歌词展示和 A-B 循环。后者跨 `playerStore`、`PlayerCore` 与控制层：循环区间在打开/关闭源时清理，非直播进度到达终点后触发 seek，并限制重复跳转频率。移植时保留本地半折叠状态，不只复制按钮或单个状态字段。

源码：[上游 NativeKernel](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/src/player/core/NativeKernel.tsx)、[上游音乐状态](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/src/store/musicPlayerStore.ts)。

### 6.9 普通文件下载与续传

下载队列、暂停/恢复状态、任务恢复、旧文件保护、重试和录播元数据值得吸收，但存在两个平台保护点。

第一，本地 [downloads](../src/services/downloads.ts) 已放行 iOS 的 `PublicDownloads` 导出、删除和打开，并进行原生能力检查。上游相应路径仍主要限定 Android，不能覆盖这些本地修改。

第二，v2.11.1/v2.12 新增了任务 `resumeData` 字段，并保存 `pauseAsync()` 返回的数据，但最新普通下载恢复分支仍根据目标文件的 `diskBytes` 生成 `String(diskBytes)`，再传给 Expo `createDownloadResumable`。恢复列表和失败回写也仍有以部分文件字节数补足续传数据的路径，不能只看到新增字段就认定 iOS 续传已修复。

首版读取到的 Expo iOS 实现会把该字段作为 Base64 解码，再交给 `URLSession.downloadTask(withResumeData:)`；暂停时返回的也是系统生成的 Base64 数据。本轮 `expo-file-system` 依赖声明未变。

因此字节数不是 iOS 的合法续传令牌。直接迁移可能从头下载或因无效续传数据失败，不能承诺断点续传有效。iOS 的续传状态也不能仅以目标路径是否存在部分文件作为判断依据。

建议按平台保存真实的续传数据：Android 的字节范围逻辑与 iOS 的系统续传数据分开处理；无法恢复时明确降级为重新下载，并保留已完成旧文件直到新任务成功。

源码：[最新下载服务](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/services/downloads.ts#L879)。Expo 契约来自首版调查环境安装版本的 iOS Legacy FileSystem 源码，后续升级依赖时应重新确认。

### 6.10 HLS 录播下载与离线弹幕

上游通过新增 `HlsDownloader.downloadToMp4` 完成 HLS 下载，并包含分片解析、暂停/恢复、进度事件和合并逻辑。下载入口在缺少原生能力时会明确拒绝 HLS 下载。

当前 iOS 导出中没有该模块，不能靠删除平台判断或修改文件扩展名补齐功能。需要独立的 iOS HLS 下载、保存、合并/封装和恢复方案。

v2.11.1/v2.12 又增加了播放列表指纹、分片完成状态与原子写入恢复，并调整 AAC 固定帧时间轴和 MP4 音频 timescale。它们是 Kotlin/Android 封装后端的修复，不是 iOS HLS 后端，也不修复 JS 普通下载的字节数续传参数。

录播弹幕元数据提取、接口/LRC 获取与本地读取则不依赖新增聊天室多通道，可与普通录播文件下载一起先迁移。它与云握手信令是不同路径。

源码：[最新 HLS 原生实现](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/android/app/src/main/java/com/yk1z/yayamsg/HlsDownloaderModule.kt)、[音频 timescale 修正](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/android/app/src/main/java/com/yk1z/yayamsg/Mp4AudioTimescale.kt)、[录播弹幕服务](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/services/replayDanmaku.ts)。

### 6.11 上麦页与上麦录制

上麦页的全部/已关注筛选、大小房间选择、当前监听标识、成员库刷新和缺失成员回退都可以与录制拆开迁移。

上游录制桥明确只在 Android 查找 `OnMicRecorder`，其他平台会返回不可用或抛出不支持错误。录制依赖原生流接收、音频封装、重连、后台服务与孤立录音恢复。

当前 iOS 的 [NativeLiveAudio](../src/native/NativeLiveAudio.ts) 和 [RadioExo](../src/native/RadioExo.ts) 是播放能力，不代表具备录音封装、持久化和恢复能力。

迁移时录制按钮、状态标识和“后台继续录制”提示必须与真实能力一致；完成 iOS 录制后才能启用完整体验。

本轮发布说明还记录了 MP3 流 `OnMicStreamHub` 未就绪和 RTMP 停止阻塞修复；相关改动仍在 Android 流分路与后台录制服务，不改变当前 iOS 只有播放、没有录制后端的结论。

源码：[上游录制桥](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/src/native/OnMicRecorder.ts)、[上游录制服务](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/src/services/onMicRecorder.ts)。

### 6.12 实验性云握手

可先迁移的部分包括活动列表、场次、资格、预约/取消、排队、兑换/历史 API，以及规则与状态机。真实预约、兑换和取消会影响账号状态，不应作为普通自动化探测执行。

完整通话依赖：

- ZEGO 音视频引擎与原生视频视图。
- 相机/麦克风权限、预览、推拉流和音频路由。
- QChat NIM 状态与自定义通知事件。
- 聊天室 `connectChannel`、`switchChannelRoom`、`disconnectChannel`、`channelStatus` 和对应事件。
- 与音乐、直播、电台和语音播放的音频所有权协调。

上游 `isNetfaceRtcAvailable` 和原生视图注册明确限定 Android，权限函数在非 Android 返回未授权。当前 iOS 聊天室只导出单通道接口，不能只移植调用方就工作。

建议分成“活动与规则数据”“iOS RTC”“iOS 信令”三个任务。没有完成后两项前，不把可浏览活动或预约视为“云握手已支持”。

源码：[上游 RTC 包装](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/src/native/NetfaceRtc.ts)、[上游信令](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/src/services/netfaceSignals.ts)。

### 6.13 导航、Dock、分段控件与安全区

上游把主导航由 material-top-tabs 改为 `createBottomTabNavigator`，并加入新的浮动栏、音乐迷你栏显隐逻辑和安全区工具。

当前 [导航层](../src/navigation/index.tsx) 还承担 Duo 内容避让、纵向栏与音乐浮层布局。底层导航可以改，但不能连同这些适配一起替换掉。

上游安全区通过 Android `PipController` 查询和事件同步系统 inset。iOS 则使用固定值回退，不能替代本地 `SafeAreaInsetsContext`。建议平台分离：Android 采用动态导航模式，iOS 采用真实系统 inset，再结合 Duo 内容区计算。

[GlassSegmented](../src/components/GlassSegmented.tsx) 已接入 [NativeSegmentedControl](../src/native/NativeSegmentedControl.tsx)。新版分段滚动、动画和尺寸逻辑只能有选择地吸收，不能移除原生分支。

同时合并新的底部间距、音乐迷你栏和列表占位逻辑，避免旧偏移与新偏移叠加、双重避让或内容被遮挡。

源码：[上游导航](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/src/navigation/index.tsx)、[上游安全区](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/src/hooks/useSafeAreaInsets.ts)。

### 6.14 应用名称、更新卡片与反馈

自定义名称通过设置字段与字符串清理函数影响应用内标题，默认名称仍为“牙牙消息”。它不修改 iOS 的桌面图标名称、bundle ID 或 Android launcher 名称。

微博反馈入口是外链，可以独立接入。本地 [更新状态实现](../src/store/index.ts) 仍查询上游 Releases，并使用 `https://gnz48.tech/app/` 作为通用下载地址，没有选择 IPA 或 AltSource 的专门逻辑。

上游 v2.11.1/v2.12 新增 R2/Pages `latest.json` 清单、版本缓存、架构选择与 GitHub 回退，通用下载页已改为 `https://seine48.com/`。但 `buildApkAsset`、`resolveApkDownloadUrlsFromManifest` 和 `UpdateInstaller` 仍围绕 APK、Android ABI 和安装权限工作；清单可解析不等于 iOS 可安装。

因此可吸收“检查中/失败/已最新/有更新”、清单落后回退与错误提示，但 iOS 卡片按钮需要指向本 fork 实际可用的分发入口，并比较本 fork 已发布版本。上游发布 v2.12 并不意味着相应 iOS 适配 IPA 已发布，不应显示 APK 安装弹窗或把 Android 的新版本号当作 iOS 包存在的证据。

源码：[名称工具](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/utils/appBrand.ts)、[R2 清单与 APK 资源选择](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/utils/appUpdate.ts)、[更新状态与回退](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/store/index.ts)、[APK 安装 UI](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/components/UpdateInstaller.tsx)。

### 6.15 语音转文字：本地与云端都需要 iOS 适配

新增 `asrRules`、转写缓存/请求服务、云端隐私确认、模型管理与房间/翻牌/私信气泡接入。规则区分关闭、本地和云端模式，云端需要明确同意及接口密钥；这些通用规则可以移植，但不能提前启用不可用引擎。

`LocalAsr` 的模型下载、设备推荐、音频解码、推理与进度事件均只在 Android 查找原生模块。更关键的是，`requestCloudTranscription` 先调用同一桥的 `prepareAudioForCloud`，转成 16 kHz 单声道 WAV 后再上传。因此“先支持云端、暂不支持离线”也至少需要新的 iOS 音频前处理后端，不是只合并请求代码。

建议将规则/设置/同意流程、iOS 云端音频前处理、iOS 离线模型推理拆成三个任务。迁移时保持默认关闭、同意版本检查和临时文件清理，不附带口袋 token 或用户信息；同时确认模型/转写缓存清理和密钥保存符合本地安全存储约定。未完成后端前，不因设置项存在就展示可用的转写按钮。

源码：[平台限定包装](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/native/LocalAsr.ts#L80)、[云端音频前处理调用](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/services/voiceAsr.ts#L366)、[许可与模型规则](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/utils/asrRules.ts)。

### 6.16 翻牌草稿与到期提醒

草稿通过 token 派生的 AsyncStorage 键隔离账号，按成员保存内容、回复类型、隐私和花费，最多 50 条；页面采用 450 ms 延迟保存和加载结果的 token 检查。这部分可以先迁移，保留本地输入栏、键盘和成员选择器。

提醒计划使用已有 UTC+8 截止时间工具，只对待回答且未收到回答的已加载翻牌安排到期前 24 小时/3 小时通知，过滤已经错过的触发点并最多保留 20 条。同步会先取消旧计划，再检查通知权限并重新安排。它不覆盖尚未加载的全部历史记录，不能承诺所有待答翻牌均已安排提醒。

当前 `LocalReminder` 只支持 Android，调度/退出清理主要接在翻牌页 effect。iOS 后端需要独立的通知权限与请求 ID、撤回/回答后的取消、切号/退出时的取消和重排；还需覆盖翻牌页未挂载、App 重启和后台场景，不能只移植页面 effect。

源码：[草稿服务](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/services/flipDrafts.ts)、[提醒计划与同步](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/services/flipReminder.ts)、[Android-only 提醒包装](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/native/LocalReminder.ts)、[页面接入](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/screens/FlipScreen.tsx#L814)。

### 6.17 房间缓存、时间线与语音连播

新房间缓存使用 token 派生目录，以房间与 `idol`/`all` 范围分文件；每个载荷最多 400 条消息，内存 LRU 最多 12 个载荷，索引访问写入节流为 5 秒。QChat 小房间增量缓冲以账号/频道/范围区分，12 秒落盘或达到 200 条提前 flush，并记录删除 ID 防止旧消息复活。

应将缓存合并/稳定 ID/撤回删除/配额清理作为整体接入，不把缓存服务存在当作房间页面已支持。重点检查清理与延迟写入并发、旧账号晚到事件、大小房间映射变化和成员预览污染。

时间线工具支持多选媒体类型及今天/7 天/30 天/指定日期，房间日期按设备本地日历处理；不要与翻牌、日程的 UTC+8 规则混用。页面要保留原生日期选择与双栏选中态，并同步整合历史扫描、筛选结果补页和取消条件。

语音队列统一按从旧到新的时间顺序去重，在 `onEnded` 中按设置选择下一条，停止或播放结束后清空队列。本地 [语音宿主](../src/components/VoiceAudioHost.tsx) 已有原生结束事件回调，是合理接入点；仍需验证手动换语音、切房间/账号、后台与音乐恢复，不覆盖现有 iOS 原生播放实现。

源码：[房间缓存](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/services/roomMessageCache.ts)、[实时增量缓存](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/services/qchatRoomCache.ts)、[合并/撤回/配额规则](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/utils/roomCacheLogic.ts)、[时间线](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/utils/roomTimeline.ts)、[连播规则](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/utils/voicePlaylist.ts)、[语音状态](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/store/voicePlayerStore.ts)。

### 6.18 行程、公演与日历导出

新增 `getTripList` 的团体/成员/用户与 `lastTime` 分页参数，以及日程页和日历载荷工具。载荷处理秒/毫秒时间、UTC+8 文本日期、全天事件和默认 2 小时时长，可先移植浏览、筛选和数据逻辑。

`CalendarExport` 当前只在 Android 查找原生模块，非支持平台会报不支持；本地 `NativeDatePicker` 是日期选择，不是系统日历写入。iOS 可以单独采用 EventKitUI 交给系统确认，或授权 EventKit 写入，但需处理时区、全天事件、重复导出和取消。完成前不展示可用的导出承诺，日程浏览不必等待该后端。

源码：[日程 API](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/api/pocket48.ts#L1950)、[日程页](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/screens/TripScheduleScreen.tsx)、[日历载荷](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/utils/calendarExport.ts)、[平台包装](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/native/CalendarExport.ts)。

### 6.19 录播裁剪、截图、热力图与 A-B 循环

无损裁剪入口位于已完成下载的录播任务，需要本地/公共文件 URI 和 `MediaTrim` 能力；不是对任意远程 HLS 直接截取。时间格式和最短 0.5 秒窗口校验可迁移，Android 实现从前一个同步帧定位，不能把无损裁剪描述为任意帧精确导出。iOS 需独立媒体后端并保留现有导出/打开链路。

纯净视频截图调用 `VideoSnapshot`，包装与播放器按钮都受原生能力门控，当前不支持 iOS。需要独立实现截图、尺寸/方向、保存权限与失败处理，不能删除 Android 判断来开启按钮。

热力图默认按 48 个桶统计已加载弹幕，峰值与关键词搜索可独立迁移；它不代表尚未获取的完整录播弹幕。与点击 seek、快进期间冻结列表刷新和稳定行 ID 一起接入，保留当前播放器控制区、PiP 与半折叠布局。

A-B 循环属于代码中额外确认的增量，跨状态、进度回调和控制层；需要与手动 seek、热力图跳转、暂停/缓冲及切源清理协调，不与裁剪导出混为一项。

源码：[裁剪工具](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/utils/mediaTrim.ts)、[下载页裁剪入口](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/screens/DownloadScreen.tsx#L1152)、[原生裁剪](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/android/app/src/main/java/com/yk1z/yayamsg/MediaTrimModule.kt#L148)、[截图包装](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/native/VideoSnapshot.ts)、[热力图/搜索](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/utils/danmakuHeatmap.ts)、[A-B 状态](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/player/store/playerStore.ts)、[循环跳转](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/player/core/PlayerCore.tsx#L131)。

### 6.20 批量签到、鸡腿榜与发票

批量签到先按 token 去重当前/保存账号，逐账号显式传入 token 和 device ID，默认间隔 350 ms；不应通过临时修改全局登录状态实现。自动全号签到仍受既有自动签到入口约束，迁移时保留默认关闭与用户选择，不执行真实签到作为探测。

需额外决定部分失败的重试策略：当前批量执行即使有失败项也会写当天执行标记，自动入口随后按该日期跳过。移植用例应区分已签到、成功、失效账号和部分失败，而不是只验证全部成功。

鸡腿榜重写总榜、历史排名和贡献榜，新增/调整列表、分页与成员贡献接口。注意 `getMeleeWeekRank` 使用 `rankId`，`getMeleeRankPage` 使用 `rankid`，不要在整合时擅自统一大小写。解析与 API 可先移植，页面保留原生顶栏、安全区和宽屏适配。

发票增量增加公司主体匹配、累计金额和限额校验，可与榜单一样先迁移规则，再接入页面；真实开票属于有副作用操作，本轮没有执行。

源码：[批量签到规则](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/utils/batchCheckin.ts)、[执行与日期标记](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/services/autoCheckin.ts)、[排行 API](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/api/pocket48.ts#L1969)、[榜单解析](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/utils/meleeParse.ts)、[榜单页面](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/screens/MeleeRankScreen.tsx)、[发票规则](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/src/utils/invoice.ts)。

## 7. 依赖版本与发布链路

### 7.1 依赖变化

本地与最新上游的 npm `dependencies`、`devDependencies` 声明相同，Expo、React、React Native 和文件系统没有声明版本升级；主要差异仍是版本字段、测试脚本与平台自动链接配置。新增原生依赖主要位于 Android Gradle：

- 增加 ZEGO Express Video `3.25.0` 与其 Maven 仓库。
- 增加 Media3 muxer `1.8.0`。
- 移除官方 NIM basesdk/qchat `10.9.11`，采用自研 Kotlin 通道。
- 增加 Kotlin/Java 原生测试依赖及 HLS、录制、RTC 模块注册。
- 调整 ABI、字体和 `.so` 打包/裁剪逻辑。
- v2.12 新增 sherpa-onnx / ONNX Runtime 静态链接 AAR `2.0.3`，在 Gradle 配置阶段按固定 SHA-256 从 R2/GitHub 下载；模型文件通过独立清单管理，不是新增 npm 包。
- 注册 `LocalAsr`、`CalendarExport`、`LocalReminder`、`MediaTrim`、`VideoSnapshot`，增加提醒 receiver 和 sherpa 保留规则。

Android 修改之间存在注册与依赖关系，不能只删旧 SDK 而遗漏调用方迁移。也不能通过同步 Android Gradle 自动获得任何 iOS 原生能力。

额外保护点：上游 [package 自动链接配置](https://github.com/Xenia0922/yaya_msg_mobile/blob/66d92a7b3e52ebdbc4a01764b12a9a6f1a1f820a/package.json) 全局排除了 `react-native-safe-area-context`；本地 [配置](../package.json) 只在 `autolinking.android.exclude` 排除它。合并时必须保留本地平台限定，避免 iOS 真实安全区 provider 的原生依赖被排除。声明版本相同不代表 lock 文件或原生打包配置可无条件覆盖。

sherpa/ONNX Runtime、模型和 ZEGO 的 iOS 分发、许可与体积影响需要另行审查，并补齐本地第三方声明；本轮没有下载 AAR/模型或运行 Gradle 来验证校验与构建。

### 7.2 版本约定

| 位置 | 上游目标值或要求 |
| --- | --- |
| package 与 lock 根版本 | `2.12.0` |
| 应用展示版本、Android versionName、APP_VERSION | `2.12` |
| Android versionCode | `3000021` |
| iOS buildNumber、Info.plist、Xcode 版本字段 | 需按本地发布约定一起同步 |
| AltSource 元数据 | 需对应实际生成/发布的 IPA，而不是直接复制上游 Android 发布信息 |

上游版本检查允许展示版本省略基础三段版本末尾的 `.0`。本地 [版本检查脚本](../scripts/verify-version.js) 额外校验 iOS 信息，合并时两部分都要保留。

还要保留 [项目脚本](../package.json) 中的 IPA/AltSource 命令、[应用配置](../app.json) 中的 `orientation: default`、平板与非全屏支持，以及本地权限和后台模式。

最新上游构建渠道中包含固定的 `public-1201-2351` 标识，不应直接把它作为本地新 IPA 的真实出包标识。旧报告记录的 `public-1129-1353` 已不是最新上游值。

发布步骤以 [本地发布清单](RELEASING.md) 为准。精选移植不等于已经达到完整 v2.12 功能集，应明确版本说明中的平台支持范围；本轮没有修改任何版本或发布元数据。

## 8. 风险与禁止事项

| 优先级 | 风险 | 应对 |
| --- | --- | --- |
| 高 | 已提交适配与累计上游重叠 63 个路径，干净工作区会掩盖整合范围 | 以共同祖先到 HEAD 的 134 个适配文件为保护清单，不用未提交列表代替 |
| 高 | 整文件采用上游版本覆盖双栏、原生控件、PiP 或后台音频 | 按业务逻辑移植，逐项核对第 4 节保护清单 |
| 高 | JS QChat 新逻辑调用尚不存在的 iOS 状态接口 | 原生契约先行，保留 iOS 事件订阅 |
| 高 | 把 Android 下载续传参数当成 iOS 系统续传数据 | 拆分平台后端，保留真实 iOS resumeData |
| 高 | 展示云握手、录制、HLS、转写、日历/提醒或裁剪/截图入口但缺少原生实现 | 以能力检测控制入口，云转写也必须先有音频前处理后端 |
| 高 | 覆盖 `autolinking.android.exclude` 为上游全局排除 | 保留 iOS 安全区原生 provider 的链接配置 |
| 中 | 缓存、撤回/删除和私信同步仅迁移一部分 | 以完整业务链路为迁移单位 |
| 中 | 房间缓存清理、旧账号写入与通知重排缺少统一取消策略 | 保留 token/代次检查、写入串行化、清理与通知取消测试 |
| 中 | 语音队列结束事件、手动切换与其他播放器争夺音频 | 对接现有原生宿主和音频所有权，不替换整套播放实现 |
| 中 | 新旧底部安全区与迷你栏偏移重复计算 | 统一间距来源，覆盖 Duo 各形态验收 |
| 中 | R2 更新卡片选择 APK 或把上游版本误当成已发布 IPA | 区分平台、资源类型和本 fork 分发状态 |
| 中 | 展示版本、构建号与订阅源不一致 | 最后统一更新版本与发布元数据 |

禁止采用以下方式判断或完成合并：

- 不以“HEAD 可快进”推断未提交适配可以无损更新。
- 不批量选择 `ours` 或 `theirs` 解决所有重叠文件。
- 不以删除平台判断代替 iOS 原生实现。
- 不以新增 `resumeData` 字段推断 iOS 恢复有效，也不以“云端引擎”推断不需要原生音频处理。
- 不以直接补丁通过代替类型、行为和真机验证。
- 不因上游移除 Android PocketIm 就删除本地 Swift NIM 通道。
- 不在没有备份当前适配的情况下先清理工作区或运行覆盖性生成流程。
- 不把未完成的实验性功能标注为稳定可用。

## 9. 建议实施顺序

以下为后续实施建议，本次没有执行这些合并或提交。

### 阶段 0：复核已保存基线

本地 `a14ec14` 已保存 134 个适配变动文件，首版的“先保存 77 个修改与 56 个未跟踪文件”阻塞已解除。实施前复核该提交、当前报告以及第 4/12/13 节保护清单，继续排除 Pods、DerivedData、构建产物和签名敏感材料。

是否创建整合分支或进行提交，仍须在实际实施时获得明确授权。本轮没有新增基线提交、创建分支或暂存文件。

### 阶段 1：通用工具与数据

先迁移账号缓存隔离、翻牌截止时间/缓存/草稿、私信和实时媒体解析、房间缓存/时间线/映射规则、媒体日历/热力图、成员目录、批量签到/日程/鸡腿榜/发票工具和新增词条。同步迁移相应测试源码，但不先替换 UI，也不执行真实账号操作。

### 阶段 2：业务链路与页面接入

依次接入翻牌缓存/操作/私信同步与草稿、趣味档案、私信解析与日期分组、房间搜索关注/缓存/日期筛选、录播筛选/热力图、日程浏览、鸡腿榜/发票、上麦页筛选和应用内名称。每一项保留原生控件与 Duo 布局；批量签到默认不扩大既有自动操作范围，系统导出和提醒保持能力门控。

### 阶段 3：桥与播放下载修复

先补 QChat iOS 状态查询，再迁移重连、订阅恢复、切号保护、媒体类型与发送 ID。随后处理音乐状态/持久化、语音连播、视频暂停状态、弹幕快进冻结、下载替换旧文件保护、真实普通下载 resumeData 和 iOS 导出。语音连播只接入现有宿主，不作为重写 iOS 播放器的理由。

### 阶段 4：导航与共享布局

单独处理 bottom-tabs、Dock、底部间距、迷你栏歌词/显隐和安全区，保留 iOS 自动链接配置；不与房间大页面业务迁移混在同一批难以判断的改动中。

### 阶段 5：独立 iOS 原生能力

把 HLS 下载、上麦录制、云握手、云端转写音频前处理、离线 ASR、系统日历、到期通知、无损裁剪和截图拆成独立任务。按价值与成本确定优先级；缺失能力保持隐藏/禁用，不阻塞通用修复。日程浏览不必等待 EventKit，草稿不必等待通知，热力图不必等待媒体裁剪。

### 阶段 6：版本与分发

待平台支持范围确定后，同步版本字段、IPA 构建、AltSource 和发布说明，再启用正确的更新卡片与版本来源。R2 的 APK 资源选择和 Android 安装流程不进入 iOS 发布链路。

实际整合可以选择按功能移植，或在已保存适配的分支上进行三方合并后逐项整合。本报告优先推荐前者，以便先交付不依赖新 iOS 模块的功能；本次没有测得真实三方冲突，不能据此比较两种方式的精确工时。

## 10. 后续验证与验收标准

本节是未来实施的验证计划，不代表这些检查已经运行或通过。执行测试、类型检查和构建前应遵循用户当前的验证授权。

### 10.1 聚焦自动化检查

| 范围 | 建议覆盖 |
| --- | --- |
| 账号切换 | 旧请求晚返回、缓存 token 变化、消息方向、昵称恢复与独立缓存保留 |
| QChat | 状态缺失、断线/重连/订阅恢复、发送 ID、媒体类型、发送重试与取消 |
| 翻牌 | UTC+8 午夜边界、草稿恢复、缓存合并去重、撤回/删除后私信与列表一致 |
| 私信 | 视频封面与媒体类型、嵌套字段、跨午夜日期分组 |
| 房间缓存/时间线 | 稳定 ID、撤回删除、配额/LRU、清理与延迟写入、当地午夜与指定日期扫描 |
| 媒体筛选 | 秒/毫秒时间、成员 ID/昵称、筛选翻页和最大扫描页数 |
| 下载 | 真实 iOS resumeData、部分文件不存在、失效续传/Range、替换死锁与失败旧文件保护 |
| 音乐/语音/视频 | 定时器/隐藏卸载、歌词/进度更新、连播结束与手动切换、暂停/缓冲状态 |
| ASR | 原生缺失、云端同意/密钥、AMR 前处理、模型校验/卸载、失败重试与敏感缓存清理 |
| 日程/通知 | UTC+8 与全天事件、重复导出/取消、24h/3h 边界、已回答/撤回/切号取消 |
| 录播工具 | 裁剪边界/关键帧、截图方向/尺寸、空热力图、关键词跳转、快进冻结与 A-B 循环清理 |
| 批量签到 | token/device ID 隔离、去重、已签到、失效账号、部分失败与日期标记重试策略 |
| 排行/发票 | `rankId`/`rankid`、分页/历史解析、公司主体、分为单位的金额与限额 |
| 更新 | R2 清单失败/版本落后、GitHub 回退、无资源、本 fork IPA 与上游 APK 区分 |
| 布局 | iOS 安全区自动链接、分段滚动、Dock 显隐、歌词/迷你栏与列表底部占位 |
| 新原生能力 | 模块缺失回退、权限失败、状态事件、后台与恢复行为 |

上游新增了相应的 flip-cache、flip-stats、media-filter、media-calendar、member-catalog、qchat-reconnect、safe-area-layout、segmented-scroll、hls-parse、onmic-record、netface-rules 和 netface-state 等测试，可随对应功能移植。

本轮还新增 `batch-checkin`、`calendar-export`、`danmaku-heatmap`、`flip-drafts`、`media-trim`、`room-message-cache`、`room-timeline`、`voice-asr`、`voice-autoplay` 测试，并调整 downloads、update-check、invoice、房间映射和 QChat 等既有用例。Android 侧增加音频 PCM/AAC 时间轴、模型文件、裁剪范围和 MP4 timescale 用例；本轮只读取源码，未执行这些测试。

静态源码断言和 mocked 测试不能证明 iOS 原生桥已实现。涉及 Android 源码的既有断言还需区分平台，不能只让它们通过就视为 iOS 验收完成。

### 10.2 iOS/Duo 交互验收

- 窄屏/外屏：原生纵向栏、分段控件、输入栏、文字和操作入口不相互遮挡。
- 展开/内屏：房间双栏、选中态、工具栏和内容区避让保持一致。
- 半折叠：视频、下半区控制、缩放和方向切换正确。
- 横竖屏切换：安全区来自系统，不出现固定 inset 导致的错位。
- 键盘弹出/收起：私信和房间输入正常，Dock 与迷你栏不会遮挡操作。
- HLS/PiP：播放、自动进入、返回界面、切源、暂停与 A-B 循环状态正确。
- 后台音频：音乐、电台、语音与视频互相让出音频；连播不恢复旧房间队列，锁屏播控正常。
- 下载与文件：普通文件真实暂停/恢复和导出/打开不退化；缺失 HLS/裁剪/截图后端时不承诺可用。
- 账号切换：消息方向、昵称、翻牌缓存/草稿和实时通道属于新账号，旧通知不泄露或串号。
- 转写：默认关闭、云端明确同意、无原生前处理时不可用，密钥/模型/文本缓存清理正确。
- 日程与通知：日程浏览可独立使用；导出/提醒权限拒绝、重复操作、后台与重启行为明确。
- 批量签到/开票：只在用户明确选择后执行真实账号操作，部分失败可见且不触发隐式重试。
- 分发：更新按钮打开本 fork 已发布 IPA/AltSource，不进入 APK 安装流程，版本与实际包一致。

### 10.3 完成标准

通用功能迁移完成、现有适配无回退、新增原生能力具备真实实现或明确禁用、版本与发布元数据一致，才可以认定对应批次完成。不能把“补丁能应用”或“代码可编译”单独作为完整完成标准。

## 11. 调查执行记录

### 11.1 实际执行的 Git 操作

```sh
git status --short --branch
git remote -v
git log -8 --oneline --decorate
git fetch --no-tags yaya public
git rev-parse HEAD yaya/public
git merge-base HEAD yaya/public
git rev-list --left-right --count HEAD...yaya/public
git rev-list --count f11ba87..yaya/public
git log --reverse --date=iso-strict --format='%H %ad %s' HEAD..yaya/public
git diff --name-status -M f11ba87 yaya/public
git diff --numstat -M 1c541c6 yaya/public
git diff --numstat -M 1c541c6 HEAD
git diff --no-renames --name-only -z 1c541c6 yaya/public
git diff --no-renames --name-only -z 1c541c6 HEAD
git diff --check -- docs/UPSTREAM_PUBLIC_MERGE_ANALYSIS_2026-11-30.md
```

另外按文件读取本地源码和上游 blob/增量 diff，通过只读 Node 脚本统计路径、文本行和二进制文件，并将 63 个重叠路径的累计上游单文件 diff 逐一输入 `git apply --check --whitespace=nowarn -`。这些检查没有应用补丁或修改索引。版本/依赖使用 JSON 解析核对，文档检查限于补丁格式、引用和清单一致性，不是业务测试。

### 11.2 调查后的状态

- 当前分支与 HEAD 未变。
- `origin`、`yaya` 远端地址未变，`yaya/public` 更新到 `66d92a7`。
- 暂存区仍为空，未跟踪文件为 0。
- 已保存适配仍为相对共同祖先的 134 个变动文件；工作区只修改本报告。
- 保留本轮开始前报告已有的格式修改，没有新建重复报告。
- 没有修改业务/原生代码或版本元数据，也没有执行测试、ESLint、类型检查、构建、开发服务器、浏览器或格式化。

本报告固定在上述提交快照。后续远端继续更新或本地适配继续变化时，应重新检查差异，不直接复用本报告中的文件数量与补丁结果。

## 12. 附录：重叠文件清单

### 12.1 直接补丁检查通过：18 个

以下文件只通过了文本补丁适用性检查。其中 QChat、播放器与版本脚本仍有平台或调用契约风险。

1. [.gitignore](../.gitignore)
2. [package-lock.json](../package-lock.json)
3. [scripts/verify-version.js](../scripts/verify-version.js)
4. [src/api/pocket48.ts](../src/api/pocket48.ts)
5. [src/components/AppDialog.tsx](../src/components/AppDialog.tsx)
6. [src/components/AppToast.tsx](../src/components/AppToast.tsx)
7. [src/components/DanmakuListSheet.tsx](../src/components/DanmakuListSheet.tsx)
8. [src/components/FullScreenPlayer.tsx](../src/components/FullScreenPlayer.tsx)
9. [src/components/UpdateBanner.tsx](../src/components/UpdateBanner.tsx)
10. [src/components/UserProfileSheet.tsx](../src/components/UserProfileSheet.tsx)
11. [src/native/LivePlayer.ts](../src/native/LivePlayer.ts)
12. [src/native/PocketNimQChat.ts](../src/native/PocketNimQChat.ts)
13. [src/player/core/PlayerCore.tsx](../src/player/core/PlayerCore.tsx)
14. [src/player/types.ts](../src/player/types.ts)
15. [src/screens/LoginScreen.tsx](../src/screens/LoginScreen.tsx)
16. [src/screens/followedRooms/roomDomain.ts](../src/screens/followedRooms/roomDomain.ts)
17. [src/services/nativeHealth.ts](../src/services/nativeHealth.ts)
18. [src/store/index.ts](../src/store/index.ts)

### 12.2 直接补丁检查未通过：45 个

这些文件需要三方整合或手工移植，不能从数量推断最终 Git 冲突块数量。

1. [App.tsx](../App.tsx)
2. [app.json](../app.json)
3. [package.json](../package.json)
4. [src/components/AppTabBar.tsx](../src/components/AppTabBar.tsx)
5. [src/components/Button.tsx](../src/components/Button.tsx)
6. [src/components/DockPortal.tsx](../src/components/DockPortal.tsx)
7. [src/components/FloatingTabHeader.tsx](../src/components/FloatingTabHeader.tsx)
8. [src/components/GlassSegmented.tsx](../src/components/GlassSegmented.tsx)
9. [src/components/GlassSurface.tsx](../src/components/GlassSurface.tsx)
10. [src/components/LiveBarrageBoard.tsx](../src/components/LiveBarrageBoard.tsx)
11. [src/components/MiniPlayer.tsx](../src/components/MiniPlayer.tsx)
12. [src/components/MiniPlayerBar.tsx](../src/components/MiniPlayerBar.tsx)
13. [src/components/Motion.tsx](../src/components/Motion.tsx)
14. [src/components/UserDecor.tsx](../src/components/UserDecor.tsx)
15. [src/hooks/useDockInset.ts](../src/hooks/useDockInset.ts)
16. [src/hooks/useSafeAreaInsets.ts](../src/hooks/useSafeAreaInsets.ts)
17. [src/i18n/en.ts](../src/i18n/en.ts)
18. [src/i18n/ja.ts](../src/i18n/ja.ts)
19. [src/i18n/ko.ts](../src/i18n/ko.ts)
20. [src/i18n/zh-Hant.ts](../src/i18n/zh-Hant.ts)
21. [src/native/PocketNimChatroom.ts](../src/native/PocketNimChatroom.ts)
22. [src/navigation/index.tsx](../src/navigation/index.tsx)
23. [src/navigation/types.ts](../src/navigation/types.ts)
24. [src/player/PlayerScreen.tsx](../src/player/PlayerScreen.tsx)
25. [src/player/chrome/PlayerChrome.tsx](../src/player/chrome/PlayerChrome.tsx)
26. [src/player/core/NativeKernel.tsx](../src/player/core/NativeKernel.tsx)
27. [src/player/store/playerStore.ts](../src/player/store/playerStore.ts)
28. [src/screens/BilibiliLiveScreen.tsx](../src/screens/BilibiliLiveScreen.tsx)
29. [src/screens/FlipScreen.tsx](../src/screens/FlipScreen.tsx)
30. [src/screens/FollowedRoomsScreen.tsx](../src/screens/FollowedRoomsScreen.tsx)
31. [src/screens/HomeScreen.tsx](../src/screens/HomeScreen.tsx)
32. [src/screens/MediaScreen.tsx](../src/screens/MediaScreen.tsx)
33. [src/screens/MeleeRankScreen.tsx](../src/screens/MeleeRankScreen.tsx)
34. [src/screens/MusicLibraryScreen.tsx](../src/screens/MusicLibraryScreen.tsx)
35. [src/screens/OpenLiveScreen.tsx](../src/screens/OpenLiveScreen.tsx)
36. [src/screens/PrivateMessagesScreen.tsx](../src/screens/PrivateMessagesScreen.tsx)
37. [src/screens/RoomAlbumScreen.tsx](../src/screens/RoomAlbumScreen.tsx)
38. [src/screens/RoomRadioScreen.tsx](../src/screens/RoomRadioScreen.tsx)
39. [src/screens/SettingsScreen.tsx](../src/screens/SettingsScreen.tsx)
40. [src/screens/followedRooms/styles.ts](../src/screens/followedRooms/styles.ts)
41. [src/screens/home/LiveModule.tsx](../src/screens/home/LiveModule.tsx)
42. [src/screens/home/ToolsModule.tsx](../src/screens/home/ToolsModule.tsx)
43. [src/screens/home/styles.ts](../src/screens/home/styles.ts)
44. [src/screens/media/styles.ts](../src/screens/media/styles.ts)
45. [src/services/downloads.ts](../src/services/downloads.ts)

## 13. 附录：本地独有修改文件

以下 71 个路径属于已保存的本地适配，但不在累计上游变更路径中，包含 14 个原有文件修改和 57 个本地新增文件。没有直接路径重叠不代表与新接口、布局、缓存或音频状态无耦合。

首版 23 个既有独有修改中，`.gitignore`、AppDialog、AppToast、Button、DanmakuListSheet、LiveBarrageBoard、UserProfileSheet、PlayerScreen、playerStore 共 9 个已进入上游重叠范围，见第 12 节；不能继续按本地独有文件处理。

### 13.1 既有文件的独有修改：14 个

1. [docs/RELEASING.md](RELEASING.md)
2. [src/api/bilibili.ts](../src/api/bilibili.ts)
3. [src/auth/webviewSigner.tsx](../src/auth/webviewSigner.tsx)
4. [src/components/HeaderAction.tsx](../src/components/HeaderAction.tsx)
5. [src/components/ScreenHeader.tsx](../src/components/ScreenHeader.tsx)
6. [src/components/VoiceAudioHost.tsx](../src/components/VoiceAudioHost.tsx)
7. [src/components/ZoomImageModal.tsx](../src/components/ZoomImageModal.tsx)
8. [src/native/MediaProbe.ts](../src/native/MediaProbe.ts)
9. [src/native/RadioExo.ts](../src/native/RadioExo.ts)
10. [src/native/SecureVault.ts](../src/native/SecureVault.ts)
11. [src/player/chrome/FullscreenManager.tsx](../src/player/chrome/FullscreenManager.tsx)
12. [src/player/resolve/sharePage.ts](../src/player/resolve/sharePage.ts)
13. [src/player/resolve/streamResolver.ts](../src/player/resolve/streamResolver.ts)
14. [src/services/musicPlayer.ts](../src/services/musicPlayer.ts)

### 13.2 已保存的本地新增文件：57 个

1. [docs/UPSTREAM_PUBLIC_MERGE_ANALYSIS_2026-11-30.md](UPSTREAM_PUBLIC_MERGE_ANALYSIS_2026-11-30.md)
2. [docs/altsource/apps.json](altsource/apps.json)
3. [ios/.gitignore](../ios/.gitignore)
4. [ios/.xcode.env](../ios/.xcode.env)
5. [ios/Podfile](../ios/Podfile)
6. [ios/Podfile.lock](../ios/Podfile.lock)
7. [ios/Podfile.properties.json](../ios/Podfile.properties.json)
8. [ios/app.xcodeproj/project.pbxproj](../ios/app.xcodeproj/project.pbxproj)
9. [ios/app.xcodeproj/xcshareddata/xcschemes/app.xcscheme](../ios/app.xcodeproj/xcshareddata/xcschemes/app.xcscheme)
10. [ios/app.xcworkspace/contents.xcworkspacedata](../ios/app.xcworkspace/contents.xcworkspacedata)
11. [ios/app/AppDelegate.swift](../ios/app/AppDelegate.swift)
12. [ios/app/BiliLoginModule.swift](../ios/app/BiliLoginModule.swift)
13. [ios/app/CoreNativeModules.m](../ios/app/CoreNativeModules.m)
14. [ios/app/DuoLayoutModule.m](../ios/app/DuoLayoutModule.m)
15. [ios/app/DuoLayoutModule.swift](../ios/app/DuoLayoutModule.swift)
16. [ios/app/Images.xcassets/AppIcon.appiconset/App-Icon-1024x1024@1x.png](../ios/app/Images.xcassets/AppIcon.appiconset/App-Icon-1024x1024@1x.png)
17. [ios/app/Images.xcassets/AppIcon.appiconset/Contents.json](../ios/app/Images.xcassets/AppIcon.appiconset/Contents.json)
18. [ios/app/Images.xcassets/Contents.json](../ios/app/Images.xcassets/Contents.json)
19. [ios/app/Images.xcassets/SplashScreenBackground.colorset/Contents.json](../ios/app/Images.xcassets/SplashScreenBackground.colorset/Contents.json)
20. [ios/app/Images.xcassets/SplashScreenLegacy.imageset/Contents.json](../ios/app/Images.xcassets/SplashScreenLegacy.imageset/Contents.json)
21. [ios/app/Images.xcassets/SplashScreenLegacy.imageset/image.png](../ios/app/Images.xcassets/SplashScreenLegacy.imageset/image.png)
22. [ios/app/Images.xcassets/SplashScreenLegacy.imageset/image@2x.png](../ios/app/Images.xcassets/SplashScreenLegacy.imageset/image@2x.png)
23. [ios/app/Images.xcassets/SplashScreenLegacy.imageset/image@3x.png](../ios/app/Images.xcassets/SplashScreenLegacy.imageset/image@3x.png)
24. [ios/app/Info.plist](../ios/app/Info.plist)
25. [ios/app/MediaProbeModule.swift](../ios/app/MediaProbeModule.swift)
26. [ios/app/NativeDatePickerModule.swift](../ios/app/NativeDatePickerModule.swift)
27. [ios/app/NativeSegmentedControlManager.swift](../ios/app/NativeSegmentedControlManager.swift)
28. [ios/app/NativeTabBarModule.swift](../ios/app/NativeTabBarModule.swift)
29. [ios/app/NimChatroomClient.swift](../ios/app/NimChatroomClient.swift)
30. [ios/app/NimCommonlinkSession.swift](../ios/app/NimCommonlinkSession.swift)
31. [ios/app/NimProtocol.swift](../ios/app/NimProtocol.swift)
32. [ios/app/NimQChatClient.swift](../ios/app/NimQChatClient.swift)
33. [ios/app/PocketNimModules.swift](../ios/app/PocketNimModules.swift)
34. [ios/app/PrivacyInfo.xcprivacy](../ios/app/PrivacyInfo.xcprivacy)
35. [ios/app/PublicDownloadsModule.swift](../ios/app/PublicDownloadsModule.swift)
36. [ios/app/RadioAudioEngine.swift](../ios/app/RadioAudioEngine.swift)
37. [ios/app/SecureVaultModule.swift](../ios/app/SecureVaultModule.swift)
38. [ios/app/SplashScreen.storyboard](../ios/app/SplashScreen.storyboard)
39. [ios/app/Supporting/Expo.plist](../ios/app/Supporting/Expo.plist)
40. [ios/app/app-Bridging-Header.h](../ios/app/app-Bridging-Header.h)
41. [ios/app/app.entitlements](../ios/app/app.entitlements)
42. [scripts/build-ipa.js](../scripts/build-ipa.js)
43. [scripts/gen-altsource.js](../scripts/gen-altsource.js)
44. [src/components/AdaptiveSplitView.tsx](../src/components/AdaptiveSplitView.tsx)
45. [src/components/DuoVerticalBar.tsx](../src/components/DuoVerticalBar.tsx)
46. [src/components/LiveAnnouncementSheet.tsx](../src/components/LiveAnnouncementSheet.tsx)
47. [src/hooks/useDuoLayout.ts](../src/hooks/useDuoLayout.ts)
48. [src/native/DuoLayout.ts](../src/native/DuoLayout.ts)
49. [src/native/NativeDatePicker.ts](../src/native/NativeDatePicker.ts)
50. [src/native/NativeLiveAudio.ts](../src/native/NativeLiveAudio.ts)
51. [src/native/NativeSegmentedControl.tsx](../src/native/NativeSegmentedControl.tsx)
52. [src/native/NativeSheetDetent.tsx](../src/native/NativeSheetDetent.tsx)
53. [src/native/NativeTabBar.ts](../src/native/NativeTabBar.ts)
54. [src/native/NativeVoicePlayer.ts](../src/native/NativeVoicePlayer.ts)
55. [src/player/chrome/TabletopDeck.tsx](../src/player/chrome/TabletopDeck.tsx)
56. [src/utils/orientation.ts](../src/utils/orientation.ts)
57. [src/utils/platformToast.ts](../src/utils/platformToast.ts)

以上文件均已进入 `a14ec14`，不是未跟踪文件。iOS 原生源码虽无上游同名路径，仍是新版 JS 契约的实现责任所在；不能因不冲突就略过。

## 14. 尚待确认的问题

1. 以已保存的 `a14ec14` 适配为基线，真实三方合并会产生哪些冲突，以及按功能移植和整体整合的实际工作量。
2. 当前 iOS 自研 NIM 与新版 Kotlin 协议逻辑的完整行为差异，本次只追踪了与新接口和主要修复相关的路径。
3. QChat 新状态与通知接口在 Swift 中的实现方式，以及账号切换/后台恢复的实际表现。
4. 撤回、删除、云握手资格/预约、批量签到和开票接口的真实账号约束；本次没有执行这些操作。
5. iOS HLS 下载、音频录制与 ZEGO 接入的最终原生方案及后台限制。
6. iOS 云端音频前处理、离线 ASR 的模型兼容/许可、密钥保存和转写缓存隔离方案。
7. 系统日历、到期通知、裁剪与截图的 iOS 原生后端、权限和重启/后台策略。
8. 房间缓存清理/旧账号事件、日期扫描上限，以及批量签到部分失败的当天重试策略。
9. 各种屏幕形态、键盘、PiP、A-B 循环、连播和系统音频打断下的真实行为。
10. 精选迁移时的版本命名、未实现功能展示策略，以及本 fork 的正式 IPA/AltSource 版本与地址。

这些问题不阻止先移植独立的通用修复，但阻止把完整 v2.12 iOS 体验认定为已经完成。