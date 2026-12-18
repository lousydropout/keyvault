#!/usr/bin/env node
import { createConnection, createServer, type Socket } from "node:net";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { checkPair, endpoint, hostName, lifetime, packet, shortId, type Endpoint } from "../../shared/browserTransfer.ts";
import { setupEndpoint, setupLifetime, type SetupEndpoint } from "../../shared/s3Setup.ts";
import { checkMode, healthEndpoint, report, type Check, type HealthEndpoint } from "../../shared/backupHealth.ts";
import { requestCheck } from "./backupHealth.ts";
import { interactive } from "./interactive.ts";
import { githubHelp, githubSetup } from "./githubSetup.ts";
import { s3Setup, setupHelp } from "./s3Setup.ts";
import { frame, listenFrames, send } from "./nativeFrames.ts";
import { privateDirectory } from "./vault.ts";

const help = `Keyvault browser setup and transfer · Linux
  keyvault-browser [--interactive | -i]   Guided menu (default in a terminal)
  keyvault-browser install chrome|brave|chromium EXTENSION_ID
  keyvault-browser uninstall chrome|brave|chromium
  keyvault-browser browsers
  keyvault-browser verify quick|deep|recovery CONNECTION_ID
  keyvault-browser send --from SOURCE_ID --to DESTINATION_ID

${githubHelp}
${setupHelp}

Install for each browser. In both unlocked panels open Settings → Browser transfer.
Choose Send and Receive, then use the temporary IDs shown there. Leave this
command running and confirm in both panels. Never enter a secret in the terminal.`;
const browsers = { chrome: "google-chrome", brave: "BraveSoftware/Brave-Browser", chromium: "chromium" };
const idPattern = /^[a-p]{32}$/;
const root = () => privateDirectory(join(homedir(), ".keyvault-browser"));
const socketPath = (e: Endpoint | HealthEndpoint) => {
  const path = join(root(), `${e.role}-${e.id}-${e.until}.sock`);
  if (Buffer.byteLength(path) > 103) throw Error("Home path too long");
  return path;
};

const setupPath = (id: string) => {
  const path = join(root(), "s3-" + id + ".sock");
  if (Buffer.byteLength(path) > 103) throw Error("Home path too long");
  return path;
};

function manifestPath(browser: string) {
  if (!Object.hasOwn(browsers, browser)) throw Error("Unknown browser");
  const config = process.env.XDG_CONFIG_HOME || join(homedir(), ".config");
  const folder = join(config, browsers[browser as keyof typeof browsers], "NativeMessagingHosts");
  return join(folder, hostName + ".json");
}

function installed(browser: string) {
  const path = manifestPath(browser);
  if (!lstatSync(path, { throwIfNoEntry: false })) return;
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  const match = /^chrome-extension:\/\/([a-p]{32})\/$/.exec(manifest.allowed_origins?.[0]);
  if (!match || manifest.path !== join(root(), browser + "-host")) throw Error("Unknown installation");
  return match[1];
}

// Each browser runs a standalone copy, so rebuilding the owner CLI does not
// update an existing installation. Never run the host to check its version.
function needsUpdate(browser: string) {
  const file = join(root(), browser + ".cjs");
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.uid !== process.getuid!() || stat.mode & 0o077) return true;
  const current = readFileSync(process.argv[1]);
  return stat.size !== current.length || !readFileSync(file).equals(current);
}

function install(browser: string, id?: string) {
  const manifest = manifestPath(browser);
  const program = join(root(), browser + ".cjs");
  const launcher = join(root(), browser + "-host");
  if (id === undefined) {
    if (JSON.parse(readFileSync(manifest, "utf8")).path !== launcher) throw Error("Unknown installation");
    for (const file of [manifest, launcher, program]) unlinkSync(file);
    console.log("Removed the " + browser + " host. Close open transfer panels to end any existing sessions.");
    return;
  }
  if (!idPattern.test(id)) throw Error("Invalid extension ID");
  mkdirSync(dirname(manifest), { recursive: true, mode: 0o700 });
  const replace = (path: string, data: string | Buffer, mode = 0o600) => {
    const temp = path + "." + randomUUID();
    writeFileSync(temp, data, { mode, flag: "wx" });
    renameSync(temp, path);
  };
  // Browser launches do not inherit the developer's shell PATH.
  const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'";
  replace(program, readFileSync(process.argv[1]));
  replace(launcher, `#!/bin/sh
exec ${quote(process.execPath)} ${quote(program)} native ${id} "$@"
`, 0o700);
  replace(manifest, JSON.stringify({ name: hostName, description: "Keyvault local transfer",
    path: launcher, type: "stdio", allowed_origins: ["chrome-extension://" + id + "/"] }, null, 2));
  console.log("Installed for " + browser + " extension " + id + ". Start a connection from the extension when ready.");
}

// One browser starts one native host per panel. No background daemon, HTTP
// listener, credential store or connection to the separate coding-agent host.
function native(id: string, origin: string) {
  if (!idPattern.test(id) || origin !== "chrome-extension://" + id + "/") throw Error("Wrong origin");
  let self: Endpoint | SetupEndpoint | HealthEndpoint | undefined;
  let mode: Check | undefined;
  let client: Socket | undefined;
  let paired = false;
  let closed = false;
  let timer = setTimeout(stop, 5000);
  const server = createServer(socket => {
    if (closed || client || !self) return socket.destroy();
    client = socket;
    if (self.role === "s3") send(socket, self);
    listenFrames(socket, value => {
      if (!self || closed) throw Error();
      if (self.role === "verify") {
        if (mode) throw Error();
        mode = checkMode((value as { mode: unknown }).mode);
        send(process.stdout, { type: "verify", mode });
      } else if (self.role === "s3") {
        const cipher = (value as { cipher: string }).cipher;
        if (paired || typeof cipher !== "string" || !/^[A-Za-z0-9+/]{512}$/.test(cipher)) throw Error();
        paired = true;
        send(process.stdout, { cipher });
      } else if (!paired) {
        const pair = checkPair(value, self);
        paired = true;
        send(process.stdout, { type: "pair", ...pair });
      } else {
        send(process.stdout, value);
      }
    }, stop);
  });
  function stop() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    client?.destroy();
    server.close();
    process.stdin.destroy();
  }
  server.on("error", stop);
  process.stdout.on("error", stop);
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  listenFrames(process.stdin, value => {
    if (closed) return;
    if (!self) {
      const role = (value as { role: string }).role;
      self = role === "verify" ? healthEndpoint(value) : role === "s3" ? setupEndpoint(value) : endpoint(value);
      clearTimeout(timer);
      timer = setTimeout(stop, self.until - Date.now());
      server.listen(self.role === "s3" ? setupPath(self.id) : socketPath(self), () => send(process.stdout, { type: "listening" }));
    } else if (self.role === "verify" && mode && client) {
      client.end(frame(report(value, mode)), () => send(process.stdout, { type: "sent" }));
      mode = undefined;
    } else if (paired && client && self.role === "s3") {
      const proof = (value as { proof: string }).proof;
      if (typeof proof !== "string" || !/^[a-f0-9]{32}$/.test(proof)) return stop();
      client.end(frame({ proof }));
      paired = false;
    } else if (paired && client) send(client, value);
    else stop();
  }, stop);
}

function privateSocket(file: string) {
  const st = lstatSync(join(root(), file), { throwIfNoEntry: false });
  if (st?.isSocket() && st.uid === process.getuid!() && !(st.mode & 0o077)) return st;
}

// Connecting consumes a single-use session. List only public fingerprints here.
function setups() {
  const result: string[] = [];
  for (const file of readdirSync(root())) {
    const match = /^s3-([a-f0-9]{32})\.sock$/.exec(file);
    const stat = match && privateSocket(file);
    if (stat && stat.mtimeMs + setupLifetime > Date.now()) result.push(match[1]);
  }
  return result;
}

function checks() {
  const result: HealthEndpoint[] = [];
  for (const file of readdirSync(root())) {
    const m = /^verify-([a-f0-9]{32})-(\d{13})\.sock$/.exec(file);
    if (m && privateSocket(file) && Number(m[2]) > Date.now())
      result.push(healthEndpoint({ role: "verify", id: m[1], until: Number(m[2]) }));
  }
  return result;
}

function verify(session: HealthEndpoint, mode: Check) {
  requestCheck(socketPath(session), session, mode);
}

function sessions() {
  const result: Endpoint[] = [];
  for (const file of readdirSync(root())) {
    const match = /^(send|receive)-([0-9a-f]{32})-(\d{13})\.sock$/.exec(file);
    if (!match) continue;
    const until = Number(match[3]);
    if (!privateSocket(file)) continue;
    if (until <= Date.now()) continue;
    result.push(endpoint({ role: match[1], id: match[2], until }));
  }
  return result;
}

function relay(from: Endpoint, to: Endpoint) {
  const source = createConnection(socketPath(from));
  const destination = createConnection(socketPath(to));
  let step = 0;
  const deadline = setTimeout(stop, Math.min(lifetime, from.until - Date.now(), to.until - Date.now()));
  function stop() {
    if (step < 0) return;
    step = -1;
    clearTimeout(deadline);
    source.destroy();
    destination.destroy();
    console.error("Transfer ended without confirmation. Check both panels before retrying.");
    process.exitCode = 1;
  }
  function connected() {
    if (source.connecting || destination.connecting || step !== 0) return;
    step++;
    for (const socket of [source, destination]) send(socket, { from, to });
    console.log("Check the IDs. Choose Accept transfer in the receiving browser, then select what to send in the source browser.");
  }
  source.on("connect", connected);
  destination.on("connect", connected);
  listenFrames(destination, value => {
    if (step !== 1 && step !== 3) throw Error();
    send(source, packet(value, step === 1 ? "ready" : "receipt"));
    step++;
  }, stop);
  listenFrames(source, value => {
    if (step === 2) {
      send(destination, packet(value, "secret"));
      step++;
    } else if (step === 4 && (value as { type: string }).type === "confirmed") {
      step = -1;
      clearTimeout(deadline);
      for (const socket of [source, destination]) socket.end(frame({ type: "done" }));
      console.log("Recipient confirmed encrypted storage. For sync connections, review and choose Verify and apply in the receiving browser.");
    } else throw Error();
  }, stop);
}

function main(args: string[]) {
  const tty = process.stdin.isTTY && process.stdout.isTTY;
  if ((!args.length && !tty) || args[0] === "--help") return console.log(help);
  if (process.platform !== "linux") throw Error("Linux required");
  process.umask(0o077);
  const [command, a, b, c, d] = args;
  const cleanup = command === "s3" && a === "cleanup" && args.length === 2;
  if (cleanup || !args.length || (args.length === 1 && (command === "--interactive" || command === "-i"))) {
    if (!tty) {
      console.error("Interactive mode needs a terminal. Use --help for scripted commands.");
      process.exitCode = 1;
      return;
    }
    return interactive({ browsers: Object.keys(browsers), extensionId: idPattern, installed, install, needsUpdate,
      root, setups, setupPath, sessions, relay, checks, verify }, cleanup);
  }
  if (command === "github" && a === "setup") {
    void githubSetup(args.slice(2)).catch(() => {
      console.error("Check gh authentication, owner and repository name. Check GitHub before retrying.\n" + githubHelp);
      process.exitCode = 1;
    });
    return;
  }
  if (command === "s3" && a === "setup") {
    void s3Setup(args.slice(2), setupPath).catch(() => {
      console.error("Check your AWS CLI, permissions and setup ID. Reinstall the latest native host if necessary.");
      process.exitCode = 1;
    });
    return;
  }
  if (command === "native") return native(a, b);
  if (command === "install" && args.length === 3) return install(a, b);
  if (command === "uninstall" && args.length === 2) return install(a);
  if (command === "verify" && args.length === 3) {
    const matches = checks().filter(e => e.id.slice(0, 12) === b);
    if (matches.length !== 1) {
      console.error("Open Settings → Verify backups → Connect to CLI and use the new connection ID.");
      process.exitCode = 1;
      return;
    }
    return verify(matches[0], checkMode(a));
  }
  if (command === "browsers" && args.length === 1) {
    const available = sessions();
    for (const e of available) console.log(shortId(e), e.role, Math.ceil((e.until - Date.now()) / 1000) + "s left");
    const from = available.filter(e => e.role === "send"), to = available.filter(e => e.role === "receive");
    if (from.length === 1 && to.length === 1) {
      console.log("Check both IDs, then run from the repository root:");
      console.log("node agent-cli/dist/keyvault-browser.cjs send --from " + shortId(from[0]) + " --to " + shortId(to[0]));
    }
    const pending = checks();
    for (const check of pending) console.log(check.id.slice(0, 12), "verify", Math.ceil((check.until - Date.now()) / 1000) + "s left");
    if (!pending.length && !available.length) console.log("No sessions. Open Settings → Browser transfer in both unlocked profiles.");
    return;
  }
  if (command === "send" && args.length === 5 && a === "--from" && c === "--to") {
    const available = sessions();
    const lookup = (id: string) => available.filter(e => shortId(e) === id);
    const from = lookup(b), to = lookup(d);
    if (from.length !== 1 || to.length !== 1 || from[0].role !== "send" || to[0].role !== "receive") {
      console.error("Check the Send and Receive IDs with keyvault-browser browsers. Start new sessions if expired.");
      process.exitCode = 1;
      return;
    }
    return relay(from[0], to[0]);
  }
  console.error(help);
  process.exitCode = 1;
}

try { main(process.argv.slice(2)); }
catch {
  if (process.argv[2] !== "native") console.error("Check the browser, extension ID and private home directory. See --help.");
  process.exitCode = 1;
}
