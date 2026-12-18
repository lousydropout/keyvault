import { spawnSync } from "node:child_process";

const suites = ["test:agent", "test:cache", "test:browser-extension", "test:frontend", "test:extension-hooks", "test:contract"];
const results = suites.map((suite) => {
  console.log(`\nRunning ${suite}`);
  const result = spawnSync("bun", ["run", suite], { stdio: "inherit" });
  if (result.error) console.error(result.error.message);
  return { suite, passed: result.status === 0 };
});
console.log("\nSuite results:");
for (const { suite, passed } of results) console.log(`${passed ? "PASS" : "FAIL"} ${suite}`);
process.exitCode = results.every(({ passed }) => passed) ? 0 : 1;
