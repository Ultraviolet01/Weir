// Writes docs/EVIDENCE.md from the evidence.json that tools/demo/demo.cjs produced.
// Usage: node tools/demo/evidence.cjs <demo output dir> <video length, e.g. "2 min 44 s">
// evidence.json may carry a "note": a paragraph printed under the intro (for example, which run the video shows).
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..", "..");
const [dir, length] = process.argv.slice(2);
const ev = JSON.parse(fs.readFileSync(path.join(dir, "evidence.json"), "utf8"));
const dep = JSON.parse(fs.readFileSync(path.join(ROOT, "contracts", "deployment.testnet.json"), "utf8"));
const UNI = "https://sepolia.uniscan.xyz", RX = "https://lasna.reactscan.net";
const short = (h) => `${h.slice(0, 10)}…${h.slice(-6)}`;
const uni = (h) => `[\`${short(h)}\`](${UNI}/tx/${h})`;
const rx = (h) => `[\`${short(h)}\`](${RX}/tx/${h})`;
const addr = (a, base) => `[\`${a}\`](${base}/address/${a})`;

const by = (label, n = 0) => ev.txs.filter((t) => t.label === label)[n]?.hash;
const requests = ev.reactive.filter((r) => r.name !== "Watching" && r.name !== "CronSet");
const calls = Object.entries(ev.callbacks).sort((a, b) => Number(a[1].block) - Number(b[1].block));
const watching = ev.reactive.find((r) => r.name === "Watching");
const pass = ev.results.filter((r) => r.pass).length;

const rows = [
  [`\`createVault\` ${uni(by("createVault"))}: emits \`VaultCreated\``, watching ? `\`Watching\` ${rx(watching.tx)}: \`react()\` subscribes to the new vault` : "", "(none needed)"],
];
const origins = [
  `An approved vendor files 1 USDC: \`fileInvoice\` ${uni(by("fileInvoice", 0))}: emits \`InvoiceQueued\``,
  `The founder files ${ev.mode === "onchain" ? "two invoices for approved payees" : "the two checked scanned invoices"} in one signature: \`fileMany\` ${uni(by("fileMany"))}: emits two \`InvoiceQueued\``,
  "",
  `The founder deposits 8 USDC: \`transfer\` ${uni(by("transfer", 1))}: a \`Transfer\` into the vault`,
  `The founder schedules a bill for a date ${uni(by("authorize", 1))} and adds a recurring bill ${uni(by("addSchedule"))}: both emit \`NextDue\`, and Reactive subscribes its clock`,
];
const notes = [
  "`settle()` pays the vendor",
  ev.mode === "onchain" ? "`settle()` pays the first invoice from the batch" : "`settle()` pays the first scanned invoice",
  ev.mode === "onchain" ? "`settle()` pays the second invoice from the batch" : "`settle()` pays the second scanned invoice",
  "`retryShort()` pays the bill that was short of cash plus reserve",
  "`runDue()` pays the scheduled invoice and the recurring bill in one callback",
];
let n = 1;
const loop = [rows[0]];
let ci = 0;
for (const r of requests) {
  const kind = r.name;
  const origin = kind === "PayRequested" ? (origins.shift() || `The same \`fileMany\` transaction: its second \`InvoiceQueued\``) : kind === "RetryRequested" ? origins.find((o) => /deposits/.test(o)) : origins.find((o) => /schedules a bill/.test(o));
  const cb = calls[ci++];
  const label = kind === "PayRequested" ? notes[ci - 1] : kind === "RetryRequested" ? notes[3] : notes[4];
  loop.push([origin || "", `\`${kind}\` ${rx(r.tx)}`, cb ? `${label}: ${uni(cb[0])} (block ${cb[1].block}, ${cb[1].events.map((e) => `\`${e}\``).join(", ")})` : label]);
}
const signers = { F: "Founder", N: "Vendor 1 (Northwind)", G: "Vendor 2 (Greenleaf)" };
const names = { createVault: "Create the company (vault)", setPayee: "Approve a vendor", setReserve: "Set the reserve", transfer: "Deposit USDC", requestAccess: "An unapproved wallet asks to be approved", fileInvoice: "File an invoice", fileMany: "File two invoices for approved payees (one signature)", authorize: "Schedule a waiting bill", addSchedule: "Add a recurring bill", resync: "Tell Reactive the next due time again (resync)", call: "Stop the recurring bill" };
const txRows = ev.txs.map((t) => `| ${names[t.label] || t.label} | ${signers[t.who]} | ${uni(t.hash)} |`);

const onchain = ev.mode === "onchain";
const intro = onchain
  ? `One continuous live run of the deployed contracts, driven by [\`tools/demo/onchain-run.cjs\`](../tools/demo/onchain-run.cjs) with separate wallets for the founder and two vendors (a third wallet, not approved, is refused). Every step was asserted on chain: ${pass} of ${ev.results.length} checks passed. Nothing here is mocked: the payer is the reactive contract on Reactive Lasna. The [demo video](https://youtu.be/gHsOfeOkCYw) (${length}) shows the same flow through the site, with the AI scan, on the previous deployment.`
  : `One continuous, recorded run of the deployed contracts, driven through the real site ([\`tools/demo/demo.cjs\`](../tools/demo/demo.cjs); video: [YouTube](https://youtu.be/gHsOfeOkCYw), ${length}). Every step was asserted on chain: ${pass} of ${ev.results.length} checks passed. Nothing here is mocked: the founder, two vendors and a stranger are separate wallets, and the payer is the reactive contract on Reactive Lasna. The scan chapter calls the real Anthropic API (Claude Haiku 5.5) on the sample files in [\`docs/sample-invoices\`](sample-invoices).`;

const md = `# Evidence: a live end-to-end run on testnet

${intro}
${ev.note ? `\n${ev.note}\n` : ""}
| What | Where | Address |
|---|---|---|
| WeirReactive | Reactive Lasna (5318007) | ${addr(dep.reactive, RX)} |
| WeirFactory | Unichain Sepolia (1301) | ${addr(dep.factory, UNI)} |
| The company's vault in this run | Unichain Sepolia | ${addr(ev.vault, UNI)} |
| Callback proxy (Reactive's) | Unichain Sepolia | \`${dep.callbackProxy}\` |

Deployment: reactive contract ${dep.reactiveTx ? rx(dep.reactiveTx) : ""}, \`watchFactory\` ${dep.watchTx ? rx(dep.watchTx) : ""}. The factory was deployed in block ${dep.factoryBlock}.

## The full loop: origin event, reaction on Lasna, callback on Unichain

| # | Origin event on Unichain Sepolia | Reaction on Reactive Lasna | Callback on Unichain Sepolia |
|---|---|---|---|
${loop.map((r, i) => `| ${i + 1} | ${r.join(" | ")} |`).join("\n")}

Each callback is sent by Reactive's signer, through its callback proxy, from the reactive contract's \`react()\` on Lasna. No bot, server or key of ours sent any of them.

## Every transaction the founder and the vendors signed in the run

| Step | Signer | Transaction |
|---|---|---|
${txRows.join("\n")}

## What the run checked

${ev.results.map((r) => `- ${r.pass ? "PASS" : "FAIL"}: ${r.name}${r.extra ? ` (${r.extra})` : ""}`).join("\n")}

## Also covered by the contract tests (\`cd contracts && npm test\`, 39 tests)

- A bill blocked only by the daily cap is paid after midnight UTC, and goes back to the owner if its payee was removed meanwhile (needs a UTC day boundary, so it is tested on a local chain).
- A scheduled bill is held while payments are paused, and wakes after the unpause.
- Reactive's clock is slow while the next bill is far away (about every 3 hours, then 17 minutes) and fast as it nears (about 2 minutes); with nothing due it is switched off.
- Access requests: at most 10 pending, one per wallet, dismissed wallets cannot ask again.
- Owner-filed invoices (\`fileMany\`) go only to approved payees, and the same invoice number from the same payee is refused twice.
- A recurring bill that cannot be paid (short of cash, over the daily cap, paused, payee removed) does not make Reactive call the vault on every tick: it waits for a deposit, the next UTC day, an unpause or an approval.
- Reactive keeps retrying a short vault on every deposit until the vault says \`ShortCleared\`, so a retry callback that never arrives is not lost.
- A \`runDue()\` callback that gets no answer is asked for again after 5 minutes, up to 3 times; Reactive then stops until the vault announces a due time again. A callback that lands answers Reactive and ends the retrying.
- A vault keeps at most 15 recurring bills, 15 scheduled bills and 20 bills waiting for cash; past that a bill waits for the owner. Every loop in a callback stops starting work when gas runs low and leaves a backlog, which makes the vault ask for another callback at once. A test with every list full and everything due at once pays all of it over several callbacks, none above 770,000 gas (what the vault gets of the 900,000 requested, after the proxy's own reserve).
- After Reactive gives up, the owner's \`resync()\` announces the due time again and the clock restarts, even when limits and approvals announce nothing (the live run also calls it).
- A tick reads only vaults that have something due, at most 40: with 200 more vaults watched it costs the same gas, and 60 due vaults are all served over several ticks.
- A queued bill whose callback never landed can be sent to Reactive again (\`requeue\`) by its owner or payee, once every 10 minutes.
- Only Weir's reactive contract, through the callback proxy, can call the vault's callback functions.

Known limit: rejecting a bill that was scheduled for a later date does not make the vault re-announce its next wake time, so Reactive's clock stays on until its next tick and then corrects itself.
`;
fs.writeFileSync(path.join(ROOT, "docs", "EVIDENCE.md"), md);
console.log("wrote docs/EVIDENCE.md");
