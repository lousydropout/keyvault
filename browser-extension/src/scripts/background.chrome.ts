// Only extension pages need the vault. Content scripts exchange scoped messages
// directly with the panel and must not be able to read extension storage.
void chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

// Optional. The worker must also handle a screen lock while no panel is open.
// Ordinary idle/active events never extend the session and are not recorded.
function onIdleState(state: chrome.idle.IdleState) {
  if (state === "locked") void chrome.storage.session.remove("keyvaultScreenUnlock");
}
function listenForLock() {
  chrome.idle?.onStateChanged.addListener(onIdleState);
}
listenForLock();
chrome.permissions.onAdded.addListener(grant => {
  if (grant.permissions?.includes("idle")) listenForLock();
});
chrome.permissions.onRemoved.addListener(grant => {
  if (grant.permissions?.includes("idle")) void chrome.storage.session.remove("keyvaultScreenUnlock");
});
