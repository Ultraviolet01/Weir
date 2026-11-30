import { test } from "node:test";
import assert from "node:assert/strict";
import { demoData } from "./demo.ts";
import { describe, every, money, parseMoney, waiting } from "./model.ts";

test("money and parseMoney round-trip", () => {
  assert.equal(money(parseMoney("1234.5")), "1,234.50 USDC");
  assert.throws(() => parseMoney("12,5x"));
});

test("every() reads like a person", () => {
  assert.equal(every(86400), "every day");
  assert.equal(every(2592000), "every 30 days");
  assert.equal(every(300), "every 5 minutes");
});

test("waiting lists only invoices the owner must act on", () => {
  const d = demoData(1_800_000_000);
  assert.deepEqual(waiting(d).map((v) => v.ref), ["INV-0091 extra servers", "Q4 retainer"]);
});

test("events read in plain words, naming the payer", () => {
  const d = demoData(1_800_000_000);
  const paid = d.events.find((e) => e.kind === "InvoicePaid")!;
  assert.equal(describe(paid, d), "Reactive paid Northwind Hosting 4.00 USDC");
});
