#!/usr/bin/env node
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { Broker, type Activity } from "./broker.ts";
import { demoProvider, providers, type Tokens } from "./providers.ts";
import { operations, parseGrant, type Policy } from "./policy.ts";
import { listen } from "./service.ts";
import { privateDirectory, store, unlock } from "./vault.ts";

const usage = `Keyvault owner console
  set github | set vercel       Save or replace a provider token
  serve NAME [options]          Start one scoped session
  demo NAME [options]           Try both providers offline with synthetic data

  --github OWNER/REPO --ref REF   Grant check summaries for one ref
  --vercel PROJECT_ID [--team TEAM_ID]   Grant deployment states
  --ttl 1m..60m                 Session lifetime (default 15m)
  --allow                       Preapprove these reads for this session
  --desktop                     Review in a local Python/Tk window

Default review requires an owner decision for each provider request.
Use revoke or Ctrl+C to close the session.`;

async function secret(prompt: string): Promise<string> {
  if (!process.stdin.isTTY || !process.stderr.isTTY) throw Error("TTY required");
  const output = new Writable({
    write(_chunk, _encoding, done) {
      done();
    },
  });
  const input = createInterface({ input: process.stdin, output, terminal: true, historySize: 0 });
  process.stderr.write(prompt);
  try {
    return await new Promise<string>((resolve, reject) => {
      input.once("line", resolve);
      input.once("close", () => reject(Error("Cancelled")));
      input.once("SIGINT", () => input.close());
    });
  } finally {
    input.close();
    process.stderr.write("\n");
  }
}

async function configure(root: string, provider: keyof Tokens) {
  const password = await secret("New local passphrase (15+ characters): ");
  if (password.length < 15 || password !== (await secret("Repeat passphrase: "))) {
    console.error("Passphrases must match and have at least 15 characters.");
    process.exitCode = 1;
    return;
  }
  const token = await secret("New " + provider + " token (replaces any previous value): ");
  await store(root, provider, password, token);
  console.log("Encrypted " + provider + " token saved.");
}

async function load(root: string, policy: Policy) {
  if (policy.demo) return demoProvider;
  const tokens: Tokens = {};
  for (const provider of ["github", "vercel"] as const) {
    if (policy[provider]) {
      tokens[provider] = await unlock(root, provider, await secret("Unlock " + provider + " token: "));
    }
  }
  return providers(policy, tokens);
}

async function run(root: string, policy: Policy, desktop: boolean) {
  const execute = await load(root, policy);
  const broker = new Broker(policy, execute, notify);
  const session = await listen(root, broker);
  const panel = desktop
    ? spawn("python3", ["-I", join(dirname(process.argv[1]), "panel.py")], {
        stdio: ["pipe", "pipe", "inherit"],
      })
    : undefined;
  const input = createInterface({ input: panel?.stdout ?? process.stdin });
  function sendPanel(message: object) {
    if (panel?.stdin.writable) panel.stdin.write(JSON.stringify(message) + "\n");
  }
  function notify(event: Activity) {
    if (panel) {
      sendPanel(event);
    } else {
      const decision =
        event.outcome === "requested" ? "   approve " + event.id + "  or  deny " + event.id : "";
      console.log(new Date().toISOString(), event.operation, event.outcome + decision);
    }
  }

  const timer = setTimeout(stop, Math.max(0, broker.expires - Date.now()));
  function stop() {
    if (broker.lifetime.signal.aborted) return;
    clearTimeout(timer);
    session.close().catch(() => {
      console.error("Could not remove the session directory.");
      process.exitCode = 1;
    });
    input.close();
    if (!panel) process.stdin.destroy();
    panel?.stdin.end();
    console.log("Session closed.");
  }
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  process.once("SIGHUP", stop);
  input.on("close", stop);
  input.on("line", (line) => {
    if (line === "revoke") return stop();
    // The offline panel can play the agent, subject to the same grant and review.
    if (panel && policy.demo) {
      const operation = operations.find((name) => line === "simulate " + name);
      if (operation) {
        void broker.call(operation, broker.lifetime.signal).then((simulation) => sendPanel({ simulation }));
        return;
      }
    }
    const match = /^(approve|deny) ([0-9a-f]{12})$/.exec(line);
    if (match) broker.decide(match[2], match[1] === "approve");
  });
  if (panel) {
    panel.on("error", () => {
      console.error("Desktop review requires Python 3 and Tk.");
      process.exitCode = 1;
      stop();
    });
    panel.on("exit", (code) => {
      if (code) process.exitCode = 1;
      stop();
    });
    panel.stdin.on("error", stop);
    sendPanel(broker.capabilities);
  }
  console.log(JSON.stringify(broker.capabilities));
  console.log("KEYVAULT_SOCKET=" + session.path);
  if (desktop && policy.demo) {
    console.log("Click Simulate agent request in the demo window. Close the window to stop.");
  } else {
    console.log(
      "Share only the session directory with the isolated agent. " +
        (desktop ? "Close the window to revoke." : "Type revoke to stop."),
    );
  }
}

async function main(args: string[]) {
  if (!args.length || args[0] === "--help") return console.log(usage);
  if (process.platform === "win32") throw Error("Unix required");
  process.umask(0o077);
  const root = privateDirectory(join(homedir(), ".keyvault-agent"));
  if (args.length === 2 && args[0] === "set" && (args[1] === "github" || args[1] === "vercel"))
    return configure(root, args[1]);
  let grant;
  try {
    grant = parseGrant(args);
  } catch {
    console.error(usage);
    process.exitCode = 1;
    return;
  }
  await run(root, grant.policy, grant.desktop);
}

main(process.argv.slice(2)).catch(() => {
  console.error(
    "Could not open Keyvault. Check the terminal, private directory, provider token and passphrase.",
  );
  process.exitCode = 1;
});
