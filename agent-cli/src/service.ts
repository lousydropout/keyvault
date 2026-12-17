import { once } from "node:events";
import { chmodSync, mkdtempSync, rmdirSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { join } from "node:path";
import type { Broker } from "./broker.ts";

// Give each sandbox only its own socket directory. No TCP or admin endpoint.
export async function listen(root: string, broker: Broker) {
  const dir = mkdtempSync(join(root, "run-"));
  const path = join(dir, "agent.sock");
  const clients = new Set<Socket>();
  const server = createServer((socket) => {
    clients.add(socket);
    const disconnected = new AbortController();
    const timeout = setTimeout(() => socket.destroy(), 2_000);
    socket.on("error", () => socket.destroy());
    socket.once("close", () => {
      clearTimeout(timeout);
      clients.delete(socket);
      disconnected.abort();
    });
    let frame = "";
    let received = false;
    socket.on("data", (chunk) => {
      if (received || frame.length + chunk.length > 64) return socket.destroy();
      frame += chunk.toString("latin1");
      if (!frame.includes("\n")) return;
      clearTimeout(timeout);
      received = true;
      socket.setTimeout(45_000, () => socket.destroy());
      if (!/^[a-z_]+\n$/.test(frame)) return socket.destroy();
      void broker
        .call(frame.slice(0, -1), disconnected.signal)
        .then((reply) => {
          if (!socket.destroyed) socket.end(JSON.stringify(reply) + "\n");
        })
        .catch(() => socket.destroy());
    });
  });
  server.maxConnections = 16;
  try {
    // Reject paths too long for sockaddr_un before the OS can truncate them.
    if (Buffer.byteLength(path) > 103) throw Error("Socket path too long");
    server.listen(path);
    await once(server, "listening");
    chmodSync(path, 0o600);
  } catch (err) {
    server.close();
    rmdirSync(dir);
    throw err;
  }
  const closed = once(server, "close").then(() => rmdirSync(dir));
  function close() {
    if (server.listening) {
      broker.revoke();
      for (const socket of clients) socket.destroy();
      server.close();
    }
    return closed;
  }
  return { close, path };
}
