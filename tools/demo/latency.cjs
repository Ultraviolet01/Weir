// Weir: how long from the origin transaction on Unichain Sepolia to the callback that pays it, from the block timestamps of the
// transactions linked in docs/EVIDENCE.md (rows 2, 3 and 5; row 4 is the second invoice of row 3's batch and has no origin of its own).
// Usage: node tools/demo/latency.cjs     (needs `cd web && npm ci`; uses viem from there). Timestamps have 1-second resolution.
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..", "..");
const W = path.join(ROOT, "web", "node_modules", "viem");
const { createPublicClient, http, defineChain } = require(W);
const { unichainSepolia } = require(W + "/chains");
const lasnaChain = defineChain({ id: 5318007, name: "Reactive Lasna", nativeCurrency: { name: "lREACT", symbol: "lREACT", decimals: 18 }, rpcUrls: { default: { http: ["https://lasna-rpc.rnk.dev"] } } });
const uni = createPublicClient({ chain: unichainSepolia, transport: http("https://sepolia.unichain.org") });
const lasna = createPublicClient({ chain: lasnaChain, transport: http() });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = async (c, hash) => { for (let i = 0; i < 6; i++) { try { const rc = await c.getTransactionReceipt({ hash }); return { n: rc.blockNumber, t: Number((await c.getBlock({ blockNumber: rc.blockNumber })).timestamp) }; } catch { await sleep(1500); } } throw new Error("could not read " + hash); };
const rows = fs.readFileSync(path.join(ROOT, "docs", "EVIDENCE.md"), "utf8").split("\n").map((l) => {
  const m = l.match(/^\| (\d) \|/); if (!m) return null;
  return { row: m[1], uni: [...l.matchAll(/sepolia\.uniscan\.xyz\/tx\/(0x[0-9a-f]{64})/g)].map((x) => x[1]), lasna: [...l.matchAll(/lasna\.reactscan\.net\/tx\/(0x[0-9a-f]{64})/g)].map((x) => x[1]) };
}).filter((r) => r && ["2", "3", "5"].includes(r.row));
(async () => {
  const totals = [];
  for (const r of rows) {
    const o = await stamp(uni, r.uni[0]), x = await stamp(lasna, r.lasna[0]), cb = await stamp(uni, r.uni[r.uni.length - 1]);
    console.log(`row ${r.row}: origin → reaction ${x.t - o.t}s, reaction → callback ${cb.t - x.t}s, origin → callback ${cb.t - o.t}s`);
    totals.push(cb.t - o.t);
  }
  console.log(`origin → callback: ${Math.min(...totals)}–${Math.max(...totals)} s over ${totals.length} flows (timestamps are whole seconds, so ±1 s)`);
  const b = async (c, a, z) => Number((await c.getBlock({ blockNumber: z })).timestamp - (await c.getBlock({ blockNumber: a })).timestamp) / Number(z - a);
  const lh = await lasna.getBlockNumber(), uh = await uni.getBlockNumber();
  console.log(`block time over the last 100 blocks: Lasna ${(await b(lasna, lh - 100n, lh)).toFixed(2)} s, Unichain Sepolia ${(await b(uni, uh - 100n, uh)).toFixed(2)} s`);
})().catch((e) => { console.error("ERROR", String(e.message ?? e).slice(0, 300)); process.exit(1); });
