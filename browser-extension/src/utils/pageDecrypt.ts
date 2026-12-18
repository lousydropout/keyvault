import { contactMessage } from "./contactKeys";
import type { Contact } from "./contacts";
import type { KeypairCred } from "./credentials";

// A fresh extension worker handles one untrusted block. The panel terminates
// it on timeout or cancellation, even if packet parsing blocks the event loop.
self.onmessage = async ({ data }: MessageEvent<{ sender: Contact; pair: KeypairCred; ciphertext: string }>) => {
  try {
    if (data.sender.trust !== "verified") throw new Error();
    const text = await contactMessage(data.sender, data.pair, data.ciphertext, false);
    self.postMessage({ text });
  } catch { self.postMessage({ failed: true }); }
};
