// Runs the live loop on testnet: create a vault, approve a vendor, file an invoice,
// then wait for Reactive's callback to land on the vault.
// Usage: DEPLOYER_PRIVATE_KEY=0x… VENDOR_PRIVATE_KEY=0x… node scripts/loop-demo.cjs
const { ethers } = require("ethers");
const fs = require("fs");
const path = require("path");

const dep = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "deployment.testnet.json")));
const art = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "artifacts", "contracts", `${n}.sol`, `${n}.json`)));
const provider = new ethers.JsonRpcProvider(process.env.UNICHAIN_SEPOLIA_RPC_URL || "https://sepolia.unichain.org", 1301);
const usd = (n) => ethers.parseUnits(String(n), 6);
// The public RPC sits behind a load balancer: a node may not have a block yet. Retry reads a few times.
const retry = async (fn, tries = 8) => { for (let i = 0; ; i++) { try { return await fn(); } catch (e) { if (i >= tries - 1) throw e; await new Promise((r) => setTimeout(r, 1500)); } } };
const STATUS = ["None", "Queued", "Waiting", "Short", "Paid", "Rejected", "Scheduled"];

async function main() {
  const owner = new ethers.Wallet(process.env.DEPLOYER_PRIVATE_KEY, provider);
  const vendor = new ethers.Wallet(process.env.VENDOR_PRIVATE_KEY, provider);
  const factory = new ethers.Contract(dep.factory, art("WeirFactory").abi, owner);
  const V = art("WeirVault").abi;

  let vaultAddr = process.env.VAULT;
  if (!vaultAddr) {
    const tx = await factory.createVault("Acme Studio", usd(10), usd(50), { value: ethers.parseEther("0.005") });
    const rc = await tx.wait();
    vaultAddr = rc.logs.map((l) => { try { return factory.interface.parseLog(l); } catch { return null; } }).find((e) => e?.name === "VaultCreated").args.vault;
    console.log("createVault", tx.hash, "vault", vaultAddr);
  }
  const vault = new ethers.Contract(vaultAddr, V, owner);
  if (!(await retry(() => vault.approved(vendor.address)))) {
    const t = await vault.setPayee(vendor.address, true, "Northwind Hosting");
    await t.wait();
    console.log("setPayee", t.hash);
  }
  if ((await provider.getBalance(vendor.address)) < ethers.parseEther("0.0005")) {
    const t = await owner.sendTransaction({ to: vendor.address, value: ethers.parseEther("0.001") });
    await t.wait();
    console.log("gas for vendor", t.hash);
  }
  const amount = usd(process.env.AMOUNT || "1");
  const f = await vault.connect(vendor).fileInvoice(amount, process.env.REF || "INV-204 March hosting");
  const rc = await f.wait();
  const id = rc.logs.map((l) => { try { return vault.interface.parseLog(l); } catch { return null; } }).find((e) => e?.name === "InvoiceFiled").args.id;
  console.log("fileInvoice", f.hash, "id", id.toString(), "status", STATUS[Number((await retry(() => vault.getInvoice(id))).status)]);

  const start = Date.now();
  for (;;) {
    const st = STATUS[Number((await retry(() => vault.getInvoice(id))).status)];
    if (st !== "Queued") {
      console.log(`after ${Math.round((Date.now() - start) / 1000)} s: ${st}`);
      const logs = await provider.getLogs({ address: vaultAddr, fromBlock: rc.blockNumber, toBlock: "latest" });
      const cbTx = [...new Set(logs.filter((l) => l.transactionHash !== f.hash).map((l) => l.transactionHash))];
      console.log("callback tx", cbTx.join(" "));
      break;
    }
    if (Date.now() - start > 300000) { console.log("no callback after 5 min"); break; }
    await new Promise((r) => setTimeout(r, 2000));
  }
}
main().catch((e) => { console.error(e.shortMessage || e); process.exit(1); });
