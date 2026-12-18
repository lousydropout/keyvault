// Only extension pages need the vault. Content scripts exchange scoped messages
// directly with the panel and must not be able to read extension storage.
void chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
