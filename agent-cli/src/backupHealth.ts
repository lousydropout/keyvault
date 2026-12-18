import { createConnection } from "node:net";
import { categories, healthy, report, summary, titles, type Check, type HealthEndpoint } from "../../shared/backupHealth.ts";
import { listenFrames, send } from "./nativeFrames.ts";

export function requestCheck(path: string, session: HealthEndpoint, mode: Check) {
  const socket = createConnection(path);
  console.log("Connection " + session.id.slice(0, 12) + " · Confirm " + titles[mode] + " in the extension. Keep the panel open. No repairs will run.");
  let done = false;
  const timer = setTimeout(stop, session.until - Date.now());
  function stop() {
    clearTimeout(timer);
    socket.destroy();
    if (!done) {
      done = true;
      process.exitCode = 1;
      console.error("Verification ended without a report. Check the extension, update the helper and reconnect.");
    }
  }
  socket.once("connect", () => send(socket, { mode }));
  listenFrames(socket, value => {
    if (done) return;
    const r = report(value, mode);
    done = true;
    stop();
    console.log("\n" + summary(r).join("\n"));
    for (let start = 0; start < r.results.length; start += 4) {
      const page = r.results.slice(start, start + 4);
      const format = (s: string) => s.padStart(13);
      console.log("\n" + "Inventory".padEnd(16) + page.map((_, i) =>
        format(start + i ? "Backup " + (start + i) : "Primary")).join(""));
      for (const label of categories)
        console.log(label.padEnd(16) + page.map(row => format(String(row.counts?.[label] ?? "—"))).join(""));
    }
    console.log("\n" + (mode === "quick" ? "Reused verified batches. Run Deep verification to read every original." :
      mode === "deep" ? "Checked remote history with the unlocked vault. Test your exported files with Recovery rehearsal." :
      "Used the supplied recovery files in memory. No vault was installed."));
    if (!healthy(r)) {
      process.exitCode = 2;
      if (r.results.some(v => v.status === "behind"))
        console.log("After primary sync finishes, open Sync → Additional backups → Back up now for the lagging copy.");
      if (r.results.some(v => ["rollback", "different", "ahead"].includes(v.status)))
        console.log("Preserve both histories. Investigate the mismatch before changing either copy.");
      if (r.results.some(v => v.status === "failed"))
        console.log("Check provider access in Sync, then retry. A failed check does not prove the data is lost.");
    }
  }, stop);
}
