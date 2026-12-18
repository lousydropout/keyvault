import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { describeField, detectFields, mappedAction, resolveFields } from "@/scripts/formMapping";
import { fillMapped } from "@/utils/fieldMappings";
import { createNewPasswordCred } from "@/utils/credentials";
import type { FieldSpec } from "../../../shared/formFields";

const account: FieldSpec = { role: "text", target: { id: "account" } };
const user: FieldSpec = { role: "username", target: { name: "user" } };
const password: FieldSpec = { role: "password", target: { id: "pwd" } };
const specs = [account, user, password];
const html = `<label for="account">Account ID or alias <a>Help</a></label><input id="account" value="private">
  <input name="user" aria-label="IAM username"><input id="pwd" type="password">`;
const form = (body: string) => '<form action="https://login.example.test/">' + body + '</form>';
const write = (specs: FieldSpec[], values: string[]) =>
  mappedAction({ action: "fillMappedFields", specs, usernameOnly: false, values }, () => {});
const visibility = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "checkVisibility");

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  Object.defineProperty(HTMLElement.prototype, "checkVisibility", { configurable: true, value: () => true });
  document.body.innerHTML = form(html);
});
afterEach(() => {
  if (visibility) Object.defineProperty(HTMLElement.prototype, "checkVisibility", visibility);
  else Reflect.deleteProperty(HTMLElement.prototype, "checkVisibility");
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("detects IAM roles using only metadata, omitting decoys and account preferences", () => {
  document.body.innerHTML = form(html + `<label><input type="checkbox">Remember this account</label>
    <input name="otp" autocomplete="one-time-code"><input id="card" autocomplete="cc-number">
    <input name="new" type="password" autocomplete="new-password"><input name="hidden" type="hidden">
    <input name="decoy" disabled><input name="read" readonly><div inert><input id="inert"></div>
    <div hidden><input id="hidden"></div><div aria-hidden="true"><input id="aria"></div>`);
  const getter = vi.spyOn(HTMLInputElement.prototype, "value", "get");
  const result = detectFields();
  expect(getter).not.toHaveBeenCalled();
  expect(result.map(row => row.role)).toEqual(["text", "username", "password"]);
  expect(result[0].label).toBe("Account ID or alias");
  expect(JSON.stringify(result)).not.toContain("private");
});

it("resolves manual labels, placeholders and autocomplete without positional guessing", () => {
  document.body.innerHTML = form('<input placeholder="Tenant"><input aria-label="Login"><input type=password autocomplete=current-password>');
  const targets = resolveFields([
    { role: "hidden", target: { placeholder: "Tenant" } },
    { role: "username", target: { label: "Login" } },
    { role: "password", target: { autocomplete: "current-password" } },
  ], false);
  expect(targets).toEqual([...document.querySelectorAll("input")]);
  expect(resolveFields(specs, false)).toEqual([]);
});

it("blocks ambiguous id/name targets and conflicting assignments", () => {
  document.body.innerHTML = form(html + '<input id="account" name="other">');
  expect(resolveFields(specs, false).map(Boolean)).toEqual([false, true, true]);
  expect(resolveFields([{ ...user, target: { id: "account", name: "user" } }], false)).toEqual([]);
  expect(resolveFields([user, { ...account, target: user.target }], false)).toEqual([]);
  expect(resolveFields([user, password], true).map(Boolean)).toEqual([true, false]);
});

it("rejects multiple login forms, insecure submissions and password inputs disguised as text", () => {
  document.body.innerHTML = form(html) + form('<input type="password" id="other">');
  expect(detectFields()).toEqual([]);
  expect(resolveFields([user, { role: "password", target: { id: "other" } }], false)).toEqual([]);
  document.body.innerHTML = '<form action="http://login.example.test/">' + html + '</form>';
  expect(resolveFields(specs, false)).toEqual([]);
  document.body.innerHTML = form('<input id="pwd" type="text">');
  expect(write([password], ["secret"])).toBeNull();
  expect(document.querySelector("input")?.value).toBe("");
});

it("rechecks controls after earlier input handlers mutate the form", () => {
  const pwd = document.querySelector<HTMLInputElement>("#pwd")!;
  document.querySelector("#account")!.addEventListener("input", () => { pwd.type = "text"; });
  expect(write(specs, ["tenant", "alice", "secret"])).toEqual({ filled: 2 });
  expect(pwd.value).toBe("");
  expect(describeField(pwd)?.role).toBe("text");
});

it("uses the checkbox state and exact enabled option value, firing input and change", () => {
  document.body.innerHTML = form(`<input type=checkbox id="check"><select name="region">
    <option value="east">E</option><option value="west">W</option><option value="off" disabled>Off</option></select>`);
  const controls: FieldSpec[] = [{ role: "checkbox", target: { id: "check" } }, { role: "select", target: { name: "region" } }];
  const events: string[] = [];
  for (const name of ["input", "change"]) document.querySelector("form")!.addEventListener(name, () => events.push(name));
  expect(write(controls, ["true", "west"])).toEqual({ filled: 2 });
  expect(events).toEqual(["input", "change", "input", "change"]);
  expect(document.querySelector("input")).toBeChecked();
  expect(write(controls, ["false", "off"])).toEqual({ filled: 1 });
  expect(document.querySelector("input")).not.toBeChecked();
  expect(document.querySelector("select")).toHaveValue("west");
});

const origin = "https://login.example.test";
const login = createNewPasswordCred({ url: origin, username: "alice", password: "secret", description: "",
  formFields: [{ ...account, value: "tenant", label: "Account", fill: true },
    { role: "hidden", target: {}, value: "never-send", label: "private", fill: false }] });

it("sends only matched values, excluding copy-only fields and missing password steps", async () => {
  const sendMessage = vi.fn().mockResolvedValueOnce([true, true, false]).mockResolvedValueOnce({ filled: 2 });
  vi.stubGlobal("chrome", { tabs: { sendMessage } });
  expect(await fillMapped(login, origin, 7, false, async () => true)).toBe(-1);
  expect(sendMessage.mock.calls[0][1]).not.toHaveProperty("values");
  expect(sendMessage.mock.calls[1][1].values).toEqual(["tenant", "alice", null]);
  expect(JSON.stringify(sendMessage.mock.calls)).not.toMatch(/never-send|secret/);
});

it("blocks cross-site use, a changed tab and accidental extras in username-only actions", async () => {
  const sendMessage = vi.fn().mockResolvedValueOnce([true]).mockResolvedValueOnce([true]).mockResolvedValueOnce({ filled: 1 });
  vi.stubGlobal("chrome", { tabs: { sendMessage } });
  await expect(fillMapped(login, origin + ":8443", 7, false, async () => true)).rejects.toThrow();
  expect(sendMessage).not.toHaveBeenCalled();
  await expect(fillMapped(login, origin, 7, true, vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false))).rejects.toThrow();
  expect(sendMessage).toHaveBeenCalledTimes(1);
  expect(await fillMapped(login, origin, 7, true, async () => true)).toBe(1);
  expect(sendMessage.mock.calls[2][1].values).toEqual(["alice"]);
  expect(JSON.stringify(sendMessage.mock.calls)).not.toMatch(/never-send|secret|tenant/);
});

it("highlights only unique matches in a dry run without writing or firing input events", () => {
  document.querySelector("#pwd")?.remove();
  const feedback = vi.fn();
  const edited = vi.fn();
  document.querySelector("form")!.addEventListener("input", edited);
  const result = mappedAction({ action: "checkMappedFields", specs, usernameOnly: false, preview: true }, feedback);
  expect(result).toEqual(["Account ID or alias", "IAM username", null]);
  expect(feedback).toHaveBeenCalledTimes(2);
  expect(edited).not.toHaveBeenCalled();
  expect(document.querySelector("#account")).toHaveValue("private");
  document.querySelector("#user")?.remove();
  expect(mappedAction({ action: "checkMappedFields", specs: [password], usernameOnly: false, preview: true },
    feedback)).toEqual([null]);
});
