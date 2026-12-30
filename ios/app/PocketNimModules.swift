import Foundation
import React
import UIKit

@objc(PocketNimQChat)
final class PocketNimQChatModule: RCTEventEmitter {
  private final class ClientListenerProxy: NimQChatClientListener {
    private weak var owner: PocketNimQChatModule?
    private let generation: UInt64

    init(owner: PocketNimQChatModule, generation: UInt64) {
      self.owner = owner
      self.generation = generation
    }

    func onQChatStatus(state: String, detail: String?) {
      owner?.handleQChatStatus(generation: generation, state: state, detail: detail)
    }

    func onQChatMessage(_ message: NimQChatMessage) {
      owner?.handleQChatMessage(generation: generation, message)
    }

    func onQChatCustomNotification(_ notification: NimCustomNotification) {
      owner?.handleQChatCustomNotification(generation: generation, notification)
    }

    func onQChatNimStatus(state: String, detail: String?) {
      owner?.handleQChatNimStatus(generation: generation, state: state, detail: detail)
    }
  }

  private let stateLock = NSLock()
  private let rpcQueue = DispatchQueue(label: "com.yk1z.yayamsg.nim.qchat.rpc", qos: .userInitiated, attributes: .concurrent)
  private var hasListeners = false
  private var client: NimQChatClient?
  private var clientListenerProxy: ClientListenerProxy?
  private var clientGeneration: UInt64 = 0
  private var connectResolve: RCTPromiseResolveBlock?
  private var connectReject: RCTPromiseRejectBlock?
  private var lastQChatState = "idle"
  private var lastNimState = "idle"
  private var transientErrorCount = 0
  private var fgObserver: NSObjectProtocol?

  override init() {
    super.init()
    fgObserver = NotificationCenter.default.addObserver(
      forName: UIApplication.willEnterForegroundNotification,
      object: nil,
      queue: nil
    ) { [weak self] _ in
      guard let self else { return }
      self.stateLock.lock()
      let activeClient = self.client
      self.stateLock.unlock()
      activeClient?.nudgeReconnect(resetBackoff: true)
    }
  }

  deinit {
    if let obs = fgObserver {
      NotificationCenter.default.removeObserver(obs)
      fgObserver = nil
    }
  }

  @objc
  override static func requiresMainQueueSetup() -> Bool {
    return false
  }

  override func supportedEvents() -> [String] {
    return [
      "PocketNimQChat:status",
      "PocketNimQChat:nimStatus",
      "PocketNimQChat:customNotification",
      "PocketNimQChat:message",
    ]
  }

  override func startObserving() {
    stateLock.lock()
    hasListeners = true
    stateLock.unlock()
  }

  override func stopObserving() {
    stateLock.lock()
    hasListeners = false
    stateLock.unlock()
  }

  private func emit(_ event: String, _ body: [String: Any]) {
    stateLock.lock()
    let listening = hasListeners
    stateLock.unlock()
    guard listening else { return }
    sendEvent(withName: event, body: body)
  }

  private func isTransientDisconnectDuringConnect(_ detail: String?) -> Bool {
    let msg = detail ?? ""
    if msg.contains("登录失败") || msg.contains("握手失败") || msg.contains("地址") { return false }
    return msg.contains("云信连接尚未就绪") ||
      msg.contains("云信尚未登录完成") ||
      msg.contains("连接已断开") ||
      msg.contains("请求超时") ||
      msg.contains("握手登录超时") ||
      msg.contains("Socket") ||
      msg.contains("EOF")
  }

  private func isCurrentGeneration(_ generation: UInt64) -> Bool {
    stateLock.lock()
    let ok = client != nil && clientGeneration == generation
    stateLock.unlock()
    return ok
  }

  private func handleQChatStatus(generation: UInt64, state: String, detail: String?) {
    stateLock.lock()
    guard client != nil && clientGeneration == generation else {
      stateLock.unlock()
      return
    }
    let prev = lastQChatState
    var normalized = state
    if state == "error" && connectResolve != nil && transientErrorCount < 2 && isTransientDisconnectDuringConnect(detail) {
      transientErrorCount += 1
      normalized = "reconnecting"
    }
    lastQChatState = normalized
    if normalized == "connected" { transientErrorCount = 0 }
    var res: RCTPromiseResolveBlock?
    var rej: RCTPromiseRejectBlock?
    if normalized == "connected" || normalized == "error" || normalized == "disconnected" {
      res = connectResolve
      rej = connectReject
      connectResolve = nil
      connectReject = nil
    }
    let shouldEmit = !(normalized == "disconnected" && prev == "disconnected")
    stateLock.unlock()

    switch normalized {
    case "connected":
      res?(true)
    case "error":
      rej?("E_CONNECT", detail ?? "成员房间连接失败", nil)
    case "disconnected":
      rej?("E_CONNECT", detail ?? "成员房间连接已断开", nil)
    default:
      break
    }

    if shouldEmit {
      emit("PocketNimQChat:status", ["state": normalized, "detail": detail ?? ""])
    }
  }

  private func handleQChatNimStatus(generation: UInt64, state: String, detail: String?) {
    stateLock.lock()
    guard client != nil && clientGeneration == generation else {
      stateLock.unlock()
      return
    }
    let prev = lastNimState
    lastNimState = state
    let shouldEmit = !(state == "disconnected" && prev == "disconnected")
    stateLock.unlock()
    if shouldEmit {
      emit("PocketNimQChat:nimStatus", ["state": state, "detail": detail ?? ""])
    }
  }

  private func handleQChatCustomNotification(generation: UInt64, _ notification: NimCustomNotification) {
    guard isCurrentGeneration(generation) else { return }
    emit("PocketNimQChat:customNotification", [
      "type": notification.type,
      "fromAccount": notification.fromAccount,
      "toAccount": notification.toAccount,
      "content": notification.content,
      "idServer": notification.idServer,
      "receivedAt": Double(NimProtocol.nowMs()),
    ])
  }

  private func messageToDict(_ message: NimQChatMessage) -> [String: Any] {
    let msgType: String
    switch message.type {
    case 0: msgType = "text"
    case 1: msgType = "IMAGE"
    case 2: msgType = "AUDIO"
    case 3: msgType = "VIDEO"
    case 4: msgType = "LOCATION"
    case 5: msgType = "NOTIFICATION"
    case 6: msgType = "FILE"
    case 10: msgType = "TIP"
    case 100: msgType = "qchatCustom"
    default: msgType = String(message.type)
    }
    return [
      "serverId": message.serverId,
      "channelId": message.channelId,
      "fromAccount": message.fromAccount,
      "fromNick": message.fromNick,
      "time": Double(message.time),
      "type": message.type,
      "msgType": msgType,
      "body": message.body,
      "attachment": message.attachment,
      "ext": message.ext,
      "msgIdClient": message.msgIdClient,
      "msgIdServer": message.msgIdServer,
    ]
  }

  private func handleQChatMessage(generation: UInt64, _ message: NimQChatMessage) {
    guard isCurrentGeneration(generation) else { return }
    emit("PocketNimQChat:message", messageToDict(message))
  }

  @objc(connect:account:token:resolver:rejecter:)
  func connect(
    _ appKey: String,
    account: String,
    token: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    guard !appKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
          !account.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
          !token.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
      reject("E_PARAM", "缺少 appKey/account/token", nil)
      return
    }
    stateLock.lock()
    let oldClient = client
    let oldReject = connectReject
    clientGeneration &+= 1
    let proxy = ClientListenerProxy(owner: self, generation: clientGeneration)
    let next = NimQChatClient(appKey: appKey, account: account, token: token, listener: proxy)
    clientListenerProxy = proxy
    client = next
    connectResolve = resolve
    connectReject = reject
    transientErrorCount = 0
    lastQChatState = "connecting"
    lastNimState = "connecting"
    stateLock.unlock()

    oldClient?.destroy()
    oldReject?("E_CANCELLED", "已重连", nil)
    next.connect()
  }

  @objc(subscribe:resolver:rejecter:)
  func subscribe(
    _ serverId: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    stateLock.lock()
    let active = client
    stateLock.unlock()
    guard let active else {
      resolve(false)
      return
    }
    rpcQueue.async {
      resolve(active.subscribeServer(serverId))
    }
  }

  @objc(subscribeBatch:resolver:rejecter:)
  func subscribeBatch(
    _ serverIds: [String],
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    stateLock.lock()
    let active = client
    stateLock.unlock()
    guard let active else {
      resolve(false)
      return
    }
    let clean = serverIds.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
    guard !clean.isEmpty else {
      resolve(false)
      return
    }
    rpcQueue.async {
      resolve(active.subscribeServers(clean))
    }
  }

  @objc(send:channelId:text:extJson:resolver:rejecter:)
  func send(
    _ serverId: String,
    channelId: String,
    text: String,
    extJson: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    stateLock.lock()
    let active = client
    stateLock.unlock()
    guard let active else {
      reject("E_STATE", "成员房间尚未连接", nil)
      return
    }
    rpcQueue.async {
      do {
        resolve(try active.sendText(serverId: serverId, channelId: channelId, text: text, extJson: extJson))
      } catch {
        reject("E_SEND", error.localizedDescription, error)
      }
    }
  }

  @objc(sendCustom:channelId:attachment:extJson:resolver:rejecter:)
  func sendCustom(
    _ serverId: String,
    channelId: String,
    attachment: String,
    extJson: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    stateLock.lock()
    let active = client
    stateLock.unlock()
    guard let active else {
      reject("E_STATE", "成员房间尚未连接", nil)
      return
    }
    rpcQueue.async {
      do {
        resolve(try active.sendCustom(serverId: serverId, channelId: channelId, attachment: attachment, extJson: extJson))
      } catch {
        reject("E_SEND", error.localizedDescription, error)
      }
    }
  }

  @objc(getHistoryMessages:channelId:beginTime:endTime:excludeMsgId:limit:reverse:resolver:rejecter:)
  func getHistoryMessages(
    _ serverId: String,
    channelId: String,
    beginTime: Double,
    endTime: Double,
    excludeMsgId: String?,
    limit: Int,
    reverse: Bool,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    stateLock.lock()
    let active = client
    stateLock.unlock()
    guard let active else {
      reject("E_STATE", "成员房间尚未连接", nil)
      return
    }
    let maxSafeJsInteger: Double = 9007199254740991.0
    guard beginTime.isFinite, endTime.isFinite, beginTime >= 0, endTime >= 0,
          beginTime <= maxSafeJsInteger, endTime <= maxSafeJsInteger,
          beginTime.rounded(.towardZero) == beginTime, endTime.rounded(.towardZero) == endTime else {
      reject("E_PARAM", "成员房间历史查询参数无效", nil)
      return
    }
    let beginMs = Int64(beginTime)
    let endMs = Int64(endTime)
    guard endMs == 0 || beginMs <= endMs else {
      reject("E_PARAM", "成员房间历史查询参数无效", nil)
      return
    }
    let safeLimit = min(100, max(1, limit))
    rpcQueue.async {
      do {
        let messages = try active.getHistoryMessages(
          serverId: serverId,
          channelId: channelId,
          beginTime: beginMs,
          endTime: endMs,
          excludeMsgId: excludeMsgId,
          limit: safeLimit,
          reverse: reverse
        )
        resolve(messages.map { self.messageToDict($0) })
      } catch {
        let nsErr = error as NSError
        let code = nsErr.code == -2 ? "E_PARAM" : "E_HISTORY"
        reject(code, error.localizedDescription, error)
      }
    }
  }

  @objc(getRTCChannelOnlineMembers:channelId:resolver:rejecter:)
  func getRTCChannelOnlineMembers(
    _ serverId: String,
    channelId: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    stateLock.lock()
    let active = client
    stateLock.unlock()
    guard let active else {
      reject("E_STATE", "成员房间尚未连接", nil)
      return
    }
    rpcQueue.async {
      do {
        let members = try active.getRTCChannelOnlineMembers(serverId: serverId, channelId: channelId)
        let arr: [[String: Any]] = members.map { m in
          [
            "serverId": m.serverId,
            "accid": m.accid,
            "nick": m.nick,
            "avatar": m.avatar,
            "custom": m.custom,
            "type": m.type,
            "joinTime": Double(m.joinTime),
            "valid": m.valid,
          ]
        }
        resolve(arr)
      } catch {
        reject("E_RTC_MEMBERS", error.localizedDescription, error)
      }
    }
  }

  @objc(status:rejecter:)
  func status(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    stateLock.lock()
    let active = client
    let qState = lastQChatState
    let nState = lastNimState
    stateLock.unlock()
    resolve([
      "state": active == nil ? "disconnected" : qState,
      "nimState": active == nil ? "disconnected" : nState,
      "connected": active?.isQChatConnected() == true,
      "nimConnected": active?.isNimConnected() == true,
    ])
  }

  @objc(disconnect)
  func disconnect() {
    stateLock.lock()
    let emitQ = lastQChatState != "disconnected"
    let emitN = lastNimState != "disconnected"
    lastQChatState = "disconnected"
    lastNimState = "disconnected"
    let oldClient = client
    clientGeneration &+= 1
    clientListenerProxy = nil
    client = nil
    let oldReject = connectReject
    connectResolve = nil
    connectReject = nil
    stateLock.unlock()

    oldClient?.destroy()
    oldReject?("E_CANCELLED", "已断开", nil)
    if emitQ { emit("PocketNimQChat:status", ["state": "disconnected", "detail": ""]) }
    if emitN { emit("PocketNimQChat:nimStatus", ["state": "disconnected", "detail": ""]) }
  }

  override func invalidate() {
    disconnect()
    super.invalidate()
  }
}

@objc(PocketNimChatroom)
final class PocketNimChatroomModule: RCTEventEmitter, NimChatroomClientListener {
  private static let defaultChannel = "live"
  private static let switchTimeoutSec: TimeInterval = 15.0

  private final class ChannelSlot {
    let key: String
    var client: NimChatroomClient?
    var roomId: String = ""
    var lastStatus: String = "idle"
    var lastStatusDetail: String?
    var connectResolve: RCTPromiseResolveBlock?
    var connectReject: RCTPromiseRejectBlock?

    var pendingClient: NimChatroomClient?
    var pendingRoomId: String = ""
    var switchResolve: RCTPromiseResolveBlock?
    var switchReject: RCTPromiseRejectBlock?
    var switchTimer: DispatchWorkItem?

    var sendCallbacks: [String: (RCTPromiseResolveBlock, RCTPromiseRejectBlock)] = [:]

    init(key: String) { self.key = key }
  }

  private let lock = NSLock()
  private let ioQueue = DispatchQueue(label: "com.yk1z.yayamsg.nim.chatroom.io", qos: .userInitiated)
  private let teardownQueue = DispatchQueue(label: "com.yk1z.yayamsg.nim.chatroom.teardown", qos: .userInitiated)
  private var channels: [String: ChannelSlot] = [:]
  private var hasListeners = false

  @objc
  override static func requiresMainQueueSetup() -> Bool {
    return false
  }

  override func supportedEvents() -> [String] {
    return [
      "PocketNimChatroom:status",
      "PocketNimChatroom:channelStatus",
      "PocketNimChatroom:message",
      "PocketNimChatroom:channelMessage",
      "PocketNimChatroom:online",
      "PocketNimChatroom:sendResult",
    ]
  }

  override func startObserving() {
    lock.lock()
    hasListeners = true
    lock.unlock()
  }
  override func stopObserving() {
    lock.lock()
    hasListeners = false
    lock.unlock()
  }

  private func emit(_ event: String, _ body: [String: Any]) {
    lock.lock()
    let listening = hasListeners
    lock.unlock()
    guard listening else { return }
    sendEvent(withName: event, body: body)
  }

  private func getOrCreateSlotLocked(_ rawKey: String) -> ChannelSlot {
    let key = rawKey.trimmingCharacters(in: .whitespacesAndNewlines)
    let resolved = key.isEmpty ? Self.defaultChannel : key
    if let existing = channels[resolved] { return existing }
    let created = ChannelSlot(key: resolved)
    channels[resolved] = created
    return created
  }

  private func emitSlotStatus(_ key: String, roomId: String, state: String, detail: String?) {
    if key == Self.defaultChannel {
      emit("PocketNimChatroom:status", ["roomId": roomId, "state": state, "detail": detail ?? ""])
    } else {
      emit("PocketNimChatroom:channelStatus", [
        "channelKey": key,
        "roomId": roomId,
        "state": state,
        "detail": detail ?? "",
      ])
    }
  }

  private func stopAsync(_ client: NimChatroomClient?) {
    guard let client else { return }
    teardownQueue.async { client.stop() }
  }

  // MARK: - NimChatroomClientListener

  func onChatroomStatus(_ client: NimChatroomClient, state: String, detail: String?) {
    lock.lock()
    if let pendingSlot = channels.values.first(where: { $0.pendingClient === client }) {
      handlePendingStatusLocked(slot: pendingSlot, pendingOwner: client, state: state, detail: detail)
      return
    }
    guard let slot = channels.values.first(where: { $0.client === client }) else {
      lock.unlock()
      return
    }
    var res: RCTPromiseResolveBlock?
    var rej: RCTPromiseRejectBlock?
    if state == "connected" || state == "error" || state == "disconnected" {
      res = slot.connectResolve
      rej = slot.connectReject
      slot.connectResolve = nil
      slot.connectReject = nil
    }
    slot.lastStatus = state
    slot.lastStatusDetail = detail
    let key = slot.key
    let rid = slot.roomId
    lock.unlock()

    if state == "connected" { res?(true) }
    else if state == "error" { rej?("E_CONNECT", detail ?? "聊天室连接失败", nil) }
    else if state == "disconnected" { rej?("E_CONNECT", detail ?? "聊天室已断开", nil) }

    emitSlotStatus(key, roomId: rid, state: state, detail: detail)
  }

  private func handlePendingStatusLocked(slot: ChannelSlot, pendingOwner: NimChatroomClient, state: String, detail: String?) {
    if state == "connected" {
      let prev = slot.client
      let oldConnectRej = slot.connectReject
      let res = slot.switchResolve
      let timer = slot.switchTimer
      let pendingSends = Array(slot.sendCallbacks.values)
      slot.pendingClient = nil
      slot.connectResolve = nil
      slot.connectReject = nil
      slot.switchResolve = nil
      slot.switchReject = nil
      slot.switchTimer = nil
      slot.sendCallbacks.removeAll()
      slot.client = pendingOwner
      slot.roomId = slot.pendingRoomId
      slot.pendingRoomId = ""
      slot.lastStatus = "connected"
      slot.lastStatusDetail = ""
      let key = slot.key
      let rid = slot.roomId
      lock.unlock()

      timer?.cancel()
      oldConnectRej?("E_CANCELLED", "已切换到新房间", nil)
      for (_, rej) in pendingSends { rej("E_CANCELLED", "已切换到新房间", nil) }
      stopAsync(prev)
      emitSlotStatus(key, roomId: rid, state: "connected", detail: "")
      res?(true)
    } else if state == "error" || state == "disconnected" {
      let rej = slot.switchReject
      let timer = slot.switchTimer
      let fallback = state == "error" ? "切换成员聊天室失败" : "成员聊天室连接中断"
      let resolved = (detail?.isEmpty == false) ? detail! : fallback
      slot.pendingClient = nil
      slot.switchResolve = nil
      slot.switchReject = nil
      slot.switchTimer = nil
      slot.pendingRoomId = ""
      let oldStillRunning = slot.client != nil && (slot.lastStatus == "connected" || slot.lastStatus == "reconnecting")
      var shouldEmitFailure = false
      if !oldStillRunning {
        slot.lastStatus = state
        slot.lastStatusDetail = resolved
        shouldEmitFailure = true
      }
      let key = slot.key
      let rid = slot.roomId
      lock.unlock()

      timer?.cancel()
      stopAsync(pendingOwner)
      if shouldEmitFailure {
        emitSlotStatus(key, roomId: rid, state: state, detail: resolved)
      }
      rej?("E_SWITCH", resolved, nil)
    } else {
      lock.unlock()
    }
  }

  func onChatroomMessage(_ client: NimChatroomClient, message: NimChatroomMessage) {
    lock.lock()
    guard let slot = channels.values.first(where: { $0.client === client }) else {
      lock.unlock()
      return
    }
    let key = slot.key
    let rid = slot.roomId
    lock.unlock()

    if key == Self.defaultChannel {
      emit("PocketNimChatroom:message", [
        "roomId": rid,
        "uuid": message.uuid,
        "msgType": message.msgType,
        "text": message.text,
        "fromNick": message.fromNick,
        "fromAvatar": message.fromAvatar,
        "fromAccount": message.fromAccount,
        "time": Double(message.time),
        "ext": message.extJson,
      ])
    } else {
      emit("PocketNimChatroom:channelMessage", [
        "channelKey": key,
        "roomId": rid,
        "uuid": message.uuid,
        "msgType": message.msgType,
        "text": message.text,
        "fromNick": message.fromNick,
        "fromAvatar": message.fromAvatar,
        "fromAccount": message.fromAccount,
        "time": Double(message.time),
        "ext": message.extJson,
        "customRaw": message.customRaw,
      ])
    }
  }

  func onChatroomOnlineCount(_ client: NimChatroomClient, count: Int) {
    lock.lock()
    guard let slot = channels.values.first(where: { $0.client === client }), slot.key == Self.defaultChannel else {
      lock.unlock()
      return
    }
    let rid = slot.roomId
    lock.unlock()
    emit("PocketNimChatroom:online", ["roomId": rid, "count": count])
  }

  func onChatroomSendResult(_ client: NimChatroomClient, idClient: String, ok: Bool, detail: String?) {
    lock.lock()
    let slot = channels.values.first(where: { $0.client === client })
    let cb = slot?.sendCallbacks.removeValue(forKey: idClient)
    let isDefault = slot?.key == Self.defaultChannel
    lock.unlock()

    if ok { cb?.0(idClient) }
    else { cb?.1("E_SEND", detail ?? "发送弹幕失败", nil) }

    if isDefault {
      emit("PocketNimChatroom:sendResult", [
        "idClient": idClient,
        "ok": ok,
        "detail": detail ?? "",
      ])
    }
  }

  // MARK: - React Methods

  private func validRoomId(_ roomId: String) -> Bool {
    return !roomId.isEmpty && roomId.count <= 32 && roomId.allSatisfy(\.isNumber)
  }

  private func connectInternal(
    channelKey: String,
    appKey: String,
    account: String,
    token: String,
    roomId: String,
    autoReconnect: Bool,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    guard !appKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
          !account.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
          !token.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
          validRoomId(roomId) else {
      reject("E_PARAM", "缺少有效的 appKey/account/token/roomId", nil)
      return
    }
    let next = NimChatroomClient(
      appKey: appKey,
      account: account,
      token: token,
      roomId: roomId,
      listener: self,
      autoReconnect: autoReconnect,
      pollOnlineCount: channelKey == Self.defaultChannel
    )
    lock.lock()
    let slot = getOrCreateSlotLocked(channelKey)
    let oldClient = slot.client
    let pendingClient = slot.pendingClient
    let oldReject = slot.connectReject
    let oldSwitchRej = slot.switchReject
    let timer = slot.switchTimer
    let pendingSends = Array(slot.sendCallbacks.values)
    slot.pendingClient = nil
    slot.pendingRoomId = ""
    slot.switchResolve = nil
    slot.switchReject = nil
    slot.switchTimer = nil
    slot.sendCallbacks.removeAll()
    slot.client = next
    slot.roomId = roomId
    slot.connectResolve = resolve
    slot.connectReject = reject
    slot.lastStatus = "connecting"
    slot.lastStatusDetail = nil
    next.start()
    lock.unlock()

    timer?.cancel()
    stopAsync(pendingClient)
    stopAsync(oldClient)
    oldReject?("E_CANCELLED", "已重连", nil)
    oldSwitchRej?("E_CANCELLED", "已断开", nil)
    for (_, rej) in pendingSends { rej("E_CANCELLED", "已断开", nil) }
  }

  @objc(connect:account:token:roomId:resolver:rejecter:)
  func connect(
    _ appKey: String,
    account: String,
    token: String,
    roomId: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    connectInternal(
      channelKey: Self.defaultChannel,
      appKey: appKey,
      account: account,
      token: token,
      roomId: roomId,
      autoReconnect: true,
      resolve: resolve,
      reject: reject
    )
  }

  @objc(connectChannel:appKey:account:token:roomId:resolver:rejecter:)
  func connectChannel(
    _ channelKey: String,
    appKey: String,
    account: String,
    token: String,
    roomId: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let key = channelKey.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !key.isEmpty, key != Self.defaultChannel else {
      reject("E_PARAM", "无效的聊天室通道标识", nil)
      return
    }
    connectInternal(
      channelKey: key,
      appKey: appKey,
      account: account,
      token: token,
      roomId: roomId,
      autoReconnect: false,
      resolve: resolve,
      reject: reject
    )
  }

  @objc(connectChannelAuto:appKey:account:token:roomId:autoReconnect:resolver:rejecter:)
  func connectChannelAuto(
    _ channelKey: String,
    appKey: String,
    account: String,
    token: String,
    roomId: String,
    autoReconnect: Bool,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let key = channelKey.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !key.isEmpty, key != Self.defaultChannel else {
      reject("E_PARAM", "无效的聊天室通道标识", nil)
      return
    }
    connectInternal(
      channelKey: key,
      appKey: appKey,
      account: account,
      token: token,
      roomId: roomId,
      autoReconnect: autoReconnect,
      resolve: resolve,
      reject: reject
    )
  }

  @objc(fetchChannelHistory:limit:anchorTime:resolver:rejecter:)
  func fetchChannelHistory(
    _ channelKey: String,
    limit: Int,
    anchorTime: Double,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let key = channelKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? Self.defaultChannel : channelKey.trimmingCharacters(in: .whitespacesAndNewlines)
    lock.lock()
    let slot = channels[key]
    let active = slot?.client
    let rid = slot?.roomId ?? ""
    lock.unlock()
    guard let active else {
      reject("E_STATE", "聊天室通道尚未连接", nil)
      return
    }
    let safeAnchor = (anchorTime.isFinite && anchorTime > 0 && anchorTime <= 9_007_199_254_740_991.0)
      ? Int64(anchorTime)
      : NimProtocol.nowMs() + 60_000
    ioQueue.async {
      active.fetchHistory(limit: max(1, min(100, limit)), anchorTime: safeAnchor) { ok, list, err in
        if !ok {
          reject("E_HISTORY", err ?? "拉取聊天室历史失败", nil)
          return
        }
        let arr: [[String: Any]] = list.map { m in
          [
            "channelKey": key,
            "roomId": rid,
            "uuid": m.uuid,
            "msgType": m.msgType,
            "text": m.text,
            "fromNick": m.fromNick,
            "fromAvatar": m.fromAvatar,
            "fromAccount": m.fromAccount,
            "time": Double(m.time),
            "ext": m.extJson,
            "customRaw": m.customRaw,
          ]
        }
        resolve(arr)
      }
    }
  }

  @objc(switchChannelRoom:appKey:account:token:nextRoomId:resolver:rejecter:)
  func switchChannelRoom(
    _ channelKey: String,
    appKey: String,
    account: String,
    token: String,
    nextRoomId: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let key = channelKey.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !key.isEmpty, key != Self.defaultChannel else {
      reject("E_PARAM", "无效的聊天室通道标识", nil)
      return
    }
    guard !appKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
          !account.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
          !token.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
          validRoomId(nextRoomId) else {
      reject("E_PARAM", "口袋入场响应没有返回有效的成员聊天室", nil)
      return
    }
    let nextClient = NimChatroomClient(
      appKey: appKey,
      account: account,
      token: token,
      roomId: nextRoomId,
      listener: self,
      autoReconnect: false,
      pollOnlineCount: false
    )

    let timeoutItem = DispatchWorkItem { [weak self] in
      guard let self else { return }
      self.lock.lock()
      guard let slot = self.channels[key], slot.pendingClient === nextClient else {
        self.lock.unlock()
        return
      }
      let rej = slot.switchReject
      slot.pendingClient = nil
      slot.switchResolve = nil
      slot.switchReject = nil
      slot.switchTimer = nil
      slot.pendingRoomId = ""
      let oldStillRunning = slot.client != nil && (slot.lastStatus == "connected" || slot.lastStatus == "reconnecting")
      var shouldEmitFailure = false
      if !oldStillRunning {
        slot.lastStatus = "error"
        slot.lastStatusDetail = "连接成员聊天室超时"
        shouldEmitFailure = true
      }
      let rid = slot.roomId
      self.lock.unlock()

      self.stopAsync(nextClient)
      if shouldEmitFailure {
        self.emitSlotStatus(key, roomId: rid, state: "error", detail: "连接成员聊天室超时")
      }
      rej?("E_TIMEOUT", "连接成员聊天室超时", nil)
    }

    lock.lock()
    let slot = getOrCreateSlotLocked(key)
    if slot.pendingClient != nil {
      lock.unlock()
      reject("E_BUSY", "正在连接成员聊天室，请稍候", nil)
      return
    }
    slot.pendingClient = nextClient
    slot.pendingRoomId = nextRoomId
    slot.switchResolve = resolve
    slot.switchReject = reject
    slot.switchTimer = timeoutItem
    lock.unlock()

    DispatchQueue.main.asyncAfter(deadline: .now() + Self.switchTimeoutSec, execute: timeoutItem)
    nextClient.start()
  }

  @objc(send:customJson:resolver:rejecter:)
  func send(
    _ text: String,
    customJson: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    lock.lock()
    let slot = channels[Self.defaultChannel]
    let active = slot?.client
    lock.unlock()
    guard let slot, let active else {
      reject("E_STATE", "聊天室尚未连接", nil)
      return
    }
    var registeredId: String?
    var staleClient = false
    do {
      _ = try active.sendText(text, customJson: customJson) { id in
        self.lock.lock()
        if slot.client === active {
          registeredId = id
          slot.sendCallbacks[id] = (resolve, reject)
        } else {
          staleClient = true
        }
        self.lock.unlock()
      }
      if staleClient {
        reject("E_CANCELLED", "聊天室连接已变更", nil)
      }
    } catch {
      var shouldReject = true
      if let id = registeredId {
        lock.lock()
        shouldReject = slot.sendCallbacks.removeValue(forKey: id) != nil
        lock.unlock()
      }
      if shouldReject {
        if staleClient {
          reject("E_CANCELLED", "聊天室连接已变更", nil)
        } else {
          reject("E_SEND", error.localizedDescription, error)
        }
      }
    }
  }

  @objc(disconnect)
  func disconnect() {
    disconnectSlot(channelKey: Self.defaultChannel, emitDisconnected: true)
  }

  @objc(disconnectChannel:)
  func disconnectChannel(_ channelKey: String) {
    let key = channelKey.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !key.isEmpty, key != Self.defaultChannel else { return }
    disconnectSlot(channelKey: key, emitDisconnected: true)
  }

  @objc(status:rejecter:)
  func status(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    channelStatus(Self.defaultChannel, resolver: resolve, rejecter: reject)
  }

  @objc(channelStatus:resolver:rejecter:)
  func channelStatus(
    _ channelKey: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let key = channelKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? Self.defaultChannel : channelKey.trimmingCharacters(in: .whitespacesAndNewlines)
    lock.lock()
    let slot = channels[key]
    let st = slot?.lastStatus ?? "idle"
    let dt = slot?.lastStatusDetail ?? ""
    lock.unlock()
    resolve(["state": st, "detail": dt, "connected": st == "connected"])
  }

  private func disconnectSlot(channelKey: String, emitDisconnected: Bool) {
    lock.lock()
    guard let slot = channels[channelKey] else {
      lock.unlock()
      return
    }
    let oldRoomId = slot.roomId
    let oldClient = slot.client
    let pendingClient = slot.pendingClient
    let oldConnectRej = slot.connectReject
    let oldSwitchRej = slot.switchReject
    let timer = slot.switchTimer
    let pendingSends = Array(slot.sendCallbacks.values)
    slot.client = nil
    slot.pendingClient = nil
    slot.roomId = ""
    slot.pendingRoomId = ""
    slot.connectResolve = nil
    slot.connectReject = nil
    slot.switchResolve = nil
    slot.switchReject = nil
    slot.switchTimer = nil
    slot.sendCallbacks.removeAll()
    slot.lastStatus = "disconnected"
    slot.lastStatusDetail = nil
    let key = slot.key
    lock.unlock()

    timer?.cancel()
    stopAsync(pendingClient)
    stopAsync(oldClient)
    oldConnectRej?("E_CANCELLED", "已断开", nil)
    oldSwitchRej?("E_CANCELLED", "已断开", nil)
    for (_, rej) in pendingSends { rej("E_CANCELLED", "已断开", nil) }
    if emitDisconnected { emitSlotStatus(key, roomId: oldRoomId, state: "disconnected", detail: nil) }
  }

  override func invalidate() {
    lock.lock()
    let keys = Array(channels.keys)
    lock.unlock()
    for k in keys { disconnectSlot(channelKey: k, emitDisconnected: false) }
    super.invalidate()
  }
}
