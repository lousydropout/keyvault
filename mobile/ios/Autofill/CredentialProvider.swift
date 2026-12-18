import AuthenticationServices
import UIKit

final class CredentialProvider: ASCredentialProviderViewController, UITableViewDataSource, UITableViewDelegate {
  private struct Login: Decodable {
    let url, username, password: String
  }
  private struct Vault: Decodable {
    let version: Int
    let items: [Login]
  }
  private let table = UITableView(frame: .zero, style: .insetGrouped)
  private let status = UILabel()
  private var items = [Login]()
  private var hosts = Set<String>()
  private var finished = false

  override func viewDidLoad() {
    super.viewDidLoad()
    let cancelButton = UIButton(type: .system)
    cancelButton.setTitle("Cancel", for: .normal)
    cancelButton.addTarget(self, action: #selector(cancel), for: .touchUpInside)
    view.backgroundColor = .systemGroupedBackground
    status.numberOfLines = 0
    status.font = .preferredFont(forTextStyle: .headline)
    status.text = "Unlock Keyvault"
    table.dataSource = self
    table.delegate = self
    let stack = UIStackView(arrangedSubviews: [cancelButton, status, table])
    stack.axis = .vertical
    stack.spacing = 12
    stack.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(stack)
    let guide = view.safeAreaLayoutGuide
    NSLayoutConstraint.activate([
      stack.leadingAnchor.constraint(equalTo: guide.leadingAnchor, constant: 16),
      stack.trailingAnchor.constraint(equalTo: guide.trailingAnchor, constant: -16),
      stack.topAnchor.constraint(equalTo: guide.topAnchor, constant: 12),
      stack.bottomAnchor.constraint(equalTo: guide.bottomAnchor)
    ])
    NotificationCenter.default.addObserver(self, selector: #selector(cancel),
      name: .NSExtensionHostDidEnterBackground, object: nil)
  }

  private func host(_ url: String) -> String? {
    guard let parts = URLComponents(string: url), parts.scheme?.lowercased() == "https",
          parts.user == nil, parts.password == nil, parts.port == nil || parts.port == 443,
          !url.contains("\\"), let host = parts.host, !host.isEmpty else { return nil }
    return host.lowercased()
  }

  override func prepareCredentialList(for serviceIdentifiers: [ASCredentialServiceIdentifier]) {
    hosts = Set(serviceIdentifiers.compactMap { service in
      service.type == .domain ? host("https://" + service.identifier) : host(service.identifier)
    })
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    guard !hosts.isEmpty else {
      status.text = "No verified website was supplied. Open Keyvault to find this login."
      return
    }
    VaultStore.unlock { [weak self] _, json in
      DispatchQueue.main.async {
        guard let self, !self.finished else { return }
        guard let json, let vault = try? JSONDecoder().decode(Vault.self, from: Data(json.utf8)),
              vault.version == 1 else { self.cancel(); return }
        self.items = vault.items.filter { item in
          guard !item.password.isEmpty, let domain = self.host(item.url) else { return false }
          return self.hosts.contains(domain)
        }
        self.status.text = self.items.isEmpty ? "No matching passwords in Keyvault" : "Choose a login"
        self.table.reloadData()
        DispatchQueue.main.asyncAfter(deadline: .now() + 60) { [weak self] in self?.cancel() }
      }
    }
  }

  func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int { items.count }
  func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
    let row = UITableViewCell(style: .subtitle, reuseIdentifier: nil)
    let login = items[indexPath.row]
    row.textLabel?.text = login.username
    row.detailTextLabel?.text = host(login.url)
    row.accessoryType = .disclosureIndicator
    return row
  }

  func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
    guard !finished, items.indices.contains(indexPath.row) else { return }
    finished = true
    let login = items[indexPath.row]
    items.removeAll()
    extensionContext.completeRequest(withSelectedCredential:
      ASPasswordCredential(user: login.username, password: login.password), completionHandler: nil)
  }

  @objc private func cancel() {
    guard !finished else { return }
    finished = true
    items.removeAll()
    table.reloadData()
    extensionContext.cancelRequest(withError: NSError(domain: ASExtensionErrorDomain,
      code: ASExtensionError.userCanceled.rawValue, userInfo: nil))
  }
}
