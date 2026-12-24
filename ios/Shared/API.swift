import Foundation

/// Mirrors GET /api/widget. Times are Unix milliseconds.
struct WidgetState: Codable {
    struct Running: Codable { let category: String; let start: Double }
    struct Next: Codable { let kind: String; let at: Double; let windowStart: Double; let windowEnd: Double }
    let child: String
    let state: String
    let running: Running?
    let next: Next?
    let generatedAt: Double

    var napRunning: Bool { running?.category == "NAP" }
    static func date(_ ms: Double) -> Date { Date(timeIntervalSince1970: ms / 1000) }
}

enum APIError: LocalizedError {
    case notConfigured, http(Int, String)
    var errorDescription: String? {
        switch self {
        case .notConfigured: "Server-Adresse und Schlüssel fehlen. Öffne die Schlummer-App."
        case let .http(code, msg): code == 401 ? "Schlüssel ungültig oder widerrufen." : msg.isEmpty ? "Fehler \(code)" : msg
        }
    }
}

/// Shared settings of app and widget: server URL in the App Group defaults, token in the shared keychain.
enum Settings {
    static let group = Bundle.main.object(forInfoDictionaryKey: "SchlummerAppGroup") as? String ?? "group.schlummer"
    static var defaults: UserDefaults { UserDefaults(suiteName: group) ?? .standard }

    static var serverURL: URL? {
        get { defaults.string(forKey: "serverURL").flatMap(URL.init(string:)) }
        set { defaults.set(newValue?.absoluteString, forKey: "serverURL") }
    }

    static var cached: WidgetState? {
        get { defaults.data(forKey: "lastState").flatMap { try? JSONDecoder().decode(WidgetState.self, from: $0) } }
        set { defaults.set(newValue.flatMap { try? JSONEncoder().encode($0) }, forKey: "lastState") }
    }

    // The App Group id doubles as keychain access group, so the widget extension can read the token.
    private static var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "schlummer", kSecAttrAccount as String: "api-token",
         kSecAttrAccessGroup as String: group]
    }

    static var token: String? {
        get {
            var q = query
            q[kSecReturnData as String] = true
            var out: CFTypeRef?
            guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
            return String(data: d, encoding: .utf8)
        }
        set {
            SecItemDelete(query as CFDictionary)
            guard let v = newValue, !v.isEmpty else { return }
            var q = query
            q[kSecValueData as String] = Data(v.utf8)
            q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock // widgets refresh while locked
            SecItemAdd(q as CFDictionary, nil)
        }
    }
}

struct API {
    let base: URL
    let token: String

    static func fromSettings() throws -> API {
        guard let base = Settings.serverURL, let token = Settings.token else { throw APIError.notConfigured }
        return API(base: base, token: token)
    }

    /// Local time with offset, exactly like the CSV: 2026-12-24T13:05:00.000+01:00
    static func localTimestamp(_ d: Date = Date()) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = .current
        f.dateFormat = "yyyy-MM-dd'T'HH:mm:ss.SSSxxx"
        return f.string(from: d)
    }

    private func request(_ path: String, method: String = "GET", body: [String: String]? = nil) async throws -> Data {
        var r = URLRequest(url: base.appending(path: path), timeoutInterval: 15)
        r.httpMethod = method
        r.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        if let body {
            r.setValue("application/json", forHTTPHeaderField: "Content-Type")
            r.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let (data, resp) = try await URLSession.shared.data(for: r)
        let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(code) else {
            let msg = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String
            throw APIError.http(code, msg ?? "")
        }
        return data
    }

    func state() async throws -> WidgetState {
        let s = try JSONDecoder().decode(WidgetState.self, from: try await request("api/widget"))
        Settings.cached = s
        return s
    }

    func nap(start: Bool) async throws {
        _ = try await request("api/widget/nap", method: "POST", body: ["action": start ? "start" : "stop", "at": API.localTimestamp()])
    }
}
