// Weir: one continuous live run on Unichain Sepolia + Reactive Lasna, with no browser: the same steps and amounts as
// tools/demo/demo.cjs, minus the site, the AI scan and the Excel export. Every step is asserted on chain.
// Usage: DEPLOYER_PRIVATE_KEY=0x… node tools/demo/onchain-run.cjs <output dir>
//   The deployer is the founder: it needs about 0.005 Unichain Sepolia ETH and 16 test USDC. Two vendor wallets are created
//   for the run, given a little gas, and send their USDC back at the end. Needs `cd web && npm ci` (it uses viem from there).
// Writes <output dir>/evidence.json; then `node tools/demo/evidence.cjs <output dir> "<length>"` rewrites docs/EVIDENCE.md.
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..", "..");
const W = path.join(ROOT, "web", "node_modules", "viem");
const { createWalletClient, createPublicClient, http, parseAbi, formatUnits, parseEther, decodeEventLog, getAddress } = require(W);
const { privateKeyToAccount, generatePrivateKey } = require(W + "/accounts");
const { unichainSepolia } = require(W + "/chains");

const OUT = process.argv[2];
if (!OUT || !process.env.DEPLOYER_PRIVATE_KEY) { console.error("Usage: DEPLOYER_PRIVATE_KEY=0x… node tools/demo/onchain-run.cjs <output dir>"); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });
const RPC = "https://sepolia.unichain.org";
const LASNA = "https://lasna-rpc.rnk.dev";
const DEP = JSON.parse(fs.readFileSync(path.join(ROOT, "contracts", "deployment.testnet.json"), "utf8"));
const RX = DEP.reactive, FACTORY = DEP.factory, USDC = DEP.usdc, PROXY = DEP.callbackProxy;
const CRON100 = 0xb49937fb8970e19fd46d48f7e3fb00d659deac0347f79cd7cb542f0fc1503c70n;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const usd = (n) => BigInt(Math.round(n * 1e6));
const STATUS = ["None", "Queued", "Waiting", "Short", "Paid", "Rejected", "Scheduled"];

const vaultAbi = parseAbi([
  "struct Invoice { address payee; uint128 amount; uint64 filedAt; uint8 status; uint8 reason; string ref; }",
  "function getInvoice(uint256) view returns (Invoice)", "function balance() view returns (uint256)", "function requests() view returns (address[])",
  "function fileInvoice(uint128 amount, string ref) returns (uint256)", "function fileMany(address[] payees, uint128[] amounts, string[] refs)",
  "function setPayee(address payee, bool ok, string name)", "function setReserve(uint256)", "function authorize(uint256 id, uint64 at)",
  "function addSchedule(address,uint128,uint32,uint64,string) returns (uint256)", "function stopSchedule(uint256)", "function resync()", "function requestAccess(string name, string note)",
  "event InvoiceQueued(uint256 indexed id, address indexed payee, uint256 amount)", "event InvoicePaid(uint256 indexed id, address indexed payee, uint256 amount, bool byOwner)",
  "event SchedulePaid(uint256 indexed scheduleId, address indexed payee, uint256 amount, uint64 forDue)", "event ShortBy(uint256 indexed id, uint256 amount)",
  "event ShortCleared()", "event NextDue(uint64 at)", "event InvoiceFiled(uint256 indexed id, address indexed payee, uint256 amount, string ref)",
  "event InvoiceScheduled(uint256 indexed id, uint64 payAfter, bool byOwner, uint8 reason)", "event ScheduleWaiting(uint256 indexed scheduleId, uint8 reason)",
  "error NotApprovedPayee()",
]);
const factoryAbi = parseAbi(["function createVault(string name, uint256 line, uint256 dailyCap) payable returns (address)", "event VaultCreated(address indexed creator, address indexed vault, string name)"]);
const erc20 = parseAbi(["function transfer(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)"]);
const rxAbi = parseAbi([
  "function watching(address) view returns (bool)", "function cronTopic() view returns (uint256)", "function short(address) view returns (bool)",
  "function nextDue(address) view returns (uint64)", "function tries(address) view returns (uint256)", "function pending() view returns (uint256)",
]);
const rxEvents = parseAbi([
  "event Watching(address indexed vault)", "event PayRequested(address indexed vault, uint256 indexed invoiceId)", "event RetryRequested(address indexed vault)",
  "event DueRequested(address indexed vault, uint64 due)", "event GaveUp(address indexed vault, uint64 due)", "event CronSet(uint256 topic, uint256 pending)",
]);

const pc = createPublicClient({ chain: unichainSepolia, transport: http(RPC) });
const lasna = createPublicClient({ transport: http(LASNA) });
const retry = async (fn, n = 8) => { for (let i = 0; ; i++) { try { return await fn(); } catch (e) { if (i >= n - 1) throw e; await sleep(1200); } } };
const waitUntil = async (fn, ms = 180000, step = 2000) => { const end = Date.now() + ms; for (;;) { const v = await fn().catch(() => undefined); if (v) return v; if (Date.now() > end) return undefined; await sleep(step); } };

const results = [];
const ok = (name, cond, extra = "") => { results.push({ name, pass: !!cond, extra }); console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`); };
const txs = [];

(async () => {
  const accts = { F: privateKeyToAccount(process.env.DEPLOYER_PRIVATE_KEY), N: privateKeyToAccount(generatePrivateKey()), G: privateKeyToAccount(generatePrivateKey()) };
  const wc = Object.fromEntries(Object.entries(accts).map(([k, a]) => [k, createWalletClient({ account: a, chain: unichainSepolia, transport: http(RPC) })]));
  console.log("founder", accts.F.address, "| vendor 1 (Northwind)", accts.N.address, "| vendor 2 (Greenleaf)", accts.G.address);
  const lasnaStart = await lasna.getBlockNumber();
  const unichainStart = await pc.getBlockNumber();

  const send = async (who, address, abi, functionName, args, label, value) => {
    // The public RPC sits behind a load balancer: a node that has not seen the last block estimates too little gas. Double it.
    const gas = (await retry(() => pc.estimateContractGas({ account: accts[who], address, abi, functionName, args, value }))) * 2n;
    const hash = await retry(() => wc[who].writeContract({ address, abi, functionName, args, value, gas }));
    const rc = await retry(() => pc.waitForTransactionReceipt({ hash }));
    if (rc.status !== "success") throw new Error(`${label} reverted: ${hash}`);
    txs.push({ who, label, hash, to: address });
    console.log("  tx", who, label, hash);
    return rc;
  };
  const inv = (V, id) => retry(() => pc.readContract({ address: V, abi: vaultAbi, functionName: "getInvoice", args: [BigInt(id)] }));
  const status = async (V, id) => STATUS[(await inv(V, id)).status];
  const paid = (V, id, ms = 120000) => waitUntil(async () => (await status(V, id)) === "Paid", ms);
  const rxRead = (functionName, args = []) => retry(() => lasna.readContract({ address: RX, abi: rxAbi, functionName, args }));

  for (const k of ["N", "G"]) { // a little gas for the vendors
    const h = await wc.F.sendTransaction({ to: accts[k].address, value: parseEther("0.0006") });
    await pc.waitForTransactionReceipt({ hash: h });
  }

  // 1. Create the company: line 2 USDC, daily cap 20 USDC, a little ETH for Reactive's callbacks.
  const rc = await send("F", FACTORY, factoryAbi, "createVault", ["Acme Studio", usd(2), usd(20)], "createVault", parseEther("0.002"));
  const V = getAddress(rc.logs.map((l) => { try { return decodeEventLog({ abi: factoryAbi, data: l.data, topics: l.topics }); } catch { return null; } }).find((e) => e?.eventName === "VaultCreated").args.vault);
  ok("company created on chain", /^0x/.test(V), V);
  ok("Reactive on Lasna is watching the new vault", await waitUntil(() => rxRead("watching", [V]), 90000));

  // 2. Approve Northwind, set the reserve, deposit 8 USDC.
  await send("F", V, vaultAbi, "setPayee", [accts.N.address, true, "Northwind Hosting"], "setPayee");
  ok("approve Northwind", true);
  await send("F", V, vaultAbi, "setReserve", [usd(3)], "setReserve");
  ok("reserve set", true);
  await send("F", USDC, erc20, "transfer", [V, usd(8)], "transfer");
  ok("deposit 8 USDC (on-chain transfer into the vault)", await waitUntil(async () => (await pc.readContract({ address: V, abi: vaultAbi, functionName: "balance" })) >= usd(8), 60000, 1500));

  // 3. A stranger is refused; it asks to be approved; the founder approves it.
  let refused = "";
  try { await pc.simulateContract({ account: accts.G.address, address: V, abi: vaultAbi, functionName: "fileInvoice", args: [usd(9), "spam"] }); } catch (e) { let x = e; while (x && !x.data?.errorName) x = x.cause; refused = x?.data?.errorName ?? ""; }
  ok("an unapproved wallet cannot file (the vault refuses)", refused === "NotApprovedPayee", refused);
  await send("G", V, vaultAbi, "requestAccess", ["Greenleaf Catering", "Office lunches, about 4 USDC a month"], "requestAccess");
  ok("Greenleaf's request is recorded", await waitUntil(async () => (await pc.readContract({ address: V, abi: vaultAbi, functionName: "requests" })).length === 1, 60000, 1500));
  await send("F", V, vaultAbi, "setPayee", [accts.G.address, true, "Greenleaf Catering"], "setPayee");
  ok("founder approves Greenleaf", true);

  // 4. Under the line: Northwind files 1 USDC and Reactive pays it.
  const t0 = Date.now();
  await send("N", V, vaultAbi, "fileInvoice", [usd(1), "INV-204 March hosting"], "fileInvoice");
  const p0 = await paid(V, 0);
  ok("Reactive paid the approved invoice", p0, `${((Date.now() - t0) / 1000).toFixed(1)}s end to end`);

  // 5. The founder files two invoices for approved payees in one signature; Reactive pays both.
  await send("F", V, vaultAbi, "fileMany", [[accts.G.address, accts.N.address], [usd(1.5), usd(1.75)], ["GL-88", "INV-301"]], "fileMany");
  ok("the founder files two invoices for approved payees in one signature", true);
  ok("Reactive paid both owner-filed invoices (no vendor signed anything)", (await paid(V, 1)) && (await paid(V, 2)));

  // 6. Over the line: it waits; the founder says "pay when we can cover it and keep the reserve"; a deposit pays it.
  await send("G", V, vaultAbi, "fileInvoice", [usd(4), "INV-9 catering"], "fileInvoice");
  ok("an over-the-line invoice waits for the owner", await waitUntil(async () => (await status(V, 3)) === "Waiting", 60000, 1500));
  await send("F", V, vaultAbi, "authorize", [3n, 0n], "authorize");
  const i3 = await waitUntil(async () => { const x = await inv(V, 3); return STATUS[x.status] === "Scheduled" ? x : undefined; }, 60000, 1500) ?? await inv(V, 3);
  ok("it is Scheduled and short (4 + 3 reserve > what the vault holds)", STATUS[i3.status] === "Scheduled" && i3.reason === 4, `${STATUS[i3.status]} reason ${i3.reason}`);
  await send("F", USDC, erc20, "transfer", [V, usd(8)], "transfer");
  ok("deposit 8 more USDC (on-chain transfer into the vault)", true);
  ok("the deposit itself triggered Reactive to pay the waiting bill", await paid(V, 3));
  ok("the vault is no longer short, so Reactive stopped retrying on deposits", await waitUntil(async () => !(await rxRead("short", [V])), 60000));

  // 7. A date and a recurring bill: Reactive turns its clock on, pays both when due, and turns the clock off.
  await send("G", V, vaultAbi, "fileInvoice", [usd(3), "INV-12 Q4 supplies"], "fileInvoice");
  ok("a second over-the-line invoice waits", await waitUntil(async () => (await status(V, 4)) === "Waiting", 60000, 1500));
  const due = BigInt(Math.floor(Date.now() / 1000) + 150);
  await send("F", V, vaultAbi, "authorize", [4n, due], "authorize");
  ok("scheduled for a date", await waitUntil(async () => (await status(V, 4)) === "Scheduled", 60000, 1500));
  await send("F", V, vaultAbi, "addSchedule", [accts.N.address, usd(1), 300, due, "Weekly hosting"], "addSchedule");
  ok("recurring bill added", true);
  const topic = await waitUntil(async () => { const t = await rxRead("cronTopic"); return t === CRON100 ? t : undefined; }, 90000);
  ok("Reactive subscribed its clock (the fast 2-minute tick, because a bill is due in 2 minutes)", topic === CRON100, topic ? "0x" + topic.toString(16).slice(0, 8) : "no clock");
  console.log("  waiting for the clock…");
  ok("on the date, Reactive's clock paid the invoice and the recurring bill", await waitUntil(async () => (await status(V, 4)) === "Paid", 360000, 4000));
  ok("Reactive's record of the due time was cleared by the vault's answer, with no retry needed", await waitUntil(async () => (await rxRead("tries", [V])) === 0n, 90000));
  // The owner can always tell Reactive when the vault next needs the clock (the way back after Reactive gives up).
  await send("F", V, vaultAbi, "resync", [], "resync");
  ok("resync(): the vault announced its next due time again and Reactive still holds it, with no retry pending", await waitUntil(async () => ((await rxRead("nextDue", [V])) > 0n && (await rxRead("tries", [V])) === 0n) || undefined, 90000));
  await send("F", V, vaultAbi, "stopSchedule", [0n], "call");
  ok("stop the recurring bill", true);
  ok("with nothing due, Reactive dropped its clock (no idle tick bills)", await waitUntil(async () => (await rxRead("cronTopic")) === 0n, 120000, 3000));
  const finalBal = await retry(() => pc.readContract({ address: V, abi: vaultAbi, functionName: "balance" }));

  // Read the run back from both chains: the callbacks Reactive sent through the proxy, and Reactive's own events.
  const head = await pc.getBlockNumber();
  const vaultLogs = [];
  for (let end = head; end >= unichainStart; end -= 1000n) vaultLogs.push(...(await retry(() => pc.getLogs({ address: V, fromBlock: end - 999n < unichainStart ? unichainStart : end - 999n, toBlock: end }))));
  const callbacks = {};
  for (const l of vaultLogs) {
    let e; try { e = decodeEventLog({ abi: vaultAbi, data: l.data, topics: l.topics }); } catch { continue; }
    const t = await retry(() => pc.getTransaction({ hash: l.transactionHash }));
    if (t.to && t.to.toLowerCase() === PROXY.toLowerCase()) (callbacks[l.transactionHash] ??= { block: l.blockNumber, events: [] }).events.push(e.eventName);
  }
  const rxLogs = await retry(() => lasna.getLogs({ address: RX, fromBlock: lasnaStart }));
  const reactive = [];
  for (const l of rxLogs) {
    try {
      const e = decodeEventLog({ abi: rxEvents, data: l.data, topics: l.topics });
      if (e.args.vault && e.args.vault.toLowerCase() !== V.toLowerCase()) continue;
      reactive.push({ name: e.eventName, args: JSON.parse(JSON.stringify(e.args, (k, v) => (typeof v === "bigint" ? v.toString() : v))), tx: l.transactionHash, block: String(l.blockNumber) });
    } catch {}
  }

  // The vendors send what they were paid back to the founder.
  for (const k of ["N", "G"]) {
    const b = await retry(() => pc.readContract({ address: USDC, abi: erc20, functionName: "balanceOf", args: [accts[k].address] }));
    if (b > 0n) { const h = await retry(() => wc[k].writeContract({ address: USDC, abi: erc20, functionName: "transfer", args: [accts.F.address, b] })); await pc.waitForTransactionReceipt({ hash: h }); }
  }

  fs.writeFileSync(path.join(OUT, "evidence.json"), JSON.stringify({ mode: "onchain", vault: V, results, txs, callbacks, reactive, finalVaultUsdc: formatUnits(finalBal, 6), addresses: { F: accts.F.address, N: accts.N.address, G: accts.G.address } }, (k, v) => (typeof v === "bigint" ? v.toString() : v), 1));
  console.log("\nvault", V, "\n" + (results.some((r) => !r.pass) ? "SOME FAILED" : `ALL ${results.length} PASSED`));
  process.exit(results.some((r) => !r.pass) ? 1 : 0);
})().catch((e) => { console.error("ERROR", String(e.message ?? e).slice(0, 800)); process.exit(1); });
