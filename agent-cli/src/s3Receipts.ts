import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { awsRegion, type S3Offer } from "../../shared/s3Setup.ts";

export type Receipt = {
  account: string; region: string; bucket: string; code: string; keyHash: string;
};
type Run = (args: string[]) => Promise<unknown>;
const fingerprint = (id: string) => createHash("sha256").update(id).digest("hex");
const file = (root: string, bucket: string) => join(root, bucket + ".setup.json");

export function recordSetup(root: string, item: S3Offer) {
  const { account, region, bucket } = item;
  // Only public review details and a key identifier fingerprint. Never persist the AWS key or full proof.
  const receipt: Receipt = { account, region, bucket, code: item.proof.slice(0, 8), keyHash: fingerprint(item.id) };
  writeFileSync(file(root, bucket), JSON.stringify(receipt), { mode: 0o600, flag: "wx" });
}

export function receipts(root: string) {
  const rows: Receipt[] = [];
  for (const name of readdirSync(root)) {
    if (!/^keyvault-[a-f0-9]{24}\.setup\.json$/.test(name)) continue;
    const path = join(root, name);
    const st = lstatSync(path);
    if (!st.isFile() || st.uid !== process.getuid!() || st.mode & 0o077 || st.size > 1024) continue;
    const r = JSON.parse(readFileSync(path, "utf8")) as Receipt;
    if (typeof r.bucket !== "string" || name !== r.bucket + ".setup.json" ||
        typeof r.account !== "string" || !/^\d{12}$/.test(r.account) ||
        typeof r.region !== "string" || !awsRegion.test(r.region) ||
        typeof r.code !== "string" || !/^[0-9a-f]{8}$/.test(r.code) ||
        typeof r.keyHash !== "string" || !/^[0-9a-f]{64}$/.test(r.keyHash)) continue;
    rows.push(r);
  }
  return rows;
}

export function forgetReceipt(root: string, receipt: Receipt) {
  unlinkSync(file(root, receipt.bucket));
}

type Version = { Key: string; VersionId: string; Size: number; ETag: string };

// Never delete a manifest, vault object, unknown object or delete marker, even an old version.
// An existing setup can be reviewed offline. Only explicit cleanup calls AWS.
export async function checkUnused(run: Run, receipt: Receipt, policy: unknown) {
  const { bucket, account } = receipt;
  const target = ["--bucket", bucket, "--expected-bucket-owner", account];
  const user = ["--user-name", bucket];
  const policyArgs = [...user, "--policy-name", "KeyvaultSync"];
  const fail = () => { throw Error("Refusing cleanup"); };
  const keys = await run(["iam", "list-access-keys", ...user]) as {
    AccessKeyMetadata: { AccessKeyId: string; UserName: string }[]; IsTruncated?: boolean };
  const key = keys.AccessKeyMetadata[0];
  if (keys.IsTruncated || keys.AccessKeyMetadata.length !== 1 || key.UserName !== bucket ||
      !/^AKIA[A-Z0-9]{16}$/.test(key.AccessKeyId) || fingerprint(key.AccessKeyId) !== receipt.keyHash) return fail();
  const current = await run(["iam", "get-user-policy", ...policyArgs]) as { PolicyDocument: unknown };
  if (!isDeepStrictEqual(current.PolicyDocument, policy)) return fail();
  const uploads = await run(["s3api", "list-multipart-uploads", ...target, "--no-paginate"]) as {
    IsTruncated: boolean; Uploads?: unknown[] };
  if (uploads.IsTruncated !== false || uploads.Uploads?.length) return fail();
  const contents = await run(["s3api", "list-object-versions", ...target, "--no-paginate", "--max-keys", "100"]) as {
    IsTruncated: boolean; Versions?: Version[]; DeleteMarkers?: unknown[] };
  if (contents.IsTruncated !== false || contents.DeleteMarkers?.length) return fail();
  const probes = contents.Versions ?? [];
  for (const v of probes) {
    if (!/^keyvault-v1\/checks\/[0-9a-f-]{36}$/.test(v.Key) || !v.VersionId || v.VersionId === "null" ||
        v.Size !== 2 || v.ETag !== '"6654c734ccab8f440ff0825eb443dc7f"') return fail();
  }
  return {
    count: probes.length,
    async remove() {
      await run(["iam", "delete-access-key", ...user, "--access-key-id", key.AccessKeyId]);
      await run(["iam", "delete-user-policy", ...policyArgs]);
      await run(["iam", "delete-user", ...user]);
      for (const v of probes) {
        await run(["s3api", "delete-object", ...target, "--key", v.Key, "--version-id", v.VersionId]);
      }
      await run(["s3api", "delete-bucket", ...target]);
    },
  };
}
