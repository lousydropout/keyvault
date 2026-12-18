import { hash } from "../utils/encryption";
import { bounded, request } from "./http";
import { InvalidVaultFile, requireActive, StorageError, type DriveAccess, type ObjectStore } from "./types";

export const driveOrigin = "https://www.googleapis.com";
export const driveScope = driveOrigin + "/auth/drive.appdata";
const invalid = () => new StorageError("Drive did not confirm a unique vault revision. Check the Google account and retry.");
const validId = (id: unknown): id is string => typeof id === "string" && /^[\w-]{1,256}$/.test(id);
export const hasDriveClient = () => !!chrome.runtime.getManifest().oauth2?.client_id && !!chrome.identity?.getAuthToken;

export async function driveToken(interactive: boolean) {
  try {
    const { token } = await chrome.identity.getAuthToken({ interactive, scopes: [driveScope] });
    if (token) return token;
  } catch { /* Never surface authorization responses. */ }
  throw new StorageError("Google sign-in is unavailable. Reconnect Drive or use an app data access token.");
}

export function google(access: DriveAccess, active: () => boolean) {
  let sessionToken = access.token;
  async function send(path: string, init: RequestInit = {}) {
    requireActive(active);
    const token = sessionToken ??= await driveToken(false);
    if (!token || /\s/.test(token)) throw new StorageError("Check your Drive access token.");
    const response = await request(driveOrigin + path, { ...init, headers: {
      ...init.headers, Authorization: "Bearer " + token } }, active);
    if (response.status === 401 && !access.token)
      await chrome.identity.removeCachedAuthToken({ token }).catch(() => {});
    if (response.status === 401 || response.status === 403)
      throw new StorageError("Drive denied access. Reconnect with the same account and Drive app data permission.", response.status);
    if (response.status === 404) throw new InvalidVaultFile("Missing Drive vault file.");
    if (!response.ok) throw new StorageError("Drive request failed (" + response.status + "). Retry sync.", response.status);
    return bounded(response);
  }

  async function account() {
    const { user } = JSON.parse(await send("/drive/v3/about?fields=user(permissionId)"));
    if (!validId(user?.permissionId)) throw invalid();
    return user.permissionId as string;
  }

  async function create(meta: object, body: string) {
    const boundary = "kv-" + crypto.randomUUID();
    const data = ["--" + boundary, "Content-Type: application/json; charset=UTF-8", "",
      JSON.stringify({ parents: ["appDataFolder"], ...meta }),
      "--" + boundary, "Content-Type: application/octet-stream", "", body, "--" + boundary + "--", ""].join("\r\n");
    if (data.length > 5 * 1024 * 1024) throw new StorageError("Drive upload exceeds the 5 MiB multipart limit. Keep a local export.");
    const { id } = JSON.parse(await send("/upload/drive/v3/files?uploadType=multipart&fields=id", {
      method: "POST", headers: { "Content-Type": "multipart/related; boundary=" + boundary }, body: data,
    }));
    if (!validId(id)) throw invalid();
    return id;
  }

  // Drive allows duplicate filenames. Reserve a single successor ID for
  // every revision so two publishers cannot both extend the same revision.
  function store(expected: string, vault: string): ObjectStore {
    const prefix = hash("keyvault-drive-v1/" + vault).then(id => id + "-");
    let current: { id: string; number: number; next: string } | null = null;
    const get = (id: string) => send("/drive/v3/files/" + id + "?alt=media");
    return {
      get,
      put: text => create({ name: crypto.randomUUID() }, text),
      async latest() {
        if (await account() !== expected) throw new StorageError("Reconnect the original Google account.");
        const start = await prefix;
        const params = new URLSearchParams({ spaces: "appDataFolder", orderBy: "name desc", pageSize: "2",
          q: "trashed = false and name contains '" + start + "'",
          fields: "nextPageToken,incompleteSearch,files(id,name,appProperties)" });
        const files = [];
        for (let page = 0; ; page++) {
          if (page >= 10) throw invalid();
          const data = JSON.parse(await send("/drive/v3/files?" + params));
          if (data.incompleteSearch || !Array.isArray(data.files)) throw invalid();
          files.push(...data.files);
          if (files.length >= 2 || !data.nextPageToken) break;
          params.set("pageToken", data.nextPageToken);
        }
        current = null;
        if (!files.length) return null;
        const { id, name, appProperties } = files[0];
        if (!validId(id) || !validId(appProperties?.next) || typeof name !== "string" ||
            !name.startsWith(start) || !/^\d{12}$/.test(name.slice(start.length)) ||
            (files[1] && (files[1].name >= name || files[1].appProperties?.next !== id))) throw invalid();
        const number = Number(name.slice(start.length));
        if (!files[1] && number !== 1) throw invalid();
        current = { id, number, next: appProperties.next };
        return { sha: id, text: await get(id) };
      },
      async commit(base, body) {
        if (base !== (current?.id ?? null)) throw invalid();
        const { ids } = JSON.parse(await send("/drive/v3/files/generateIds?count=1&space=appDataFolder&type=files"));
        if (!validId(ids?.[0])) throw invalid();
        const number = (current?.number ?? 0) + 1;
        const name = await prefix + String(number).padStart(12, "0");
        const id = await create({ name, id: current?.next, appProperties: { next: ids[0] } }, body);
        if (current && current.next !== id) throw invalid();
        return id;
      },
    };
  }
  return { account, store };
}
