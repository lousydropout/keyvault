import { fireEvent } from "@testing-library/dom";
import { expect, it, vi } from "vitest";
import "./vaultFixture";
import { renderSolid } from "./solidFixture";
import { CopyButton } from "@/components/controls.solid";
import { closeVault } from "@/utils/localVault";

it.each(["current", "locked", "removed"])("checks the vault session before a delayed clipboard write (%s)", async state => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.assign(navigator, { clipboard: { writeText } });
  let finish!: (text: string) => void;
  const pending = new Promise<string>(resolve => { finish = resolve; });
  const value = vi.fn(() => pending);
  const view = renderSolid(() => CopyButton({ label: "Copy password", value }));
  fireEvent.click(view.getByRole("button", { name: "Copy password" }));
  expect(value).toHaveBeenCalledOnce();
  if (state === "locked") closeVault();
  if (state === "removed") view.unmount();
  finish("synthetic");
  await pending;
  if (state === "current") expect(writeText).toHaveBeenCalledWith("synthetic");
  else expect(writeText).not.toHaveBeenCalled();
});
