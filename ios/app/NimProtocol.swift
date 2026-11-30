import Foundation
import Security
import zlib

enum NimProtocol {
  static let androidSdkVersion = 92110
  static let androidSdkHumanVersion = "9.21.10"
  static let androidUserAgent = "Native/9.21.10.14184"
  static let appVersionField = "8.0.0"
  static let androidPackageName = "com.seine48.app"
  static let rsaKeyVersion = 0

  private static let rsaPublicKeyB64 =
    "MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQCBxLuL8+xpQSddSnSvPkvNOHdcr5Euqw+kkOSzO/buDMheCfFILRC/v5+nv8BsL7/YZWVpDA8sIBTxfNRqSCu0uLjlbJqT/sMnPT1xxdQrkb1HSnuSyTbZbqaInQ13tBE2SfcAhsQZJJ1hKQSE2QyKOMxQPhP583qcsIhDbdExvwIDAQAB"

  private static let publicKey: SecKey? = {
    guard let spkiDer = Data(base64Encoded: rsaPublicKeyB64) else { return nil }
    let attrs: [String: Any] = [
      kSecAttrKeyType as String: kSecAttrKeyTypeRSA,
      kSecAttrKeyClass as String: kSecAttrKeyClassPublic,
      kSecAttrKeySizeInBits as String: 1024,
    ]
    var err: Unmanaged<CFError>?
    if let key = SecKeyCreateWithData(spkiDer as CFData, attrs as CFDictionary, &err) {
      return key
    }
    // Strip 24-byte ASN.1 SubjectPublicKeyInfo header to obtain raw PKCS#1 RSAPublicKey.
    if spkiDer.count > 24 {
      let pkcs1 = spkiDer.subdata(in: 24..<spkiDer.count)
      err = nil
      if let key = SecKeyCreateWithData(pkcs1 as CFData, attrs as CFDictionary, &err) {
        return key
      }
    }
    return nil
  }()

  struct Varint {
    let value: Int
    let size: Int
  }

  struct Packet {
    let serviceId: Int
    let commandId: Int
    let serial: Int
    let resultCode: Int
    let body: Data
    let frameSize: Int
  }

  static func encodeVarint(_ value: Int64) -> Data {
    var v = UInt64(bitPattern: value)
    var out = Data()
    out.reserveCapacity(5)
    repeat {
      var byte = UInt8(v & 0x7F)
      v >>= 7
      if v != 0 { byte |= 0x80 }
      out.append(byte)
    } while v != 0
    return out
  }

  static func readVarint(_ buffer: Data, offset: Int = 0, length: Int? = nil) -> Varint? {
    let limit = min(buffer.count, length ?? buffer.count)
    guard offset >= 0, limit > offset, offset < buffer.count else { return nil }
    var value: UInt64 = 0
    var shift: UInt64 = 0
    var index = offset
    let end = min(limit, offset + 5)
    while index < end {
      let byte = buffer[index]
      value |= UInt64(byte & 0x7F) << shift
      if (byte & 0x80) == 0 {
        if value > UInt64(Int32.max) { return nil }
        return Varint(value: Int(value), size: index - offset + 1)
      }
      shift += 7
      index += 1
    }
    return nil
  }

  static func encodeBytes(_ value: Data) -> Data {
    var out = encodeVarint(Int64(value.count))
    out.append(value)
    return out
  }

  static func encodeBytes(_ value: String) -> Data {
    return encodeBytes(Data(value.utf8))
  }

  static func encodeProperties(_ input: [Int: CustomStringConvertible?]) -> Data {
    let entries: [(Int, String)] = input
      .compactMap { (k, v) in
        guard let v else { return nil }
        let s = v.description
        return s.isEmpty ? nil : (k, s)
      }
      .sorted { $0.0 < $1.0 }
    var out = encodeVarint(Int64(entries.count))
    for (k, v) in entries {
      out.append(encodeVarint(Int64(k)))
      out.append(encodeBytes(v))
    }
    return out
  }

  static func decodeProperties(_ buffer: Data) -> [Int: String] {
    var props: [Int: String] = [:]
    guard let count = readVarint(buffer, offset: 0, length: buffer.count) else { return props }
    guard count.value >= 0, count.value <= 4096 else { return props }
    var offset = count.size
    for _ in 0..<count.value {
      guard let key = readVarint(buffer, offset: offset, length: buffer.count), key.value >= 0 else {
        break
      }
      offset += key.size
      guard let len = readVarint(buffer, offset: offset, length: buffer.count) else { break }
      offset += len.size
      guard len.value >= 0, len.value <= buffer.count, offset <= buffer.count - len.value else {
        break
      }
      let slice = buffer.subdata(in: offset..<(offset + len.value))
      props[key.value] = String(data: slice, encoding: .utf8) ?? ""
      offset += len.value
    }
    return props
  }

  static func decodeRawProperties(_ buffer: Data) -> [Int: Data]? {
    var props: [Int: Data] = [:]
    guard let count = readVarint(buffer, offset: 0, length: buffer.count) else { return nil }
    guard count.value >= 0, count.value <= 1024 else { return nil }
    var offset = count.size
    for _ in 0..<count.value {
      guard let key = readVarint(buffer, offset: offset, length: buffer.count) else { return nil }
      offset += key.size
      guard let len = readVarint(buffer, offset: offset, length: buffer.count) else { return nil }
      offset += len.size
      guard len.value >= 0, offset + len.value <= buffer.count else { return nil }
      props[key.value] = buffer.subdata(in: offset..<(offset + len.value))
      offset += len.value
    }
    return props
  }

  static func makePacket(
    serviceId: Int,
    commandId: Int,
    serial: Int,
    body: Data = Data(),
    tag: Int = 0
  ) -> Data {
    var payload = Data(capacity: 5 + body.count)
    payload.append(UInt8(serviceId & 0xFF))
    payload.append(UInt8(commandId & 0xFF))
    payload.append(UInt8(serial & 0xFF))
    payload.append(UInt8((serial >> 8) & 0xFF))
    payload.append(UInt8(tag & 0xFF))
    payload.append(body)
    var packet = encodeVarint(Int64(payload.count))
    packet.append(payload)
    return packet
  }

  static func decodePacket(_ raw: Data, embedded: Bool = false) -> Packet? {
    guard let frameLength = readVarint(raw, offset: 0, length: raw.count), frameLength.value >= 0 else {
      return nil
    }
    if !embedded {
      guard frameLength.value >= 5, frameLength.value <= raw.count - frameLength.size else { return nil }
    } else {
      guard raw.count - frameLength.size >= 5 else { return nil }
    }

    var offset = frameLength.size
    let serviceId = Int(raw[offset])
    let commandId = Int(raw[offset + 1])
    let serial = Int(raw[offset + 2]) | (Int(raw[offset + 3]) << 8)
    let tag = Int(raw[offset + 4])
    offset += 5

    var resultCode = 200
    if (tag & 2) != 0 {
      guard offset + 2 <= raw.count else { return nil }
      resultCode = Int(raw[offset]) | (Int(raw[offset + 1]) << 8)
      offset += 2
    }

    let declaredEnd = (frameLength.value > raw.count - frameLength.size)
      ? raw.count
      : (frameLength.size + frameLength.value)
    let packetEnd = embedded ? raw.count : min(raw.count, declaredEnd)
    guard offset <= packetEnd else { return nil }

    var body = raw.subdata(in: offset..<packetEnd)
    if (tag & 1) != 0 {
      guard body.count >= 4 else { return nil }
      let expected = Int(body[0]) | (Int(body[1]) << 8) | (Int(body[2]) << 16) | (Int(body[3]) << 24)
      guard let inflated = inflateZlib(body.subdata(in: 4..<body.count)), inflated.count == expected else {
        return nil
      }
      body = inflated
    }

    return Packet(
      serviceId: serviceId,
      commandId: commandId,
      serial: serial,
      resultCode: resultCode,
      body: body,
      frameSize: declaredEnd
    )
  }

  static func inflateZlib(_ data: Data) -> Data? {
    guard !data.isEmpty else { return Data() }
    let maxOutput = 8 * 1024 * 1024
    var stream = z_stream()
    let initStatus = inflateInit_(&stream, ZLIB_VERSION, Int32(MemoryLayout<z_stream>.size))
    guard initStatus == Z_OK else { return nil }
    defer { inflateEnd(&stream) }

    var out = Data()
    out.reserveCapacity(min(maxOutput, max(64, data.count * 4)))
    var chunk = [UInt8](repeating: 0, count: 4096)

    let ok: Bool = data.withUnsafeBytes { rawBuf in
      guard let base = rawBuf.bindMemory(to: Bytef.self).baseAddress else { return false }
      stream.next_in = UnsafeMutablePointer<Bytef>(mutating: base)
      stream.avail_in = uInt(data.count)

      while true {
        let status: Int32 = chunk.withUnsafeMutableBytes { outBuf in
          stream.next_out = outBuf.bindMemory(to: Bytef.self).baseAddress
          stream.avail_out = uInt(outBuf.count)
          return inflate(&stream, Z_NO_FLUSH)
        }
        let produced = chunk.count - Int(stream.avail_out)
        if produced > 0 {
          if out.count + produced > maxOutput { return false }
          out.append(chunk, count: produced)
        }
        if status == Z_STREAM_END {
          return true
        }
        if status != Z_OK {
          return false
        }
        if stream.avail_in == 0 && produced == 0 {
          return true
        }
      }
    }
    return ok ? out : nil
  }

  final class Rc4Stream {
    private var state = Array(0..<256)
    private var x = 0
    private var y = 0

    init(key: Data) {
      precondition(!key.isEmpty, "RC4 key cannot be empty")
      let keyBytes = [UInt8](key)
      var cursor = 0
      for i in 0..<256 {
        cursor = (cursor + state[i] + Int(keyBytes[i % keyBytes.count])) & 0xFF
        state.swapAt(i, cursor)
      }
    }

    func apply(_ input: Data) -> Data {
      var out = Data(count: input.count)
      out.withUnsafeMutableBytes { outRaw in
        input.withUnsafeBytes { inRaw in
          let inBytes = inRaw.bindMemory(to: UInt8.self)
          let outBytes = outRaw.bindMemory(to: UInt8.self)
          for i in 0..<input.count {
            x = (x + 1) & 0xFF
            y = (y + state[x]) & 0xFF
            state.swapAt(x, y)
            let k = state[(state[x] + state[y]) & 0xFF]
            outBytes[i] = inBytes[i] ^ UInt8(k & 0xFF)
          }
        }
      }
      return out
    }
  }

  static func encryptHandshakePayload(_ payload: Data) throws -> Data {
    guard let key = publicKey else {
      throw NSError(domain: "NimProtocol", code: -1, userInfo: [NSLocalizedDescriptionKey: "RSA 公钥初始化失败"])
    }
    var out = Data()
    var offset = 0
    while offset < payload.count {
      let size = min(117, payload.count - offset)
      let slice = payload.subdata(in: offset..<(offset + size))
      var err: Unmanaged<CFError>?
      guard let encrypted = SecKeyCreateEncryptedData(
        key,
        .rsaEncryptionPKCS1,
        slice as CFData,
        &err
      ) as Data? else {
        throw err?.takeRetainedValue() ?? NSError(
          domain: "NimProtocol",
          code: -2,
          userInfo: [NSLocalizedDescriptionKey: "RSA 加密失败"]
        )
      }
      out.append(encrypted)
      offset += size
    }
    return out
  }

  static func littleEndianInt32(_ value: Int) -> Data {
    let u = UInt32(bitPattern: Int32(truncatingIfNeeded: value))
    return Data([
      UInt8(u & 0xFF),
      UInt8((u >> 8) & 0xFF),
      UInt8((u >> 16) & 0xFF),
      UInt8((u >> 24) & 0xFF),
    ])
  }

  static func littleEndianInt64(_ value: Int64) -> Data {
    let u = UInt64(bitPattern: value)
    var out = Data(capacity: 8)
    for idx in 0..<8 {
      out.append(UInt8((u >> (idx * 8)) & 0xFF))
    }
    return out
  }

  static func randomBytes(_ count: Int) -> Data {
    var bytes = Data(count: count)
    bytes.withUnsafeMutableBytes { raw in
      if let ptr = raw.baseAddress {
        _ = SecRandomCopyBytes(kSecRandomDefault, count, ptr)
      }
    }
    return bytes
  }

  // MARK: - DoH IPv4 Fallback

  private static let dohLock = NSLock()
  private static var dohCache: [String: (ip: String, expiresAt: TimeInterval)] = [:]
  private static let dohTtl: TimeInterval = 5 * 60

  static func isIpv4Literal(_ host: String) -> Bool {
    let parts = host.trimmingCharacters(in: .whitespacesAndNewlines).split(separator: ".")
    guard parts.count == 4 else { return false }
    return parts.allSatisfy { p in
      guard let n = Int(p) else { return false }
      return n >= 0 && n <= 255
    }
  }

  static func isSyntheticOrBogonIpv4(_ ip: String) -> Bool {
    let parts = ip.trimmingCharacters(in: .whitespacesAndNewlines).split(separator: ".")
    guard parts.count == 4,
          let a = Int(parts[0]), let b = Int(parts[1]),
          let c = Int(parts[2]), let d = Int(parts[3]),
          (0...255).contains(a), (0...255).contains(b),
          (0...255).contains(c), (0...255).contains(d)
    else { return false }
    return a == 0 ||
      a == 10 ||
      a == 28 ||
      a == 127 ||
      (a == 100 && (64...127).contains(b)) ||
      (a == 169 && b == 254) ||
      (a == 172 && (16...31).contains(b)) ||
      (a == 192 && b == 168) ||
      (a == 198 && (b == 18 || b == 19)) ||
      a >= 224
  }

  static func resolveRealIpv4(_ host: String) -> String? {
    let trimmed = host.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.isEmpty { return nil }
    if isIpv4Literal(trimmed) { return trimmed }

    let now = Date().timeIntervalSince1970
    dohLock.lock()
    if let hit = dohCache[trimmed], now < hit.expiresAt {
      dohLock.unlock()
      return hit.ip
    }
    dohLock.unlock()

    let urls = [
      "https://dns.alidns.com/resolve?name=\(trimmed)&type=1",
      "https://doh.pub/dns-query?name=\(trimmed)&type=1",
    ]
    for rawUrl in urls {
      guard let url = URL(string: rawUrl) else { continue }
      var req = URLRequest(url: url, timeoutInterval: 4.0)
      req.setValue("application/dns-json", forHTTPHeaderField: "Accept")
      guard let data = syncHttpGet(request: req, timeout: 4.5),
            let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
            let answers = json["Answer"] as? [[String: Any]]
      else { continue }
      for ans in answers {
        guard (ans["type"] as? NSNumber)?.intValue == 1,
              let ip = (ans["data"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
              isIpv4Literal(ip),
              !isSyntheticOrBogonIpv4(ip)
        else { continue }
        dohLock.lock()
        dohCache[trimmed] = (ip, now + dohTtl)
        dohLock.unlock()
        return ip
      }
    }
    return nil
  }

  static func syncHttpGet(request: URLRequest, timeout: TimeInterval = 15.0) -> Data? {
    let sem = DispatchSemaphore(value: 0)
    var outData: Data?
    let task = URLSession.shared.dataTask(with: request) { data, _, _ in
      outData = data
      sem.signal()
    }
    task.resume()
    if sem.wait(timeout: .now() + timeout) == .timedOut {
      task.cancel()
      return nil
    }
    return outData
  }
}
