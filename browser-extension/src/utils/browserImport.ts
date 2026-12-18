import { CsvError, passwordRecords } from "./csvRecords";
import {
  createNewPasswordCred, credentialRevisionKey, updatePasswordCred,
  type PasswordAdditionCred as Login, type PasswordCred,
} from "./credentials";

export const maxCsvBytes = 4 * 1024 * 1024;
const maxRows = 10_000;
type Input = Pick<Login, "username" | "url" | "password"> & {
  line: number; name: string; note: string; href: string; account: string;
};
type Skipped = { line: number; kind: "skipped"; reason: string };
export type Candidate = Input & {
  kind: "new" | "duplicate" | "conflict";
  reason: string;
  matches: Login[];
};
export type PreviewRow = Skipped | Candidate;
export type Decision = "add" | "skip" | number; // A number selects the exact saved login to update.
export type Decisions = ReadonlyMap<number, Decision>;

function website(url: string) {
  if (!/^https?:\/\/[^/\\?#\s]/i.test(url) || /[\s\\\x00-\x1f\x7f]/.test(url)) return;
  try {
    const parsed = new URL(url);
    if (!parsed.username && !parsed.password) return parsed;
  } catch { /* Show a fixed error without echoing a possibly sensitive URL. */ }
}

const accountKey = (origin: string, username: string) => JSON.stringify([origin, username]);

export function parseBrowserCsv(text: string): (Input | Skipped)[] {
  if (text.length > maxCsvBytes || new TextEncoder().encode(text).length > maxCsvBytes)
    throw new CsvError("Choose a CSV of 4 MiB or smaller.");
  const result: (Input | Skipped)[] = [];
  for (const row of passwordRecords(text)) {
    if (result.length >= maxRows) throw new CsvError("Import up to 10,000 logins at a time.");
    const { line } = row;
    const skip = (reason: string) => result.push({ line, kind: "skipped", reason });
    if (row.error) { skip(row.error); continue; }
    const { url, username, password, note, name } = row;
    const site = website(url);
    if (!site) skip("Expected a valid HTTP or HTTPS address without embedded credentials.");
    else if (!password) skip("Missing password.");
    else if ([username, password, note, name].some(field => field.includes("\0"))) skip("Invalid null character.");
    else result.push({ line, url, username, password, name, note,
      account: accountKey(site.origin, username), href: site.href });
  }
  if (!result.length) throw new CsvError("No logins found. Choose a password export with data below the header.");
  return result;
}

export async function readBrowserCsv(file: File) {
  if (file.size > maxCsvBytes) throw new CsvError("Choose a CSV of 4 MiB or smaller.");
  const bytes = await file.arrayBuffer();
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { throw new CsvError("Choose a UTF-8 CSV exported by the browser."); }
  finally { new Uint8Array(bytes).fill(0); }
  return parseBrowserCsv(text);
}

function indexLogins(logins: Login[]) {
  const index = new Map<string, Login[]>();
  for (const login of logins) {
    const site = website(login.url);
    if (!site) continue;
    const key = accountKey(site.origin, login.username);
    const group = index.get(key) ?? [];
    group.push(login);
    index.set(key, group);
  }
  return index;
}

function withNote(description: string, note: string) {
  if (!note || description === note || description.endsWith("\n\n" + note)) return description;
  return description ? description + "\n\n" + note : note;
}

// Paths may distinguish two accounts on one host. Never apply an update
// across paths, schemes, ports, subdomains or usernames.
export function canUpdate(row: Candidate, saved: Login) {
  return row.kind === "conflict" && row.href === website(saved.url)?.href && row.username === saved.username;
}

export function previewBrowserImport(input: ReturnType<typeof parseBrowserCsv>, logins: Login[]): PreviewRow[] {
  const index = indexLogins(logins);
  const seen = new Map<string, number>();
  const multiple = new Set<string>();
  const accounts = new Set<string>();
  const rows = input.map((row): PreviewRow => {
    if ("kind" in row) return row;
    const key = JSON.stringify([row.href, row.username, row.password, row.note]);
    const first = seen.get(key);
    const matches = index.get(row.account) ?? [];
    if (first) return { ...row, matches, kind: "duplicate", reason: "Repeats line " + first + "." };
    seen.set(key, row.line);
    if (accounts.has(row.account)) multiple.add(row.account);
    accounts.add(row.account);
    const same = matches.filter(item => website(item.url)?.href === row.href);
    if (same.some(item => item.password === row.password && withNote(item.description, row.note) === item.description))
      return { ...row, matches, kind: "duplicate", reason: "Already saved in Keyvault." };
    if (matches.length) {
      const reason = !same.length ? "Same site and username, different URL." :
        same.some(item => item.password === row.password) ? "The file has an additional note." :
        "The saved password differs.";
      return { ...row, matches, kind: "conflict", reason };
    }
    return { ...row, matches, kind: "new", reason: "" };
  });
  for (const row of rows) {
    if (row.kind === "new" && multiple.has(row.account)) {
      row.kind = "conflict";
      row.reason = "Multiple logins in this file share a site and username.";
    }
  }
  return rows;
}

export function decision(row: PreviewRow, choices: Decisions): Decision {
  if (row.kind === "duplicate" || row.kind === "skipped") return "skip";
  return choices.get(row.line) ?? (row.kind === "new" ? "add" : "skip");
}

export function totals(rows: PreviewRow[], choices: Decisions) {
  let added = 0, updated = 0;
  for (const row of rows) {
    const action = decision(row, choices);
    if (action === "add") added++;
    else if (typeof action === "number") updated++;
  }
  return { added, updated, skipped: rows.length - added - updated };
}

export class ImportChanged extends Error {}

// Called inside withCurrentLogins. Check each affected account against the
// preview before appending anything. Unrelated edits need not block an import.
export function planBrowserImport(rows: PreviewRow[], choices: Decisions, current: Login[]) {
  const index = indexLogins(current);
  const checked = new Set<string>();
  const updated = new Set<number>();
  const changes: { next: PasswordCred; base?: Login }[] = [];
  for (const row of rows) {
    const action = decision(row, choices);
    if (action === "skip" || row.kind === "skipped") continue;
    if (!checked.has(row.account)) {
      const latest = index.get(row.account) ?? [];
      const revisions = new Set(latest.map(credentialRevisionKey));
      if (latest.length !== row.matches.length || row.matches.some(item => !revisions.has(credentialRevisionKey(item))))
        throw new ImportChanged();
      checked.add(row.account);
    }
    if (action === "add") {
      changes.push({ next: createNewPasswordCred({
        url: row.url, username: row.username, password: row.password, description: row.note || row.name,
      }) });
    } else {
      const base = row.matches.find(login => login.id === action);
      if (!base || !canUpdate(row, base) || updated.has(action)) throw new ImportChanged();
      updated.add(action);
      changes.push({ base, next: updatePasswordCred(base, {
        password: row.password, description: withNote(base.description, row.note),
      }) });
    }
  }
  return changes;
}
