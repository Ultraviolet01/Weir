// Weir: one continuous, recorded, live end-to-end run on Unichain Sepolia + Reactive Lasna.
// Usage: node tools/demo/demo.cjs <output dir>   (needs the site on http://localhost:5174, Playwright, and funded testnet keys in .rehearsal/:
//   deployer.key (the founder, with ETH and about 12 USDC), agent.key (vendor 1, a little ETH). greenleaf.key is created and funded for you.)
// Every step is asserted on chain. Overlays (title cards, captions, tx toasts) are drawn in the page itself.
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..", "..");
const W = path.join(ROOT, "web", "node_modules", "viem");
const { chromium } = require(require.resolve("playwright", { paths: [process.env.NODE_PATH] }));
const { createWalletClient, createPublicClient, http, parseAbi, parseAbiItem, toFunctionSelector, getAbiItem, formatUnits, parseEther, decodeEventLog } = require(W);
const { privateKeyToAccount, generatePrivateKey } = require(W + "/accounts");
const { unichainSepolia } = require(W + "/chains");

const OUT = process.argv[2];
const BASE = process.env.WEIR_SITE ?? "http://localhost:5174";
const RPC = "https://sepolia.unichain.org";
const LASNA = "https://lasna-rpc.rnk.dev";
const DEPLOYED = JSON.parse(fs.readFileSync(path.join(ROOT, "contracts", "deployment.testnet.json"), "utf8"));
const RX = DEPLOYED.reactive;
const FACTORY = DEPLOYED.factory;
const HOLD = 0.8; // pacing: scale every caption and card hold
const PROXY = "0x775c9B990ADe401060B78D0e98684eEf8d2466C1";
const USDC = "0x31d0220469e10c4E71834a79b1f276d740d3768F";
const key = (f) => fs.readFileSync(path.join(ROOT, ".rehearsal", f), "utf8").trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const vaultAbi = parseAbi([
  "struct Invoice { address payee; uint128 amount; uint64 filedAt; uint8 status; uint8 reason; string ref; }",
  "struct Schedule { address payee; uint128 amount; uint64 nextDue; uint32 everySeconds; bool active; string label; }",
  "function getInvoice(uint256) view returns (Invoice)", "function invoiceCount() view returns (uint256)",
  "function balance() view returns (uint256)", "function fileInvoice(uint128 amount, string ref) returns (uint256)",
  "function setPayee(address payee, bool ok, string name)", "function setLimits(uint256,uint256)", "function setReserve(uint256)",
  "function authorize(uint256 id, uint64 at)", "function addSchedule(address,uint128,uint32,uint64,string) returns (uint256)",
  "function requestAccess(string name, string note)", "function dismissRequest(address)", "function release(uint256)", "function reject(uint256)",
  "function createdBlock() view returns (uint256)", "function getSchedule(uint256) view returns (Schedule)",
  "function requests() view returns (address[])", "function approved(address) view returns (bool)",
  "event InvoiceFiled(uint256 indexed id, address indexed payee, uint256 amount, string ref)",
  "event InvoiceQueued(uint256 indexed id, address indexed payee, uint256 amount)",
  "event InvoicePaid(uint256 indexed id, address indexed payee, uint256 amount, bool byOwner)",
  "event InvoiceScheduled(uint256 indexed id, uint64 payAfter, bool byOwner, uint8 reason)",
  "event ShortBy(uint256 indexed id, uint256 amount)", "event NextDue(uint64 at)",
  "event SchedulePaid(uint256 indexed scheduleId, address indexed payee, uint256 amount, uint64 forDue)",
  "event ScheduleWaiting(uint256 indexed scheduleId, uint8 reason)",
  "event AccessRequested(address indexed wallet, string name, string note)",
  "error NotApprovedPayee()",
]);
const labelAbi = parseAbi([
  "function createVault(string,uint256,uint256) payable", "function transfer(address,uint256)", "function setPayee(address,bool,string)",
  "function setReserve(uint256)", "function setLimits(uint256,uint256)", "function fileInvoice(uint128,string)", "function requestAccess(string,string)",
  "function authorize(uint256,uint64)", "function addSchedule(address,uint128,uint32,uint64,string)", "function reject(uint256)", "function release(uint256)",
  "function dismissRequest(address)", "function setPaused(bool)", "function fileMany(address[],uint128[],string[])",
]);
const SEL = {};
for (const it of labelAbi) SEL[toFunctionSelector(it)] = it.name;

const pc = createPublicClient({ chain: unichainSepolia, transport: http(RPC) });
const lasna = createPublicClient({ transport: http(LASNA) });
const retry = async (fn, n = 8) => { for (let i = 0; ; i++) { try { return await fn(); } catch (e) { if (i >= n - 1) throw e; await sleep(1200); } } };

const results = [];
const ok = (name, cond, extra = "") => { results.push({ name, pass: !!cond, extra }); console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`); };
const txs = [];

(async () => {
  // Wallets: founder = deployer, Northwind = agent key, Greenleaf = a fresh key funded with a little gas.
  const F = privateKeyToAccount(key("deployer.key"));
  const N = privateKeyToAccount(key("agent.key"));
  let gk; try { gk = key("greenleaf.key"); } catch { gk = generatePrivateKey(); fs.writeFileSync(path.join(ROOT, ".rehearsal", "greenleaf.key"), gk); }
  const G = privateKeyToAccount(gk);
  const wcs = { F: createWalletClient({ account: F, chain: unichainSepolia, transport: http(RPC) }), N: createWalletClient({ account: N, chain: unichainSepolia, transport: http(RPC) }), G: createWalletClient({ account: G, chain: unichainSepolia, transport: http(RPC) }) };
  if ((await pc.getBalance({ address: G.address })) < parseEther("0.0005")) {
    const h = await wcs.F.sendTransaction({ to: G.address, value: parseEther("0.0006") }); await pc.waitForTransactionReceipt({ hash: h });
  }
  const accts = { F, N, G };
  let who = "F";
  const as = async (name) => { who = name; await page.evaluate((a) => window.ethereum.__emit("accountsChanged", [a]), accts[name].address); await sleep(400); };
  const lasnaStart = await lasna.getBlockNumber();
  const unichainStart = await pc.getBlockNumber();

  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, acceptDownloads: true, recordVideo: { dir: OUT + "/rec", size: { width: 1280, height: 720 } } });
  const t0 = Date.now();
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("pageerror", String(e).slice(0, 160)));
  await page.addInitScript({ content: fs.readFileSync(path.join(__dirname, "overlay.js"), "utf8") });
  await page.exposeFunction("__rpc", async (method, params) => {
    params = params || [];
    const a = accts[who];
    if (method === "eth_requestAccounts" || method === "eth_accounts") return [a.address];
    if (method === "eth_chainId") return "0x515";
    if (method === "wallet_switchEthereumChain" || method === "wallet_addEthereumChain") return null;
    if (method === "personal_sign") return a.signMessage({ message: { raw: params[0] } });
    if (method === "eth_sendTransaction") {
      const t = params[0];
      const hash = await wcs[who].sendTransaction({ to: t.to, data: t.data, value: t.value ? BigInt(t.value) : undefined, gas: t.gas ? BigInt(t.gas) * 2n : undefined });
      const label = SEL[(t.data || "0x").slice(0, 10)] ?? (t.data ? "call" : "send ETH");
      txs.push({ who, label, hash, to: t.to, at: Date.now() - t0 });
      await pc.waitForTransactionReceipt({ hash });
      page.evaluate(([h, l]) => window.__hash(h, l), [hash, label]).catch(() => {});
      return hash;
    }
    return pc.request({ method, params });
  });
  await page.addInitScript(() => { const h = {}; window.ethereum = { isMetaMask: true, request: ({ method, params }) => window.__rpc(method, params), on(e, f) { (h[e] ||= []).push(f); }, removeListener(e, f) { h[e] = (h[e] || []).filter((x) => x !== f); }, __emit(e, a) { (h[e] || []).forEach((f) => f(a)); } }; });

  // ---------------------------------------------------------------- helpers
  // Every caption is logged with its start time, and held for as long as its narration (tools/demo/narration.py)
  // so the voice-over and the words on screen stay together. The video is cut at CUT_SPEED afterwards,
  // so a caption must last CUT_SPEED times its narration.
  const cues = [];
  const depositedSince = async (V, from, block) => (await pc.getLogs({ address: USDC, event: parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)"), args: { from, to: V }, fromBlock: block, toBlock: "latest" })).reduce((n, l) => n + l.args.value, 0n);
  const narration = process.env.WEIR_NARRATION ? JSON.parse(fs.readFileSync(process.env.WEIR_NARRATION, "utf8")) : {};
  const CUT_SPEED = 3.0;
  const cap = async (text, ms = 2600) => {
    const key = text.replace(/\*\*/g, "");
    const said = narration[key] ? CUT_SPEED * (narration[key] + 0.15) * 1000 : 0;
    const hold = Math.max(ms * HOLD, said);
    cues.push({ t: Date.now() - t0, hold, text: key });
    await page.evaluate((t) => window.__cap(t), text); await sleep(hold); await page.evaluate(() => window.__capOff());
  };
  const chapter = (n, title) => page.evaluate(([a, b]) => window.__chapter(a, b), [n, title]);
  const card = async (o, ms) => { await page.evaluate((x) => window.__card(x), o); await sleep(ms * HOLD); };
  const cardOff = async () => { await page.evaluate(() => window.__cardOff()); await sleep(600); };
  const hover = async (loc) => { await loc.scrollIntoViewIfNeeded(); const b = await loc.boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 24 }); await sleep(160); return b; };
  const click = async (sel) => { const l = typeof sel === "string" ? page.locator(sel).first() : sel; await hover(l); await l.click(); };
  const type = async (sel, text, delay = 42) => { const l = typeof sel === "string" ? page.locator(sel).first() : sel; await click(l); await l.fill(""); await l.pressSequentially(text, { delay }); };
  const go = async (hash) => { await page.evaluate((h) => { window.location.hash = h; }, hash); await sleep(900); };
  const toast = async () => { const t = page.locator(".toast").last(); await t.waitFor({ timeout: 120000 }); return (await t.textContent()) || ""; };
  const waitUntil = async (fn, ms = 120000, step = 1500) => { const e = Date.now() + ms; for (;;) { const v = await fn().catch(() => undefined); if (v) return v; if (Date.now() > e) return undefined; await sleep(step); } };
  const inv = (V, id) => retry(() => pc.readContract({ address: V, abi: vaultAbi, functionName: "getInvoice", args: [BigInt(id)] }));
  const STATUS = ["None", "Queued", "Waiting", "Short", "Paid", "Rejected", "Scheduled"];
  const usd = (n) => BigInt(Math.round(n * 1e6));

  // ================================================================ INTRO
  await page.goto(`${BASE}/#/`);
  await sleep(2500);
  await card({ kicker: "Reactive Omni Buildathon · Set It and Forget It", title: "Weir", sub: "Bills that pay themselves. Reactive Network is the payer: no bot, no server." }, 5200);
  await cardOff();
  await cap("Weir pays your company's bills in USDC by itself, inside rules you set. **Vendors you approve** send invoices. **Reactive** pays them.", 3200);
  await page.evaluate(() => document.querySelector(".scene")?.scrollIntoView({ behavior: "smooth", block: "center" }));
  await sleep(3200);
  await page.evaluate(() => window.__capOff());

  // ================================================================ 1. CREATE
  await chapter(1, "Create the company");
  await go("#/start");
  await cap("Creating the company is one transaction. It holds a little ETH for Reactive's callbacks, and **Reactive starts watching it** by itself.", 2800);
  await type("input[placeholder='Acme Studio']", "Acme Studio");
  const inputs = page.locator(".start-card form.form input");
  await type(inputs.nth(1), "2"); await type(inputs.nth(2), "20");
  await cap("The **line**: the most one payment can be without you. Here, 2 USDC. The **daily cap**: 20 USDC a day.", 2600);
  await click("text=Create my company");
  const created = await Promise.race([page.waitForURL(/vault=0x/, { timeout: 120000 }).then(() => "ok"), page.waitForSelector(".start .error", { timeout: 120000 }).then(async (el) => "ERR: " + (await el.textContent()))]);
  if (created !== "ok") { await page.screenshot({ path: OUT + "/fail.png" }); throw new Error("create vault failed: " + created); }
  const V = page.url().match(/vault=(0x[0-9a-fA-F]{40})/)[1];
  await page.waitForSelector(".page-head h1", { timeout: 60000 });
  ok("company created on chain", /^0x/.test(V), V);
  const createTx = txs.find((t) => t.label === "createVault")?.hash;
  await sleep(1500);
  const rxWatching = await waitUntil(async () => {
    const r = await lasna.readContract({ address: RX, abi: parseAbi(["function watching(address) view returns (bool)"]), functionName: "watching", args: [V] });
    return r;
  }, 60000, 2000);
  ok("Reactive on Lasna is watching the new vault", rxWatching);

  // ================================================================ 2. RULES
  await chapter(2, "Approve a vendor, set the rules");
  await go(`#/app/payees?vault=${V}`);
  await cap("Only wallets you approve can file invoices.", 2200);
  await type("input[placeholder='Northwind Hosting']", "Northwind Hosting");
  await type("input[placeholder='0x…']", N.address, 8);
  await click("text=Approve and sign");
  ok("approve Northwind", /done/.test(await toast()));
  await sleep(1200);
  await go(`#/app/rules?vault=${V}`);
  await cap("The **reserve**: cash that automatic payments never touch.", 2400);
  await type(page.locator("form.form").nth(1).locator("input"), "3");
  await click(page.locator("form.form").nth(1).locator("button.btn"));
  ok("reserve set", /done/.test(await toast()));
  await sleep(1000);
  await go(`#/app/vault?vault=${V}`);
  await cap("Deposit USDC. Only the owner can take it back out.", 2300);
  await type("input[aria-label='Deposit amount']", "8");
  const blk1 = await pc.getBlockNumber();
  await click("text=Sign: deposit");
  ok("deposit 8 USDC (on-chain transfer into the vault)", await waitUntil(async () => (await depositedSince(V, F.address, blk1)) >= 8000000n, 90000, 2000));
  await sleep(1500);

  // ================================================================ 3. UNKNOWN VENDOR
  await go(`#/app/vault?vault=${V}`);
  await sleep(900);
  await cap("**Copy your invoice link** from the Vault page and send it to your vendors.", 3000);
  await click("button:has-text('Copy invoice link')");
  await sleep(600);
  await chapter(3, "A vendor you haven't approved");
  await as("G");
  await go(`#/send/${V}`);
  await sleep(1500);
  await cap("A vendor opens your link and connects its wallet. **It isn't approved yet**, so it can't file.", 3000);
  let refused = "";
  try { await pc.simulateContract({ account: G.address, address: V, abi: vaultAbi, functionName: "fileInvoice", args: [usd(9), "spam"] }); } catch (e) { let x = e; while (x && !x.data?.errorName) x = x.cause; refused = x?.data?.errorName ?? "?"; }
  ok("an unapproved wallet cannot file (the vault refuses)", refused === "NotApprovedPayee", refused);
  await card({ kicker: "Straight from the contract", title: "No spam", lines: [{ t: `vault.fileInvoice(9 USDC)  from ${G.address.slice(0, 8)}…`, cls: "" }, { t: `✕ reverted: ${refused}`, cls: "bad" }, { t: "It can only ask to be approved.", cls: "good" }], weir: false }, 5200);
  await cardOff();
  await type("input[placeholder='Northwind Hosting']", "Greenleaf Catering");
  await type("input[placeholder='Monthly hosting, about 4 USDC']", "Office lunches, about 4 USDC a month", 30);
  await click("text=Ask to be approved");
  await page.waitForSelector("text=Your request is in", { timeout: 60000 });
  ok("Greenleaf's request is recorded", (await retry(() => pc.readContract({ address: V, abi: vaultAbi, functionName: "requests" }))).length === 1);
  await cap("It can send a **request**: a name and a note. No invoice and no amount.", 2600);
  await as("F");
  await go(`#/app/overview?vault=${V}`);
  await sleep(1800);
  await cap("**You're alerted:** the request shows under Needs you. Approve it to let that wallet file.", 3000);
  await go(`#/app/payees?vault=${V}`);
  await sleep(800);
  await click(".card:has-text('Asking to be approved') button.btn.sm:has-text('Approve')");
  ok("founder approves Greenleaf", /done/.test(await toast()));
  await sleep(1500);

  // ================================================================ 4. PAID IN SECONDS
  await chapter(4, "Under the line: paid in seconds");
  await as("N");
  await go(`#/send/${V}`);
  await sleep(1500);
  await type("input[placeholder='4.00']", "1");
  await type("input[placeholder='INV-204, March hosting']", "INV-204 March hosting", 30);
  await cap("Northwind files **1 USDC** through the link. It's approved and under the line.", 2400);
  const tFile = Date.now();
  await click("text=File invoice");
  await page.waitForSelector(".send-result", { timeout: 120000 });
  await page.waitForFunction(() => /Paid/.test(document.querySelector(".send-result h2")?.textContent || ""), null, { timeout: 90000 });
  const secs = Math.round((Date.now() - tFile) / 100) / 10;
  const i0 = await inv(V, 0);
  ok("Reactive paid the approved invoice", STATUS[i0.status] === "Paid", `${secs}s end to end`);
  await cap("**Paid in about two seconds.** Reactive saw the invoice on its one-second blocks and called back. Nobody signed.", 3600);

  // ================================================================ 5. INVOICES THAT ARRIVE AS FILES (AI)
  await chapter(5, "Invoices that arrive as files");
  await as("F");
  await go(`#/app/invoices?vault=${V}`);
  await sleep(1200);
  await cap("Some vendors **email a PDF or a photo** instead. Drop those in.", 2800);
  await click("button:has-text('Scan invoices')");
  await sleep(600);
  const DOCS = "/home/user/weir/docs/sample-invoices";
  const files = fs.readdirSync(path.join(ROOT, "docs", "sample-invoices")).sort().map((f) => path.join(ROOT, "docs", "sample-invoices", f));
  const scanStart = Date.now() - t0;
  await page.setInputFiles(".scan-drop input[type=file]", files);
  await cap("**Claude reads each one**: vendor, amount, invoice number.", 2200);
  await page.waitForFunction(() => document.querySelectorAll(".scan-table tbody tr").length === 5 && ![...document.querySelectorAll(".scan-table tbody tr")].some((r) => /Reading/.test(r.textContent)), null, { timeout: 150000 });
  const scanEnd = Date.now() - t0;
  await sleep(700);
  const srows = await page.$$eval(".scan-table tbody tr", (trs) => trs.map((t) => ({ doc: t.querySelector("b")?.textContent, ticked: t.querySelector("input[type=checkbox]")?.checked, disabled: t.querySelector("input[type=checkbox]")?.disabled, held: /Held/.test(t.textContent) })));
  ok("the scan reads all five files and ticks only the safe, matched ones", srows.filter((r) => r.ticked).length === 2 && srows.find((r) => /302-new-bank/.test(r.doc))?.held && srows.find((r) => /brightside/.test(r.doc))?.disabled, srows.map((r) => `${r.doc}:${r.ticked ? "ticked" : r.held ? "held" : "off"}`).join(" "));
  await page.locator(".scan-table tbody tr", { hasText: "new-bank" }).scrollIntoViewIfNeeded();
  await cap("A **changed bank details** invoice is **held**. An unknown vendor is flagged. A repeat is caught.", 4200);
  await click(".sign-bar button.btn:has-text('File 2 invoices')");
  ok("file the two checked invoices in one signature", /done/.test(await toast()));
  const scanned = await waitUntil(async () => (await inv(V, 1)).status === 4 && (await inv(V, 2)).status === 4, 90000, 2000);
  ok("Reactive paid both scanned invoices (no vendor signed anything)", scanned);
  await cap("Tick the good ones. **One signature** files them for their vendors, and Reactive pays like any other.", 3000);

  // ================================================================ 5. OVER THE LINE
  await chapter(6, "Over your line: you decide, once");
  await as("G");
  await go(`#/send/${V}`);
  await sleep(1500);
  await type("input[placeholder='4.00']", "4");
  await type("input[placeholder='INV-204, March hosting']", "INV-9 catering", 30);
  await click("text=File invoice");
  await page.waitForSelector(".send-result", { timeout: 120000 });
  const i1 = await inv(V, 3);
  ok("an over-the-line invoice waits for the owner", STATUS[i1.status] === "Waiting", STATUS[i1.status]);
  await cap("A bill **over the line** waits for you, with the reason. Here, 4 USDC.", 3000);
  await as("F");
  await go(`#/app/invoices?vault=${V}`);
  await sleep(1200);
  await click(".queue .q");
  await click(".ai-note button");
  await page.waitForSelector(".ai-note p", { timeout: 90000 });
  ok("Ask Weir writes a plain-English note on the waiting invoice", (await page.locator(".ai-note p").textContent()).length > 60);
  await cap("**Ask Weir** writes a short plain-English note. It is advice only.", 3200);
  await cap("**Pay later**: on a date, or as soon as the vault can cover it and keep the reserve.", 3200);
  await click(".pay-later button:has-text('Schedule it')");
  ok("scheduled 'as soon as we can cover it'", /done/.test(await toast()));
  await sleep(1500);
  const i1b = await inv(V, 3);
  ok("it is Scheduled and short (4 + 3 reserve > what the vault holds)", STATUS[i1b.status] === "Scheduled" && i1b.reason === 4, `${STATUS[i1b.status]} reason ${i1b.reason}`);
  await cap("It needs 4 plus 3 reserve, **7 USDC**. The vault holds less, so it waits.", 3200);
  await go(`#/app/vault?vault=${V}`);
  await type("input[aria-label='Deposit amount']", "8");
  const blk2 = await pc.getBlockNumber();
  await click("text=Sign: deposit");
  ok("deposit 8 more USDC (on-chain transfer into the vault)", await waitUntil(async () => (await depositedSince(V, F.address, blk2)) >= 8000000n, 90000, 2000));
  await cap("A deposit alone **triggers the payment**. No keeper, no bot.", 2600);
  const paid1 = await waitUntil(async () => STATUS[(await inv(V, 3)).status] === "Paid", 90000, 2000);
  ok("the deposit itself triggered Reactive to pay the waiting bill", paid1);
  await go(`#/app/overview?vault=${V}`); await sleep(500); await go(`#/app/invoices?vault=${V}`);
  await page.locator(".seg button:has-text('All')").click().catch(() => {});
  await cap("**Paid by Reactive.** You signed once, to set the rule.", 3200);

  // ================================================================ 6. DATE + RECURRING
  await chapter(7, "On a date, and every week");
  await as("G");
  await go(`#/send/${V}`);
  await sleep(1500);
  await type("input[placeholder='4.00']", "3");
  await type("input[placeholder='INV-204, March hosting']", "INV-12 Q4 supplies", 30);
  await click("text=File invoice");
  await page.waitForSelector(".send-result", { timeout: 120000 });
  ok("a second over-the-line invoice waits", STATUS[(await inv(V, 4)).status] === "Waiting");
  await as("F");
  await go(`#/app/invoices?vault=${V}`);
  await sleep(1000);
  await click(".queue .q");
  await click(".pay-later button:has-text('On a date')");
  const dueAt = Math.floor(Date.now() / 1000) + 130;
  const local = new Date(dueAt * 1000).toISOString().slice(0, 16);
  await page.locator(".pay-later input[type='datetime-local']").fill(local);
  await cap("**Schedule a bill for a date.** Here, two minutes from now.", 2400);
  await click(".pay-later button:has-text('Schedule it')");
  ok("scheduled for a date", /done/.test(await toast()));
  await go(`#/app/recurring?vault=${V}`);
  await sleep(800);
  await type("input[placeholder='Monthly hosting']", "Weekly hosting");
  await page.locator("form select").nth(0).selectOption({ label: "Northwind Hosting" });
  await type("input[placeholder='4.00']", "1");
  await page.locator("form select").nth(1).selectOption("300");
  const first = new Date((Math.floor(Date.now() / 1000) + 120) * 1000).toISOString().slice(0, 16);
  await page.locator("form input[type='datetime-local']").fill(first);
  await cap("A **recurring bill** is paid on Reactive's clock, on time.", 2600);
  await click("text=Add and sign");
  ok("recurring bill added", /done/.test(await toast()));
  await sleep(2500);
  await cap("If Reactive ever gives up on a bill, **Wake Reactive** starts its clock again.", 2800);
  await click("button:has-text('Wake Reactive')");
  await sleep(1200);
  ok("Wake Reactive: the vault announced its next due time again", /done/.test(await toast()));
  const rxState = parseAbi(["function cronOn() view returns (bool)", "function cronTopic() view returns (uint256)"]);
  const topic = await retry(() => lasna.readContract({ address: RX, abi: rxState, functionName: "cronTopic" }));
  ok("Reactive subscribed its clock (the fast 2-minute tick, because a bill is due in 2 minutes)", topic === BigInt("0xb49937fb8970e19fd46d48f7e3fb00d659deac0347f79cd7cb542f0fc1503c70"), "0x" + topic.toString(16).slice(0, 8));
  await page.evaluate(() => window.__capOff());

  // time-lapse: Reactive's clock fires
  const waitStart = Date.now() - t0;
  await card({ kicker: "Reactive's clock", title: "Two minutes later", sub: "The vault told Reactive when it next needs the clock. Nobody runs anything.", wait: 8 }, 600);
  const paid2 = await waitUntil(async () => {
    const i2 = await inv(V, 4);
    const s0 = await retry(() => pc.readContract({ address: V, abi: vaultAbi, functionName: "getSchedule", args: [0n] }));
    return STATUS[i2.status] === "Paid" && s0.nextDue > BigInt(first ? Math.floor(new Date(first + "Z").getTime() / 1000) : 0) ? true : false;
  }, 420000, 4000);
  const waitEnd = Date.now() - t0;
  ok("on the date, Reactive's clock paid the invoice and the recurring bill", paid2);
  fs.writeFileSync(path.join(OUT, "marks.json"), JSON.stringify({ waitStart, waitEnd, scanStart, scanEnd }));
  await cardOff();
  await go(`#/app/recurring?vault=${V}`);
  await sleep(1500);
  await cap("**Stop** a recurring bill any time. With nothing due, Reactive switches its clock off.", 3000);
  await click("button:has-text('Stop')");
  ok("stop the recurring bill", /done/.test(await toast()));
  const clockOff = await waitUntil(async () => (await lasna.readContract({ address: RX, abi: rxState, functionName: "cronOn" })) === false, 270000, 3000);
  ok("with nothing due, Reactive dropped its clock (no idle tick bills)", clockOff);

  // ================================================================ 7. ACTIVITY + EXPORT
  await chapter(8, "Everything on the record");
  await as("F");
  await go(`#/app/activity?vault=${V}`);
  await sleep(2500);
  await cap("Every payment is on the **Activity** page, with its transaction.", 3400);
  await go(`#/app/overview?vault=${V}`);
  await sleep(1500);
  await click("text=Export to Excel");
  await sleep(600);
  const dl = page.waitForEvent("download", { timeout: 60000 });
  await click("text=Download .xlsx");
  const d = await dl;
  await d.saveAs(path.join(OUT, "weir-report.xlsx"));
  ok("Excel treasury report downloads", fs.statSync(path.join(OUT, "weir-report.xlsx")).size > 4000);
  await cap("Export the **treasury report** to Excel.", 2600);
  await page.evaluate(() => { window.__capOff(); window.__chapterOff(); });

  // ================================================================ OUTRO
  await card({ kicker: "Set It and Forget It · Reactive Omni Buildathon", title: "Weir", sub: "github.com/Ultraviolet01/weir  ·  tryweir.vercel.app", lines: [{ t: `Reactive contract  ${RX.slice(0, 8)}…${RX.slice(-6)}   Lasna` }, { t: `Factory            ${FACTORY.slice(0, 8)}…${FACTORY.slice(-6)}   Unichain Sepolia` }, { t: "origin to callback about 2 s · failure and recovery proven live · 39 contract tests" }], weir: true }, 6500);
  await ctx.close();
  const videoPath = await page.video().path();
  await browser.close();

  // ================================================================ EVIDENCE
  const vaultLogs = [];
  const head = await pc.getBlockNumber();
  for (let end = head; end >= unichainStart; end -= 1000n) vaultLogs.push(...(await retry(() => pc.getLogs({ address: V, fromBlock: end - 999n < unichainStart ? unichainStart : end - 999n, toBlock: end }))));
  const cb = {};
  for (const l of vaultLogs) {
    let e; try { e = decodeEventLog({ abi: vaultAbi, data: l.data, topics: l.topics }); } catch { continue; }
    const t = await retry(() => pc.getTransaction({ hash: l.transactionHash }));
    if (t.to && t.to.toLowerCase() === PROXY.toLowerCase()) (cb[l.transactionHash] ??= { block: l.blockNumber, events: [] }).events.push(e.eventName);
  }
  const rxLogs = await retry(() => lasna.getLogs({ address: RX, fromBlock: lasnaStart }));
  const rxEvents = parseAbi(["event Watching(address indexed vault)", "event PayRequested(address indexed vault, uint256 indexed invoiceId)", "event RetryRequested(address indexed vault)", "event DueRequested(address indexed vault, uint64 due)", "event CronSet(bool on, uint256 pending)"]);
  const reactive = [];
  for (const l of rxLogs) { try { const e = decodeEventLog({ abi: rxEvents, data: l.data, topics: l.topics }); reactive.push({ name: e.eventName, args: JSON.parse(JSON.stringify(e.args, (k, v) => (typeof v === "bigint" ? v.toString() : v))), tx: l.transactionHash, block: String(l.blockNumber) }); } catch {} }
  const usdcBal = await pc.readContract({ address: USDC, abi: parseAbi(["function balanceOf(address) view returns (uint256)"]), functionName: "balanceOf", args: [V] });
  const out = { vault: V, results, txs, callbacks: cb, reactive, waitStart, waitEnd, videoPath, finalVaultUsdc: formatUnits(usdcBal, 6), addresses: { F: F.address, N: N.address, G: G.address } };
  fs.writeFileSync(path.join(OUT, "evidence.json"), JSON.stringify(out, (k, v) => (typeof v === "bigint" ? v.toString() : v), 1));
  console.log("\nvault", V, "video", videoPath, "wait segment", (waitStart / 1000).toFixed(1), "-", (waitEnd / 1000).toFixed(1));
  fs.writeFileSync(path.join(OUT, "cues.json"), JSON.stringify(cues, null, 1));
  console.log(results.some((r) => !r.pass) ? "SOME FAILED" : "ALL PASSED");
})().catch(async (e) => { console.error("ERROR", e.message.slice(0, 600)); process.exit(1); });
