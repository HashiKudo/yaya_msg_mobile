import Foundation
import React

private final class NoRedirectDelegate: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession,
    task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest,
    completionHandler: @escaping (URLRequest?) -> Void
  ) {
    completionHandler(nil)
  }
}

@objc(BiliLoginModule)
final class BiliLoginModule: NSObject {
  private static let desktopUA =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36"

  private let redirectDelegate = NoRedirectDelegate()
  private lazy var session: URLSession = {
    let cfg = URLSessionConfiguration.ephemeral
    cfg.timeoutIntervalForRequest = 15
    cfg.timeoutIntervalForResource = 20
    cfg.httpShouldSetCookies = false
    cfg.httpCookieAcceptPolicy = .never
    return URLSession(configuration: cfg, delegate: redirectDelegate, delegateQueue: nil)
  }()

  @objc static func requiresMainQueueSetup() -> Bool {
    return false
  }

  private static func isAllowedTicketUrl(_ raw: String) -> URL? {
    guard let url = URL(string: raw),
          url.scheme?.lowercased() == "https",
          let host = url.host?.lowercased(),
          host == "passport.biligame.com" || host == "passport.bilibili.com"
    else {
      return nil
    }
    let path = url.path.lowercased()
    guard path.hasPrefix("/x/passport-login/web/crossdomain") else {
      return nil
    }
    return url
  }

  @objc(fetchTicket:resolver:rejecter:)
  func fetchTicket(
    _ ticketUrl: String?,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    guard let raw = ticketUrl, !raw.isEmpty else {
      reject("E_TICKET_URL", "ticket url empty", nil)
      return
    }
    guard let url = Self.isAllowedTicketUrl(raw) else {
      reject("E_TICKET_URL", "ticket url not allowed", nil)
      return
    }

    var req = URLRequest(url: url)
    req.httpMethod = "GET"
    req.setValue(Self.desktopUA, forHTTPHeaderField: "User-Agent")
    req.setValue("https://www.bilibili.com/", forHTTPHeaderField: "Referer")

    let task = session.dataTask(with: req) { _, response, error in
      if let error {
        reject("E_FETCH_TICKET", "ticket request failed: \(error.localizedDescription)", error)
        return
      }
      guard let http = response as? HTTPURLResponse else {
        resolve("")
        return
      }
      var headers: [String: String] = [:]
      for (k, v) in http.allHeaderFields {
        if let ks = k as? String, let vs = v as? String {
          headers[ks] = vs
        }
      }
      let cookies = HTTPCookie.cookies(withResponseHeaderFields: headers, for: url)
      if !cookies.isEmpty {
        let joined = cookies.map { "\($0.name)=\($0.value)" }.joined(separator: "; ")
        resolve(joined)
        return
      }
      // Fallback: parse Set-Cookie header directly if HTTPCookie filtered any entry.
      let setCookie = headers.first { $0.key.lowercased() == "set-cookie" }?.value ?? ""
      let parts = setCookie
        .components(separatedBy: ",")
        .compactMap { segment -> String? in
          let kv = segment.components(separatedBy: ";").first?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
          return kv.contains("=") ? kv : nil
        }
      resolve(parts.joined(separator: "; "))
    }
    task.resume()
  }
}
