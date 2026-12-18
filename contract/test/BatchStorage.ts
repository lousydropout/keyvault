import { describe, it } from "node:test";
import { expect } from "chai";
import { network } from "hardhat";

const { ethers, networkHelpers } = await network.create();

async function deploy() {
  const [owner, other] = await ethers.getSigners();
  const keyvault = await (await ethers.getContractFactory("Keyvault")).deploy();
  return { keyvault, owner, other };
}

describe("batch storage guarantees", () => {
  it("stores the maximum batch in order after an existing prefix", async () => {
    const { keyvault, owner } = await networkHelpers.loadFixture(deploy);
    await keyvault.storeEntry("prefix");
    const records = Array.from({ length: 20 }, (_, i) => `encrypted-${i}`);
    await keyvault.storeEntries(records);
    expect(await keyvault.numEntries(owner.address)).to.equal(21);
    expect(await keyvault.getEntries(owner.address, 0, 30)).to.deep.equal(["prefix", ...records]);
  });

  it("rejects 21 entries atomically, preserving the previous data", async () => {
    const { keyvault, owner } = await networkHelpers.loadFixture(deploy);
    await keyvault.storeEntry("existing");
    await expect(keyvault.storeEntries(Array(21).fill("oversized"))).to.be.revertedWith("Batch size exceeds limit");
    expect(await keyvault.numEntries(owner.address)).to.equal(1);
    expect(await keyvault.getEntries(owner.address, 0, 30)).to.deep.equal(["existing"]);
  });

  it("treats an empty batch as a no-op", async () => {
    const { keyvault, owner } = await networkHelpers.loadFixture(deploy);
    await keyvault.storeEntry("existing");
    await keyvault.storeEntries([]);
    expect(await keyvault.numEntries(owner.address)).to.equal(1);
    expect(await keyvault.getEntry(owner.address, 0)).to.equal("existing");
  });

  it("preserves ordering across single and batch writes", async () => {
    const { keyvault, owner } = await networkHelpers.loadFixture(deploy);
    await keyvault.storeEntries(["a", "b"]);
    await keyvault.storeEntry("c");
    await keyvault.storeEntries(["d", "e"]);
    expect(await keyvault.getEntries(owner.address, 1, 3)).to.deep.equal(["b", "c", "d"]);
    expect(await keyvault.getEntries(owner.address, 4, 20)).to.deep.equal(["e"]);
  });

  it("isolates batch writes and resets by sender", async () => {
    const { keyvault, owner, other } = await networkHelpers.loadFixture(deploy);
    await keyvault.storeEntries(["owner-a", "owner-b"]);
    await keyvault.connect(other).getFunction("storeEntries")(["other-a"]);
    await keyvault.connect(other).getFunction("resetEntries")();
    expect(await keyvault.getEntries(owner.address, 0, 20)).to.deep.equal(["owner-a", "owner-b"]);
    expect(await keyvault.numEntries(other.address)).to.equal(0);
  });

  it("hides reset data and supports batches that reuse slots and extend the array", async () => {
    const { keyvault, owner } = await networkHelpers.loadFixture(deploy);
    await keyvault.storeEntries(["old-a", "old-b", "old-c"]);
    await keyvault.resetEntries();
    expect(await keyvault.getEntries(owner.address, 0, 20)).to.deep.equal([]);
    await keyvault.storeEntries(["new-a"]);
    expect(await keyvault.getEntry(owner.address, 1)).to.equal("");
    await keyvault.storeEntries(["new-b", "new-c", "new-d"]);
    expect(await keyvault.getEntries(owner.address, 0, 20)).to.deep.equal(["new-a", "new-b", "new-c", "new-d"]);
  });

  it("allows duplicate ciphertext on retry, requiring client-side logical deduplication", async () => {
    const { keyvault, owner } = await networkHelpers.loadFixture(deploy);
    await keyvault.storeEntries(["same-ciphertext"]);
    await keyvault.storeEntries(["same-ciphertext"]);
    expect(await keyvault.numEntries(owner.address)).to.equal(2);
    expect(await keyvault.getEntries(owner.address, 0, 20)).to.deep.equal(["same-ciphertext", "same-ciphertext"]);
  });
});
