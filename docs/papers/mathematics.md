# The mathematics behind Keyvault

**Chrome 0.5.0** · Cryptographic construction notes · December 2026

[Read online](https://www.blockchainkeyvault.com/papers/mathematics) · [PDF](../../output/pdf/keyvault-mathematics.pdf) · [White paper](white-paper.md) · [Technical paper](technical-paper.md)

The browser passphrase, vault secret and website passkeys serve three different purposes. This note follows each value from its source to the operation it authorizes. It describes existing protocols and their assumptions. It is neither a security proof nor an implementation specification for a new cipher.

Throughout, $x \parallel y$ means byte concatenation, $H$ means SHA-256, and $J(x)$ means UTF-8 bytes of JavaScript `JSON.stringify(x)`. Literal labels use UTF-8. Base64 and hexadecimal are reversible encodings.

## 1. Unlocking a single browser

[Local vault protection](../../browser-extension/src/utils/localVault.ts) generates a random 256-bit data key $L$. With a passphrase, [key wrapping](../../shared/vaultCrypto.ts) runs twice. Each invocation takes a fresh 16-byte salt $s$. The input $p$ is either the passphrase or the Base64 text of a separate random 32-byte recovery value.

```math
W_p = \mathrm{PBKDF2}_{\text{HMAC-SHA-512}}(p,s,10^6,32)
```

The final argument specifies 32 output bytes. One HMAC-SHA-512 block is enough. The first input appends the four bytes `00 00 00 01` to the salt. Each later step uses the previous result.

```math
\begin{aligned}
F(x) &= \mathrm{HMAC}_{\text{SHA-512}}(p,x) \\
U_1 &= F(s \parallel \text{00000001}_{16}) \\
U_i &= F(U_{i-1}) \quad (2 \leq i \leq 10^6)
\end{aligned}
```

Take the first 32 bytes of the XOR of all one million values. See [RFC 8018 section 5.2](https://www.rfc-editor.org/rfc/rfc8018.html#section-5.2).

Each header slot holds `Base64(s || AES-KW(W_p, L))`. Wrapping 32 bytes adds eight bytes, so the decoded slot is 56 bytes. Either slot can recover the same local key. Losing the entire header removes both routes. PBKDF2 increases the work per offline guess. A predictable passphrase remains guessable. See [RFC 3394](https://www.rfc-editor.org/rfc/rfc3394.html).

With **No passphrase**, the browser retains a usable local key in IndexedDB. The passphrase calculation above does not apply. Remembered access also lets the profile use a key without retyping the passphrase for the selected period.

## 2. A portable vault has a separate root

For a new master backup, $M$ is a random 32-byte secret. [Vault key derivation](../../browser-extension/src/sync/vaultKeys.ts) uses [HKDF-SHA-256](https://www.rfc-editor.org/rfc/rfc5869.html#section-2). Each output fits one expansion block.

```math
\begin{aligned}
P &= \mathrm{HMAC}_{\text{SHA-256}}(\text{keyvault/v1}, M) \\
D(t) &= \mathrm{HMAC}_{\text{SHA-256}}(P,t \parallel \text{01}_{16})
\end{aligned}
```

Here `01` is one byte. The distinct labels separate the encryption and signing uses.

| Input type | AES-256-GCM key | Ed25519 seed |
|---|---|---|
| Master backup | D(`master/aes-256-gcm`) | D(`master/ed25519`) |
| Legacy 256-bit JWK | Original raw key | D(`legacy-jwk/ed25519`) with that raw key as $M$ |

The client recomputes the Ed25519 public key and compares it with the master backup. The vault ID is derived by applying SHA-256 to `keyvault/vault/` followed by the lowercase hexadecimal public key. Take the first 32 hexadecimal digits, replace zero-based positions 12 and 16 with `4` and `8`, and insert UUID hyphens. This leaves 120 digest bits. The full signing public key authenticates signatures. The shorter ID routes records.

**Consequence.** A browser can change its local protection without changing the portable key. Conversely, anyone who copies $M$ can derive both portable keys.

## 3. Authenticated encryption

For a 96-bit IV $N$, AES-GCM forms $J_0=N\parallel 0^{31}\parallel 1$. Let $B=\mathrm{AES}_K(0^{128})$. Omitting standard padding and length encodings in the notation, ciphertext $C$ and the 128-bit tag $T$ are

```math
\begin{aligned}
C &= \mathrm{GCTR}_K(\mathrm{inc}_{32}(J_0),P_{\mathrm{plain}}) \\
T &= \mathrm{AES}_K(J_0)\oplus \mathrm{GHASH}_B(A,C).
\end{aligned}
```

GHASH folds padded blocks $X_i$ including the final length block via $Y_0=0$, $Y_i=(Y_{i-1}\oplus X_i)B$ in $\mathrm{GF}(2^{128})$. Web Crypto handles this operation and checks the tag during decryption. See [NIST SP 800-38D, sections 6–8](https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication800-38d.pdf).

- Local fields use $L$, JSON plaintext and associated data $A$ equal to `keyvault/local/v1/` followed by the field name. Moving a sealed value to a different field breaks authentication.
- [Portable encryption](../../browser-extension/src/utils/encryption.ts) uses the vault AES key and MessagePack plaintext. The ciphertext field encodes $C\parallel T$. Versioned sync records include their routing metadata inside the encrypted payload and check it against the outer header. GitHub uses a separate snapshot signature.

**Nonce budget.** For $q$ independent uniform random IV draws under one key, the union bound gives

```math
\Pr[\text{any repeat}] \leq \binom{q}{2}2^{-96}=\frac{q(q-1)}{2^{97}}.
```

At one million encryptions this is about $6.31\times10^{-18}$. Count all devices using the same key. This estimates only the risk of an IV collision under the stated assumptions. Reusing an IV with the same GCM key is unsafe.

## 4. Authenticity and freshness on GitHub

[GitHub history](../../browser-extension/src/github/history.ts) encrypts `{history: JSON.stringify(rows)}`. It signs the exact JSON array below with [Ed25519](https://www.rfc-editor.org/rfc/rfc8032.html#section-5.1), using the [vault signing handle](../../shared/signing.ts).

```text
["keyvault-github-v1", repositoryId, vaultId, ivBase64, ciphertextBase64]
```

The displayed spaces are explanatory. The signed bytes use compact JSON. Binding the numeric repository ID and vault ID prevents transplanting a valid signature to another repository or vault.

For ordered rows $R$, the local checkpoint is $(n,d)=(|R|,H(J(R)))$. A candidate $R'$ must have at least $n$ rows and satisfy $H(J(R'[0:n]))=d$. The slice excludes index $n$. Both the local and remote history must pass.

For example, after confirming `[a,b]` the client accepts the prefix in `[a,b,c]`, rejects `[a]` and rejects `[a,x,c]`. A client that only confirmed `[a]` cannot tell whether a signed `[a,b]` is missing a newer `c`. A signature proves control of signing material. It supplies no independent clock.

## 5. One-time codes

[Keyvault’s OTP generator](../../browser-extension/src/utils/otp.ts) decodes a Base32 secret $S$ and encodes counter $c$ as eight big-endian bytes. With HMAC digest $h$, let $o$ be the low four bits of the final digest byte.

```math
\begin{aligned}
v &= \mathrm{BE32}(h[o:o+4]) \bmod 2^{31} \\
\mathrm{code} &= v \bmod 10^d
\end{aligned}
```

Read four bytes from offset $o$ as a big-endian integer and clear the top bit to get $v$. Pad the final code on the left with zeros to reach $d$ digits. HOTP uses the stored counter. TOTP uses $c=\lfloor t/\Delta\rfloor$ for Unix seconds $t$ and step size $\Delta$. Defaults are SHA-1, six digits and 30 seconds. The implementation also accepts SHA-256, SHA-512 and seven or eight digits. The service must agree on every parameter.

**Reproducible example.** Using the public ASCII test secret `12345678901234567890`, SHA-1 and $t=59$, the 30-second counter is 1. The eight-digit value is `94287082`. Its final six digits match HOTP counter 1, `287082`. See [RFC 4226 Appendix D](https://www.rfc-editor.org/rfc/rfc4226.html#appendix-D) and [RFC 6238 Appendix B](https://www.rfc-editor.org/rfc/rfc6238.html#appendix-B). Never enroll this test secret.

## 6. Passkey assertions

[Software passkeys](../../browser-extension/src/utils/passkeys.ts) use a separate P-256 key pair per registration. The relying party receives the public key. For a sign-in, let $A$ be the authenticator data and $D$ the exact client data JSON bytes containing the challenge and origin. The extension produces an ES256 signature over $A\parallel H(D)$, so the ECDSA message digest is $H(A\parallel H(D))$.

The authenticator data starts with $H(\text{RP ID})$, a flags byte and a four-byte zero counter. The extension sets user verification only after a fresh passphrase check. It converts the two fixed-width signature integers to DER. The relying party must validate the challenge, origin, RP ID, flags and signature. The zero counter cannot detect cloning. See the [WebAuthn assertion verification procedure](https://www.w3.org/TR/webauthn-2/#sctn-verifying-assertion).

These keys are portable software credentials. Vault compromise can expose the passkey private material and OTP seeds alongside passwords. See the [threat model](white-paper.md#trust-and-limits) and [test plan](technical-paper.md#verification).
