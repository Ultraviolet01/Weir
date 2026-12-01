// Reads the sample invoices with the real Anthropic key, through the same code the serverless function runs.
// Usage: cd web && npx tsx scripts/scan-live.ts <vault> <owner key file>   (the key must be in ANTHROPIC_KEY)
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { privateKeyToAccount } from "viem/accounts";
import { authMessage, scan } from "../api/_core.ts";

const [vault, keyFile] = process.argv.slice(2);
const owner = privateKeyToAccount(readFileSync(keyFile, "utf8").trim() as `0x${string}`);
const dir = join(import.meta.dirname, "..", "..", "docs", "sample-invoices");
const payees = [{ name: "Northwind Hosting", address: "0xA53A6CEa9CD88a8A43E69C82f2BaFea8FcB75186" }, { name: "Greenleaf Catering", address: "0x2222222222222222222222222222222222222222" }];
const known = [{ payee: payees[0].address, ref: "INV-301" }]; // INV-301 was filed earlier
const type = (f: string) => (f.endsWith(".pdf") ? "application/pdf" : f.endsWith(".png") ? "image/png" : "image/jpeg");
for (const f of readdirSync(dir).sort()) {
  const ts = Date.now();
  const sig = await owner.signMessage({ message: authMessage(vault, ts) });
  const t0 = Date.now();
  const r = await scan({ vault, ts, sig, file: { name: f, type: type(f), data: readFileSync(join(dir, f)).toString("base64") }, payees, known });
  const j = r.json as { result?: Record<string, unknown>; error?: string };
  console.log(`\n=== ${f}  [${r.status}, ${((Date.now() - t0) / 1000).toFixed(1)}s]`);
  if (j.result) { const x = j.result as { vendor: string; amount: string; currency: string; invoiceNumber: string; payeeIndex: number | null; confidence: string; flags: { level: string; text: string }[] }; console.log(`vendor=${x.vendor} | ${x.amount} ${x.currency} | no=${x.invoiceNumber} | payee=${x.payeeIndex === null ? "none" : payees[x.payeeIndex].name} | ${x.confidence}`); for (const fl of x.flags) console.log(`  ${fl.level.toUpperCase()}: ${fl.text}`); } else console.log(j.error);
}
