import { strict as assert } from "node:assert";
import { createRequire } from "node:module";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

// Exercise the actual Hardhat resolutions. The root workspace uses Zod 4.
const resolve = createRequire(import.meta.url);
for (const owner of ["hardhat", "@nomicfoundation/hardhat-ethers", "@nomicfoundation/hardhat-keystore",
  "@nomicfoundation/hardhat-node-test-runner", "@nomicfoundation/hardhat-verify"]) {
  test(owner + " rejects oversized collections before validating elements", async () => {
    const dependency = createRequire(resolve.resolve(owner));
    const esm = pathToFileURL(dependency.resolve("zod").replace(/\.cjs$/, ".js"));
    for (const { z } of [dependency("zod"), await import(esm.href)]) {
      let visits = 0;
      const element = z.string().refine(() => { visits++; return true; });
      const list = ["one", "two"];
      for (const [schema, value] of [[z.array(element).max(1), list], [z.array(element).length(1), list],
        [z.set(element).max(1), new Set(list)]]) {
        assert.equal(schema.safeParse(value).success, false);
        assert.equal((await schema.safeParseAsync(value)).success, false);
      }
      assert.equal(visits, 0, "Install with bun install --frozen-lockfile to apply the Zod 3 patch");
      assert.equal(z.array(element).max(1).safeParse(["one"]).success, true);
      assert.equal(visits, 1);
    }
  });
}
