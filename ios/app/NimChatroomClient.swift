import Foundation

struct NimChatroomMessage {
  let uuid: String
  let msgType: Int
  let text: String
  let fromNick: String
  let fromAvatar: String
  let fromAccount: String
  let time: Int64
  let extJson: String
}

protocol NimChatroomClientListener: AnyObject {
  func chatroomOnStatus(state: String, detail: String?)
  func chatroomOnMessage(_ message: NimChatroomMessage)
  func chatroomOnOnlineCount(_ count: Int)
  func chatroomOnSendResult(idClient: String, ok: Bool, detail: String?)
}

final class NimChatroomClient {
  private static let onlineRefreshSec: TimeInterval = 10.0

  private struct PendingSend {
    let idClient: String
    let deadline: TimeInterval
  }

  private let appKey: String
  private let account: String
  private let token: String
  private let roomId: String
  private weak var listener: NimChatroomClientListener?
  private let lbsUrl: String

  private let lock = NSLock()
  private var stopped = true
  private var connected = false
  private var serial = 1
  private var reconnectAttempt = 0
  private var workerGeneration = 0
  private var socket: BlockingTcpSocket?
  private var encryptor: NimProtocol.Rc4Stream?
  private var decryptor: NimProtocol.Rc4Stream?
  private var pending: [Int: PendingSend] = [:]

  init(
    appKey: String,
    account: String,
    token: String,
    roomId: String,
    listener: NimChatroomClientListener,
    lbsUrl: String = "https://lbs.netease.im/lbs/chat.jsp"
  ) {
    self.appKey = appKey
    self.account = account
    self.token = token
    self.roomId = roomId
    self.listener = listener
    self.lbsUrl = lbsUrl
  }

  private func post(_ block: @escaping () -> Void) {
    DispatchQueue.main.async(execute: block)
  }

  private func nextSerialLocked() -> Int {
    let value = serial
    serial = value >= 32767 ? 1 : value + 1
    return value
  }

  private func isActiveGeneration(_ gen: Int) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    return !stopped && gen == workerGeneration
  }

  func start() {
    lock.lock()
    if !stopped {
      lock.unlock()
      return
    }
    stopped = false
    reconnectAttempt = 0
    workerGeneration += 1
    let gen = workerGeneration
    lock.unlock()

    let t = Thread { [weak self] in
      self?.runLoop(generation: gen)
    }
    t.name = "nim-chatroom"
    t.start()
  }

  func stop() {
    lock.lock()
    stopped = true
    connected = false
    workerGeneration += 1
    let sock = socket
    socket = nil
    let abandoned = Array(pending.values)
    pending.removeAll()
    lock.unlock()

    sock?.close()
    for p in abandoned {
      post { self.listener?.chatroomOnSendResult(idClient: p.idClient, ok: false, detail: "聊天室已断开") }
    }
    post { self.listener?.chatroomOnStatus(state: "disconnected", detail: nil) }
  }

  func sendText(
    _ text: String,
    customJson: String,
    beforeWrite: ((String) -> Void)? = nil
  ) throws -> String {
    let content = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !content.isEmpty else {
      throw NSError(domain: "NimChatroom", code: -1, userInfo: [NSLocalizedDescriptionKey: "弹幕内容不能为空"])
    }
    guard content.count <= 100 else {
      throw NSError(domain: "NimChatroom", code: -2, userInfo: [NSLocalizedDescriptionKey: "弹幕最多 100 个字符"])
    }

    let idClient = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()
    let nowMs = Int64(Date().timeIntervalSince1970 * 1000)
    let body = NimProtocol.encodeProperties([
      1: idClient,
      2: 0,
      3: content,
      4: customJson,
      5: 0,
      13: content,
      20: nowMs,
      21: account,
      22: roomId,
      23: 3,
    ])

    lock.lock()
    guard connected, let sock = socket, let enc = encryptor else {
      lock.unlock()
      throw NSError(domain: "NimChatroom", code: -3, userInfo: [NSLocalizedDescriptionKey: "聊天室尚未连接"])
    }
    let pktSerial = nextSerialLocked()
    let packet = NimProtocol.makePacket(serviceId: 13, commandId: 6, serial: pktSerial, body: body)
    pending[pktSerial] = PendingSend(idClient: idClient, deadline: Date().timeIntervalSince1970 + 12.0)
    beforeWrite?(idClient)
    let encrypted = enc.apply(packet)
    lock.unlock()

    do {
      try sock.write(encrypted)
    } catch {
      lock.lock()
      pending.removeValue(forKey: pktSerial)
      lock.unlock()
      throw error
    }
    return idClient
  }

  private func runLoop(generation: Int) {
    while isActiveGeneration(generation) {
      do {
        post { self.listener?.chatroomOnStatus(state: "connecting", detail: nil) }
        try openConnection(generation: generation)
      } catch {
        if isActiveGeneration(generation) {
          let msg = error.localizedDescription
          post { self.listener?.chatroomOnStatus(state: "error", detail: msg) }
        }
      }
      if !isActiveGeneration(generation) { break }
      lock.lock()
      connected = false
      lock.unlock()
      post { self.listener?.chatroomOnStatus(state: "reconnecting", detail: nil) }

      let delaySec = min(30.0, pow(2.0, Double(min(reconnectAttempt, 5))))
      reconnectAttempt += 1
      var slept = 0.0
      while slept < delaySec && isActiveGeneration(generation) {
        Thread.sleep(forTimeInterval: 0.2)
        slept += 0.2
      }
    }
    lock.lock()
    let sameGen = (generation == workerGeneration)
    lock.unlock()
    if sameGen {
      post { self.listener?.chatroomOnStatus(state: "disconnected", detail: nil) }
    }
  }

  private func openConnection(generation: Int) throws {
    let (host, port) = try requestAddress()
    let deviceId = UUID().uuidString
    let rc4Key = NimProtocol.randomBytes(16)
    lock.lock()
    let enterPacket = makeEnterPacketLocked(deviceId: deviceId)
    lock.unlock()
    let handshake = try makeHandshake(rc4Key: rc4Key, enterPacket: enterPacket)
    let enc = NimProtocol.Rc4Stream(key: rc4Key)
    let dec = NimProtocol.Rc4Stream(key: rc4Key)

    let sock = try BlockingTcpSocket(host: host, port: port, label: "chatroom-\(roomId)")
    defer {
      sock.close()
      lock.lock()
      if socket === sock { socket = nil }
      lock.unlock()
    }

    try sock.connect(timeoutSec: 20.0)
    if !isActiveGeneration(generation) { return }

    lock.lock()
    socket = sock
    encryptor = enc
    decryptor = dec
    lock.unlock()

    try sock.write(handshake)

    var buffer = Data()
    var enterSent = false
    var lastHeartbeat = Date().timeIntervalSince1970
    var lastOnlineReq: TimeInterval = 0

    while isActiveGeneration(generation) {
      let now = Date().timeIntervalSince1970
      if now - lastHeartbeat >= 15.0 {
        lastHeartbeat = now
        lock.lock()
        let hb = enc.apply(NimProtocol.makePacket(serviceId: 1, commandId: 2, serial: nextSerialLocked()))
        lock.unlock()
        try sock.write(hb)
      }

      lock.lock()
      let isConn = connected
      lock.unlock()
      if isConn && now - lastOnlineReq >= Self.onlineRefreshSec {
        lastOnlineReq = now
        lock.lock()
        let req = enc.apply(NimProtocol.makePacket(serviceId: 13, commandId: 13, serial: nextSerialLocked()))
        lock.unlock()
        try sock.write(req)
      }

      var timedOutIds: [String] = []
      lock.lock()
      for (k, v) in pending where v.deadline < now {
        timedOutIds.append(v.idClient)
        pending.removeValue(forKey: k)
      }
      lock.unlock()
      for idClient in timedOutIds {
        post { self.listener?.chatroomOnSendResult(idClient: idClient, ok: false, detail: "发送弹幕超时") }
      }

      guard let chunk = try sock.read(timeoutSec: 1.0) else {
        throw NSError(domain: "NimChatroom", code: -4, userInfo: [NSLocalizedDescriptionKey: "聊天室连接已断开"])
      }
      if chunk.isEmpty { continue }
      buffer.append(dec.apply(chunk))

      while true {
        guard let length = NimProtocol.readVarint(buffer, offset: 0, length: buffer.count) else { break }
        let frameSize = length.size + length.value
        if buffer.count < frameSize { break }
        let raw = buffer.subdata(in: 0..<frameSize)
        buffer.removeSubrange(0..<frameSize)
        guard var packet = NimProtocol.decodePacket(raw) else { continue }

        if packet.serviceId == 4 && [1, 2, 10, 11].contains(packet.commandId) && packet.body.count > 8 {
          guard let embedded = NimProtocol.decodePacket(packet.body.subdata(in: 8..<packet.body.count), embedded: true) else {
            continue
          }
          packet = embedded
        }

        if packet.serviceId == 1 && packet.commandId == 1 {
          if packet.resultCode != 200 {
            throw NSError(domain: "NimChatroom", code: packet.resultCode, userInfo: [NSLocalizedDescriptionKey: "聊天室握手失败：\(packet.resultCode)"])
          }
          if !enterSent {
            enterSent = true
            lock.lock()
            let encEnter = enc.apply(enterPacket)
            lock.unlock()
            try sock.write(encEnter)
          }
        } else if packet.serviceId == 13 && packet.commandId == 2 {
          if packet.resultCode != 200 {
            throw NSError(domain: "NimChatroom", code: packet.resultCode, userInfo: [NSLocalizedDescriptionKey: "进入直播聊天室失败：\(packet.resultCode)"])
          }
          lock.lock()
          let was = connected
          connected = true
          lock.unlock()
          if !was {
            reconnectAttempt = 0
            post { self.listener?.chatroomOnStatus(state: "connected", detail: nil) }
          }
        } else if packet.serviceId == 13 && packet.commandId == 7 {
          handleMessage(packet.body, sock: sock, enc: enc)
        } else if packet.serviceId == 13 && packet.commandId == 6 {
          handleSendResult(packet)
        } else if packet.serviceId == 13 && packet.commandId == 13 {
          handleOnlineCount(packet)
        }
      }
    }
  }

  private func makeEnterPacketLocked(deviceId: String) -> Data {
    let login = NimProtocol.encodeProperties([
      1: appKey,
      2: account,
      3: deviceId,
      5: roomId,
      8: 1,
    ])
    let auth = NimProtocol.encodeProperties([
      3: 1,
      4: NimProtocol.appVersionField,
      6: NimProtocol.androidSdkVersion,
      9: 1,
      13: deviceId,
      18: appKey,
      19: account,
      25: NimProtocol.androidPackageName,
      1000: token,
    ])
    var body = Data([2])
    body.append(login)
    body.append(auth)
    return NimProtocol.makePacket(serviceId: 13, commandId: 2, serial: nextSerialLocked(), body: body)
  }

  private func makeHandshake(rc4Key: Data, enterPacket: Data) throws -> Data {
    var payload = NimProtocol.encodeBytes(rc4Key)
    payload.append(enterPacket)
    var body = NimProtocol.littleEndianInt32(NimProtocol.rsaKeyVersion)
    body.append(try NimProtocol.encryptHandshakePayload(payload))
    return NimProtocol.makePacket(serviceId: 1, commandId: 1, serial: 0, body: body)
  }

  private func handleMessage(_ body: Data, sock: BlockingTcpSocket, enc: NimProtocol.Rc4Stream) {
    let p = NimProtocol.decodeProperties(body)
    let msgType = Int(p[2] ?? "-1") ?? -1
    let attachment = p[3] ?? ""
    let rawCustom = p[4] ?? ""
    let validExt: String
    if let data = rawCustom.data(using: .utf8),
       let obj = try? JSONSerialization.jsonObject(with: data),
       JSONSerialization.isValidJSONObject(obj),
       let norm = try? JSONSerialization.data(withJSONObject: obj),
       let str = String(data: norm, encoding: .utf8)
    {
      validExt = str
    } else {
      validExt = "{}"
    }
    let nowMs = Int64(Date().timeIntervalSince1970 * 1000)
    let msg = NimChatroomMessage(
      uuid: p[1] ?? "",
      msgType: msgType,
      text: msgType == 0 ? attachment : (p[13] ?? ""),
      fromNick: p[7] ?? "",
      fromAvatar: p[8] ?? "",
      fromAccount: p[21] ?? "",
      time: Int64(p[20] ?? "") ?? nowMs,
      extJson: validExt
    )
    post { self.listener?.chatroomOnMessage(msg) }

    if p[38] == "1" && !msg.uuid.isEmpty {
      lock.lock()
      let ack = NimProtocol.makePacket(
        serviceId: 13,
        commandId: 35,
        serial: nextSerialLocked(),
        body: NimProtocol.encodeProperties([1: msg.uuid, 2: roomId])
      )
      let encrypted = enc.apply(ack)
      lock.unlock()
      try? sock.write(encrypted)
    }
  }

  private func handleSendResult(_ packet: NimProtocol.Packet) {
    let p = NimProtocol.decodeProperties(packet.body)
    let idClient = p[1] ?? ""
    lock.lock()
    let pendingSend = pending.removeValue(forKey: packet.serial)
    lock.unlock()
    let ok = packet.resultCode == 200
    let resolved = pendingSend?.idClient ?? idClient
    let detail = ok ? nil : "code=\(packet.resultCode)"
    post { self.listener?.chatroomOnSendResult(idClient: resolved, ok: ok, detail: detail) }
  }

  private func handleOnlineCount(_ packet: NimProtocol.Packet) {
    guard packet.resultCode == 200 else { return }
    if let count = Self.extractOnlineMemberNum(packet.body, depth: 0) {
      post { self.listener?.chatroomOnOnlineCount(count) }
    }
  }

  private func requestAddress() throws -> (String, Int) {
    let raw = "\(lbsUrl)?k=\(appKey)&id=\(account)&rid=\(roomId)&v=\(NimProtocol.androidSdkVersion)&tp=1&dt=0&nt=2"
    guard let url = URL(string: raw),
          let data = NimProtocol.syncHttpGet(request: URLRequest(url: url, timeoutInterval: 15.0), timeout: 15.5),
          let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          let links = json["link"] as? [String],
          let link = links.first,
          let sep = link.lastIndex(of: ":")
    else {
      throw NSError(domain: "NimChatroom", code: -5, userInfo: [NSLocalizedDescriptionKey: "云信没有返回有效的聊天室地址"])
    }
    let host = String(link[..<sep]).trimmingCharacters(in: CharacterSet(charactersIn: "[]"))
    let portStr = String(link[link.index(after: sep)...])
    guard !host.isEmpty, let port = Int(portStr), (1...65535).contains(port) else {
      throw NSError(domain: "NimChatroom", code: -6, userInfo: [NSLocalizedDescriptionKey: "云信没有返回有效的聊天室地址"])
    }
    return (host, port)
  }

  private static func extractOnlineMemberNum(_ buffer: Data, depth: Int) -> Int? {
    guard !buffer.isEmpty, depth <= 4, let props = NimProtocol.decodeRawProperties(buffer) else {
      return nil
    }
    if let value = props[101],
       let text = String(data: value, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines),
       !text.isEmpty, text.count <= 10, text.allSatisfy({ $0.isNumber }),
       let num = Int(text)
    {
      return num
    }
    for (_, val) in props {
      if let nested = extractOnlineMemberNum(val, depth: depth + 1) {
        return nested
      }
    }
    return nil
  }
}
