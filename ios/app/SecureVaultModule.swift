import CryptoKit
import Foundation
import JavaScriptCore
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

/// Off-main-thread JavaScriptCore WebAssembly signer for Pocket48 `pa` tokens.
/// Runs WebAssembly compilation & signing on a dedicated background queue with zero
/// WKWebView / GPUProcess / NetworkProcess / SafeBrowsing main-thread stalls.
@objc(NativeWasmSigner)
final class NativeWasmSignerModule: NSObject {
  private let queue = DispatchQueue(label: "com.yk1z.yayamsg.wasmsigner", qos: .userInitiated)
  private var vm: JSVirtualMachine?
  private var context: JSContext?
  private var initializedSha256: String?

  @objc static func requiresMainQueueSetup() -> Bool {
    return false
  }

  private func ensureContext(
    wasmBase64: String,
    glueSource: String,
    expectedSha256: String
  ) throws -> JSContext {
    if let existing = context, initializedSha256 == expectedSha256 {
      return existing
    }

    guard let wasmData = Data(base64Encoded: wasmBase64, options: .ignoreUnknownCharacters),
          !wasmData.isEmpty else {
      throw NSError(
        domain: "NativeWasmSigner",
        code: 1,
        userInfo: [NSLocalizedDescriptionKey: "无效的 wasmBase64 数据"]
      )
    }

    let digest = SHA256.hash(data: wasmData)
    let actualSha = digest.map { String(format: "%02x", $0) }.joined()
    if !expectedSha256.isEmpty && actualSha.lowercased() != expectedSha256.lowercased() {
      throw NSError(
        domain: "NativeWasmSigner",
        code: 2,
        userInfo: [NSLocalizedDescriptionKey: "内联 wasmBase64 完整性校验失败"]
      )
    }

    guard let newVM = JSVirtualMachine(), let ctx = JSContext(virtualMachine: newVM) else {
      throw NSError(
        domain: "NativeWasmSigner",
        code: 3,
        userInfo: [NSLocalizedDescriptionKey: "无法创建 JavaScriptCore 上下文"]
      )
    }

    var lastException: String?
    ctx.exceptionHandler = { _, exc in
      lastException = exc?.toString() ?? "Unknown JSContext exception"
    }

    let fillRandom: @convention(block) (Int) -> [Int] = { count in
      let n = max(0, min(count, 65536))
      var bytes = [UInt8](repeating: 0, count: n)
      if n > 0 {
        _ = SecRandomCopyBytes(kSecRandomDefault, n, &bytes)
      }
      return bytes.map { Int($0) }
    }
    ctx.setObject(fillRandom, forKeyedSubscript: "__nativeRandomBytes" as NSString)

    let wasmByteArray: [Int] = wasmData.map { Int($0) }
    ctx.setObject(wasmByteArray, forKeyedSubscript: "__nativeWasmBytes" as NSString)

    let bootstrap = """
    var module = { require: function() { return undefined; } };
    if (typeof globalThis === 'undefined') { var globalThis = this; }
    if (typeof self === 'undefined') { var self = globalThis; }
    if (typeof window === 'undefined') { var window = globalThis; }
    if (typeof TextDecoder === 'undefined') {
      globalThis.TextDecoder = function TextDecoder() {};
      globalThis.TextDecoder.prototype.decode = function(arr) {
        if (!arr || !arr.length) return '';
        var out = '';
        var i = 0;
        var len = arr.length;
        while (i < len) {
          var c = arr[i++];
          if (c < 128) {
            out += String.fromCharCode(c);
          } else if (c > 191 && c < 224 && i < len) {
            out += String.fromCharCode(((c & 31) << 6) | (arr[i++] & 63));
          } else if (c > 223 && c < 240 && i + 1 < len) {
            out += String.fromCharCode(((c & 15) << 12) | ((arr[i++] & 63) << 6) | (arr[i++] & 63));
          } else if (i + 2 < len) {
            var cp = ((c & 7) << 18) | ((arr[i++] & 63) << 12) | ((arr[i++] & 63) << 6) | (arr[i++] & 63);
            cp -= 0x10000;
            out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
          }
        }
        return out;
      };
    }
    if (typeof crypto === 'undefined') {
      globalThis.crypto = {
        getRandomValues: function(typedArray) {
          var rnd = __nativeRandomBytes(typedArray.length);
          for (var i = 0; i < typedArray.length; i++) {
            typedArray[i] = rnd[i];
          }
          return typedArray;
        }
      };
    }
    """
    ctx.evaluateScript(bootstrap)
    if let err = lastException {
      throw NSError(domain: "NativeWasmSigner", code: 4, userInfo: [NSLocalizedDescriptionKey: err])
    }

    ctx.evaluateScript(glueSource)
    if let err = lastException {
      throw NSError(domain: "NativeWasmSigner", code: 5, userInfo: [NSLocalizedDescriptionKey: err])
    }

    ctx.evaluateScript("""
    (function() {
      var raw = __nativeWasmBytes;
      var bytes = new Uint8Array(raw.length);
      for (var i = 0; i < raw.length; i++) bytes[i] = raw[i];
      var mod = new WebAssembly.Module(bytes);
      var inst = new WebAssembly.Instance(mod, __wbg_get_imports());
      __wbg_finalize_init(inst, mod);
      __nativeWasmBytes = null;
    })();
    """)
    if let err = lastException {
      throw NSError(domain: "NativeWasmSigner", code: 6, userInfo: [NSLocalizedDescriptionKey: err])
    }

    self.vm = newVM
    self.context = ctx
    self.initializedSha256 = expectedSha256
    return ctx
  }

  @objc(generatePa:glueSource:expectedSha256:resolver:rejecter:)
  func generatePa(
    _ wasmBase64: String,
    glueSource: String,
    expectedSha256: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    queue.async { [weak self] in
      guard let self else {
        reject("E_DEALLOC", "NativeWasmSigner released", nil)
        return
      }
      do {
        let ctx = try self.ensureContext(
          wasmBase64: wasmBase64,
          glueSource: glueSource,
          expectedSha256: expectedSha256
        )
        var callError: String?
        ctx.exceptionHandler = { _, exc in
          callError = exc?.toString() ?? "Unknown signing error"
        }
        let val = ctx.evaluateScript("__x6c2adf8__()")
        if let err = callError {
          self.context = nil
          self.vm = nil
          self.initializedSha256 = nil
          reject("E_SIGN", err, nil)
          return
        }
        guard let pa = val?.toString(), !pa.isEmpty, pa != "undefined", pa != "null" else {
          self.context = nil
          self.vm = nil
          self.initializedSha256 = nil
          reject("E_EMPTY", "NativeWasmSigner 返回空签名", nil)
          return
        }
        resolve(pa)
      } catch {
        self.context = nil
        self.vm = nil
        self.initializedSha256 = nil
        reject("E_WASM", error.localizedDescription, error)
      }
    }
  }
}
