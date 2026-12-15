import Foundation
import React

@objc(PocketNimQChat)
final class PocketNimQChatModule: RCTEventEmitter, NimQChatClientListener {
  private var hasListeners = false
  private var client: NimQChatClient?
  private let lock = NSLock()
  private var connectResolve: RCTPromiseResolveBlock?
  private var connectReject: RCTPromiseRejectBlock?
  private var lastState = "idle"
  private var lastNimState = "idle"

  override static func requiresMainQueueSetup() -> Bool {
    return false
  }

  override func supportedEvents() -> [String]! {
    return [
      "PocketNimQChat:status",
      "PocketNimQChat:nimStatus",
      "PocketNimQChat:customNotification",
      "PocketNimQChat:message",
    ]
  }

  override func startObserving() {
    hasListeners = true
  }

  override func stopObserving() {
    hasListeners = false
  }

  private func emit(_ name: String, body: [String: Any]) {
    guard hasListeners else { return }
    sendEvent(withName: name, body: body)
  }

  func qchatOnStatus(state: String, detail: String?) {
    lock.lock()
    lastState = state
    if state == "connected" {
      let res = connectResolve
      connectResolve = nil
      connectReject = nil
      lock.unlock()
      res?(true)
    } else if state == "error" {
      let rej = connectReject
      connectResolve = nil
      connectReject = nil
      lock.unlock()
      rej?("E_CONNECT", detail ?? "成员房间连接失败", nil)
    } else {
      lock.unlock()
    }
    emit("PocketNimQChat:status", body: [
      "state": state,
      "detail": detail ?? "",
    ])
  }

  func qchatOnNimStatus(state: String, detail: String?) {
    lock.lock()
    lastNimState = state
    lock.unlock()
    emit("PocketNimQChat:nimStatus", body: [
      "state": state,
      "detail": detail ?? "",
    ])
  }

  func qchatOnMessage(_ message: NimQChatMessage) {
    let msgType: String
    switch message.type {
    case 0: msgType = "text"
    case 100: msgType = "qchatCustom"
    default: msgType = String(message.type)
    }
    emit("PocketNimQChat:message", body: [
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
    ])
  }

  @objc(connect:account:token:resolver:rejecter:)
  func connect(
    _ appKey: String?,
    account: String?,
    token: String?,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    disconnectInternal()
    let k = (appKey ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let acc = (account ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let tok = (token ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    guard !k.isEmpty, !acc.isEmpty, !tok.isEmpty else {
      reject("E_PARAM", "缺少 appKey/account/token", nil)
      return
    }
    let next = NimQChatClient(appKey: k, account: acc, token: tok, listener: self)
    lock.lock()
    let prevReject = connectReject
    client = next
    connectResolve = resolve
    connectReject = reject
    lock.unlock()
    prevReject?("E_CANCELLED", "已重连", nil)
    next.connect()
  }

  @objc(subscribe:resolver:rejecter:)
  func subscribe(
    _ serverId: String?,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    lock.lock()
    let active = client
    lock.unlock()
    guard let active, let sid = serverId else {
      resolve(false)
      return
    }
    DispatchQueue.global(qos: .userInitiated).async {
      resolve(active.subscribeServer(sid))
    }
  }

  @objc(subscribeBatch:resolver:rejecter:)
  func subscribeBatch(
    _ serverIds: NSArray?,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    lock.lock()
    let active = client
    lock.unlock()
    guard let active, let serverIds else {
      resolve(false)
      return
    }
    let ids = serverIds.compactMap { ($0 as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
    guard !ids.isEmpty else {
      resolve(false)
      return
    }
    DispatchQueue.global(qos: .userInitiated).async {
      resolve(active.subscribeServers(ids))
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
    lock.lock()
    let active = client
    lock.unlock()
    guard let active else {
      reject("E_STATE", "成员房间尚未连接", nil)
      return
    }
    DispatchQueue.global(qos: .userInitiated).async {
      do {
        let id = try active.sendText(serverId: serverId, channelId: channelId, text: text, extJson: extJson)
        resolve(id)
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
    lock.lock()
    let active = client
    lock.unlock()
    guard let active else {
      reject("E_STATE", "成员房间尚未连接", nil)
      return
    }
    DispatchQueue.global(qos: .userInitiated).async {
      do {
        let id = try active.sendCustom(serverId: serverId, channelId: channelId, attachment: attachment, extJson: extJson)
        resolve(id)
      } catch {
        reject("E_SEND", error.localizedDescription, error)
      }
    }
  }

  @objc(status:rejecter:)
  func status(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    lock.lock()
    let active = client
    let fallbackState = lastState
    let fallbackNim = lastNimState
    lock.unlock()
    if let active {
      let st = active.currentStatus()
      resolve([
        "state": st.state,
        "nimState": st.nimState,
        "connected": st.connected,
        "nimConnected": st.nimConnected,
      ])
    } else {
      resolve([
        "state": fallbackState,
        "nimState": fallbackNim,
        "connected": false,
        "nimConnected": false,
      ])
    }
  }

  @objc(disconnect)
  func disconnect() {
    disconnectInternal()
    emit("PocketNimQChat:nimStatus", body: ["state": "disconnected", "detail": ""])
    emit("PocketNimQChat:status", body: ["state": "disconnected", "detail": ""])
  }

  private func disconnectInternal() {
    lock.lock()
    let oldClient = client
    client = nil
    lastState = "disconnected"
    lastNimState = "disconnected"
    let rej = connectReject
    connectResolve = nil
    connectReject = nil
    lock.unlock()
    oldClient?.destroy()
    rej?("E_CANCELLED", "已断开", nil)
  }

  override func invalidate() {
    disconnectInternal()
    super.invalidate()
  }
}

@objc(PocketNimChatroom)
final class PocketNimChatroomModule: RCTEventEmitter, NimChatroomClientListener {
  private struct SendCallbacks {
    let resolve: RCTPromiseResolveBlock
    let reject: RCTPromiseRejectBlock
  }

  private var hasListeners = false
  private var client: NimChatroomClient?
  private let lock = NSLock()
  private var connectResolve: RCTPromiseResolveBlock?
  private var connectReject: RCTPromiseRejectBlock?
  private var sendPromises: [String: SendCallbacks] = [:]
  private var lastStatus = "idle"
  private var lastDetail = ""

  override static func requiresMainQueueSetup() -> Bool {
    return false
  }

  override func supportedEvents() -> [String]! {
    return [
      "PocketNimChatroom:status",
      "PocketNimChatroom:message",
      "PocketNimChatroom:online",
      "PocketNimChatroom:sendResult",
    ]
  }

  override func startObserving() {
    hasListeners = true
  }

  override func stopObserving() {
    hasListeners = false
  }

  private func emit(_ name: String, body: [String: Any]) {
    guard hasListeners else { return }
    sendEvent(withName: name, body: body)
  }

  private func emitStatus(state: String, detail: String?) {
    lock.lock()
    lastStatus = state
    lastDetail = detail ?? ""
    lock.unlock()
    emit("PocketNimChatroom:status", body: [
      "state": state,
      "detail": detail ?? "",
    ])
  }

  func chatroomOnStatus(state: String, detail: String?) {
    if state == "connected" {
      lock.lock()
      let res = connectResolve
      connectResolve = nil
      connectReject = nil
      lock.unlock()
      res?(true)
    } else if state == "error" {
      lock.lock()
      let rej = connectReject
      connectResolve = nil
      connectReject = nil
      lock.unlock()
      rej?("E_CONNECT", detail ?? "聊天室连接失败", nil)
    }
    emitStatus(state: state, detail: detail)
  }

  func chatroomOnMessage(_ message: NimChatroomMessage) {
    emit("PocketNimChatroom:message", body: [
      "uuid": message.uuid,
      "msgType": message.msgType,
      "text": message.text,
      "fromNick": message.fromNick,
      "fromAvatar": message.fromAvatar,
      "fromAccount": message.fromAccount,
      "time": Double(message.time),
      "ext": message.extJson,
    ])
  }

  func chatroomOnOnlineCount(_ count: Int) {
    emit("PocketNimChatroom:online", body: ["count": count])
  }

  func chatroomOnSendResult(idClient: String, ok: Bool, detail: String?) {
    lock.lock()
    let cb = sendPromises.removeValue(forKey: idClient)
    lock.unlock()
    if ok {
      cb?.resolve(idClient)
    } else {
      cb?.reject("E_SEND", detail ?? "发送弹幕失败", nil)
    }
    emit("PocketNimChatroom:sendResult", body: [
      "idClient": idClient,
      "ok": ok,
      "detail": detail ?? "",
    ])
  }

  @objc(connect:account:token:roomId:resolver:rejecter:)
  func connect(
    _ appKey: String?,
    account: String?,
    token: String?,
    roomId: String?,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    disconnectInternal()
    let k = (appKey ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let acc = (account ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let tok = (token ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let rid = (roomId ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    guard !k.isEmpty, !acc.isEmpty, !tok.isEmpty, !rid.isEmpty, rid.count <= 32, rid.allSatisfy({ $0.isNumber }) else {
      reject("E_PARAM", "缺少有效的 appKey/account/token/roomId", nil)
      return
    }
    let next = NimChatroomClient(appKey: k, account: acc, token: tok, roomId: rid, listener: self)
    lock.lock()
    let prevReject = connectReject
    client = next
    connectResolve = resolve
    connectReject = reject
    lock.unlock()
    prevReject?("E_CANCELLED", "已重连", nil)
    next.start()
  }

  @objc(send:customJson:resolver:rejecter:)
  func send(
    _ text: String,
    customJson: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    lock.lock()
    let active = client
    lock.unlock()
    guard let active else {
      reject("E_STATE", "聊天室尚未连接", nil)
      return
    }
    DispatchQueue.global(qos: .userInitiated).async { [weak self] in
      guard let self else { return }
      var registeredId: String?
      do {
        let normCustom = customJson.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "{}" : customJson
        _ = try active.sendText(text, customJson: normCustom) { id in
          registeredId = id
          self.lock.lock()
          self.sendPromises[id] = SendCallbacks(resolve: resolve, reject: reject)
          self.lock.unlock()
        }
      } catch {
        if let rid = registeredId {
          self.lock.lock()
          self.sendPromises.removeValue(forKey: rid)
          self.lock.unlock()
        }
        reject("E_SEND", error.localizedDescription, error)
      }
    }
  }

  @objc(disconnect)
  func disconnect() {
    disconnectInternal()
    emitStatus(state: "disconnected", detail: nil)
  }

  @objc(status:rejecter:)
  func status(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    lock.lock()
    let st = lastStatus
    let dt = lastDetail
    lock.unlock()
    resolve([
      "state": st,
      "detail": dt,
      "connected": st == "connected",
    ])
  }

  private func disconnectInternal() {
    lock.lock()
    let oldClient = client
    client = nil
    let rej = connectReject
    connectResolve = nil
    connectReject = nil
    let pendingList = Array(sendPromises.values)
    sendPromises.removeAll()
    lock.unlock()

    oldClient?.stop()
    rej?("E_CANCELLED", "已断开", nil)
    for p in pendingList {
      p.reject("E_CANCELLED", "已断开", nil)
    }
  }

  override func invalidate() {
    disconnectInternal()
    super.invalidate()
  }
}
