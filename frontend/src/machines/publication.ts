import { encodeFunctionData, keccak256, stringToHex, type Address, type Hex } from "viem";
import { keyvaultAbi } from "../keyvault.abi";
import { wireText } from "../lib/wire";
import type { EntryContext } from "./batchSubmission.machine";

export type WalletClient = NonNullable<import("wagmi").UseWalletClientReturnType["data"]>;
export type PublicClient = NonNullable<ReturnType<typeof import("wagmi").usePublicClient>>;

// Only app-authored messages are suitable for the wallet UI. Provider errors
// can contain the entire encrypted call, wallet details and nested RPC data.
export class PublicationError extends Error {}

type Batch = {
  batch: EntryContext[];
  contractAddress: Address;
  walletClient: WalletClient;
  publicClient: PublicClient;
};

function refused(error: unknown) {
  let current = error;
  for (let i = 0; i < 8 && current && typeof current === "object"; i++) {
    if ("code" in current && current.code === 4001) return true;
    current = "cause" in current ? current.cause : undefined;
  }
  return false;
}

function checkpoint(chainId: number, contract: string, wallet: string, entries: string[]) {
  const fingerprint = keccak256(stringToHex(JSON.stringify([chainId, contract.toLowerCase(), wallet.toLowerCase(), entries])));
  return "keyvault:publication:v1:" + fingerprint;
}

export async function attachTransaction(batch: EntryContext[], contract: Address, hash: string, client: PublicClient) {
  if (!/^0x[0-9a-f]{64}$/i.test(hash) || !batch.length) throw new PublicationError("Enter a complete transaction hash.");
  const entries = batch.slice(0, 20).map(entry => wireText(entry.encrypted));
  const { chainId, address } = batch[0];
  const key = checkpoint(chainId, contract, address, entries);
  await navigator.locks.request(key, async () => {
    if (localStorage.getItem(key) !== "awaiting-hash") throw new PublicationError("No unresolved broadcast for this batch.");
    // Don't pin a typo or unrelated transfer to an unresolved batch.
    if (await client.getChainId() !== chainId) throw new PublicationError("RPC network mismatch");
    const tx = await client.getTransaction({ hash: hash.toLowerCase() as Hex });
    const data = encodeFunctionData({ abi: keyvaultAbi, functionName: "storeEntries", args: [entries] });
    if (tx.hash !== hash.toLowerCase() || tx.from.toLowerCase() !== address.toLowerCase() ||
        tx.to?.toLowerCase() !== contract.toLowerCase() || tx.input !== data)
      throw new PublicationError("Transaction does not match the requested batch");
    localStorage.setItem(key, hash.toLowerCase());
  });
}

export async function publish({ batch, contractAddress, walletClient, publicClient }: Batch) {
  const { chainId, address, numEntries } = batch[0];
  const wallet = address.toLowerCase() as Address;
  const entries = batch.map(entry => wireText(entry.encrypted));
  if (!Number.isSafeInteger(numEntries) || numEntries < 0 ||
      batch.some((entry, index) => entry.numEntries !== numEntries + index))
    throw new PublicationError("Invalid publication range");
  const storageKey = checkpoint(chainId, contractAddress, wallet, entries);
  const data = encodeFunctionData({ abi: keyvaultAbi, functionName: "storeEntries", args: [entries] });

  // No ciphertext or private keys are persisted on the website. Re-delivery
  // of the same batch resumes verification using the frozen transaction hash.
  return navigator.locks.request(storageKey, async () => {
    if (await publicClient.getChainId() !== chainId) throw new PublicationError("RPC network mismatch");
    let saved = localStorage.getItem(storageKey);
    if (saved === null && batch[0].resumeOnly) {
      localStorage.setItem(storageKey, "awaiting-hash");
      throw new PublicationError("Broadcast status unknown. Check wallet activity and enter the transaction hash.");
    }
    if (saved === null || saved === "refused") {
      if (walletClient.account?.address.toLowerCase() !== wallet || walletClient.chain?.id !== chainId)
        throw new PublicationError("Wallet changed before submission");
      // The extension checked the prefix before delivery. Another profile
      // may have appended while this page was waiting for a wallet or retry.
      const count = await publicClient.readContract({ abi: keyvaultAbi, address: contractAddress,
        functionName: "numEntries", args: [wallet], blockTag: "latest" });
      if (count !== BigInt(numEntries))
        throw new PublicationError("Chain history changed. Stop and refresh the vault before publishing.");
      localStorage.setItem(storageKey, "awaiting-hash");
      try {
        saved = await walletClient.writeContract({ abi: keyvaultAbi, address: contractAddress,
          functionName: "storeEntries", args: [entries], account: walletClient.account, chain: walletClient.chain });
      } catch (error) {
        if (refused(error)) {
          localStorage.setItem(storageKey, "refused");
          throw new PublicationError("Wallet request rejected. Check the account and network before retrying.");
        }
        throw new PublicationError("Broadcast status unknown. Check wallet activity and enter the transaction hash.");
      }
      if (typeof saved !== "string" || !/^0x[0-9a-f]{64}$/i.test(saved))
        throw new PublicationError("Broadcast status unknown. Check wallet activity and enter the transaction hash.");
      try { localStorage.setItem(storageKey, saved); }
      catch { throw new PublicationError("Broadcast status unknown. Save this transaction hash: " + saved); }
    }
    if (!/^0x[0-9a-f]{64}$/i.test(saved)) {
      throw new PublicationError("Broadcast status unknown. Check wallet activity before reconnecting a transaction hash.");
    }
    const hash = saved as Hex;
    if (batch[0].publicationId) {
      window.postMessage({ type: "KEYVAULT_SUBMITTED", publicationId: batch[0].publicationId, hash }, window.location.origin);
    }
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.transactionHash !== hash || receipt.from.toLowerCase() !== wallet ||
        receipt.to?.toLowerCase() !== contractAddress.toLowerCase()) throw new PublicationError("Receipt destination mismatch");
    const tx = await publicClient.getTransaction({ hash });
    if (tx.hash !== hash || tx.blockHash !== receipt.blockHash || tx.input !== data ||
        tx.from.toLowerCase() !== wallet || tx.to?.toLowerCase() !== contractAddress.toLowerCase())
      throw new PublicationError("Transaction does not match the requested batch");
    const canonical = await publicClient.getBlock({ blockNumber: receipt.blockNumber });
    if (canonical.hash !== receipt.blockHash) throw new PublicationError("Transaction is no longer canonical");
    if (chainId !== 31337) {
      const finalized = await publicClient.getBlock({ blockTag: "finalized" });
      if (finalized.number < receipt.blockNumber) throw new PublicationError("Waiting for chain finality. Check again shortly.");
    }
    if (receipt.status === "reverted") {
      localStorage.removeItem(storageKey);
      throw new PublicationError("Transaction reverted");
    }
    if (receipt.status !== "success") throw new PublicationError("Unknown transaction status");
    const stored = await publicClient.readContract({ abi: keyvaultAbi, address: contractAddress,
      functionName: "getEntries", args: [wallet, BigInt(numEntries), BigInt(entries.length)],
      blockNumber: receipt.blockNumber });
    if (stored.length !== entries.length || entries.some((value, index) => stored[index] !== value))
      throw new PublicationError("Chain records differ from the requested range. Refresh the extension before retrying.");
    const count = await publicClient.readContract({ abi: keyvaultAbi, address: contractAddress,
      functionName: "numEntries", args: [wallet], blockNumber: receipt.blockNumber });
    if (count < BigInt(numEntries) + BigInt(entries.length))
      throw new PublicationError("Receipt block count does not include the published entries.");
    return { batchSize: entries.length, hash };
  });
}
