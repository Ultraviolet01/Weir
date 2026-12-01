import { hardhat, unichainSepolia } from "viem/chains";
import type { Address, Chain } from "viem";
import deployment from "./deployment.json";

// import.meta.env exists under Vite only; tests run under plain Node.
const env: Record<string, string | undefined> = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};

type NetName = "testnet" | "local";

/** factory: the WeirFactory every company creates its vault from. */
const NETS: Record<NetName, { chain: Chain; rpc: string; explorer?: string; label: string; factory?: Address; usdc?: Address; reactive?: Address }> = {
  testnet: {
    chain: unichainSepolia, rpc: "https://sepolia.unichain.org", explorer: "https://sepolia.uniscan.xyz", label: "Unichain Sepolia",
    usdc: "0x31d0220469e10c4E71834a79b1f276d740d3768F",
    factory: deployment.factory as Address, reactive: deployment.reactive as Address,
  },
  local: { chain: hardhat, rpc: "http://127.0.0.1:8545", label: "Local chain" },
};

export const NET: NetName = (env.VITE_NETWORK === "local" ? "local" : "testnet") as NetName;
export const CHAIN = NETS[NET].chain;
export const RPC = env.VITE_RPC_URL ?? NETS[NET].rpc;
export const EXPLORER = NETS[NET].explorer;
export const NET_LABEL = NETS[NET].label;
export const FACTORY = (env.VITE_FACTORY_ADDRESS as Address | undefined) ?? NETS[NET].factory;
export const USDC = (env.VITE_USDC_ADDRESS as Address | undefined) ?? NETS[NET].usdc;
/** Weir's reactive contract on Reactive Network: the thing that pays. */
export const REACTIVE = (env.VITE_REACTIVE_ADDRESS as Address | undefined) ?? NETS[NET].reactive;
export const REACTSCAN = "https://lasna.reactscan.net";
export const TOKEN_SYMBOL = "USDC";
export const TOKEN_DECIMALS = 6;
/** Gas money a new vault starts with, for Reactive's callbacks (in the chain's ETH). */
export const STARTING_GAS = "0.002";

export function txUrl(hash: string): string | undefined {
  return EXPLORER ? `${EXPLORER}/tx/${hash}` : undefined;
}
export function addrUrl(a: string): string | undefined {
  return EXPLORER ? `${EXPLORER}/address/${a}` : undefined;
}
export function reactiveUrl(): string | undefined {
  return REACTIVE ? `${REACTSCAN}/address/${REACTIVE}` : undefined;
}

/** The vault to show: ?vault= in the hash route, then VITE_VAULT_ADDRESS. None means demo data. */
export function configuredVault(): Address | undefined {
  const q = new URLSearchParams(window.location.hash.split("?")[1] ?? "");
  const v = q.get("vault") ?? env.VITE_VAULT_ADDRESS;
  return v && /^0x[0-9a-fA-F]{40}$/.test(v) ? (v as Address) : undefined;
}
