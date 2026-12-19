import { keyvaultAbi as abi } from "@/keyvault.abi";
import { localKeyvaultAddress } from "@/localKeyvaultAddress.ts";
import { CHAIN_CONFIGS, getChainConfig as getChainConfigFromMap } from "@/chainConfig";
import { createPublicClient, type PublicClient, Hex, http as clientHttp } from "viem";
import { createConfig, http } from "wagmi";
import { astar, base, hardhat } from "wagmi/chains";

// Build-time network selection (used as fallback)
export const NETWORK: "localhost" | "astar" | "base" =
  import.meta.env.VITE_NETWORK === "astar" ? "astar" :
  import.meta.env.VITE_NETWORK === "base" ? "base" : "localhost";

/**
 * Sets the chain configuration based on the provided network.
 *
 * @param network - The network to set the chain configuration for.
 * @returns An object containing the chain and address.
 * @throws {Error} If the provided network is invalid.
 */
const setChainConfig = (network: string): { chain: typeof astar | typeof base | typeof hardhat; address: Hex; apiUrl: string } => {
  const allowedNetworks = new Set(["localhost", "astar", "base"]);

  if (!allowedNetworks.has(network)) throw new Error("Invalid chain");

  let chain, address, apiUrl;
  switch (network) {
    case "astar":
      chain = astar;
      address = CHAIN_CONFIGS[astar.id].address;
      apiUrl = CHAIN_CONFIGS[astar.id].apiUrl;
      break;
    case "base":
      chain = base;
      address = CHAIN_CONFIGS[base.id].address;
      apiUrl = CHAIN_CONFIGS[base.id].apiUrl;
      break;
    case "localhost":
      chain = hardhat;
      address = localKeyvaultAddress;
      apiUrl = CHAIN_CONFIGS[hardhat.id].apiUrl;
      break;
    default:
      throw new Error("Invalid chain");
  }
  return { chain, address, apiUrl };
};

export { abi };
const selected = setChainConfig(NETWORK);
export const chain: typeof selected.chain = selected.chain;
export const { address, apiUrl } = selected;

// Wagmi config with all supported chains
export const config: import("wagmi").Config = createConfig({
  chains: [hardhat, astar, base],
  transports: {
    [hardhat.id]: http(),
    [astar.id]: http(),
    [base.id]: http(),
  },
});

export const client: PublicClient = createPublicClient({ chain: getChainConfigFromMap(chain.id).chain, transport: clientHttp() });

/**
 * Get contract address for a specific chain ID.
 * Used when the chain is determined at runtime from URL params.
 */
export const getContractAddress = (chainId: number): Hex => {
  return getChainConfigFromMap(chainId).address;
};

/**
 * Get chain object for a specific chain ID.
 */
export const getChainById = (chainId: number) => {
  return getChainConfigFromMap(chainId).chain;
};

/**
 * Create a public client for a specific chain ID.
 */
export const createClientForChain = (chainId: number): PublicClient => {
  const chainConfig = getChainConfigFromMap(chainId);
  return createPublicClient({
    chain: chainConfig.chain,
    transport: clientHttp(),
  });
};
