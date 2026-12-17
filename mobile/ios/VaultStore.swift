import CryptoKit
import Foundation
import LocalAuthentication
import Security

// Shared by the container and the extension. Only the container writes.
// App Group membership grants access to the corresponding Keychain group.
enum VaultStore {
  enum Failure: Error { case unavailable }
  static let group = "group.com.keyvault.shared"
  static let limit = 8 * 1024 * 1024

  private static func file() throws -> URL {
    guard var directory = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)?
      .appendingPathComponent("Local", isDirectory: true) else { throw Failure.unavailable }
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    try directory.setResourceValues(values)
    return directory.appendingPathComponent("vault.v1")
  }

  static func exists() throws -> Bool {
    FileManager.default.fileExists(atPath: try file().path)
  }

  private static let query: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: "com.keyvault.vault",
    kSecAttrAccount as String: "v1",
    kSecAttrAccessGroup as String: group,
  ]

  static func unlock(create: Bool = false, completion: @escaping (SymmetricKey?, String?) -> Void) {
    let context = LAContext()
    context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Open your Keyvault passwords") { ok, _ in
      defer { context.invalidate() }
      do {
        guard ok, try exists() != create else { throw Failure.unavailable }
        var attributes = query
        attributes[kSecUseAuthenticationContext as String] = context
        if create {
          guard let access = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly,
                                                            .userPresence, nil) else { throw Failure.unavailable }
          let key = SymmetricKey(size: .bits256)
          attributes[kSecAttrAccessControl as String] = access
          attributes[kSecValueData as String] = key.withUnsafeBytes { Data($0) }
          // A previous install may leave an orphaned key without a vault.
          SecItemDelete(query as CFDictionary)
          guard SecItemAdd(attributes as CFDictionary, nil) == errSecSuccess else { throw Failure.unavailable }
          let empty = #"{"version":1,"items":[]}"#
          try save(empty, key: key)
          completion(key, empty)
        } else {
          attributes[kSecReturnData as String] = true
          var result: CFTypeRef?
          guard SecItemCopyMatching(attributes as CFDictionary, &result) == errSecSuccess,
                let raw = result as? Data else { throw Failure.unavailable }
          let key = SymmetricKey(data: raw)
          let box = try AES.GCM.SealedBox(combined: Data(contentsOf: file()))
          let bytes = try AES.GCM.open(box, using: key)
          completion(key, String(data: bytes, encoding: .utf8))
        }
      } catch { completion(nil, nil) }
    }
  }

  static func save(_ json: String, key: SymmetricKey) throws {
    let data = Data(json.utf8)
    guard data.count <= limit, let sealed = try AES.GCM.seal(data, using: key).combined else {
      throw Failure.unavailable
    }
    try sealed.write(to: file(), options: [.atomic, .completeFileProtection])
  }
}
