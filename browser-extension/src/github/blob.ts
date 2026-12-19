// Git object IDs are a consistency check for ASCII wire entries. Recovery
// still authenticates the encrypted records with the original vault key.
export async function gitBlobId(text: string, idLength: number) {
  const data = new TextEncoder().encode("blob " + text.length + "\0" + text);
  const digest = await crypto.subtle.digest(idLength === 40 ? "SHA-1" : "SHA-256", data);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}
