import { endianness } from "node:os";
import type { Readable, Writable } from "node:stream";

// Chromium uses a native-endian length followed by UTF-8 JSON. Reuse that
// framing over the private local sockets so neither transport needs a parser
// for lines, shell commands or unbounded messages.
const le = endianness() === "LE";
const max = 70_000;
export function frame(message: unknown) {
  const body = Buffer.from(JSON.stringify(message));
  if (!body.length || body.length > max) throw Error("Invalid frame size");
  const prefix = Buffer.alloc(4);
  if (le) prefix.writeUInt32LE(body.length);
  else prefix.writeUInt32BE(body.length);
  return Buffer.concat([prefix, body]);
}

export function send(out: Writable, message: unknown) {
  out.write(frame(message));
}

export function listenFrames(input: Readable, receive: (value: unknown) => void, stop: () => void) {
  let buffer = Buffer.alloc(0);
  let stopped = false;
  function end() {
    if (!stopped) { stopped = true; stop(); }
  }
  input.on("error", end).once("end", end).once("close", end);
  input.on("data", (chunk: Buffer) => {
    if (stopped) return;
    try {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 4) {
        const n = le ? buffer.readUInt32LE() : buffer.readUInt32BE();
        if (!n || n > max) throw Error("Invalid frame size");
        if (buffer.length < n + 4) return;
        const value = JSON.parse(buffer.toString("utf8", 4, n + 4));
        buffer = buffer.subarray(n + 4);
        receive(value);
      }
    } catch { end(); }
  });
}
