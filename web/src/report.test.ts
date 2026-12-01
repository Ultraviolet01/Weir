import { test } from "node:test";
import assert from "node:assert/strict";
import { demoData } from "./demo.ts";
import { buildReport, fileName, periodLabel, SECTIONS, unsafeText } from "./report.ts";

const now = 1_800_000_000;
const sheet = (name: string, range = { from: null as number | null, to: null as number | null }) => buildReport(demoData(now), now, range).find((s) => s.name === name)!;

test("the workbook has every sheet, with rows as wide as their columns", () => {
  const sheets = buildReport(demoData(now), now);
  assert.deepEqual(sheets.map((s) => s.name), ["Summary", "Activity", "Invoices", "Recurring", "Payees", "Wallets"]);
  for (const s of sheets) for (const r of s.rows) assert.equal(r.length, s.columns.length, `${s.name}: ${JSON.stringify(r)}`);
  for (const h of SECTIONS) assert.ok(sheets[0].rows.some((r) => r[0] === h), h);
});

test("invoices say why they wait", () => {
  const rows = sheet("Invoices").rows;
  const row = (ref: string) => rows.find((r) => String(r[4]).includes(ref))!;
  assert.equal(row("extra servers")[7], "Scheduled");
  assert.equal(row("retainer")[8], "Over your line");
  assert.equal(row("retainer")[8], "Over your line");
  assert.equal(row("March hosting")[7], "Paid");
});

test("money is a signed number, payments out are negative", () => {
  const paid = sheet("Activity").rows.find((r) => r[3] === "Paid by Reactive")!;
  assert.equal(typeof paid[4], "number");
  assert.ok((paid[4] as number) < 0);
});

test("a period keeps only what happened inside it", () => {
  assert.ok(sheet("Activity").rows.length > 0);
  assert.equal(sheet("Activity", { from: now + 86_400, to: null }).rows.length, 0);
  const summary = sheet("Summary", { from: now + 86_400, to: null }).rows;
  assert.equal(summary.find((r) => r[0] === "Paid by Reactive alone")![1], 0);
  assert.equal(periodLabel({ from: null, to: null }), "All time");
  assert.match(fileName(demoData(now), { from: now, to: null }), /^weir-acme-studio-demo-\d{4}-\d{2}-\d{2}-to-now\.xlsx$/);
});

test("on-chain text that looks like a formula is flagged", () => {
  assert.equal(unsafeText("=HYPERLINK(\"x\")"), true);
  assert.equal(unsafeText("+1"), true);
  assert.equal(unsafeText("Northwind hosting"), false);
  assert.equal(unsafeText(12), false);
});

test("demo data gets no explorer links, and activity runs oldest first", () => {
  const sheets = buildReport(demoData(now), now);
  for (const s of sheets) {
    const link = s.columns.findIndex((c) => c.kind === "link");
    if (link >= 0) for (const r of s.rows) assert.equal(r[link], "", `${s.name} links in demo`);
  }
  const when = sheets.find((s) => s.name === "Activity")!.rows.map((r) => String(r[1]));
  assert.deepEqual(when, [...when].sort());
});
