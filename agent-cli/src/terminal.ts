import { clearScreenDown, emitKeypressEvents, moveCursor, type Key } from "node:readline";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

export const back = Symbol("Main menu");
export const quit = Symbol("Quit");
const ansi = process.env.TERM !== "dumb";
const accent = (s: string) => ansi && !process.env.NO_COLOR ? `\x1b[1;36m${s}\x1b[0m` : s;

// Keep normal line editing for public identifiers. No line history survives a prompt.
async function ask(prompt: string) {
  const rl = createInterface({ input: stdin, output: stdout, historySize: 0 });
  const controller = new AbortController();
  const stop = () => controller.abort();
  rl.once("SIGINT", stop);
  rl.once("close", stop);
  try {
    return (await rl.question(accent(prompt + " "), { signal: controller.signal })).trim();
  } catch {
    console.log();
    throw quit;
  } finally {
    rl.close();
  }
}

export async function field(prompt: string, valid: (s: string) => boolean, hint: string) {
  for (;;) {
    const input = await ask(prompt + " (blank to cancel)");
    if (!input) throw back;
    if (valid(input)) return input;
    console.log(hint);
  }
}

export async function confirm(action: string) {
  const answer = await ask(action + " [y/N]");
  if (!/^y(es)?$/i.test(answer)) {
    console.log("Canceled.");
    throw back;
  }
}

export async function confirmReveal(prompt: string) {
  if (!stdin.isTTY || !stdout.isTTY) return false;
  console.log("Only use a private terminal. Screen sharing, recordings, scrollback and clipboard history can expose the key.");
  return (await ask(prompt + " Type SHOW to continue or Enter to cancel.")) === "SHOW";
}

export async function showOnce(details: string) {
  if (!stdin.isTTY || !stdout.isTTY) throw Error("Private terminal required");
  // Keep secrets off normal scrollback on terminals that implement the alternate screen.
  const clear = () => { if (ansi) stdout.write("\x1b[2J\x1b[H\x1b[?1049l"); };
  try {
    if (ansi) stdout.write("\x1b[?1049h\x1b[2J\x1b[H");
    stdout.write(details + "\n");
    await ask("Press Enter when copied. The CLI cannot show this secret again.");
  } finally {
    clear();
  }
}

// Numbered choices also work on dumb terminals and long lists. Avoid cursor
// movement if a menu could wrap or scroll beyond the top of the terminal.
export async function choose(title: string, items: string[], main = false, refreshFirst?: () => boolean) {
  console.log("\n" + accent(title));
  const rows = items.map((item, i) => "  " + (i + 1) + ". " + item);
  const exit = main ? "q quit" : "Esc main menu · q quit";
  if (!ansi || !stdout.rows || stdout.rows <= rows.length + 2 || !stdout.columns || stdout.columns < 58 ||
      rows.some(row => row.length >= stdout.columns)) {
    console.log(rows.join("\n"));
    for (;;) {
      const input = await ask(main ? "Number or q to quit" : "Number, blank for main menu or q to quit");
      if (input === "q" || (!input && main)) throw quit;
      if (!input) throw back;
      if (/^[1-9]\d*$/.test(input) && Number(input) <= items.length) return Number(input) - 1;
    }
  }

  let index = 0, digits = "";
  let refresh: ReturnType<typeof setInterval> | undefined;
  function draw() {
    console.log(rows.map((row, i) => i === index ? accent("› " + row.slice(2)) : row).join("\n"));
    stdout.write("↑ ↓ or number · Enter select · " + exit);
  }
  emitKeypressEvents(stdin);
  stdin.setRawMode(true);
  try {
    return await new Promise<number>((resolve, reject) => {
      const stop = () => finish(quit);
      function finish(reason?: symbol) {
        clearInterval(refresh);
        stdin.off("keypress", press);
        stdin.off("end", stop);
        if (reason) reject(reason);
        else resolve(index);
      }
      function press(_: string, key: Key) {
        if (key.name === "q" || (key.ctrl && (key.name === "c" || key.name === "d"))) return stop();
        if (key.name === "escape") return finish(main ? quit : back);
        if (key.name === "return" || key.name === "enter") return finish();
        if (key.name === "up" || key.name === "down") {
          digits = "";
          index = (index + (key.name === "down" ? 1 : -1) + rows.length) % rows.length;
        } else if (key.name && /^\d$/.test(key.name)) {
          digits = Number(digits + key.name) <= rows.length ? digits + key.name : key.name;
          if (!Number(digits) || Number(digits) > rows.length) return;
          index = Number(digits) - 1;
        } else return;
        moveCursor(stdout, 0, -rows.length);
        stdout.write("\r");
        clearScreenDown(stdout);
        draw();
      }
      stdin.on("keypress", press);
      stdin.once("end", stop);
      // Only refresh the idle first choice. Never move a highlight while the
      // user is navigating to a different action or entering a menu number.
      if (refreshFirst) refresh = setInterval(() => {
        if (index !== 0 || digits) return;
        try { if (refreshFirst()) finish(); }
        catch { finish(back); }
      }, 750);
      stdin.resume();
      draw();
    });
  } finally {
    clearInterval(refresh);
    stdin.setRawMode(false);
    stdin.pause();
    console.log();
  }
}
