// Deploys Weir across both chains and wires them together:
//   1. WeirReactive on Reactive Lasna (funded with lREACT to pay for reactive transactions)
//   2. WeirFactory on Unichain Sepolia, pointing at that reactive contract
//   3. WeirReactive.watchFactory(factory) on Lasna (the clock subscribes itself when a vault has something due)
// Usage: DEPLOYER_PRIVATE_KEY=0x… node scripts/deploy.cjs   (run `npm run build` first)
const { ethers } = require("ethers");
const fs = require("fs");
const path = require("path");

const UNICHAIN_SEPOLIA = { rpc: process.env.UNICHAIN_SEPOLIA_RPC_URL || "https://sepolia.unichain.org", chainId: 1301 };
const LASNA = { rpc: process.env.LASNA_RPC_URL || "https://lasna-rpc.rnk.dev", chainId: 5318007 };
const USDC = "0x31d0220469e10c4E71834a79b1f276d740d3768F"; // Circle USDC on Unichain Sepolia
const CALLBACK_PROXY = "0x775c9B990ADe401060B78D0e98684eEf8d2466C1"; // Reactive's proxy on Unichain Sepolia
const REACTIVE_FUND = ethers.parseEther(process.env.REACTIVE_FUND || "2"); // lREACT

const art = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "artifacts", "contracts", `${name}.sol`, `${name}.json`)));

async function main() {
  const key = process.env.DEPLOYER_PRIVATE_KEY;
  if (!key) throw new Error("Set DEPLOYER_PRIVATE_KEY");
  const uni = new ethers.Wallet(key, new ethers.JsonRpcProvider(UNICHAIN_SEPOLIA.rpc, UNICHAIN_SEPOLIA.chainId));
  const rnk = new ethers.Wallet(key, new ethers.JsonRpcProvider(LASNA.rpc, LASNA.chainId));
  console.log("deployer", uni.address);
  console.log("  Unichain Sepolia ETH", ethers.formatEther(await uni.provider.getBalance(uni.address)));
  console.log("  Lasna lREACT        ", ethers.formatEther(await rnk.provider.getBalance(rnk.address)));

  // Lasna refuses a zero priority fee: send every Lasna transaction with a small tip.
  const fee = await rnk.provider.getFeeData();
  const tip = ethers.parseUnits("1", "gwei");
  const lasnaFees = { maxPriorityFeePerGas: tip, maxFeePerGas: (fee.gasPrice ?? tip) * 3n / 2n + tip };

  const R = art("WeirReactive");
  const reactive = await new ethers.ContractFactory(R.abi, R.bytecode, rnk).deploy(UNICHAIN_SEPOLIA.chainId, USDC, { value: REACTIVE_FUND, gasLimit: 2_500_000n, ...lasnaFees });
  await reactive.waitForDeployment();
  console.log("WeirReactive (Lasna)", reactive.target, "tx", reactive.deploymentTransaction().hash);

  const F = art("WeirFactory");
  const factory = await new ethers.ContractFactory(F.abi, F.bytecode, uni).deploy(USDC, CALLBACK_PROXY, reactive.target);
  await factory.waitForDeployment();
  const factoryBlock = (await factory.deploymentTransaction().wait()).blockNumber;
  console.log("WeirFactory (Unichain Sepolia)", factory.target, "block", factoryBlock);

  const w = await reactive.watchFactory(factory.target, { gasLimit: 400_000n, ...lasnaFees });
  await w.wait();
  console.log("watchFactory tx", w.hash);
  const out = { network: "testnet", reactive: reactive.target, factory: factory.target, factoryBlock, usdc: USDC, callbackProxy: CALLBACK_PROXY };
  // The contracts' copy also keeps the deployment transactions, for docs/EVIDENCE.md.
  const withTxs = { ...out, reactiveTx: reactive.deploymentTransaction().hash, factoryTx: factory.deploymentTransaction().hash, watchTx: w.hash };
  fs.writeFileSync(path.join(__dirname, "..", "deployment.testnet.json"), JSON.stringify(withTxs, null, 2) + "\n");
  // The site and its serverless functions read the same addresses.
  fs.writeFileSync(path.join(__dirname, "..", "..", "web", "src", "deployment.json"), JSON.stringify(out, null, 2) + "\n");
  console.log("wrote contracts/deployment.testnet.json and web/src/deployment.json");
}

main().catch((e) => { console.error(e); process.exit(1); });
