import type { Address, Hex } from "viem";
import type { InvoiceView, Payee, ScheduleView, VaultData, VaultEvent } from "./types.ts";

const U = (n: number) => BigInt(Math.round(n * 1_000_000));
const A = (n: number) => `0x${n.toString(16).padStart(40, "0")}` as Address;
const H = (n: number) => `0x${n.toString(16).padStart(64, "0")}` as Hex;

/** A demo company, shown when no vault is configured. Nothing here is on chain. */
export function demoData(now = Math.floor(Date.now() / 1000)): VaultData {
  const northwind = A(0x2002), cleaner = A(0x3003), atlas = A(0x4004);
  const payees: Payee[] = [
    { address: northwind, name: "Northwind Hosting", approved: true },
    { address: cleaner, name: "Brightside Cleaning", approved: true },
    { address: atlas, name: "Atlas Legal", approved: true },
  ];
  const name = (a: Address) => payees.find((p) => p.address === a)?.name ?? "";
  const inv = (id: number, payee: Address, amount: number, ago: number, status: InvoiceView["status"], reason: InvoiceView["reason"], ref: string): InvoiceView =>
    ({ id: BigInt(id), payee, payeeName: name(payee), amount: U(amount), filedAt: now - ago, status, reason, ref, payAfter: 0, ownerScheduled: false });
  const invoices = [
    { ...inv(5, atlas, 30, 1800, "Scheduled", "NotYet", "INV-77 annual licence"), payAfter: now + 3 * 86400, ownerScheduled: true },
    { ...inv(4, northwind, 9, 600, "Scheduled", "OverDailyCap", "INV-0091 extra servers"), payAfter: (Math.floor(now / 86400) + 1) * 86400 },
    inv(3, atlas, 15, 3600, "Waiting", "OverLine", "Q4 retainer"),
    inv(2, northwind, 4, 7200, "Paid", "None", "INV-204 March hosting"),
    inv(1, cleaner, 2, 86400, "Paid", "None", "Weekly clean"),
    inv(0, northwind, 4, 86400 * 30, "Paid", "None", "INV-188 February hosting"),
  ];
  const schedules: ScheduleView[] = [
    { id: 0n, payee: cleaner, payeeName: "Brightside Cleaning", amount: U(2), nextDue: now + 86400 * 6, everySeconds: 86400 * 7, active: true, label: "Weekly office clean" },
  ];
  let n = 100;
  const ev = (kind: string, ago: number, args: Record<string, unknown>): VaultEvent => ({ kind, block: BigInt(1000 - n), tx: H(n++), logIndex: 0, time: now - ago, args });
  const events = [
    ev("InvoiceScheduled", 1700, { id: 5n, payAfter: BigInt(now + 3 * 86400), byOwner: true, reason: 6 }),
    ev("InvoiceScheduled", 600, { id: 4n, payAfter: BigInt((Math.floor(now / 86400) + 1) * 86400), byOwner: false, reason: 3 }),
    ev("InvoiceFiled", 600, { id: 4n, payee: northwind, amount: U(9), ref: "INV-0091 extra servers" }),
    ev("InvoiceWaiting", 3600, { id: 3n, reason: 2 }),
    ev("InvoiceFiled", 3600, { id: 3n, payee: atlas, amount: U(15), ref: "Q4 retainer" }),
    ev("InvoicePaid", 7198, { id: 2n, payee: northwind, amount: U(4), byOwner: false }),
    ev("InvoiceQueued", 7200, { id: 2n, payee: northwind, amount: U(4) }),
    ev("InvoiceFiled", 7200, { id: 2n, payee: northwind, amount: U(4), ref: "INV-204 March hosting" }),
    ev("SchedulePaid", 86400, { scheduleId: 0n, payee: cleaner, amount: U(2), forDue: BigInt(now - 86400) }),
  ];
  return {
    live: false, vault: A(0xfee), name: "Acme Studio (demo)", owner: A(0x1001), token: A(0x7007), paused: false,
    balance: U(212.5), gas: 1_800_000_000_000_000n, line: U(10), dailyCap: U(40), reserve: U(50), spentToday: U(4),
    payees, requests: [{ wallet: A(0x7777), name: "Greenleaf Catering", note: "Office lunches, about 12 USDC a month" }], requestsOpen: true,
    invoices, schedules, events, readAt: Date.now(),
  };
}
