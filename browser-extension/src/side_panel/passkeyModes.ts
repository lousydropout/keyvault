export const modes = {
  automatic: "When the panel is open and unlocked, requests from the active HTTPS tab appear here.",
  manual: "Choose Vault → This site → Use passkeys on this tab before starting a request. Switching tabs or leaving This site disconnects it.",
  disabled: "Your browser handles passkeys. Saved passkeys stay in your vault.",
};
export type Mode = keyof typeof modes;
