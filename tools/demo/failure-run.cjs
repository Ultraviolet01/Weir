// Weir: a live failure and its recovery, on Unichain Sepolia + Reactive Lasna.
// A callback that never happens is the failure Reactive does not retry for you. Here it is made to happen on purpose:
//   1. The reactive contract's lREACT is withdrawn down to almost nothing, so it cannot pay for a reaction.
//   2. The founder files two invoices. The first still gets its reaction (it puts the reactive contract in debt); the second
//      emits InvoiceQueued but no PayRequested follows, and it stays Queued: a callback that never happens.
//   3. The reactive contract is refunded.
//   4. Ten minutes after filing, the founder calls requeue(): Reactive reacts and the callback pays the invoice.
// Usage: DEPLOYER_PRIVATE_KEY=0x… node tools/demo/failure-run.cjs <output dir> [vault]
//   The deployer must own the vault and be the reactive contract's owner. The vault needs about 4 test USDC (line 2, reserve 3).
//   Needs `cd web && npm ci` (it uses viem from there). Takes about 14 minutes, most of it the 10-minute wait before requeue().
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..", "..");
const W = path.join(ROOT, "web", "node_modules", "viem");
const { createWalletClient, createPublicClient, http, parseAbi, parseEther, formatEther, decodeEventLog, getAddress, defineChain } = require(W);
const { privateKeyToAccount } = require(W + "/accounts");
const { unichainSepolia } = require(W + "/chains");

const OUT = process.argv[2];
if (!OUT || !process.env.DEPLOYER_PRIVATE_KEY) { console.error("Usage: DEPLOYER_PRIVATE_KEY=0x… node tools/demo/failure-run.cjs <output dir> [vault]"); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });
const DEP = JSON.parse(fs.readFileSync(path.join(ROOT, "contracts", "deployment.testnet.json"), "utf8"));
const RX = getAddress(DEP.reactive), PROXY = getAddress(DEP.callbackProxy);
const V = getAddress(process.argv[3] || "0x7fDe2d4bFeCd26c1019c26a1966e8F2C33543Ecc");
const lasnaChain = defineChain({ id: 5318007, name: "Reactive Lasna", nativeCurrency: { name: "lREACT", symbol: "lREACT", decimals: 18 }, rpcUrls: { default: { http: ["https://lasna-rpc.rnk.dev"] } } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const usd = (n) => BigInt(Math.round(n * 1e6));
const STATUS = ["None", "Queued", "Waiting", "Short", "Paid", "Rejected", "Scheduled"];

const vaultAbi = parseAbi([
  "struct Invoice { address payee; uint128 amount; uint64 filedAt; uint8 status; uint8 reason; string ref; }",
  "function getInvoice(uint256) view returns (Invoice)", "function invoiceCount() view returns (uint256)", "function approved(address) view returns (bool)",
  "function setPayee(address,bool,string)", "function balance() view returns (uint256)", "function fileMany(address[] payees, uint128[] amounts, string[] refs)", "function requeue(uint256)",
  "event InvoiceQueued(uint256 indexed id, address indexed payee, uint256 amount)", "event InvoicePaid(uint256 indexed id, address indexed payee, uint256 amount, bool byOwner)",
]);
const erc20 = parseAbi(["function transfer(address,uint256) returns (bool)"]);
const rxAbi = parseAbi(["function withdraw(address to, uint256 amount)", "function coverDebt()", "function owner() view returns (address)"]);
const rxEvents = parseAbi(["event PayRequested(address indexed vault, uint256 indexed invoiceId)"]);

const pc = createPublicClient({ chain: unichainSepolia, transport: http("https://sepolia.unichain.org") });
const lasna = createPublicClient({ chain: lasnaChain, transport: http() });
const retry = async (fn, n = 8) => { for (let i = 0; ; i++) { try { return await fn(); } catch (e) { if (i >= n - 1) throw e; await sleep(1200); } } };
const waitUntil = async (fn, ms = 180000, step = 3000) => { const end = Date.now() + ms; for (;;) { const v = await fn().catch(() => undefined); if (v) return v; if (Date.now() > end) return undefined; await sleep(step); } };
const results = [];
const ok = (name, cond, extra = "") => { results.push({ name, pass: !!cond, extra }); console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`); };
const txs = [];

(async () => {
  const acct = privateKeyToAccount(process.env.DEPLOYER_PRIVATE_KEY);
  const uni = createWalletClient({ account: acct, chain: unichainSepolia, transport: http("https://sepolia.unichain.org") });
  const las = createWalletClient({ account: acct, chain: lasnaChain, transport: http() });
  const lasnaStart = await lasna.getBlockNumber();
  const unichainStart = await pc.getBlockNumber();
  const tip = 1_000_000_000n; // Lasna refuses a zero priority fee
  const lasnaFees = async () => ({ maxPriorityFeePerGas: tip, maxFeePerGas: ((await lasna.getGasPrice()) * 3n) / 2n + tip });

  const sendU = async (functionName, args, label, address = V, abi = vaultAbi) => {
    const gas = (await retry(() => pc.estimateContractGas({ account: acct, address, abi, functionName, args }))) * 2n; // the public RPC lags: double it
    const hash = await retry(() => uni.writeContract({ address, abi, functionName, args, gas }));
    const rc = await retry(() => pc.waitForTransactionReceipt({ hash }));
    if (rc.status !== "success") throw new Error(`${label} reverted: ${hash}`);
    txs.push({ chain: "unichain", label, hash });
    console.log("  tx unichain", label, hash);
    return rc;
  };
  const sendL = async (functionName, args, label) => {
    const fees = await lasnaFees();
    const hash = await retry(() => las.writeContract({ address: RX, abi: rxAbi, functionName, args, gas: 300000n, ...fees }));
    const rc = await retry(() => lasna.waitForTransactionReceipt({ hash }));
    if (rc.status !== "success") throw new Error(`${label} reverted: ${hash}`);
    txs.push({ chain: "lasna", label, hash });
    console.log("  tx lasna", label, hash);
  };
  const inv = (id) => retry(() => pc.readContract({ address: V, abi: vaultAbi, functionName: "getInvoice", args: [BigInt(id)] }));
  const status = async (id) => STATUS[(await inv(id)).status];
  // The public RPCs trail each other by a block or two: the lowest of a few reads is the safe one to withdraw against.
  const rxBalance = async () => { let m; for (let i = 0; i < 4; i++) { const b = await retry(() => lasna.getBalance({ address: RX })); if (m === undefined || b < m) m = b; await sleep(1500); } return m; };
  const payRequests = async (id) => (await retry(() => lasna.getLogs({ address: RX, event: rxEvents[0], args: { vault: V }, fromBlock: lasnaStart }))).filter((l) => l.args.invoiceId === BigInt(id));

  console.log("founder", acct.address, "| vault", V, "| reactive", RX);
  if (!(await retry(() => pc.readContract({ address: V, abi: vaultAbi, functionName: "approved", args: [acct.address] })))) {
    await sendU("setPayee", [acct.address, true, "Failure test payee"], "setPayee");
  }
  ok("the founder is an approved payee of the vault, so it can be billed", true);
  // Two 0.25 USDC invoices must clear the vault's 3 USDC reserve: top the vault up to 5 USDC if it holds less.
  const held = await retry(() => pc.readContract({ address: V, abi: vaultAbi, functionName: "balance" }));
  if (held < usd(5)) await sendU("transfer", [V, usd(5) - held], "top up the vault with USDC", DEP.usdc, erc20);
  ok("the vault holds enough USDC to pay both invoices and keep its reserve", await waitUntil(async () => (await pc.readContract({ address: V, abi: vaultAbi, functionName: "balance" })) >= usd(4), 60000, 2000));

  // 1. Starve the reactive contract.
  const before = await rxBalance();
  const keep = parseEther("0.001");
  const taken = before - keep;
  await sendL("withdraw", [acct.address, taken], "withdraw lREACT from the reactive contract");
  const low = await rxBalance();
  ok("the reactive contract holds too little lREACT to pay for a reaction", low < parseEther("0.01"), `${formatEther(before)} → ${formatEther(low)} lREACT`);

  // 2. The first invoice still gets its reaction (it runs the reactive contract into debt); the second gets none.
  const fileOne = async (n, label) => {
    const id = await retry(() => pc.readContract({ address: V, abi: vaultAbi, functionName: "invoiceCount" }));
    const rc = await sendU("fileMany", [[acct.address], [usd(0.25)], ["FAILTEST-" + label + "-" + Date.now()]], "fileMany " + label);
    const queued = rc.logs.some((l) => { try { return decodeEventLog({ abi: vaultAbi, data: l.data, topics: l.topics }).eventName === "InvoiceQueued"; } catch { return false; } });
    return { id, queued };
  };
  const a1 = await fileOne(0, "A");
  ok("invoice A was filed (InvoiceQueued on Unichain Sepolia)", a1.queued, `invoice #${a1.id}`);
  ok("invoice A was still paid by a callback: the first reaction runs the reactive contract into debt", await waitUntil(async () => (await status(a1.id)) === "Paid", 120000), `PayRequested ${(await payRequests(a1.id)).length}`);
  await sleep(20000);
  const b1 = await fileOne(1, "B");
  const id = b1.id;
  ok("invoice B was filed (InvoiceQueued on Unichain Sepolia)", b1.queued, `invoice #${id}`);
  const filedAt = Number((await inv(id)).filedAt);
  console.log("  waiting 2 minutes: nothing should react to invoice B…");
  await sleep(120000);
  ok("no PayRequested was emitted for invoice B, and no callback arrived: the failure", (await payRequests(id)).length === 0 && (await status(id)) === "Queued", `status ${await status(id)}`);

  // 3. Refund.
  { const h = await las.sendTransaction({ to: RX, value: taken, gas: 100000n, ...(await lasnaFees()) }); await lasna.waitForTransactionReceipt({ hash: h }); txs.push({ chain: "lasna", label: "refund the reactive contract", hash: h }); console.log("  tx lasna refund", h); }
  await sendL("coverDebt", [], "coverDebt").catch((e) => console.log("  coverDebt not needed:", String(e.message).slice(0, 80)));
  const back = await rxBalance();
  ok("the reactive contract is funded again", back > before - parseEther("0.05"), `${formatEther(back)} lREACT`);

  // 4. Wait out the vault's 10 minutes, then send it again.
  const wait = Math.max(0, filedAt + 10 * 60 + 20 - Math.floor(Date.now() / 1000));
  console.log(`  waiting ${wait}s until requeue() is allowed (10 minutes after filing)…`);
  await sleep(wait * 1000);
  await sendU("requeue", [id], "requeue");
  ok("requeue() re-emitted InvoiceQueued", true);
  ok("this time Reactive reacted, and its callback paid the invoice on Unichain Sepolia", await waitUntil(async () => (await status(id)) === "Paid", 150000), "");
  // Lasna's log endpoint can trail the chain by a couple of minutes, so look for the reaction after the payment.
  ok("Reactive's PayRequested for it is on Lasna", await waitUntil(async () => (await payRequests(id)).length > 0, 240000, 5000), "");

  // The paying transaction came through Reactive's callback proxy, not from us.
  const head = await pc.getBlockNumber();
  let payTx;
  for (let end = head; end >= unichainStart && !payTx; end -= 1000n) {
    const logs = await retry(() => pc.getLogs({ address: V, event: vaultAbi.find((x) => x.name === "InvoicePaid"), args: { id: BigInt(id) }, fromBlock: end - 999n < unichainStart ? unichainStart : end - 999n, toBlock: end }));
    if (logs.length) payTx = logs[0].transactionHash;
  }
  const t = payTx && (await retry(() => pc.getTransaction({ hash: payTx })));
  ok("the paying transaction was sent through Reactive's callback proxy", t && getAddress(t.to) === PROXY, payTx);
  const reqs = await payRequests(id);

  fs.writeFileSync(path.join(OUT, "failure-evidence.json"), JSON.stringify({ vault: V, reactive: RX, invoiceA: String(a1.id), invoiceB: String(id), filedAt, results, txs, payRequested: reqs.map((l) => ({ tx: l.transactionHash, block: String(l.blockNumber) })), payTx }, null, 1));
  console.log("\n" + (results.some((r) => !r.pass) ? "SOME FAILED" : `ALL ${results.length} PASSED`));
  process.exit(results.some((r) => !r.pass) ? 1 : 0);
})().catch((e) => { console.error("ERROR", String(e.message ?? e).slice(0, 800)); process.exit(1); });
