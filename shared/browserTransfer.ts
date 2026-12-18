// Public routing information only. Never put a label, vault ID or secret here.
export const hostName = "com.keyvault.transfer";
export const lifetime = 180_000;
export type Role = "send" | "receive";
export type Endpoint = { id: string; until: number; role: Role };
export type Pair = { from: Endpoint; to: Endpoint };
export type Stage = "ready" | "secret" | "receipt";
export type Packet = { type: Stage; iv: string; data: string };
export const shortId = (endpoint: Endpoint) => endpoint.id.slice(0, 12);
export const expired = (pair: Pair) => Date.now() >= Math.min(pair.from.until, pair.to.until);

export function endpoint(value: unknown): Endpoint {
  const e = value as Endpoint;
  const now = Date.now();
  if (!e || (e.role !== "send" && e.role !== "receive") ||
      typeof e.id !== "string" || !/^[a-f0-9]{32}$/.test(e.id) ||
      !Number.isSafeInteger(e.until) || e.until <= now || e.until > now + lifetime)
    throw Error("Invalid or expired transfer");
  return { id: e.id, until: e.until, role: e.role };
}

export function checkPair(value: unknown, self: Endpoint): Pair {
  const p = value as Pair;
  const from = endpoint(p.from), to = endpoint(p.to);
  const own = self.role === "send" ? from : to;
  if (from.role !== "send" || to.role !== "receive" || shortId(from) === shortId(to) ||
      self.id !== own.id || self.until !== own.until) throw Error("Wrong transfer");
  return { from, to };
}

export function packet(value: unknown, type: Stage): Packet {
  const p = value as Packet;
  if (!p || p.type !== type || typeof p.iv !== "string" || !/^[a-zA-Z0-9+/]{16}$/.test(p.iv) ||
      typeof p.data !== "string" || p.data.length > 65536 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(p.data))
    throw Error("Invalid transfer message");
  return { type, iv: p.iv, data: p.data };
}
