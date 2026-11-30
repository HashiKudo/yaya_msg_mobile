# 上游 public v2.11 合并调查报告

调查日期：2026-11-30  
分析对象：上游 `yaya/public` 相对当前 `feat/ios-duo` 基点的更新  
目标：在保留当前 iOS、Duo 双屏和原生交互适配的前提下，评估可吸收的功能、合并风险与实施顺序  
报告性质：静态代码调查与只读补丁适用性检查，不是已经完成的合并或运行验证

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

### 1.1 可以优先吸收的更新

- 按 token 隔离个人资料缓存，修复多账号切换后的昵称和消息方向错乱问题。
- 翻牌截止时间计算、本地缓存、趣味档案统计、撤回与删除，以及对应的私信状态同步。
- 私信媒体类型与封面解析、跨午夜日期分组修复。
- 录播日期与成员筛选、筛选条件下自动翻页、日历数据逻辑。
- 房间成员目录、关注与搜索增强，以及成员数据请求和图片候选缓存优化。
- 音乐倒计时定时器清理、隐藏播放器卸载、进度更新与持久化节流。
- 上麦页全部/已关注筛选、大小房间选择和监听状态展示。
- 应用内自定义名称、微博反馈入口、四语言新增词条。

以上“可以吸收”不代表可以全部直接应用补丁，也不代表运行行为已经验证。

### 1.2 必须人工整合的更新

- QChat 重连与状态查询：先补齐 iOS 原生桥，再接入上游连接管理逻辑。
- 翻牌、私信、房间、媒体等页面：移植业务逻辑，保留本地双栏、键盘和原生控件实现。
- `bottom-tabs`、Dock、分段控件与安全区：保留 iOS/Duo 的布局所有权，不能照搬上游实现。
- 播放器暂停状态与焦点恢复：保留本地 iOS HLS、PiP 和半折叠播放逻辑。
- 普通文件下载队列与重试：保留 iOS 导出能力，并单独实现符合 iOS 契约的断点续传。
- 首页更新卡片：需要区分上游版本信息与本地 IPA/AltSource 分发状态。

### 1.3 不能仅靠移植 JS 获得的 iOS 功能

| 功能 | 主要缺口 | 建议 |
| --- | --- | --- |
| HLS 录播下载 | 上游新增 Kotlin 下载、分片处理和合并模块，当前 iOS 没有对应实现 | 单独实现 iOS 下载后端，完成前禁用 HLS 下载入口 |
| 上麦录制 | 上游依赖 Android 原生流接收、音频封装和后台服务 | 与上麦筛选分开迁移，录制作为独立原生任务 |
| 完整云握手 | ZEGO 引擎、原生视频视图、权限、音频路由和 NIM 多通道信令 | API/规则可先迁移，音视频与信令需补齐 iOS 实现 |

### 1.4 不需要重复实现的内容

- 本地已经有房间相册入口，且已经接入纵向工具栏和房间页面。
- 当前共同基点已经包含音乐全屏播放器的小屏遮挡与歌词渐隐修复。
- 本地 iOS 已经有自研 NIM 通道、原生语音/电台播放与文件导出，不能把上游 Android 新增或切换的实现视为这些能力的替代品。

## 2. 调查基线与远端状态

### 2.1 仓库与分支

| 项目 | 调查时状态 |
| --- | --- |
| 当前分支 | `feat/ios-duo` |
| 当前 HEAD | `1c541c6d4257055bb6f7bd76d436727d369099df` |
| 共同祖先 | `1c541c6d4257055bb6f7bd76d436727d369099df` |
| 本地版本 | `2.10.0` |
| 上游分支 | `yaya/public` |
| 上游最新提交 | `f11ba878d2f930f6d738569cfc5e78f8ef3be145` |
| 上游功能发布提交 | `029e0b2b56254d54547f7e3efe8380145c1d7fe5` |
| 上游展示版本 | `2.11` |
| 上游 package 版本 | `2.11.0` |
| 分支提交距离 | 本地独有 0 个，上游新增 4 个 |

当前 HEAD 是上游的祖先。提交历史本身尚未分叉，但大量本地适配尚未提交，所以“可以快进提交”不等于“可以无损更新当前工作区”。

### 2.2 远端

| 远端 | 地址 | 本次操作 |
| --- | --- | --- |
| `origin` | `https://github.com/HashiKudo/yaya_msg_mobile.git` | 保持不变 |
| `yaya` | `https://github.com/Xenia0922/yaya_msg_mobile.git` | 按用户指定添加，并抓取 `public` |

已执行：

```sh
git remote add yaya https://github.com/Xenia0922/yaya_msg_mobile.git
git fetch --no-tags yaya public
```

没有执行 `pull`、`merge`、`cherry-pick`、`checkout`、`switch`、`stash`、提交或创建分支。

### 2.3 上游新增提交

时间均为 UTC+8。

| 提交 | 时间 | 内容 |
| --- | --- | --- |
| [`029e0b2`](https://github.com/Xenia0922/yaya_msg_mobile/commit/029e0b2b56254d54547f7e3efe8380145c1d7fe5) | 2026-11-30 09:58:10 | `release: v2.11`，主要功能更新 |
| [`ca28931`](https://github.com/Xenia0922/yaya_msg_mobile/commit/ca28931fe3f725e10fc90946bcb765832c8b6043) | 2026-11-30 09:59:17 | 更新 banner |
| [`7c23b3f`](https://github.com/Xenia0922/yaya_msg_mobile/commit/7c23b3f8f58d41e2a8f2f9075ae458ed248c2ae5) | 2026-11-30 09:59:59 | 更新 README |
| [`f11ba87`](https://github.com/Xenia0922/yaya_msg_mobile/commit/f11ba878d2f930f6d738569cfc5e78f8ef3be145) | 2026-11-30 12:01:55 | 更新 README |

功能集中在一个大型发布提交内，无法仅靠挑选若干功能主题提交完成精准迁移。

### 2.4 改动规模

| 指标 | 数量 |
| --- | --- |
| 上游变动文件，启用重命名识别 | 201 |
| 上游新增行 | 37,210 |
| 上游删除行 | 4,849 |
| 上游变动路径，不识别重命名 | 202 |
| 本地已跟踪修改文件 | 77 |
| 本地已跟踪新增行 | 9,544 |
| 本地已跟踪删除行 | 3,308 |
| 本地未跟踪文件 | 56 |
| 本地已暂存文件 | 0 |
| 双方重叠路径 | 54 |
| 本地未跟踪文件与上游路径撞名 | 0 |
| 重叠文件中直接补丁检查通过 | 13 |
| 重叠文件中直接补丁检查未通过 | 41 |

201 个文件与 202 个路径的差异来自重命名识别口径，不是统计遗漏。上游把原来的 PocketIm 原生包注册文件改造成 HLS 下载包注册文件；关闭重命名识别时会分别计算旧路径和新路径。

56 个未跟踪文件是递归文件数，不是 `git status --short` 折叠展示的目录条目数。iOS 工程和多个适配组件包含在其中。

## 3. 调查方法与证据边界

### 3.1 使用的方法

1. 检查分支、工作区、暂存区、远端和最近提交。
2. 确认共同祖先、提交距离和完整上游增量。
3. 对比发布说明、依赖、版本、原生桥、业务服务及主要页面。
4. 交叉比较上游变动路径与本地修改/未跟踪路径。
5. 对 54 个重叠文件逐一执行 `git apply --check`，只检查上游补丁能否作用于当前工作文件。
6. 追踪 QChat 状态查询、云握手信令、HLS 下载与上麦录制的原生依赖。
7. 阅读本机 Expo iOS 文件系统实现，确认断点续传数据的实际契约。
8. 复核调查结束时的分支和改动规模，确认未发生代码合并或覆盖。

### 3.2 如何理解补丁检查结果

- `git apply --check` 不写入工作区或索引。
- 检查通过仅说明补丁上下文能够匹配，不代表接口、状态机、平台行为或 UI 已经兼容。
- 检查未通过不等于已经出现三方合并冲突；Git 三方合并可能解决部分上下文差异。
- 没有执行真实的 merge，也没有生成最终冲突块，所以不能把 41 个未通过文件描述为“确定的 41 个 merge 冲突”。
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

源码：[上游 QChat 服务](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/src/services/pocketNim/qchat.ts)、[上游原生包装](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/src/native/PocketNimQChat.ts)。

### 6.3 翻牌倒计时、缓存与趣味档案

上游把截止时间计算提取到独立工具，使用 UTC+8 日历日期，而不是简单以发送时刻加若干小时计算。例如代码规则下，11 月 1 日发送的翻牌在 11 月 8 日 24:00，即 11 月 9 日 00:00 UTC+8 到期。

新增缓存采用 token 派生键隔离账号，包含去重、合并、历史记录清理与容量上限。代码中的缓存 TTL 为 7 天，最多保存 1,000 条，目标数据大小上限为 750 KiB。

趣味档案统计引擎可以先移植，但其结果依赖已加载的翻牌数据，不能把局部缓存统计描述为账号全部历史。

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

源码：[上游成员目录](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/src/utils/memberCatalog.ts)。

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

源码：[上游 NativeKernel](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/src/player/core/NativeKernel.tsx)、[上游音乐状态](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/src/store/musicPlayerStore.ts)。

### 6.9 普通文件下载与续传

下载队列、暂停/恢复状态、任务恢复、旧文件保护、重试和录播元数据值得吸收，但存在两个平台保护点。

第一，本地 [downloads](../src/services/downloads.ts) 已放行 iOS 的 `PublicDownloads` 导出、删除和打开，并进行原生能力检查。上游相应路径仍主要限定 Android，不能覆盖这些本地修改。

第二，上游普通文件下载把 `String(diskBytes)` 传给 Expo `createDownloadResumable` 作为续传数据。调查中读取到的 Expo iOS 实现会把该字段作为 Base64 解码，再交给 `URLSession.downloadTask(withResumeData:)`；暂停时返回的也是系统生成的 Base64 数据。

因此字节数不是 iOS 的合法续传令牌。直接迁移可能从头下载或因无效续传数据失败，不能承诺断点续传有效。iOS 的续传状态也不能仅以目标路径是否存在部分文件作为判断依据。

建议按平台保存真实的续传数据：Android 的字节范围逻辑与 iOS 的系统续传数据分开处理；无法恢复时明确降级为重新下载，并保留已完成旧文件直到新任务成功。

源码：[上游下载服务](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/src/services/downloads.ts)。Expo 契约来自调查环境安装版本的 iOS Legacy FileSystem 源码，后续升级依赖时应重新确认。

### 6.10 HLS 录播下载与离线弹幕

上游通过新增 `HlsDownloader.downloadToMp4` 完成 HLS 下载，并包含分片解析、暂停/恢复、进度事件和合并逻辑。下载入口在缺少原生能力时会明确拒绝 HLS 下载。

当前 iOS 导出中没有该模块，不能靠删除平台判断或修改文件扩展名补齐功能。需要独立的 iOS HLS 下载、保存、合并/封装和恢复方案。

录播弹幕元数据提取、接口/LRC 获取与本地读取则不依赖新增聊天室多通道，可与普通录播文件下载一起先迁移。它与云握手信令是不同路径。

源码：[上游 HLS 原生实现](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/android/app/src/main/java/com/yk1z/yayamsg/HlsDownloaderModule.kt)、[录播弹幕服务](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/src/services/replayDanmaku.ts)。

### 6.11 上麦页与上麦录制

上麦页的全部/已关注筛选、大小房间选择、当前监听标识、成员库刷新和缺失成员回退都可以与录制拆开迁移。

上游录制桥明确只在 Android 查找 `OnMicRecorder`，其他平台会返回不可用或抛出不支持错误。录制依赖原生流接收、音频封装、重连、后台服务与孤立录音恢复。

当前 iOS 的 [NativeLiveAudio](../src/native/NativeLiveAudio.ts) 和 [RadioExo](../src/native/RadioExo.ts) 是播放能力，不代表具备录音封装、持久化和恢复能力。

迁移时录制按钮、状态标识和“后台继续录制”提示必须与真实能力一致；完成 iOS 录制后才能启用完整体验。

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

微博反馈入口是外链，可以独立接入。当前 [更新状态实现](../src/store/index.ts) 查询上游 Releases，并使用 `https://gnz48.tech/app/` 作为通用下载地址，没有选择 IPA 或 AltSource 的专门逻辑。

因此可吸收“检查中/失败/已最新/有更新”的状态与错误提示，但 iOS 卡片按钮需要指向本 fork 实际可用的分发入口。上游发布 v2.11 并不意味着相应 iOS 适配 IPA 已发布。

源码：[上游名称工具](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/src/utils/appBrand.ts)、[上游更新操作](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/src/utils/appUpdateAction.ts)、[上游反馈页](https://github.com/Xenia0922/yaya_msg_mobile/blob/029e0b2b56254d54547f7e3efe8380145c1d7fe5/src/screens/AboutScreen.tsx)。

## 7. 依赖版本与发布链路

### 7.1 依赖变化

上游这次没有在 npm 依赖中进行 Expo、React 或 React Native 的大版本升级，主要改动是版本字段与核心测试脚本列表。新增原生依赖主要位于 Android Gradle：

- 增加 ZEGO Express Video `3.25.0` 与其 Maven 仓库。
- 增加 Media3 muxer `1.8.0`。
- 移除官方 NIM basesdk/qchat `10.9.11`，采用自研 Kotlin 通道。
- 增加 Kotlin/Java 原生测试依赖及 HLS、录制、RTC 模块注册。
- 调整 ABI、字体和 `.so` 打包/裁剪逻辑。

Android 修改之间存在注册与依赖关系，不能只删旧 SDK 而遗漏调用方迁移。也不能通过同步 Android Gradle 自动获得任何 iOS 原生能力。

### 7.2 版本约定

| 位置 | 上游目标值或要求 |
| --- | --- |
| package 与 lock 根版本 | `2.11.0` |
| 应用展示版本、Android versionName、APP_VERSION | `2.11` |
| Android versionCode | `3000019` |
| iOS buildNumber、Info.plist、Xcode 版本字段 | 需按本地发布约定一起同步 |
| AltSource 元数据 | 需对应实际生成/发布的 IPA，而不是直接复制上游 Android 发布信息 |

上游版本检查允许展示版本省略基础三段版本末尾的 `.0`。本地 [版本检查脚本](../scripts/verify-version.js) 额外校验 iOS 信息，合并时两部分都要保留。

还要保留 [项目脚本](../package.json) 中的 IPA/AltSource 命令、[应用配置](../app.json) 中的 `orientation: default`、平板与非全屏支持，以及本地权限和后台模式。

上游构建渠道中包含固定的 `public-1129-1353` 标识，不应直接把它作为本地新 IPA 的真实出包标识。

发布步骤以 [本地发布清单](RELEASING.md) 为准。精选移植不等于已经达到完整 v2.11 功能集，应明确版本说明中的平台支持范围。

## 8. 风险与禁止事项

| 优先级 | 风险 | 应对 |
| --- | --- | --- |
| 高 | iOS 工程和适配文件尚未跟踪，回退基线不完整 | 实施前先审查并保存源码，排除缓存和签名材料 |
| 高 | 整文件采用上游版本覆盖双栏、原生控件、PiP 或后台音频 | 按业务逻辑移植，逐项核对第 4 节保护清单 |
| 高 | JS QChat 新逻辑调用尚不存在的 iOS 状态接口 | 原生契约先行，保留 iOS 事件订阅 |
| 高 | 把 Android 下载续传参数当成 iOS 系统续传数据 | 拆分平台后端，保留真实 iOS resumeData |
| 高 | 展示云握手、录制、HLS 下载入口但缺少原生实现 | 以能力检测控制入口，不以 JS 文件存在判断支持 |
| 中 | 缓存、撤回/删除和私信同步仅迁移一部分 | 以完整业务链路为迁移单位 |
| 中 | 新旧底部安全区与迷你栏偏移重复计算 | 统一间距来源，覆盖 Duo 各形态验收 |
| 中 | 更新卡片指向 Android 下载站或不存在的 IPA | 区分平台和本 fork 分发状态 |
| 中 | 展示版本、构建号与订阅源不一致 | 最后统一更新版本与发布元数据 |

禁止采用以下方式判断或完成合并：

- 不以“HEAD 可快进”推断未提交适配可以无损更新。
- 不批量选择 `ours` 或 `theirs` 解决所有重叠文件。
- 不以删除平台判断代替 iOS 原生实现。
- 不以直接补丁通过代替类型、行为和真机验证。
- 不因上游移除 Android PocketIm 就删除本地 Swift NIM 通道。
- 不在没有备份当前适配的情况下先清理工作区或运行覆盖性生成流程。
- 不把未完成的实验性功能标注为稳定可用。

## 9. 建议实施顺序

以下为后续实施建议，本次没有执行这些合并或提交。

### 阶段 0：保存当前适配

审查 77 个已跟踪修改与 56 个未跟踪文件，保存 iOS 源码、桥、适配组件与打包脚本。排除 Pods、DerivedData、构建产物、证书、描述文件和其他敏感材料，再建立可回退的提交基线。

是否创建整合分支或进行提交，应在实际实施时获得明确授权。不要无差别暂存整个 iOS 目录。

### 阶段 1：通用工具与数据

先迁移账号缓存隔离、翻牌截止时间、缓存/统计工具、私信解析、媒体日历与筛选、成员目录、图片缓存和新增词条。同步迁移相应测试，但不先替换 UI。

### 阶段 2：业务链路与页面接入

依次接入翻牌缓存/操作/私信同步、趣味档案、私信解析与日期分组、房间搜索关注、录播筛选、上麦页筛选和应用内名称。每一项保留已有原生控件和 Duo 布局。

### 阶段 3：桥与播放下载修复

先补 QChat iOS 状态查询，再迁移重连和订阅恢复。随后处理音乐状态/持久化、视频暂停状态、下载旧文件保护、普通下载恢复和 iOS 导出。

### 阶段 4：导航与共享布局

单独处理 bottom-tabs、Dock、底部间距、迷你栏显隐和安全区，不与房间大页面业务迁移混在同一批难以判断的改动中。

### 阶段 5：独立 iOS 原生能力

把 HLS 下载、上麦录制和云握手拆成独立任务，根据优先级实施。缺失功能保持隐藏/禁用和清楚的能力边界，不阻塞已经可以独立交付的通用修复。

### 阶段 6：版本与分发

待平台支持范围确定后，同步版本字段、IPA 构建、AltSource 和发布说明，再启用正确的更新卡片入口。

实际整合可以选择按功能移植，或在已保存适配的分支上进行三方合并后逐项整合。本报告优先推荐前者，以便先交付不依赖新 iOS 模块的功能；本次没有测得真实三方冲突，不能据此比较两种方式的精确工时。

## 10. 后续验证与验收标准

本节是未来实施的验证计划，不代表这些检查已经运行或通过。执行测试、类型检查和构建前应遵循用户当前的验证授权。

### 10.1 聚焦自动化检查

| 范围 | 建议覆盖 |
| --- | --- |
| 账号切换 | 旧请求晚返回、缓存 token 变化、消息方向和昵称恢复 |
| QChat | 状态缺失、首次连接、断线、重连、订阅恢复、发送重试与取消 |
| 翻牌 | UTC+8 午夜边界、缓存合并去重、撤回/删除后私信与列表一致 |
| 私信 | 视频封面与媒体类型、嵌套字段、跨午夜日期分组 |
| 媒体筛选 | 秒/毫秒时间、成员 ID/昵称、筛选翻页和最大扫描页数 |
| 下载 | 暂停/恢复、失效续传、服务端不支持 Range、失败不删除旧文件 |
| 音乐/视频 | 定时器停止、隐藏卸载、进度合并、加载与暂停状态切换 |
| 布局 | 安全区、分段滚动、Dock 显隐、迷你栏与列表底部占位 |
| 新原生能力 | 模块缺失回退、权限失败、状态事件、后台与恢复行为 |

上游新增了相应的 flip-cache、flip-stats、media-filter、media-calendar、member-catalog、qchat-reconnect、safe-area-layout、segmented-scroll、hls-parse、onmic-record、netface-rules 和 netface-state 等测试，可随对应功能移植。

静态源码断言和 mocked 测试不能证明 iOS 原生桥已实现。涉及 Android 源码的既有断言还需区分平台，不能只让它们通过就视为 iOS 验收完成。

### 10.2 iOS/Duo 交互验收

- 窄屏/外屏：原生纵向栏、分段控件、输入栏、文字和操作入口不相互遮挡。
- 展开/内屏：房间双栏、选中态、工具栏和内容区避让保持一致。
- 半折叠：视频、下半区控制、缩放和方向切换正确。
- 横竖屏切换：安全区来自系统，不出现固定 inset 导致的错位。
- 键盘弹出/收起：私信和房间输入正常，Dock 与迷你栏不会遮挡操作。
- HLS/PiP：播放、自动进入、返回界面、切源和暂停状态正确。
- 后台音频：音乐、电台、语音与视频互相让出音频，锁屏播控正常。
- 下载与文件：普通文件导出/打开不退化；未实现 HLS 时不会给出可用承诺。
- 账号切换：消息方向、昵称、翻牌缓存和实时通道都属于新账号。
- 分发：更新按钮打开正确的 IPA/AltSource，版本与实际包一致。

### 10.3 完成标准

通用功能迁移完成、现有适配无回退、新增原生能力具备真实实现或明确禁用、版本与发布元数据一致，才可以认定对应批次完成。不能把“补丁能应用”或“代码可编译”单独作为完整完成标准。

## 11. 调查执行记录

### 11.1 实际执行的 Git 操作

```sh
git status --short --branch
git remote -v
git log -15 --oneline --decorate
git remote add yaya https://github.com/Xenia0922/yaya_msg_mobile.git
git fetch --no-tags yaya public
git merge-base HEAD yaya/public
git rev-list --left-right --count HEAD...yaya/public
git log --reverse --date=short --format='%h %ad %s' HEAD..yaya/public
git diff --name-status HEAD...yaya/public
git diff --stat HEAD...yaya/public
git diff --stat HEAD
```

另外按文件读取了本地差异和上游 blob，并对重叠文件逐一将上游 diff 输入 `git apply --check --whitespace=nowarn -`。这些检查没有实际应用补丁。

### 11.2 调查后的状态

- 当前分支与 HEAD 未变。
- `origin` 未变，新增了 `yaya` 与相应抓取引用。
- 暂存区仍为空。
- 已跟踪文件仍为 77 个修改，差异规模仍为新增 9,544 行、删除 3,308 行。
- 生成本报告之前仍有 56 个未跟踪文件；本报告本身会额外增加一个未跟踪文档。
- 没有修改业务代码，也没有执行构建、测试或格式化。

本报告固定在上述提交快照。后续远端继续更新或本地适配继续变化时，应重新检查差异，不直接复用本报告中的文件数量与补丁结果。

## 12. 附录：重叠文件清单

### 12.1 直接补丁检查通过：13 个

以下文件只通过了文本补丁适用性检查。其中 QChat、播放器与版本脚本仍有平台或调用契约风险。

1. [package-lock.json](../package-lock.json)
2. [scripts/verify-version.js](../scripts/verify-version.js)
3. [src/api/pocket48.ts](../src/api/pocket48.ts)
4. [src/components/FullScreenPlayer.tsx](../src/components/FullScreenPlayer.tsx)
5. [src/components/UpdateBanner.tsx](../src/components/UpdateBanner.tsx)
6. [src/native/LivePlayer.ts](../src/native/LivePlayer.ts)
7. [src/native/PocketNimQChat.ts](../src/native/PocketNimQChat.ts)
8. [src/player/core/PlayerCore.tsx](../src/player/core/PlayerCore.tsx)
9. [src/player/types.ts](../src/player/types.ts)
10. [src/screens/LoginScreen.tsx](../src/screens/LoginScreen.tsx)
11. [src/screens/followedRooms/roomDomain.ts](../src/screens/followedRooms/roomDomain.ts)
12. [src/services/nativeHealth.ts](../src/services/nativeHealth.ts)
13. [src/store/index.ts](../src/store/index.ts)

### 12.2 直接补丁检查未通过：41 个

这些文件需要三方整合或手工移植，不能从数量推断最终 Git 冲突块数量。

1. [App.tsx](../App.tsx)
2. [app.json](../app.json)
3. [package.json](../package.json)
4. [src/components/AppTabBar.tsx](../src/components/AppTabBar.tsx)
5. [src/components/DockPortal.tsx](../src/components/DockPortal.tsx)
6. [src/components/FloatingTabHeader.tsx](../src/components/FloatingTabHeader.tsx)
7. [src/components/GlassSegmented.tsx](../src/components/GlassSegmented.tsx)
8. [src/components/GlassSurface.tsx](../src/components/GlassSurface.tsx)
9. [src/components/MiniPlayer.tsx](../src/components/MiniPlayer.tsx)
10. [src/components/MiniPlayerBar.tsx](../src/components/MiniPlayerBar.tsx)
11. [src/components/Motion.tsx](../src/components/Motion.tsx)
12. [src/components/UserDecor.tsx](../src/components/UserDecor.tsx)
13. [src/hooks/useDockInset.ts](../src/hooks/useDockInset.ts)
14. [src/hooks/useSafeAreaInsets.ts](../src/hooks/useSafeAreaInsets.ts)
15. [src/i18n/en.ts](../src/i18n/en.ts)
16. [src/i18n/ja.ts](../src/i18n/ja.ts)
17. [src/i18n/ko.ts](../src/i18n/ko.ts)
18. [src/i18n/zh-Hant.ts](../src/i18n/zh-Hant.ts)
19. [src/native/PocketNimChatroom.ts](../src/native/PocketNimChatroom.ts)
20. [src/navigation/index.tsx](../src/navigation/index.tsx)
21. [src/navigation/types.ts](../src/navigation/types.ts)
22. [src/player/chrome/PlayerChrome.tsx](../src/player/chrome/PlayerChrome.tsx)
23. [src/player/core/NativeKernel.tsx](../src/player/core/NativeKernel.tsx)
24. [src/screens/BilibiliLiveScreen.tsx](../src/screens/BilibiliLiveScreen.tsx)
25. [src/screens/FlipScreen.tsx](../src/screens/FlipScreen.tsx)
26. [src/screens/FollowedRoomsScreen.tsx](../src/screens/FollowedRoomsScreen.tsx)
27. [src/screens/HomeScreen.tsx](../src/screens/HomeScreen.tsx)
28. [src/screens/MediaScreen.tsx](../src/screens/MediaScreen.tsx)
29. [src/screens/MeleeRankScreen.tsx](../src/screens/MeleeRankScreen.tsx)
30. [src/screens/MusicLibraryScreen.tsx](../src/screens/MusicLibraryScreen.tsx)
31. [src/screens/OpenLiveScreen.tsx](../src/screens/OpenLiveScreen.tsx)
32. [src/screens/PrivateMessagesScreen.tsx](../src/screens/PrivateMessagesScreen.tsx)
33. [src/screens/RoomAlbumScreen.tsx](../src/screens/RoomAlbumScreen.tsx)
34. [src/screens/RoomRadioScreen.tsx](../src/screens/RoomRadioScreen.tsx)
35. [src/screens/SettingsScreen.tsx](../src/screens/SettingsScreen.tsx)
36. [src/screens/followedRooms/styles.ts](../src/screens/followedRooms/styles.ts)
37. [src/screens/home/LiveModule.tsx](../src/screens/home/LiveModule.tsx)
38. [src/screens/home/ToolsModule.tsx](../src/screens/home/ToolsModule.tsx)
39. [src/screens/home/styles.ts](../src/screens/home/styles.ts)
40. [src/screens/media/styles.ts](../src/screens/media/styles.ts)
41. [src/services/downloads.ts](../src/services/downloads.ts)

## 13. 附录：本地独有修改文件

以下 23 个已跟踪文件有本地修改，但不在这次上游变更路径中。它们没有直接文件重叠，仍可能与新接口、布局和音频行为存在语义耦合。

1. [.gitignore](../.gitignore)
2. [docs/RELEASING.md](RELEASING.md)
3. [src/api/bilibili.ts](../src/api/bilibili.ts)
4. [src/auth/webviewSigner.tsx](../src/auth/webviewSigner.tsx)
5. [src/components/AppDialog.tsx](../src/components/AppDialog.tsx)
6. [src/components/AppToast.tsx](../src/components/AppToast.tsx)
7. [src/components/Button.tsx](../src/components/Button.tsx)
8. [src/components/DanmakuListSheet.tsx](../src/components/DanmakuListSheet.tsx)
9. [src/components/HeaderAction.tsx](../src/components/HeaderAction.tsx)
10. [src/components/LiveBarrageBoard.tsx](../src/components/LiveBarrageBoard.tsx)
11. [src/components/ScreenHeader.tsx](../src/components/ScreenHeader.tsx)
12. [src/components/UserProfileSheet.tsx](../src/components/UserProfileSheet.tsx)
13. [src/components/VoiceAudioHost.tsx](../src/components/VoiceAudioHost.tsx)
14. [src/components/ZoomImageModal.tsx](../src/components/ZoomImageModal.tsx)
15. [src/native/MediaProbe.ts](../src/native/MediaProbe.ts)
16. [src/native/RadioExo.ts](../src/native/RadioExo.ts)
17. [src/native/SecureVault.ts](../src/native/SecureVault.ts)
18. [src/player/PlayerScreen.tsx](../src/player/PlayerScreen.tsx)
19. [src/player/chrome/FullscreenManager.tsx](../src/player/chrome/FullscreenManager.tsx)
20. [src/player/resolve/sharePage.ts](../src/player/resolve/sharePage.ts)
21. [src/player/resolve/streamResolver.ts](../src/player/resolve/streamResolver.ts)
22. [src/player/store/playerStore.ts](../src/player/store/playerStore.ts)
23. [src/services/musicPlayer.ts](../src/services/musicPlayer.ts)

未跟踪文件另计，主要包括 iOS 工程、Duo/原生交互适配、新播放器控制区和 IPA/AltSource 脚本。它们没有与本次上游路径直接撞名，但必须先纳入可回退的源码基线。

## 14. 尚待确认的问题

1. 保存当前适配后，真实三方合并会产生哪些冲突，以及按功能移植和整体整合的实际工作量。
2. 当前 iOS 自研 NIM 与新版 Kotlin 协议逻辑的完整行为差异，本次只追踪了与新接口和主要修复相关的路径。
3. QChat 新状态与通知接口在 Swift 中的实现方式，以及账号切换/后台恢复的实际表现。
4. 撤回、删除、云握手资格和预约接口在真实账号上的服务端约束；本次没有执行这些操作。
5. iOS HLS 下载、音频录制与 ZEGO 接入的最终原生方案及后台限制。
6. 部分迁移时的版本命名、未实现功能展示策略和本 fork 的正式 IPA/AltSource 地址。
7. 各种屏幕形态、键盘、PiP 和系统音频打断下的真实 UI 与播放行为。

这些问题不阻止先移植独立的通用修复，但阻止把完整 v2.11 iOS 体验认定为已经完成。