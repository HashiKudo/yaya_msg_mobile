import Foundation

struct NimQChatMessage {
  let serverId: String
  let channelId: String
  let fromAccount: String
  let fromClientType: Int
  let fromNick: String
  let time: Int64
  let type: Int
  let body: String
  let attachment: String
  let ext: String
  let msgIdClient: String
  let msgIdServer: String
}

protocol NimQChatClientListener: AnyObject {
  func qchatOnStatus(state: String, detail: String?)
  func qchatOnNimStatus(state: String, detail: String?)
  func qchatOnMessage(_ message: NimQChatMessage)
}

final class NimQChatClient {
  private static let nimLoginServiceId = 2
  private static let nimLoginCommandId = 2
  private static let qchatLoginServiceId = 24
  private static let qchatLoginCommandId = 2
  private static let qchatMsgCommandId = 11
  private static let qchatSubscribeServiceId = 25
  private static let qchatSubscribeAllCommandId = 7
  private static let qchatSubscribeBatchSize = 10

  private let appKey: String
  private let account: String
  private let token: String
  private weak var listener: NimQChatClientListener?
  private let lbsUrl: String

  private let stateLock = NSLock()
  private let subLock = NSLock()
  private var subscribedServerIds = Set<Int64>()
  private var activeSubscribedServerIds = Set<Int64>()
  private let deviceId = UUID().uuidString
  private var nimSession: NimCommonlinkSession?
  private var qchatSession: NimCommonlinkSession?
  private var nimState: String = "idle"
  private var qchatState: String = "idle"
  private var stopped = true

  func currentStatus() -> (state: String, nimState: String, connected: Bool, nimConnected: Bool) {
    stateLock.lock()
    defer { stateLock.unlock() }
    let qConnected = !stopped && (qchatSession?.connected ?? false) && qchatState == "connected"
    let nConnected = !stopped && (nimSession?.connected ?? false) && nimState == "connected"
    return (qchatState, nimState, qConnected, nConnected)
  }

  private func updateQChatState(_ state: String, detail: String? = nil) {
    stateLock.lock()
    qchatState = state
    stateLock.unlock()
    post { self.listener?.qchatOnStatus(state: state, detail: detail) }
  }

  private func updateNimState(_ state: String, detail: String? = nil) {
    stateLock.lock()
    nimState = state
    stateLock.unlock()
    post { self.listener?.qchatOnNimStatus(state: state, detail: detail) }
  }

  init(
    appKey: String,
    account: String,
    token: String,
    listener: NimQChatClientListener,
    lbsUrl: String = "https://lbs.netease.im/lbs/conf.jsp"
  ) {
    self.appKey = appKey
    self.account = account
    self.token = token
    self.listener = listener
    self.lbsUrl = lbsUrl
  }

  private func post(_ block: @escaping () -> Void) {
    DispatchQueue.main.async(execute: block)
  }

  private func isStopped() -> Bool {
    stateLock.lock()
    defer { stateLock.unlock() }
    return stopped
  }

  func connect() {
    stateLock.lock()
    if !stopped {
      stateLock.unlock()
      return
    }
    stopped = false
    stateLock.unlock()

    let t = Thread { [weak self] in
      self?.bootstrap()
    }
    t.name = "nim-qchat-boot"
    t.start()
  }

  private func bootstrap() {
    do {
      updateQChatState("connecting", detail: nil)
      updateNimState("connecting", detail: nil)
      let address = try requestNimAddress()
      let session = NimCommonlinkSession(
        host: address.0,
        port: address.1,
        loginPacket: makeNimLoginPacket(deviceId: deviceId),
        loginServiceId: Self.nimLoginServiceId,
        loginCommandId: Self.nimLoginCommandId,
        tag: "NIM",
        onConnected: { [weak self] in
          guard let self else { return }
          self.updateNimState("connected", detail: nil)
          self.startQChat()
        },
        onPacket: { _ in },
        onStatus: { [weak self] state, detail in
          guard let self else { return }
          self.updateNimState(state, detail: detail)
          if state == "error" || state == "reconnecting" {
            self.updateQChatState(state, detail: detail)
          }
        }
      )
      stateLock.lock()
      if stopped {
        stateLock.unlock()
        return
      }
      let oldNim = nimSession
      nimSession = session
      stateLock.unlock()
      if let oldNim, oldNim !== session {
        oldNim.destroy()
      }
      session.connect()
    } catch {
      if !isStopped() {
        let msg = error.localizedDescription
        updateNimState("error", detail: msg)
        updateQChatState("error", detail: msg)
      }
    }
  }

  private func startQChat() {
    if isStopped() { return }
    let t = Thread { [weak self] in
      self?.startQChatBlocking()
    }
    t.name = "nim-qchat-link"
    t.start()
  }

  private func startQChatBlocking() {
    if isStopped() { return }
    do {
      stateLock.lock()
      let session = nimSession
      stateLock.unlock()
      guard let session else { return }

      let response = try session.request(
        serviceId: 24,
        commandId: 1,
        body: NimProtocol.encodeProperties([1: 0]),
        timeoutSec: 15.0
      )
      if isStopped() { return }
      let addresses = decodeStringArray(response.body)
      guard !addresses.isEmpty else {
        throw NSError(domain: "NimQChat", code: -1, userInfo: [NSLocalizedDescriptionKey: "云信没有返回 QChat 连接地址"])
      }
      let parsedEndpoints = addresses.compactMap { try? parseAddress($0) }
      guard let first = parsedEndpoints.first else {
        throw NSError(domain: "NimQChat", code: -2, userInfo: [NSLocalizedDescriptionKey: "云信返回的 QChat 连接地址无效"])
      }

      let qchat = NimCommonlinkSession(
        host: first.0,
        port: first.1,
        loginPacket: makeQChatLoginPacket(deviceId: deviceId),
        loginServiceId: Self.qchatLoginServiceId,
        loginCommandId: Self.qchatLoginCommandId,
        tag: "QChat",
        onConnected: { [weak self] in
          guard let self else { return }
          self.subLock.lock()
          self.activeSubscribedServerIds.removeAll()
          let sids = Array(self.subscribedServerIds)
          self.subLock.unlock()
          if !sids.isEmpty && !self.isStopped() {
            let t = Thread { [weak self] in
              guard let self else { return }
              self.stateLock.lock()
              let active = self.qchatSession
              self.stateLock.unlock()
              if let active, active.connected, !self.isStopped() {
                _ = self.sendSubscribe(session: active, serverIds: sids)
              }
            }
            t.name = "nim-qchat-resub"
            t.start()
          }
          self.updateQChatState("connected", detail: nil)
        },
        onPacket: { [weak self] packet in
          guard let self else { return }
          if packet.serviceId == Self.qchatLoginServiceId &&
            packet.commandId == Self.qchatMsgCommandId &&
            !packet.body.isEmpty
          {
            let msg = self.normalizeMessage(packet.body)
            self.post { self.listener?.qchatOnMessage(msg) }
          }
        },
        onStatus: { [weak self] state, detail in
          guard let self else { return }
          self.updateQChatState(state, detail: detail)
        },
        embedLoginInHandshake: false,
        endpoints: parsedEndpoints
      )

      stateLock.lock()
      if stopped {
        stateLock.unlock()
        return
      }
      let oldQChat = qchatSession
      qchatSession = qchat
      stateLock.unlock()
      if let oldQChat, oldQChat !== qchat {
        oldQChat.destroy()
      }
      qchat.connect()
    } catch {
      if !isStopped() {
        let msg = "QChat: \(error.localizedDescription)"
        updateQChatState("error", detail: msg)
      }
    }
  }

  func subscribeServer(_ serverId: String) -> Bool {
    return subscribeServers([serverId])
  }

  func subscribeServers(_ serverIds: [String]) -> Bool {
    var seen = Set<Int64>()
    let validIds = serverIds.compactMap { s -> Int64? in
      guard let v = Int64(s.trimmingCharacters(in: .whitespacesAndNewlines)), v > 0 else { return nil }
      return seen.insert(v).inserted ? v : nil
    }
    guard !validIds.isEmpty else { return false }

    subLock.lock()
    for sid in validIds { subscribedServerIds.insert(sid) }
    let toSend = validIds.filter { !activeSubscribedServerIds.contains($0) }
    subLock.unlock()

    stateLock.lock()
    let session = qchatSession
    let isStop = stopped
    stateLock.unlock()

    if toSend.isEmpty { return !isStop && (session?.connected ?? false) }
    guard !isStop, let session, session.connected else { return false }
    return sendSubscribe(session: session, serverIds: toSend)
  }

  private func sendSubscribePacket(session: NimCommonlinkSession, serverIds: [Int64]) -> Int {
    guard !serverIds.isEmpty else { return 0 }
    var body = NimProtocol.littleEndianInt32(1)
    body.append(NimProtocol.encodeVarint(Int64(serverIds.count)))
    for sid in serverIds {
      body.append(NimProtocol.littleEndianInt64(sid))
    }
    do {
      let resp = try session.request(
        serviceId: Self.qchatSubscribeServiceId,
        commandId: Self.qchatSubscribeAllCommandId,
        body: body,
        timeoutSec: 10.0
      )
      return resp.resultCode
    } catch {
      return -1
    }
  }

  private func sendSubscribe(session: NimCommonlinkSession, serverIds: [Int64]) -> Bool {
    guard !serverIds.isEmpty else { return false }
    var anyOk = false
    var idx = 0
    while idx < serverIds.count {
      if isStopped() || !session.connected { break }
      let end = min(serverIds.count, idx + Self.qchatSubscribeBatchSize)
      let chunk = Array(serverIds[idx..<end])
      idx = end

      let code = sendSubscribePacket(session: session, serverIds: chunk)
      if code == 200 || code == 0 {
        subLock.lock()
        for sid in chunk { activeSubscribedServerIds.insert(sid) }
        subLock.unlock()
        anyOk = true
      } else if code == 414 && chunk.count > 1 {
        for sid in chunk {
          if isStopped() || !session.connected { break }
          let single = sendSubscribePacket(session: session, serverIds: [sid])
          if single == 200 || single == 0 {
            subLock.lock()
            activeSubscribedServerIds.insert(sid)
            subLock.unlock()
            anyOk = true
          } else if single == 414 {
            subLock.lock()
            subscribedServerIds.remove(sid)
            activeSubscribedServerIds.remove(sid)
            subLock.unlock()
          }
        }
      } else if code == 414 && chunk.count == 1 {
        let sid = chunk[0]
        subLock.lock()
        subscribedServerIds.remove(sid)
        activeSubscribedServerIds.remove(sid)
        subLock.unlock()
      }
    }
    return anyOk
  }

  func sendText(serverId: String, channelId: String, text: String, extJson: String) throws -> String {
    return try sendMessage(serverId: serverId, channelId: channelId, text: text, extJson: extJson, attachment: nil)
  }

  func sendCustom(serverId: String, channelId: String, attachment: String, extJson: String) throws -> String {
    return try sendMessage(serverId: serverId, channelId: channelId, text: "", extJson: extJson, attachment: attachment)
  }

  private func sendMessage(
    serverId: String,
    channelId: String,
    text: String,
    extJson: String,
    attachment: String?
  ) throws -> String {
    stateLock.lock()
    let session = qchatSession
    stateLock.unlock()
    guard let session, session.connected else {
      throw NSError(domain: "NimQChat", code: -3, userInfo: [NSLocalizedDescriptionKey: "成员房间尚未连接"])
    }
    let content = text.trimmingCharacters(in: .whitespacesAndNewlines)
    let trimmedAtt = attachment?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    guard !content.isEmpty || !trimmedAtt.isEmpty else {
      throw NSError(domain: "NimQChat", code: -4, userInfo: [NSLocalizedDescriptionKey: "消息内容不能为空"])
    }
    let msgIdClient = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()
    var props: [Int: CustomStringConvertible?] = [
      1: serverId,
      2: channelId,
      3: account,
      9: attachment == nil ? 0 : 100,
      12: extJson,
      13: msgIdClient,
      20: 0,
      21: "QChat",
      100: 1,
      101: 1,
      102: 1,
      103: 1,
      105: 1,
    ]
    if !content.isEmpty { props[10] = content }
    if !trimmedAtt.isEmpty { props[11] = attachment }

    let response = try session.request(
      serviceId: Self.qchatLoginServiceId,
      commandId: 10,
      body: NimProtocol.encodeProperties(props),
      timeoutSec: 12.0
    )
    if response.resultCode != 200 {
      throw NSError(
        domain: "NimQChat",
        code: response.resultCode,
        userInfo: [NSLocalizedDescriptionKey: "房间消息发送失败（\(response.resultCode)）"]
      )
    }
    return msgIdClient
  }

  func destroy() {
    stateLock.lock()
    stopped = true
    qchatState = "disconnected"
    nimState = "disconnected"
    let qchat = qchatSession
    let nim = nimSession
    qchatSession = nil
    nimSession = nil
    stateLock.unlock()

    subLock.lock()
    subscribedServerIds.removeAll()
    activeSubscribedServerIds.removeAll()
    subLock.unlock()

    qchat?.destroy()
    nim?.destroy()
    post {
      self.listener?.qchatOnNimStatus(state: "disconnected", detail: nil)
      self.listener?.qchatOnStatus(state: "disconnected", detail: nil)
    }
  }

  private func makeNimLoginPacket(deviceId: String) -> Data {
    return NimProtocol.makePacket(
      serviceId: 2,
      commandId: 2,
      serial: 1,
      body: NimProtocol.encodeProperties([
        3: 1,
        4: NimProtocol.appVersionField,
        6: NimProtocol.androidSdkVersion,
        8: 1,
        9: 1,
        13: deviceId,
        18: appKey,
        19: account,
        25: NimProtocol.androidPackageName,
        40: NimProtocol.androidSdkHumanVersion,
        42: NimProtocol.androidUserAgent,
        1000: token,
      ])
    )
  }

  private func makeQChatLoginPacket(deviceId: String) -> Data {
    return NimProtocol.makePacket(
      serviceId: 24,
      commandId: 2,
      serial: 1,
      body: NimProtocol.encodeProperties([
        1: appKey,
        2: account,
        3: 0,
        4: token,
        6: 1,
        8: deviceId,
        9: NimProtocol.androidSdkVersion,
        10: 1,
        11: NimProtocol.androidUserAgent,
        14: NimProtocol.androidSdkHumanVersion,
        32: NimProtocol.androidPackageName,
      ])
    )
  }

  private func requestNimAddress() throws -> (String, Int) {
    let raw = "\(lbsUrl)?k=\(appKey)&id=\(account)&v=\(NimProtocol.androidSdkVersion)&tp=1&dt=0"
    guard let url = URL(string: raw),
          let data = NimProtocol.syncHttpGet(request: URLRequest(url: url, timeoutInterval: 15.0), timeout: 15.5),
          let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          let common = json["common"] as? [String: Any],
          let links = common["link"] as? [String],
          let link = links.first, !link.isEmpty
    else {
      throw NSError(domain: "NimQChat", code: -5, userInfo: [NSLocalizedDescriptionKey: "云信没有返回 NIM 连接地址"])
    }
    return try parseAddress(link)
  }

  private func parseAddress(_ value: String) throws -> (String, Int) {
    guard let idx = value.lastIndex(of: ":") else {
      throw NSError(domain: "NimQChat", code: -6, userInfo: [NSLocalizedDescriptionKey: "云信返回的连接地址无效：\(value)"])
    }
    let host = String(value[..<idx]).trimmingCharacters(in: CharacterSet(charactersIn: "[]"))
    let portStr = String(value[value.index(after: idx)...])
    guard !host.isEmpty, let port = Int(portStr), (1...65535).contains(port) else {
      throw NSError(domain: "NimQChat", code: -6, userInfo: [NSLocalizedDescriptionKey: "云信返回的连接地址无效：\(value)"])
    }
    return (host, port)
  }

  private func normalizeMessage(_ body: Data) -> NimQChatMessage {
    let p = NimProtocol.decodeProperties(body)
    return NimQChatMessage(
      serverId: p[1] ?? "",
      channelId: p[2] ?? "",
      fromAccount: p[3] ?? "",
      fromClientType: Int(p[4] ?? "0") ?? 0,
      fromNick: p[6] ?? "",
      time: Int64(p[7] ?? "0") ?? 0,
      type: Int(p[9] ?? "0") ?? 0,
      body: p[10] ?? "",
      attachment: p[11] ?? "",
      ext: p[12] ?? "",
      msgIdClient: p[13] ?? "",
      msgIdServer: p[14] ?? ""
    )
  }

  private func decodeStringArray(_ buffer: Data) -> [String] {
    var out: [String] = []
    guard let count = NimProtocol.readVarint(buffer, offset: 0, length: buffer.count) else { return out }
    var offset = count.size
    for _ in 0..<count.value {
      guard let len = NimProtocol.readVarint(buffer, offset: offset, length: buffer.count) else { break }
      offset += len.size
      if offset + len.value > buffer.count { break }
      let slice = buffer.subdata(in: offset..<(offset + len.value))
      out.append(String(data: slice, encoding: .utf8) ?? "")
      offset += len.value
    }
    return out
  }
}
