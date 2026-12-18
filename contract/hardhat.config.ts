import { configVariable, defineConfig } from "hardhat/config";
import ethers from "@nomicfoundation/hardhat-ethers";
import matchers from "@nomicfoundation/hardhat-ethers-chai-matchers";
import ignition from "@nomicfoundation/hardhat-ignition-ethers";
import keystore from "@nomicfoundation/hardhat-keystore";
import helpers from "@nomicfoundation/hardhat-network-helpers";
import nodeTest from "@nomicfoundation/hardhat-node-test-runner";
import verify from "@nomicfoundation/hardhat-verify";

const PRIVATE_KEY = configVariable("PRIVATE_KEY");

// This `LOCAL_PRIVATE_KEY` is for the Hardhat account #0 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
const LOCAL_PRIVATE_KEY =
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";

export default defineConfig({
  plugins: [ethers, matchers, ignition, keystore, helpers, nodeTest, verify],
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200,
      },
      evmVersion: "london",
    },
  },
  networks: {
    hardhat: { type: "edr-simulated", chainId: 31337 },
    shibuya: {
      type: "http",
      url: "https://evm.shibuya.astar.network",
      chainId: 81,
      accounts: [PRIVATE_KEY],
    },
    astar: {
      type: "http",
      url: "https://evm.astar.network",
      chainId: 592,
      accounts: [PRIVATE_KEY],
    },
    base: {
      type: "http",
      url: process.env.BASE_RPC_URL || "https://mainnet.base.org",
      chainId: 8453,
      accounts: [PRIVATE_KEY],
    },
    baseSepolia: {
      type: "http",
      url: process.env.BASE_SEPOLIA_RPC_URL || "https://sepolia.base.org",
      chainId: 84532,
      accounts: [PRIVATE_KEY],
    },
    localhost: {
      type: "http",
      url: "http://localhost:8545",
      chainId: 31337,
      accounts: [LOCAL_PRIVATE_KEY],
    },
  },
  chainDescriptors: {
    592: {
      name: "Astar",
      blockExplorers: {
        blockscout: { url: "https://astar.blockscout.com", apiUrl: "https://astar.blockscout.com/api" },
      },
    },
  },
  verify: {
    etherscan: { apiKey: configVariable("BASESCAN_API_KEY") },
    blockscout: { enabled: true },
  },
});
