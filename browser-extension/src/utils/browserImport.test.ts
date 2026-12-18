import { describe, expect, it } from "bun:test";
import {
  canUpdate, decision, ImportChanged, maxCsvBytes, parseBrowserCsv, planBrowserImport,
  previewBrowserImport, readBrowserCsv, totals, type Decision,
} from "./browserImport";
import { createNewPasswordCred, type PasswordAdditionCred } from "./credentials";
import { credentialsToCSV, parseCSV } from "./csv";
import { CsvError } from "./csvRecords";

const header = "url,username,password,note\n";
const url = "https://site.example";
const saved = createNewPasswordCred({url, username:"alex", password:"old", description:"keep",
  otp: { type:"hotp", secret:"MZXW6", algorithm:"SHA1", digits:6, counter:"77" },
  passkeys: [{ id:"test-key", privateKey:"fixture", username:"alex", rpId:"site.example", userHandle:"abc", createdAt:1 }],
});
const preview = (body: string, existing: PasswordAdditionCred[] = [saved]) =>
  previewBrowserImport(parseBrowserCsv(header + body), existing);
const choices = (...entries: [number, Decision][]) => new Map(entries);

describe("browser password CSV", () => {
  it("supports reordered three-column headers, BOM, Unicode and empty usernames", () => {
    const rows = parseBrowserCsv('\uFEFF"PASSWORD",extra, Username ,url\r\n"  密碼,🍎  ",ignored,,https://例子.test');
    expect(rows[0]).toMatchObject({ username:"", password:"  密碼,🍎  ", url:"https://例子.test" });
  });
  it("keeps whitespace, escaped quotes, commas and multiline notes and passwords intact", () => {
    const rows = parseBrowserCsv(header + 'https://test.test,u,"a\r\nb","a,""b""\n\nc"\r\nhttps://site.test,u,p,');
    expect(rows[0]).toMatchObject({password:"a\r\nb", note:'a,"b"\n\nc'});
    expect(rows[1].line).toBe(6);
  });
  it("round-trips multiline CSV in password-only Keyvault backups", () => {
    const fixture = createNewPasswordCred({url, username:"alex", password: 'testing\n"line\r\n2"', description: "note\r\nnote"});
    const result = parseCSV(credentialsToCSV([fixture]));
    expect(result.success && result.credentials[0].password).toBe(fixture.password);
    expect(result.success && result.credentials[0].description).toBe(fixture.description);
  });
  it("accepts older four-column exports and keeps the display name as fallback", () => {
    const rows = previewBrowserImport(parseBrowserCsv("name,url,username,password\rExample,https://example.test,u,p"), []);
    expect(planBrowserImport(rows, choices(), [])[0].next).toMatchObject({description:"Example"});
  });
  for (const input of ["", header, "password,url\np,https://site.test", "url,username,password,PASSword\nx,y,a,b",
    "username,url,,password\nu,x,,p", header + 'https://test.test,x,"secret,', header + 'https://test.test,x,"secret"oops,',
    header + 'https://test.test,x,se"cret,']) {
    it("rejects malformed or ambiguous data without echoing values", () => {
      expect(() => parseBrowserCsv(input)).toThrow(CsvError);
      try { parseBrowserCsv(input); } catch (error) { expect(String(error)).not.toContain("secret"); }
    });
  }
  it("rejects files exceeding the byte limit before reading and rejects broken UTF-8", async () => {
    const oversized = { size: maxCsvBytes + 1, arrayBuffer: () => { throw new Error("read"); } } as unknown as File;
    await expect(readBrowserCsv(oversized)).rejects.toThrow("4 MiB");
    await expect(readBrowserCsv(new File([new Uint8Array([255])], "bad.csv"))).rejects.toThrow("UTF-8");
  });
  it("bounds rows and column counts", () => {
    expect(() => parseBrowserCsv(header + "https://test.test,u,p,\n".repeat(10_001))).toThrow("10,000");
    expect(() => parseBrowserCsv(header + ",".repeat(65))).toThrow("columns");
  });
  it("skips incomplete rows and invalid addresses without echoing their contents", () => {
    const rows = preview(["https://a.test,user,p", "https://a.test,user,,", "bad,user,p,",
      "https://x:y@test.test,u,p,", "android://app,u,p,", "javascript:alert(1),u,p,", "https://a.test,u,p,\0",
      "http://test.test,user,p,"].join("\n"));
    expect(rows.map(row => row.kind)).toEqual([...Array(7).fill("skipped"), "new"]);
    expect(JSON.stringify(rows)).not.toContain("x:y");
    expect(planBrowserImport(rows, choices(), [])[0].next.url).toBe("http://test.test");
  });
});

describe("decisions and concurrent changes", () => {
  it("ignores exact saved and within-file repeats even when an add is requested", () => {
    const rows = preview(url + "/,alex,old,\n" + url + ",alex,old,\n" + url + ",other,new,");
    expect(rows.map(row => row.kind)).toEqual(["duplicate","duplicate","new"]);
    expect(totals(rows, choices([2,"add"]))).toEqual({added:1,updated:0,skipped:2});
    expect(totals(rows, choices([4,"skip"])).added).toBe(0);
  });
  it("requires explicit choices for conflicting file rows with no saved match", () => {
    const rows = preview(url + ",new,p1,\n" + url + ",new,p2,");
    expect(rows.map(row => row.kind)).toEqual(["conflict", "conflict"]);
    expect(planBrowserImport(rows, choices(), [])).toHaveLength(0);
    expect(planBrowserImport(rows, choices([3,"add"]), [])[0].next).toMatchObject({password:"p2"});
  });
  it("compares full URLs, exact usernames and distinct origins without upgrading HTTP", () => {
    const rows = preview([url+"/path,alex,p,", url+",Alex,p,", url+":3000,alex,p,",
      "http://site.example,alex,p,", "https://sub.site.example,alex,p,"].join("\n"));
    expect(rows.map(row => row.kind)).toEqual(["conflict","new","new","new","new"]);
    const [possible] = rows;
    expect(possible.kind === "conflict" && canUpdate(possible, saved)).toBe(false);
    expect(() => planBrowserImport(rows, choices([2,saved.id]), [saved])).toThrow(ImportChanged);
  });
  it("keeps existing by default, can add separately, and preserves factors and notes on update", () => {
    const rows = preview(url + ",alex,replacement,extra");
    expect(decision(rows[0], choices())).toBe("skip");
    const add = planBrowserImport(rows, choices([2,"add"]), [saved])[0];
    expect(add.base).toBeUndefined();
    expect(add.next).not.toHaveProperty("otp");
    expect(add.next).not.toHaveProperty("passkeys");
    const change = planBrowserImport(rows, choices([2,saved.id]), [saved])[0];
    expect(change.next).toMatchObject({ id:saved.id, password:"replacement", description:"keep\n\nextra",
      otp:saved.otp, passkeys:saved.passkeys });
    expect(change.next.timestamp).toBeGreaterThan(saved.timestamp);
    expect(saved.password).toBe("old");
    expect(preview(url + ",alex,replacement,extra", [change.next as PasswordAdditionCred])[0].kind).toBe("duplicate");
  });
  it("offers a note-only change for review", () => {
    expect(preview(url + ",alex,old,extra")[0].kind).toBe("conflict");
    expect(preview(url + ",alex,old,keep")[0].kind).toBe("duplicate");
  });
  it("prevents two replacements of the same saved record", () => {
    const rows = preview(url + ",alex,x,\n" + url + ",alex,y,");
    expect(() => planBrowserImport(rows, choices([2,saved.id],[3,saved.id]), [saved])).toThrow(ImportChanged);
  });
  it("protects an account changed or deleted since preview, even with an unchanged timestamp", () => {
    const rows = preview(url + ",alex,x,");
    for (const current of [[], [{...saved, password:"edited"}], [{...saved, otp:undefined}]])
      expect(() => planBrowserImport(rows, choices([2,saved.id]), current)).toThrow(ImportChanged);
  });
  it("rechecks newly added matches and accepts unrelated changes", () => {
    const rows = preview(url + ",alex,x,", []);
    expect(() => planBrowserImport(rows, choices(), [saved])).toThrow(ImportChanged);
    expect(planBrowserImport(rows, choices(), [{...saved,username:"other"}])).toHaveLength(1);
  });
});
