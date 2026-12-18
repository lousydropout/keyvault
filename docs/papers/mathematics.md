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

### What the two slots mean

The local protection condition is a logical OR. A valid passphrase slot or a valid recovery slot can recover the field key. Each slot uses its own random salt. The second slot increases availability but does not multiply the work required to guess the first. The randomly generated recovery value should be protected like a password. Section 8 traces the wrap down to the individual AES operations.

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

### Reproduce the derivation

Use the 32 consecutive byte values from 0 through 31 as a public test root. In hexadecimal this starts with `00010203`. Typing the literal characters “00010203” would instead start with the four bytes `30 30 30 31`. The following lines give the extracted key, AES key, signing seed and public key in that order.

```text
P     3f108af048727721026808493db5d4d28095f2ad6009d20202551cb7f4bfd47f
AES   4dfd1e6d8c221771c562e0639664b501b51b490bb6410715ace11266bf22d30b
seed  56746280f4f81fe72c3afdbdef70a18dc05d800aa6031636805a7d7e31f3a3a8
pub   e1c2129c75ebeb903ee2c9d5a65748d78cdd18a8f9fb188341efccfae260ae75
```

The routing digest starts with `214de78b35cd5aaba95dce0bc135ac90`. Applying the two fixed nibbles gives `214de78b-35cd-4aab-895d-ce0bc135ac90`. The public key is hashed as 64 lowercase ASCII characters. Hashing its decoded 32 bytes produces a different ID.

### Why the labels matter

An HKDF expansion is deterministic. Switching labels changes the input to the keyed function even when two browsers restore identical root bytes. Using the same label twice would give identical outputs. The separation assumes HMAC behaves as a pseudorandom function under the extracted key. It provides no isolation from loss of the root.

The legacy path retains the original encryption key so existing ciphertext stays readable. That same raw key is also the input to the legacy signing derivation. Possession of a legacy AES backup therefore conveys signing authority for that legacy identity. Merely putting those bytes into a new master backup changes both the AES key and the signing identity.

See the [derivation tests](../../browser-extension/src/sync/vaultKeys.test.ts) for both formats. These public values are exclusively for tests.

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

### Account for the bytes

Take an empty GitHub history. The MessagePack object in section 7 occupies twelve bytes. With no associated data there is one partial ciphertext block. The GHASH input comprises that block padded on the right with four zero bytes, followed by two unsigned 64-bit lengths in bits, zero and 96. Put $X_1=C\parallel 0^{32}$ and $X_2=0^{64}\parallel\mathrm{BE64}(96)$. The resulting tag is

```math
T = \mathrm{AES}_K(J_0)\oplus (X_1 B^2 \oplus X_2 B).
```

Addition is XOR. Multiplication uses the field defined by the polynomial $x^{128}+x^7+x^2+x+1$ with GCM’s bit convention. The tag is appended once. The IV is transmitted separately. An implementation that counts 12 bytes as 12 bits or includes the tag in the ciphertext length will compute a different value.

### What a successful check tells us

The tag covers the given IV, authenticated input and ciphertext under this key. Replaying the same valid tuple preserves that property. Freshness needs additional state, which is why the GitHub client keeps a checkpoint and the wallet client checks chain evidence.

## 4. Authenticity and freshness on GitHub

[GitHub history](../../browser-extension/src/github/history.ts) encrypts `{history: JSON.stringify(rows)}`. It signs the exact JSON array below with [Ed25519](https://www.rfc-editor.org/rfc/rfc8032.html#section-5.1), using the [vault signing handle](../../shared/signing.ts).

```text
["keyvault-github-v1", repositoryId, vaultId, ivBase64, ciphertextBase64]
```

The displayed spaces are explanatory. The signed bytes use compact JSON. Binding the numeric repository ID and vault ID prevents transplanting a valid signature to another repository or vault.

For ordered rows $R$, the local checkpoint is $(n,d)=(|R|,H(J(R)))$. A candidate $R'$ must have at least $n$ rows and satisfy $H(J(R'[0:n]))=d$. The slice excludes index $n$. Both the local and remote history must pass.

For example, after confirming `[a,b]` the client accepts the prefix in `[a,b,c]`, rejects `[a]` and rejects `[a,x,c]`. A client that only confirmed `[a]` cannot tell whether a signed `[a,b]` is missing a newer `c`. A signature proves control of signing material. It supplies no independent clock.

### What the signature verifies

Ed25519 operates in a group with base point $B$ of order $\ell$. In this section $B$ denotes the point, independently of the GCM notation. The seed expands with SHA-512. Applying the prescribed bit masks to the first half produces a secret scalar $a$. The second half is a secret prefix. The encoded public point is $A=\mathrm{enc}([a]B)$. Square brackets denote scalar multiplication. Let $m$ be the exact signing bytes and $h$ be SHA-512 interpreted as a little-endian integer.

```math
\begin{aligned}
r &= h(\mathrm{prefix}\parallel m)\bmod\ell \\
R &= \mathrm{enc}([r]B) \\
k &= h(R\parallel A\parallel m)\bmod\ell \\
S &= (r+ka)\bmod\ell
\end{aligned}
```

For points generated this way, multiplying the last relation by $B$ gives the verification identity. Let $R_p$ and $A_p$ denote the decoded points.

```math
[S]B=R_p+[k]A_p
```

This explains the algebra for an honest signature. The complete [RFC 8032 verification procedure](https://www.rfc-editor.org/rfc/rfc8032.html#section-5.1.7) also covers decoding, scalar bounds and the cofactor. Keyvault delegates signing and verification to Web Crypto. It stores the 32-byte encoded point followed by the 32-byte little-endian scalar as a 128-character hexadecimal signature.

All browsers restored from one master secret derive the same signer. A verified signature identifies the vault’s cryptographic authority. It does not identify the physical device or prove that a human reviewed this particular revision.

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

### Follow one digest byte by byte

At 59 seconds the eight-byte message ends in `01`. HMAC-SHA-1 with the example secret produces the following 20 bytes. Byte positions start at zero.

```text
offset    00 01 02 03 04 05 06 07 08 09 10 11 12 13 14 15 16 17 18 19
digest    75 a4 8a 19 d4 cb e1 00 64 4e 8a c1 39 7e ea 74 7a 2d 33 ab
```

The low nibble of `ab` is hexadecimal `b`, or 11. The four bytes at positions 11 through 14 are `c1 39 7e ea`. Clearing the high bit changes `c1` to `41`. Converting those four bytes gives

```math
\begin{aligned}
v &= 65\cdot 256^3 +57\cdot 256^2 +126\cdot 256+234 \\
  &= 1{,}094{,}287{,}082 .
\end{aligned}
```

At 60 seconds the time counter becomes 2. With the same secret the digest ends in `44`, so the offset becomes 4. The truncated value is 137,359,152 and the six-digit result is `359152`. The [homepage clock](https://www.blockchainkeyvault.com/home#design) uses these public examples.

### Distribution and state

Even if the truncated integer were perfectly uniform, reducing it modulo a million introduces a small bias. Dividing the number of possibilities gives

```math
2^{31}=2147\cdot 10^6+483648.
```

Thus the first 483,648 six-digit values have 2,148 preimages each and the rest have 2,147. The number of displayed digits is independent of the seed length. The verifying service determines its acceptance window and attempt limits.

HOTP advances a stored counter instead of reading the clock. Two disconnected browsers with the same seed and counter will produce exactly the same value. Merging the later records cannot undo duplicate use. See [OTP tests](../../browser-extension/src/utils/otp.test.ts) for boundary cases.

## 6. Passkey assertions

[Software passkeys](../../browser-extension/src/utils/passkeys.ts) use a separate P-256 key pair per registration. The relying party receives the public key. For a sign-in, let $A$ be the authenticator data and $D$ the exact client data JSON bytes containing the challenge and origin. The extension produces an ES256 signature over $A\parallel H(D)$, so the ECDSA message digest is $H(A\parallel H(D))$.

The authenticator data starts with $H(\text{RP ID})$, a flags byte and a four-byte zero counter. The extension sets user verification only after a fresh passphrase check. It converts the two fixed-width signature integers to DER. The relying party must validate the challenge, origin, RP ID, flags and signature. The zero counter cannot detect cloning. See the [WebAuthn assertion verification procedure](https://www.w3.org/TR/webauthn-2/#sctn-verifying-assertion).

These keys are portable software credentials. Vault compromise can expose the passkey private material and OTP seeds alongside passwords. See the [threat model](white-paper.md#trust-and-limits) and [test plan](technical-paper.md#verification).

### What the relying party receives

For an assertion, the extension constructs 37 bytes of authenticator data. Bytes 0–31 hold the relying party hash. Byte 32 carries the flags. The final four bytes are zero. The flags combine presence (1) and backup eligibility (8), adding verification (4) only when verified. This gives `09` or `0d` in hexadecimal. Backup eligibility describes the kind of key. It does not certify a successful backup.

Appending the 32-byte digest of client data gives exactly 69 signed bytes. The challenge and origin enter through the client data digest. The relying party ID enters through the authenticator data. For example, a request from `login.example.org` may use `example.org` as its relying party ID when valid. The two strings have different roles. A verifier checks both.

### Why the public key can verify the response

Let $G$ generate the P-256 subgroup of order $n$, let $d$ be the private scalar and $Q=[d]G$ the public point. Let $z$ represent the digest above and $k$ a fresh secret signing scalar. The [ECDSA specification](https://csrc.nist.gov/pubs/fips/186-5/final) gives the following relations for a valid signature.

```math
\begin{aligned}
r &= x([k]G)\bmod n \\
s &= k^{-1}(z+rd)\bmod n \\
V &= [zs^{-1}]G+[rs^{-1}]Q
\end{aligned}
```

Substitute $Q=[d]G$ into the final line. The coefficient of $G$ becomes $(z+rd)s^{-1}$, which equals $k$ modulo $n$. A verifier checks the scalar ranges, the public point, that $V$ is finite and that its x-coordinate reduces to $r$. The application must also verify the request context.

Web Crypto returns 32 bytes per scalar. DER integers are signed and minimal. The encoder removes redundant leading zeros and inserts a zero when a high bit would imply a negative number. The resulting signature can have a different length on each request. The GitHub Ed25519 signature has a different key, encoding and purpose.

## 7. A complete signed snapshot

This example joins sections 2 through 4. It describes an empty vault in repository number 174. Use only the public test key from section 2 and the fixed test IV below. Production uses a fresh random IV. The [executable check](../../browser-extension/src/github/paper.test.ts) opens this snapshot with the same reader used by the extension.

### Encode the payload

The history is JSON text inside a MessagePack object. The hex byte `81` means one map entry, `a7` a seven-byte string and `a2` a two-byte string. The final two bytes are the ASCII brackets of `[]`. Encoding an empty MessagePack array instead would change the plaintext.

```text
plaintext     81 a7 68 69 73 74 6f 72 79 a2 5b 5d
IV            00 01 02 03 04 05 06 07 08 09 0a 0b
ciphertext    4d f3 20 84 a0 04 a7 bc 49 d0 a9 89
tag           c3 fd 13 50 6b b8 05 19 8d 17 a4 6d 4e 10 8c 44
```

### Sign five ordered values

Build a compact JSON array using these values in order. Quote strings, keep 174 numeric and omit line breaks. The IV and encrypted bytes use standard Base64 including padding. The final entry encodes the 12 ciphertext bytes followed by the 16 tag bytes.

```text
format       keyvault-github-v1
repository   174
vault        214de78b-35cd-4aab-895d-ce0bc135ac90
IV           AAECAwQFBgcICQoL
ciphertext   TfMghKAEp7xJ0KmJw/0TUGu4BRmNF6RtThCMRA==
```

The Ed25519 signature follows. Join the lines without whitespace. The file stores only the format, IV, ciphertext and signature. The reader reconstructs the other two inputs from the selected repository and the backup.

```text
fa9c7ad039bdb92f4900cc35bf25308af88a1b475b51f702bb0fbd0c8766244c
16856dcdfd1d365799a11c0a567f02574b1550bdc2493e046a9a17edbd1b1f02
```

### Verify two independent properties

The compact file is 254 bytes. Changing the repository ID to 175 changes the verification input even if the file is byte-for-byte identical. With repository 174 and the original key, opening yields zero rows. The checkpoint digest is SHA-256 of the two ASCII bytes `5b 5d`.

```text
4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945
```

The digest will be identical across fresh encryptions of this history while the IV, ciphertext and signature will normally differ. The digest stays in the local checkpoint. Publishing a plaintext-derived digest alongside encrypted data would have different privacy implications.

## 8. Inside a browser key slot

A second public test illustrates the independent local protection layer. For this test only, the local key has byte values 0 through 31, the salt has values 0 through 15, and the passphrase is the UTF-8 string `public test phrase` without a trailing newline. The repeated byte pattern makes the example easy to reproduce. Real local and portable keys are generated independently.

### Derive the wrapping key

Section 1 produces the following 32 bytes from one million PBKDF2 rounds. This value is the AES key used by the wrapping operation. The browser retains the salt and the wrapped output.

```text
33c584693a642a3578a79c5bff1355f979863416b4771aa4a31023fa2493786c
```

### Wrap four 64-bit words

Write the local key as four consecutive words $R_1$ through $R_4$. Initialize an eight-byte register $A$ with eight repetitions of hexadecimal `a6`. For passes $j$ from 0 to 5, process words $i$ from 1 to 4. In the equations, high and low select the first and last eight bytes of a block.

```math
\begin{aligned}
t &= 4j+i \\
B &= \mathrm{AES}_{W_p}(A\parallel R_i) \\
A &\gets \mathrm{high}(B)\oplus\mathrm{BE64}(t) \\
R_i &\gets \mathrm{low}(B)
\end{aligned}
```

The first iteration processes the lowest-index word with counter 1. The last processes word 4 with counter 24. Each AES invocation operates on a 128-bit block. The 256-bit wrapping key specifies the AES key size. The output consists of the register followed by the four words, giving these five groups.

```text
617f61d8bd97d91c f959c14c894d0703 1cd1d83e781f2ff3
60d811500567aa1a deb8e0f3df75f19a
```

### Open the slot

Unwrapping follows the counters in reverse order, XORs the counter into the register before AES decryption, and restores the prior word and register. The recovered register must match the initial value. A modern profile also checks the encrypted profile proof and stored fields before opening the session.

The 16 salt bytes and 40 wrapped bytes require 76 Base64 characters including padding. That is one slot. The passphrase and recovery slots have separate salts. Recovering a local key requires a valid slot and the matching input. The portable master backup does not follow this wrap format.

## 9. What a checkpoint proves

Let $R$ be the row sequence that a browser verified and retained. Define $E$ to be the exact JSON serialization followed by UTF-8 encoding. Write $X[0:n]$ for the first $n$ elements. The client accepts the history prefix predicate

```math
\mathrm{prefix}(X,n,d)=(|X|\geq n)\land(H(E(X[0:n]))=d).
```

Here $n=|R|$ and $d=H(E(R))$. This predicate is applied after signature and decryption checks on a downloaded snapshot. Suppose the local checkpoint is intact and SHA-256 resists second preimages. Acceptance of a different serialized prefix would give another byte string hashing to the same saved digest. Under those assumptions a changed prefix is detectable.

### A counterexample to global freshness

Suppose the provider holds three valid snapshots. A fresh browser obtains the second snapshot. An established browser previously verified all three revisions. Consider the outcomes.

| Offered history | Fresh browser | Browser pinned to three rows |
|---|---|---|
| A | Valid older state | Rejects the length |
| A, B | Valid older state | Rejects the length |
| A, B, C | Valid current state | Accepts the prefix |
| A, X, C | Could be valid if signed | Rejects the digest |
| A, B, C, D | Valid extension if signed | Accepts the prefix |

A new browser cannot distinguish a world where B is the latest edit from a world where the provider withholds C. Both present identical keys and signed bytes. Even an established browser cannot detect omission of a revision it has never seen. A second trusted device or a separately retained recent checkpoint supplies information that the snapshot alone lacks.

### Serialization is part of the predicate

The checkpoint uses `JSON.stringify(rows)` in stored order. [Revision comparison](../../browser-extension/src/utils/credentials.ts) instead sorts object entries recursively when comparing individual edits. Two rows with reordered properties can compare equal as edits yet hash differently as a serialized history. A compatible writer must preserve the accepted prefix byte for byte under the client’s serializer. Sorting an entire file before hashing is a protocol change.

An intact prefix also cannot prevent an authorized writer appending a later deletion. The predicate protects continuity, while the application decides which revision to display.
