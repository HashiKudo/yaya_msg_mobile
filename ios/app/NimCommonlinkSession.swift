import Darwin
import Foundation
import Network

/// Synchronous blocking TCP socket wrapper backed by Apple's Network.framework (`NWConnection`).
final class BlockingTcpSocket {
  private let connection: NWConnection
  private let queue: DispatchQueue
  private let lock = NSLock()
  private var closed = false
  private var readQueue: [Data] = []
  private var readError: Error?
  private var readEOF = false
  private let readSem = DispatchSemaphore(value: 0)

  init(host: String, port: Int, label: String) throws {
    guard let nwPort = NWEndpoint.Port(rawValue: UInt16(clamping: port)) else {
      throw NSError(domain: "NimSocket", code: -1, userInfo: [NSLocalizedDescriptionKey: "无效端口 \(port)"])
    }
    let tcpOptions = NWProtocolTCP.Options()
    tcpOptions.noDelay = true
    tcpOptions.enableKeepalive = true
    tcpOptions.connectionTimeout = 12
    let params = NWParameters(tls: nil, tcp: tcpOptions)
    let nwHost = NWEndpoint.Host(host)
    self.queue = DispatchQueue(label: "com.yk1z.yayamsg.nim.nw.\(label)", qos: .userInitiated)
    self.connection = NWConnection(host: nwHost, port: nwPort, using: params)
  }

  func connect(timeoutSec: TimeInterval) throws {
    let readySem = DispatchSemaphore(value: 0)
    var connectError: Error?
    var finished = false
    let stateLock = NSLock()

    connection.stateUpdateHandler = { [weak self] state in
      switch state {
      case .ready:
        stateLock.lock()
        let first = !finished
        finished = true
        stateLock.unlock()
        if first { readySem.signal() }
      case .failed(let err):
        stateLock.lock()
        let first = !finished
        finished = true
        connectError = err
        stateLock.unlock()
        if first {
          readySem.signal()
        } else {
          self?.signalReadError(err)
        }
      case .cancelled:
        stateLock.lock()
        let first = !finished
        finished = true
        connectError = NSError(domain: "NimSocket", code: -2, userInfo: [NSLocalizedDescriptionKey: "连接已取消"])
        stateLock.unlock()
        if first {
          readySem.signal()
        } else {
          self?.signalEOF()
        }
      default:
        break
      }
    }

    connection.start(queue: queue)
    if readySem.wait(timeout: .now() + timeoutSec) == .timedOut {
      close()
      throw NSError(domain: "NimSocket", code: -3, userInfo: [NSLocalizedDescriptionKey: "TCP 连接超时"])
    }
    if let err = connectError {
      close()
      throw err
    }
    scheduleReceive()
  }

  private func scheduleReceive() {
    connection.receive(minimumIncompleteLength: 1, maximumLength: 8192) { [weak self] data, _, isComplete, error in
      guard let self else { return }
      if let data, !data.isEmpty {
        self.lock.lock()
        self.readQueue.append(data)
        self.lock.unlock()
        self.readSem.signal()
      }
      if let error {
        self.signalReadError(error)
        return
      }
      if isComplete {
        self.signalEOF()
        return
      }
      self.lock.lock()
      let stillOpen = !self.closed
      self.lock.unlock()
      if stillOpen {
        self.scheduleReceive()
      }
    }
  }

  private func signalReadError(_ error: Error) {
    lock.lock()
    if readError == nil { readError = error }
    lock.unlock()
    readSem.signal()
  }

  private func signalEOF() {
    lock.lock()
    readEOF = true
    lock.unlock()
    readSem.signal()
  }

  func write(_ data: Data) throws {
    guard !data.isEmpty else { return }
    let sem = DispatchSemaphore(value: 0)
    var sendErr: Error?
    connection.send(content: data, completion: .contentProcessed { err in
      sendErr = err
      sem.signal()
    })
    if sem.wait(timeout: .now() + 10.0) == .timedOut {
      throw NSError(domain: "NimSocket", code: -4, userInfo: [NSLocalizedDescriptionKey: "发送超时"])
    }
    if let err = sendErr {
      throw err
    }
  }

  /// Returns `Data` if bytes arrived, empty `Data()` on timeout, or `nil` on EOF.
  func read(timeoutSec: TimeInterval) throws -> Data? {
    lock.lock()
    if !readQueue.isEmpty {
      let chunk = readQueue.removeFirst()
      lock.unlock()
      return chunk
    }
    if let err = readError {
      lock.unlock()
      throw err
    }
    if readEOF || closed {
      lock.unlock()
      return nil
    }
    lock.unlock()

    let waitRes = readSem.wait(timeout: .now() + timeoutSec)
    if waitRes == .timedOut {
      return Data()
    }

    lock.lock()
    if !readQueue.isEmpty {
      let chunk = readQueue.removeFirst()
      lock.unlock()
      return chunk
    }
    if let err = readError {
      lock.unlock()
      throw err
    }
    let eof = readEOF || closed
    lock.unlock()
    return eof ? nil : Data()
  }

  func close() {
    lock.lock()
    if closed {
      lock.unlock()
      return
    }
    closed = true
    readEOF = true
    lock.unlock()
    connection.cancel()
    readSem.signal()
  }
}

final class NimCommonlinkSession {
  private struct PendingRequest {
    let deadline: TimeInterval
    let resolve: (NimProtocol.Packet) -> Void
    let reject: (Error) -> Void
  }

  private let host: String
  private let port: Int
  private let loginPacket: Data
  private let loginServiceId: Int
  private let loginCommandId: Int
  private let tag: String
  private let onConnected: () -> Void
  private let onPacket: (NimProtocol.Packet) -> Void
  private let onStatus: (String, String?) -> Void
  private let embedLoginInHandshake: Bool
  private let endpoints: [(String, Int)]

  private let lock = NSLock()
  private var stopped = true
  private var loggedIn = false
  private var serial = 1
  private var socket: BlockingTcpSocket?
  private var encryptor: NimProtocol.Rc4Stream?
  private var decryptor: NimProtocol.Rc4Stream?
  private var pending: [Int: PendingRequest] = [:]
  private var worker: Thread?
  private var reconnectAttempt = 0

  var connected: Bool {
    lock.lock()
    defer { lock.unlock() }
    return loggedIn
  }

  init(
    host: String,
    port: Int,
    loginPacket: Data,
    loginServiceId: Int,
    loginCommandId: Int,
    tag: String,
    onConnected: @escaping () -> Void,
    onPacket: @escaping (NimProtocol.Packet) -> Void,
    onStatus: @escaping (String, String?) -> Void,
    embedLoginInHandshake: Bool = true,
    endpoints: [(String, Int)] = []
  ) {
    self.host = host
    self.port = port
    self.loginPacket = loginPacket
    self.loginServiceId = loginServiceId
    self.loginCommandId = loginCommandId
    self.tag = tag
    self.onConnected = onConnected
    self.onPacket = onPacket
    self.onStatus = onStatus
    self.embedLoginInHandshake = embedLoginInHandshake
    self.endpoints = endpoints.isEmpty ? [(host, port)] : endpoints
  }

  private func post(_ block: @escaping () -> Void) {
    DispatchQueue.main.async(execute: block)
  }

  private func nextSerialLocked() -> Int {
    let value = serial
    serial = value >= 32767 ? 1 : value + 1
    return value
  }

  func connect() {
    lock.lock()
    if !stopped {
      lock.unlock()
      return
    }
    stopped = false
    reconnectAttempt = 0
    lock.unlock()

    let t = Thread { [weak self] in
      self?.runLoop()
    }
    t.name = "nim-session-\(tag)"
    worker = t
    t.start()
  }

  func destroy() {
    lock.lock()
    stopped = true
    loggedIn = false
    let sock = socket
    socket = nil
    worker = nil
    lock.unlock()
    sock?.close()
    rejectPending(NSError(domain: "NimCommonlink", code: -1, userInfo: [NSLocalizedDescriptionKey: "云信连接已关闭"]))
  }

  func request(
    serviceId: Int,
    commandId: Int,
    body: Data,
    timeoutSec: TimeInterval = 12.0
  ) throws -> NimProtocol.Packet {
    let packetSerial: Int
    let encrypted: Data
    let sock: BlockingTcpSocket

    lock.lock()
    guard loggedIn, let activeSock = socket, let enc = encryptor else {
      lock.unlock()
      throw NSError(domain: "NimCommonlink", code: -2, userInfo: [NSLocalizedDescriptionKey: "云信连接尚未就绪"])
    }
    sock = activeSock
    packetSerial = nextSerialLocked()
    let packet = NimProtocol.makePacket(serviceId: serviceId, commandId: commandId, serial: packetSerial, body: body)
    encrypted = enc.apply(packet)

    let sem = DispatchSemaphore(value: 0)
    var result: NimProtocol.Packet?
    var failure: Error?
    pending[packetSerial] = PendingRequest(
      deadline: Date().timeIntervalSince1970 + timeoutSec,
      resolve: { p in
        result = p
        sem.signal()
      },
      reject: { e in
        failure = e
        sem.signal()
      }
    )
    lock.unlock()

    do {
      try sock.write(encrypted)
    } catch {
      lock.lock()
      pending.removeValue(forKey: packetSerial)
      lock.unlock()
      throw error
    }

    if sem.wait(timeout: .now() + timeoutSec + 0.5) == .timedOut {
      lock.lock()
      pending.removeValue(forKey: packetSerial)
      lock.unlock()
      throw NSError(
        domain: "NimCommonlink",
        code: -3,
        userInfo: [NSLocalizedDescriptionKey: "\(tag) 请求超时（\(serviceId)/\(commandId)）"]
      )
    }
    if let err = failure { throw err }
    guard let packetResult = result else {
      throw NSError(
        domain: "NimCommonlink",
        code: -4,
        userInfo: [NSLocalizedDescriptionKey: "\(tag) 请求无应答（\(serviceId)/\(commandId)）"]
      )
    }
    return packetResult
  }

  private func rejectPending(_ error: Error) {
    lock.lock()
    let snapshot = Array(pending.values)
    pending.removeAll()
    lock.unlock()
    for p in snapshot {
      p.reject(error)
    }
  }

  private func isStopped() -> Bool {
    lock.lock()
    defer { lock.unlock() }
    return stopped
  }

  private func buildTargets() -> [(String, Int)] {
    var ordered: [(String, Int)] = []
    var seen = Set<String>()
    func addUnique(_ h: String, _ p: Int) {
      let key = "\(h):\(p)"
      if !h.isEmpty && (1...65535).contains(p) && !seen.contains(key) {
        seen.insert(key)
        ordered.append((h, p))
      }
    }
    for (epHost, epPort) in endpoints {
      let sysIp = Self.resolveSystemIpv4(epHost)
      let synthetic = !sysIp.isEmpty && NimProtocol.isSyntheticOrBogonIpv4(sysIp)
      if synthetic || sysIp.isEmpty {
        if let realIp = NimProtocol.resolveRealIpv4(epHost), !realIp.isEmpty {
          addUnique(realIp, epPort)
        }
        addUnique(epHost, epPort)
      } else {
        addUnique(epHost, epPort)
        if let realIp = NimProtocol.resolveRealIpv4(epHost), !realIp.isEmpty, realIp != sysIp {
          addUnique(realIp, epPort)
        }
      }
    }
    return ordered
  }

  private static func resolveSystemIpv4(_ host: String) -> String {
    if NimProtocol.isIpv4Literal(host) { return host }
    var hints = addrinfo(
      ai_flags: 0,
      ai_family: AF_INET,
      ai_socktype: SOCK_STREAM,
      ai_protocol: 0,
      ai_addrlen: 0,
      ai_canonname: nil,
      ai_addr: nil,
      ai_next: nil
    )
    var res: UnsafeMutablePointer<addrinfo>?
    guard getaddrinfo(host, nil, &hints, &res) == 0, let first = res else { return "" }
    defer { freeaddrinfo(res) }
    var ipBuf = [CChar](repeating: 0, count: Int(INET_ADDRSTRLEN))
    if let sa = first.pointee.ai_addr {
      var addrIn = sa.withMemoryRebound(to: sockaddr_in.self, capacity: 1) { $0.pointee.sin_addr }
      if inet_ntop(AF_INET, &addrIn, &ipBuf, socklen_t(INET_ADDRSTRLEN)) != nil {
        return String(cString: ipBuf)
      }
    }
    return ""
  }

  private func runLoop() {
    while !isStopped() {
      let targets = buildTargets()
      var roundError: Error?
      var hadSession = false

      for (idx, target) in targets.enumerated() {
        if isStopped() { break }
        lock.lock()
        loggedIn = false
        lock.unlock()
        do {
          if idx == 0 { post { self.onStatus("connecting", nil) } }
          let established = try openConnection(targetHost: target.0, targetPort: target.1)
          if established { hadSession = true }
          roundError = nil
          break
        } catch {
          lock.lock()
          let wasLoggedIn = loggedIn
          loggedIn = false
          lock.unlock()
          roundError = error
          if isStopped() { break }
          if wasLoggedIn {
            hadSession = true
            break
          }
        }
      }

      if isStopped() { break }
      lock.lock()
      loggedIn = false
      lock.unlock()

      if let err = roundError {
        let msg = "\(tag): \(err.localizedDescription)"
        post { self.onStatus("error", msg) }
      }
      rejectPending(NSError(domain: "NimCommonlink", code: -5, userInfo: [NSLocalizedDescriptionKey: "\(tag) 连接已断开"]))
      post { self.onStatus("reconnecting", nil) }

      if hadSession { reconnectAttempt = 0 }
      let delaySec = min(30.0, pow(2.0, Double(min(reconnectAttempt, 5))))
      reconnectAttempt += 1
      var slept = 0.0
      while slept < delaySec && !isStopped() {
        Thread.sleep(forTimeInterval: 0.2)
        slept += 0.2
      }
    }
    post { self.onStatus("disconnected", nil) }
  }

  private func openConnection(targetHost: String, targetPort: Int) throws -> Bool {
    let rc4Key = NimProtocol.randomBytes(16)
    let handshake = try makeHandshake(rc4Key: rc4Key)
    let enc = NimProtocol.Rc4Stream(key: rc4Key)
    let dec = NimProtocol.Rc4Stream(key: rc4Key)
    var becameLoggedIn = false

    let sock = try BlockingTcpSocket(host: targetHost, port: targetPort, label: tag)
    defer {
      sock.close()
      lock.lock()
      if socket === sock { socket = nil }
      lock.unlock()
    }

    try sock.connect(timeoutSec: 12.0)
    if isStopped() { return false }

    lock.lock()
    socket = sock
    encryptor = enc
    decryptor = dec
    lock.unlock()

    try sock.write(handshake)

    var buffer = Data()
    var loginSent = false
    var lastHeartbeat = Date().timeIntervalSince1970

    while !isStopped() {
      let now = Date().timeIntervalSince1970
      if connected && now - lastHeartbeat >= 15.0 {
        lastHeartbeat = now
        lock.lock()
        let hb = enc.apply(NimProtocol.makePacket(serviceId: 1, commandId: 2, serial: nextSerialLocked()))
        lock.unlock()
        try sock.write(hb)
      }

      var timedOut: [PendingRequest] = []
      lock.lock()
      for (k, v) in pending where v.deadline < now {
        timedOut.append(v)
        pending.removeValue(forKey: k)
      }
      lock.unlock()
      for req in timedOut {
        req.reject(NSError(domain: "NimCommonlink", code: -6, userInfo: [NSLocalizedDescriptionKey: "\(tag) 请求超时"]))
      }

      guard let chunk = try sock.read(timeoutSec: 1.0) else {
        throw NSError(domain: "NimCommonlink", code: -7, userInfo: [NSLocalizedDescriptionKey: "\(tag) 连接已断开"])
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
            throw NSError(domain: "NimCommonlink", code: packet.resultCode, userInfo: [NSLocalizedDescriptionKey: "\(tag) 握手失败：\(packet.resultCode)"])
          }
          if !loginSent {
            loginSent = true
            lock.lock()
            let encryptedLogin = enc.apply(loginPacket)
            lock.unlock()
            try sock.write(encryptedLogin)
          }
        } else if packet.serviceId == loginServiceId && packet.commandId == loginCommandId {
          if packet.resultCode != 200 {
            throw NSError(domain: "NimCommonlink", code: packet.resultCode, userInfo: [NSLocalizedDescriptionKey: "\(tag) 登录失败：\(packet.resultCode)"])
          }
          lock.lock()
          let was = loggedIn
          loggedIn = true
          lock.unlock()
          if !was {
            becameLoggedIn = true
            reconnectAttempt = 0
            post { self.onConnected() }
          }
        } else {
          lock.lock()
          let waiting = pending.removeValue(forKey: packet.serial)
          lock.unlock()
          if let waiting {
            waiting.resolve(packet)
            continue
          }
          let pkt = packet
          post { self.onPacket(pkt) }
        }
      }
    }
    return becameLoggedIn
  }

  private func makeHandshake(rc4Key: Data) throws -> Data {
    var payload = NimProtocol.encodeBytes(rc4Key)
    if embedLoginInHandshake {
      payload.append(loginPacket)
    }
    var body = NimProtocol.littleEndianInt32(NimProtocol.rsaKeyVersion)
    body.append(try NimProtocol.encryptHandshakePayload(payload))
    return NimProtocol.makePacket(serviceId: 1, commandId: 1, serial: 0, body: body)
  }
}
