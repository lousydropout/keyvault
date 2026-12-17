import AuthenticationServices
import CryptoKit
import React
import UIKit
import UniformTypeIdentifiers

@objc(DeviceVault)
class DeviceVault: NSObject, UIDocumentPickerDelegate {
  @objc static func requiresMainQueueSetup() -> Bool { true }
  @objc var methodQueue: DispatchQueue { .main }
  private var session: SymmetricKey?
  private var generation = 0
  private var pickerResult: RCTPromiseResolveBlock?
  private var pickerError: RCTPromiseRejectBlock?
  private var temporary: URL?

  override init() {
    super.init()
    NotificationCenter.default.addObserver(self, selector: #selector(lock),
      name: UIApplication.didEnterBackgroundNotification, object: nil)
  }

  @objc func exists(_ resolve: RCTPromiseResolveBlock, reject: RCTPromiseRejectBlock) {
    do { resolve(try VaultStore.exists()) }
    catch { reject("storage", "Shared vault unavailable.", nil) }
  }

  @objc func unlock(_ create: Bool, resolve: @escaping RCTPromiseResolveBlock,
                    reject: @escaping RCTPromiseRejectBlock) {
    lock()
    let current = generation
    VaultStore.unlock(create: create) { key, data in
      DispatchQueue.main.async {
        guard self.generation == current, let key, let data else {
          reject("locked", "Vault unavailable.", nil)
          return
        }
        self.session = key
        resolve(data)
      }
    }
  }

  @objc func lock() {
    session = nil
    generation += 1
  }

  @objc func save(_ json: String, resolve: RCTPromiseResolveBlock, reject: RCTPromiseRejectBlock) {
    do {
      guard let session else { throw VaultStore.Failure.unavailable }
      try VaultStore.save(json, key: session)
      resolve(nil)
    } catch { reject("save", "Could not save.", nil) }
  }

  @objc func random(_ size: Int, resolve: RCTPromiseResolveBlock, reject: RCTPromiseRejectBlock) {
    guard (1...4096).contains(size) else { reject("size", "Invalid size.", nil); return }
    var bytes = [UInt8](repeating: 0, count: size)
    guard SecRandomCopyBytes(kSecRandomDefault, size, &bytes) == errSecSuccess else {
      reject("random", "Randomness unavailable.", nil)
      return
    }
    resolve(Data(bytes).base64EncodedString())
  }

  @objc func copy(_ value: String, resolve: RCTPromiseResolveBlock, reject: RCTPromiseRejectBlock) {
    guard session != nil else { reject("locked", "Vault locked.", nil); return }
    UIPasteboard.general.setItems([[UTType.utf8PlainText.identifier: value]],
      options: [.localOnly: true, .expirationDate: Date().addingTimeInterval(30)])
    resolve(nil)
  }

  @objc func enabled(_ resolve: @escaping RCTPromiseResolveBlock, reject: RCTPromiseRejectBlock) {
    ASCredentialIdentityStore.shared.getState { resolve($0.isEnabled) }
  }

  @objc func settings(_ resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
    if #available(iOS 18.0, *) {
      ASSettingsHelper.openCredentialProviderAppSettings { error in
        if error == nil { resolve(nil) }
        else { reject("settings", "Open AutoFill settings manually.", nil) }
      }
    } else { reject("settings", "Open AutoFill settings manually.", nil) }
  }

  @objc func document(_ payload: String?, resolve: @escaping RCTPromiseResolveBlock,
                      reject: @escaping RCTPromiseRejectBlock) {
    guard pickerResult == nil, let presenter = RCTPresentedViewController() else {
      reject("busy", "Cannot open Files.", nil)
      return
    }
    pickerResult = resolve
    pickerError = reject
    do {
      let picker: UIDocumentPickerViewController
      if let payload {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("keyvault.encrypted.json")
        try Data(payload.utf8).write(to: url, options: [.atomic, .completeFileProtection])
        temporary = url
        picker = UIDocumentPickerViewController(forExporting: [url], asCopy: true)
      } else {
        // Read in place so the app never imports a plaintext key into Documents.
        picker = UIDocumentPickerViewController(forOpeningContentTypes: [.json], asCopy: false)
      }
      picker.delegate = self
      picker.isModalInPresentation = true
      presenter.present(picker, animated: true)
    } catch { endPicker(nil) }
  }

  private func endPicker(_ value: String?) {
    if let temporary { try? FileManager.default.removeItem(at: temporary) }
    if let value { pickerResult?(value) }
    else { pickerError?("file", "File unavailable.", nil) }
    pickerResult = nil
    pickerError = nil
    temporary = nil
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { endPicker(nil) }
  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    if temporary != nil { endPicker(""); return }
    guard let url = urls.first, url.startAccessingSecurityScopedResource() else { endPicker(nil); return }
    defer { url.stopAccessingSecurityScopedResource() }
    do {
      let handle = try FileHandle(forReadingFrom: url)
      defer { try? handle.close() }
      let limit = VaultStore.limit * 2
      guard let data = try handle.read(upToCount: limit + 1), data.count <= limit else {
        throw VaultStore.Failure.unavailable
      }
      endPicker(String(data: data, encoding: .utf8))
    } catch { endPicker(nil) }
  }
}
