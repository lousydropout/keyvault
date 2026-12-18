// Main world. Leave navigator.credentials untouched until the unlocked panel connects
// to this document. The page sees only WebAuthn inputs and public responses.
(() => {
  if (window !== top || !isSecureContext || !navigator.credentials || !window.PublicKeyCredential) return;

  function encode(value) {
    if (!(value instanceof ArrayBuffer) && !ArrayBuffer.isView(value)) throw new TypeError("Expected bytes");
    const bytes = ArrayBuffer.isView(value)
      ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength) : new Uint8Array(value);
    if (bytes.length > 4096) throw new TypeError("Value too long");
    return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  }

  function decode(value) {
    const text = atob(value.replaceAll("-", "+").replaceAll("_", "/"));
    return Uint8Array.from(text, c => c.charCodeAt(0)).buffer;
  }

  function optionsFor(kind, pk) {
    const create = kind === "create";
    const list = (create ? pk.excludeCredentials : pk.allowCredentials) ?? [];
    if (!Array.isArray(list) || list.length > 256) throw new TypeError("Invalid credential list");
    const options = {
      kind, challenge: encode(pk.challenge), rpId: create ? pk.rp.id : pk.rpId,
      ids: list.map(item => encode(item.id)),
      requireVerification: (create ? pk.authenticatorSelection?.userVerification : pk.userVerification) === "required",
    };
    if (create) {
      options.userHandle = encode(pk.user.id);
      options.username = pk.user.name;
      options.es256 = pk.pubKeyCredParams.some(p => p.type === "public-key" && p.alg === -7);
      options.credProps = pk.extensions?.credProps === true;
    }
    return options;
  }

  // Native WebAuthn constructors are not public. Supply the public interface
  // (including Level 3 serialization) on the corresponding prototypes.
  function webauthnResult(kind, reply) {
    const create = kind === "create";
    const response = {
      clientDataJSON: reply.clientDataJSON, authenticatorData: reply.authenticatorData,
      ...(create ? {
        attestationObject: reply.attestationObject, publicKey: reply.publicKey,
        publicKeyAlgorithm: -7, transports: ["internal"],
      } : { signature: reply.signature, userHandle: reply.userHandle }),
    };
    const json = {
      type: "public-key", id: reply.id, rawId: reply.id, authenticatorAttachment: "platform",
      clientExtensionResults: reply.extensions, response,
    };
    const result = create ? {
      clientDataJSON: decode(response.clientDataJSON), attestationObject: decode(response.attestationObject),
      getAuthenticatorData: () => decode(response.authenticatorData),
      getPublicKey: () => decode(response.publicKey), getPublicKeyAlgorithm: () => -7,
      getTransports: () => ["internal"],
    } : {
      clientDataJSON: decode(response.clientDataJSON), authenticatorData: decode(response.authenticatorData),
      signature: decode(response.signature), userHandle: decode(response.userHandle),
    };
    Object.setPrototypeOf(result, create ? AuthenticatorAttestationResponse.prototype : AuthenticatorAssertionResponse.prototype);
    return Object.setPrototypeOf({
      type: json.type, id: json.id, rawId: decode(json.rawId), authenticatorAttachment: "platform",
      response: result, getClientExtensionResults: () => reply.extensions, toJSON: () => json,
    }, PublicKeyCredential.prototype);
  }

  let stopPrevious;
  window.addEventListener("message", event => {
    if (event.source !== window || event.origin !== location.origin ||
        event.data?.type !== "keyvault-passkey-start" || !event.ports[0]) return;
    stopPrevious?.();
    const port = event.ports[0];
    const container = navigator.credentials;
    const restore = [];
    let pending;
    let stopped = false;
    const denied = () => new DOMException("Passkey request cancelled", "NotAllowedError");
    function stop() {
      stopped = true;
      pending?.finish({ error: denied() });
      restore.forEach(fn => fn());
      port.close();
      window.removeEventListener("pagehide", stop);
    }
    stopPrevious = stop;
    window.addEventListener("pagehide", stop);
    for (const kind of ["create", "get"]) {
      const original = container[kind];
      const previous = Object.getOwnPropertyDescriptor(container, kind);
      async function handle(options) {
        const native = () => original.call(container, options);
        const pk = options?.publicKey;
        if (stopped || !pk || ["conditional", "silent"].includes(options.mediation) ||
            pk.authenticatorSelection?.authenticatorAttachment === "cross-platform" ||
            Object.keys(pk.extensions || {}).some(name => name !== "credProps")) return native();
        const request = optionsFor(kind, pk);
        if (kind === "create" && !request.es256) return native();
        if (pending) throw denied();
        const signal = options.signal;
        if (signal?.aborted) throw signal.reason;
        return new Promise((resolve, reject) => {
          const id = crypto.randomUUID();
          const cancel = () => {
            port.postMessage({ type: "cancel", id });
            finish({ error: signal?.reason || denied() });
          };
          const timer = setTimeout(cancel, Math.min(pk.timeout || 120000, 120000));
          function finish(data) {
            clearTimeout(timer);
            signal?.removeEventListener("abort", cancel);
            pending = undefined;
            if (data.error) return reject(data.error);
            if (data.native) return resolve(native());
            if (!data.response) return reject(denied());
            try { resolve(webauthnResult(kind, data.response)); }
            catch (error) { reject(error); }
          }
          pending = { id, finish };
          signal?.addEventListener("abort", cancel, { once: true });
          port.postMessage({ type: "request", id, options: request });
        });
      }
      container[kind] = handle;
      restore.push(() => {
        if (container[kind] !== handle) return;
        if (previous) Object.defineProperty(container, kind, previous);
        else delete container[kind];
      });
    }
    port.onmessage = ({ data }) => {
      if (data.type === "stop") stop();
      else if (pending && pending.id === data.id) pending.finish(data);
    };
    port.postMessage({ type: "ready" });
  });
})();
