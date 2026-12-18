// Execute the classic script with its imports bundled, as in the extension.
export async function contentScriptSource(browser: string) {
  const result = await Bun.build({
    entrypoints: [new URL("./contentScript." + browser + ".js", import.meta.url).pathname],
    format: "iife",
    target: "browser",
  });
  if (!result.success) throw new AggregateError(result.logs);
  return result.outputs[0].text();
}
