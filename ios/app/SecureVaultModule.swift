import CryptoKit
import Foundation
import React
import Security

@objc(SecureVault)
final class SecureVaultModule: NSObject {
  private static let keychainService = "com.yk1z.yayamsg.securevault"
  private static let keychainAccount = "yaya_credential_key_v1"
  private let lock = NSLock()

  @objc static func requiresMainQueueSetup() -> Bool {
    return false
  }

  private func loadOrCreateKey() throws -> SymmetricKey {
    lock.lock()
    defer { lock.unlock() }

    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: Self.keychainService,
      kSecAttrAccount as String: Self.keychainAccount,
      kSecReturnData as String: true,
      kSecMatchLimit as String: kSecMatchLimitOne,
    ]

    var item: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &item)
    if status == errSecSuccess, let data = item as? Data, data.count == 32 {
      return SymmetricKey(data: data)
    }

    let key = SymmetricKey(size: .bits256)
    let raw = key.withUnsafeBytes { Data($0) }

    let deleteQuery: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: Self.keychainService,
      kSecAttrAccount as String: Self.keychainAccount,
    ]
    SecItemDelete(deleteQuery as CFDictionary)

    let addQuery: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: Self.keychainService,
      kSecAttrAccount as String: Self.keychainAccount,
      kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
      kSecValueData as String: raw,
    ]
    let addStatus = SecItemAdd(addQuery as CFDictionary, nil)
    guard addStatus == errSecSuccess else {
      throw NSError(
        domain: "SecureVault",
        code: Int(addStatus),
        userInfo: [NSLocalizedDescriptionKey: "Keychain store failed (\(addStatus))"]
      )
    }
    return key
  }

  @objc(encrypt:resolver:rejecter:)
  func encrypt(
    _ plain: String?,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    do {
      let key = try loadOrCreateKey()
      let data = Data((plain ?? "").utf8)
      let sealed = try AES.GCM.seal(data, using: key)
      let nonceData = Data(sealed.nonce)
      var out = Data(capacity: 1 + nonceData.count + sealed.ciphertext.count + sealed.tag.count)
      out.append(UInt8(nonceData.count & 0xFF))
      out.append(nonceData)
      out.append(sealed.ciphertext)
      out.append(sealed.tag)
      resolve(out.base64EncodedString())
    } catch {
      reject("EENCRYPT", error.localizedDescription, error)
    }
  }

  @objc(decrypt:resolver:rejecter:)
  func decrypt(
    _ payload: String?,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    guard let payload, !payload.isEmpty, let all = Data(base64Encoded: payload), all.count >= 2 else {
      resolve(NSNull())
      return
    }
    do {
      let ivLen = Int(all[0])
      guard ivLen > 0, all.count >= 1 + ivLen + 16 else {
        resolve(NSNull())
        return
      }
      let nonceData = all.subdata(in: 1..<(1 + ivLen))
      let cipherAndTag = all.subdata(in: (1 + ivLen)..<all.count)
      let tagLen = 16
      let ciphertext = cipherAndTag.subdata(in: 0..<(cipherAndTag.count - tagLen))
      let tag = cipherAndTag.subdata(in: (cipherAndTag.count - tagLen)..<cipherAndTag.count)

      let key = try loadOrCreateKey()
      let nonce = try AES.GCM.Nonce(data: nonceData)
      let box = try AES.GCM.SealedBox(nonce: nonce, ciphertext: ciphertext, tag: tag)
      let plainData = try AES.GCM.open(box, using: key)
      resolve(String(data: plainData, encoding: .utf8) ?? "")
    } catch {
      resolve(NSNull())
    }
  }
}
