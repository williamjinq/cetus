import CryptoKit
import Foundation
import Security

/// Shared by the app and its notification service extension.
///
/// Each paired Mac gets its own random key from this phone (sent over the
/// encrypted session in `push.register`); the Mac seals a notification's text
/// with it and the relay only ever forwards ciphertext. The keys live in a
/// keychain access group both targets can read, available after first unlock
/// so a push that lands while the phone is locked still decrypts.
enum PushKeys {
    private static let service = "dev.cetus.mobile.push"

    /// `$(AppIdentifierPrefix)dev.cetus.mobile.shared`, from Info.plist.
    private static var group: String? {
        Bundle.main.object(forInfoDictionaryKey: "CetusKeychainGroup") as? String
    }

    private static func query(_ sid: String, group: String?) -> [String: Any] {
        var q: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: sid,
        ]
        if let group, !group.hasPrefix("$(") { q[kSecAttrAccessGroup as String] = group }
        return q
    }

    static func key(for sid: String) -> Data? {
        for g in [group, nil] {
            var q = query(sid, group: g)
            q[kSecReturnData as String] = true
            q[kSecMatchLimit as String] = kSecMatchLimitOne
            var out: AnyObject?
            if SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data, d.count == 32 {
                return d
            }
        }
        return nil
    }

    /// This phone's key for a Mac, made on first use.
    static func keyCreating(for sid: String) -> Data {
        if let k = key(for: sid) { return k }
        let k = SymmetricKey(size: .bits256).withUnsafeBytes { Data($0) }
        var attrs = query(sid, group: group)
        attrs[kSecValueData as String] = k
        attrs[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        if SecItemAdd(attrs as CFDictionary, nil) == errSecMissingEntitlement {
            // Unsigned simulator builds have no access group.
            attrs[kSecAttrAccessGroup as String] = nil
            SecItemAdd(attrs as CFDictionary, nil)
        }
        return k
    }

    static func forget(_ sid: String) {
        SecItemDelete(query(sid, group: group) as CFDictionary)
        SecItemDelete(query(sid, group: nil) as CFDictionary)
    }

    /// What a Mac's sealed payload says: `{t, b, c, k, s, r?, i?}`.
    struct Notice {
        var title: String
        var body: String
        var conversationId: String
        var category: String
        var sid: String
        var requestId: String?
        /// The RSI inbox item it is about.
        var inboxId: String?
    }

    /// Opens `e` (base64 of nonce ‖ ciphertext ‖ tag) with the key for `sid`.
    static func open(sid: String, sealed e: String) -> Notice? {
        guard let key = key(for: sid),
              let data = Data(base64Encoded: e),
              let box = try? ChaChaPoly.SealedBox(combined: data),
              let plain = try? ChaChaPoly.open(box, using: SymmetricKey(data: key)),
              let obj = try? JSONSerialization.jsonObject(with: plain) as? [String: Any],
              let conv = obj["c"] as? String
        else { return nil }
        var request: String?
        switch obj["r"] {
        case let s as String: request = s
        case let n as NSNumber: request = n.stringValue
        default: request = nil
        }
        return Notice(
            title: obj["t"] as? String ?? "Cetus",
            body: obj["b"] as? String ?? "",
            conversationId: conv,
            category: obj["k"] as? String ?? "",
            sid: obj["s"] as? String ?? sid,
            requestId: request,
            inboxId: obj["i"] as? String
        )
    }
}
