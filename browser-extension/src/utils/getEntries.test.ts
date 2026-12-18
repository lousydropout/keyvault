import type { Encrypted } from "@/utils/encryption";
import { getHostname } from "@/utils/getHostname";
import { base, astar, hardhat } from "viem/chains";
import { afterEach, beforeEach, describe, expect, it, jest, spyOn } from "bun:test";
import { decodeFunctionData, encodeAbiParameters, Hex } from "viem";
import { keyvaultAbi } from "@/keyvault.abi";
import { getChainConfig } from "@/constants/chains";

// Exercise the real chain configuration and ABI with only the RPC transport faked.
const requests: { url: string; to: string; functionName: string }[] = [];
let restoreFetch = () => {};
beforeEach(() => {
  requests.length = 0;
  const fakeFetch = Object.assign(async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const body = JSON.parse(init?.body as string);
    const call = body.params[0] as { to: string; data: Hex };
    const { functionName } = decodeFunctionData({ abi: keyvaultAbi, data: call.data });
    requests.push({ url: String(input), to: call.to, functionName });
    const result = functionName === "getEntries"
      ? encodeAbiParameters([{ type: "string[]" }], [["1234567890123456ciphertext"]])
      : encodeAbiParameters([{ type: "uint256" }], [1n]);
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result }), {
      headers: { "Content-Type": "application/json" },
    });
  }, { preconnect: globalThis.fetch.preconnect });
  const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(fakeFetch);
  restoreFetch = () => fetchSpy.mockRestore();
});
afterEach(() => restoreFetch());

describe("getHostname", () => {
  it("should extract hostname from full URL string", () => {
    expect(getHostname("https://example.com/path")).toBe("example.com");
    expect(getHostname("http://example.com")).toBe("example.com");
    expect(getHostname("https://subdomain.example.com/path?query=1")).toBe("example.com"); // Removes subdomain
  });

  it("should handle URLs with ports", () => {
    expect(getHostname("https://example.com:8080/path")).toBe("example.com");
    expect(getHostname("http://localhost:3000")).toBe("localhost");
  });

  it("should handle localhost", () => {
    expect(getHostname("http://localhost")).toBe("localhost");
    expect(getHostname("http://localhost:3000")).toBe("localhost");
    // Note: 127.0.0.1 has 4 parts, so function removes first part
    expect(getHostname("https://127.0.0.1")).toBe("0.0.1");
  });

  it("should handle IP addresses", () => {
    // Note: getHostname removes subdomains when parts.length > 2, so IPs with 4 parts get truncated
    // This is the actual behavior of the function
    expect(getHostname("http://192.168.1.1")).toBe("168.1.1"); // Function removes first part
    expect(getHostname("https://10.0.0.1:8080")).toBe("0.0.1"); // Function removes first part
  });

  it("should handle complex URLs", () => {
    expect(getHostname("https://www.example.co.uk/path/to/page?query=1#fragment")).toBe("example.co.uk");
    expect(getHostname("https://api-v2.example.com/v1/endpoint")).toBe("example.com");
  });

  it("should handle chrome.tabs.Tab object", () => {
    const tab = {
      url: "https://example.com/path",
      id: 1,
      title: "Test",
    } as chrome.tabs.Tab;
    
    expect(getHostname(tab)).toBe("example.com");
  });

  it("should return null for undefined", () => {
    expect(getHostname(undefined)).toBe(null);
  });

  it("should handle malformed URLs gracefully", () => {
    // For malformed URLs, it should return null
    const result = getHostname("not-a-url");
    expect(result).toBe(null);
  });
});

describe("getEntries chainId parameter", () => {
  it("should accept Astar chain ID", async () => {
    const { getEntries } = await import("@/utils/getEntries");
    const pubkey = "0x0000000000000000000000000000000000000001" as const;

    expect(await getEntries(pubkey, 0, 1, astar.id)).toEqual([{ iv: "1234567890123456", ciphertext: "ciphertext" }]);
    expect(requests[0].url).toBe(new URL(getChainConfig(astar.id).apiUrl).href);
    expect(requests[0].to.toLowerCase()).toBe(getChainConfig(astar.id).address.toLowerCase());
  });

  it("should accept Base chain ID", async () => {
    const { getEntries } = await import("@/utils/getEntries");
    const pubkey = "0x0000000000000000000000000000000000000001" as const;

    expect(await getEntries(pubkey, 0, 1, base.id)).toEqual([{ iv: "1234567890123456", ciphertext: "ciphertext" }]);
    expect(requests[0].url).toBe(new URL(getChainConfig(base.id).apiUrl).href);
    expect(requests[0].to.toLowerCase()).toBe(getChainConfig(base.id).address.toLowerCase());
  });

  it("should accept Hardhat chain ID", async () => {
    const { getEntries } = await import("@/utils/getEntries");
    const pubkey = "0x0000000000000000000000000000000000000001" as const;

    expect(await getEntries(pubkey, 0, 1, hardhat.id)).toEqual([{ iv: "1234567890123456", ciphertext: "ciphertext" }]);
    expect(requests[0].url).toBe(new URL(getChainConfig(hardhat.id).apiUrl).href);
    expect(requests[0].to.toLowerCase()).toBe(getChainConfig(hardhat.id).address.toLowerCase());
  });

  it("should throw for invalid chain ID", async () => {
    const { getEntries } = await import("@/utils/getEntries");
    const pubkey = "0x0000000000000000000000000000000000000001" as const;

    await expect(
      getEntries(pubkey, 0, 1, 99999)
    ).rejects.toThrow("Unsupported chain: 99999");
  });
});

describe("getNumEntries chainId parameter", () => {
  it("should accept valid chain IDs", async () => {
    const { getNumEntries } = await import("@/utils/getNumEntries");
    const pubkey = "0x0000000000000000000000000000000000000001" as const;

    for (const chainId of [astar.id, base.id, hardhat.id]) {
      expect(await getNumEntries(pubkey, chainId)).toBe(1);
      expect(requests.at(-1)?.url).toBe(new URL(getChainConfig(chainId).apiUrl).href);
    }
  });

  it("should throw for invalid chain ID", async () => {
    const { getNumEntries } = await import("@/utils/getNumEntries");
    const pubkey = "0x0000000000000000000000000000000000000001" as const;

    // Function catches errors and returns undefined, but createChainContract throws
    // So we need to check that it returns undefined (error caught)
    const result = await getNumEntries(pubkey, 99999);
    expect(result).toBeUndefined();
  });
});

describe("updateEncrypteds chainId parameter", () => {
  it("should accept chainId as last parameter", async () => {
    const { updateEncrypteds } = await import("@/utils/getEntries");
    const pubkey = "0x0000000000000000000000000000000000000001" as const;
    const encrypteds: Encrypted[] = [];
    const setNumEntries = jest.fn();
    const setEncrypteds = jest.fn();

    await updateEncrypteds(pubkey, encrypteds, setNumEntries, setEncrypteds, astar.id);
    expect(setNumEntries).toHaveBeenCalledWith(1);
    const update = setEncrypteds.mock.calls[0][0];
    expect(update([])).toEqual([{ iv: "1234567890123456", ciphertext: "ciphertext" }]);
    expect(requests.map((request) => request.functionName)).toEqual(["numEntries", "getEntries"]);
  });

  it("leaves an empty list unchanged if the chain is unsupported", async () => {
    const { updateEncrypteds } = await import("@/utils/getEntries");
    const pubkey = "0x0000000000000000000000000000000000000001" as const;
    const encrypteds: Encrypted[] = [];
    const setNumEntries = jest.fn();
    const setEncrypteds = jest.fn();

    // getNumEntries catches errors, so this won't throw but numOnChain will be 0
    // and with empty encrypteds, it will return early
    await updateEncrypteds(
      pubkey,
      encrypteds,
      setNumEntries,
      setEncrypteds,
      99999
    );

    expect(setNumEntries).toHaveBeenCalledWith(0);
    expect(setEncrypteds).not.toHaveBeenCalled();
    expect(requests).toEqual([]);
  });
});

