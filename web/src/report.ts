// The treasury report behind "Export to Excel": the rows of every sheet, built
// from what the dashboard already read from the vault. Pure, so it is tested
// in report.test.ts; exportReport.ts turns it into an .xlsx file.

import { addrUrl, NET_LABEL, TOKEN_DECIMALS, TOKEN_SYMBOL, txUrl } from "./config.ts";
import { byReactive, describe, every, REASON_TEXT, STATUS_TEXT, waiting } from "./model.ts";
import type { VaultData } from "./types.ts";

export type Cell = string | number | null;

export interface Column {
  header: string;
  /** In characters. */
  width: number;
  kind?: "money" | "link" | "count";
}

export interface Sheet {
  name: string;
  columns: Column[];
  rows: Cell[][];
  /** Summary-style sheet: label/value pairs with section headings, no header row. */
  keyValue?: boolean;
}

/** Unix seconds; null ends mean "from the start" and "up to now". */
export interface Range {
  from: number | null;
  to: number | null;
}

export const ALL_TIME: Range = { from: null, to: null };

/** Section headings on the Summary sheet, styled as bands. */
export const SECTIONS = ["Money", "What happened in the period", "Rules the vault enforces"];

const day = (s: number | bigint) => new Date(Number(s) * 1000).toISOString().slice(0, 10);
const stamp = (s?: number) => (s ? new Date(s * 1000).toISOString().replace("T", " ").slice(0, 16) : "");
/** Token amounts as spreadsheet numbers: 6 decimals sit well inside a double. */
export const units = (raw: bigint) => Number(raw) / 10 ** TOKEN_DECIMALS;

export function periodLabel(r: Range): string {
  if (r.from === null && r.to === null) return "All time";
  return `${r.from === null ? "Start" : day(r.from)} to ${r.to === null ? "now" : day(r.to)}`;
}

/** Text a spreadsheet would run as a formula. Labels and reasons are written on chain by anyone who lists a bill. */
export function unsafeText(v: Cell): boolean {
  return typeof v === "string" && /^[=+\-@\t\r]/.test(v);
}

export function fileName(d: VaultData, r: Range): string {
  const slug = d.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || d.vault.slice(0, 10).toLowerCase();
  const span = r.from === null && r.to === null ? "all-time" : `${r.from === null ? "start" : day(r.from)}-to-${r.to === null ? "now" : day(r.to)}`;
  return `weir-${slug}-${span}.xlsx`;
}

const PAID = new Set(["InvoicePaid", "SchedulePaid"]);
const RULES = new Set(["PayeeSet", "LimitsSet", "Paused", "ScheduleSet", "ScheduleStopped", "Withdrawn"]);

export function buildReport(d: VaultData, now: number, range: Range = ALL_TIME): Sheet[] {
  const inRange = (t?: number) => t !== undefined && (range.from === null || t >= range.from) && (range.to === null || t <= range.to);
  // Demo data is not on chain, so it gets no explorer links.
  const tx = (h: string) => (d.live ? txUrl(h) ?? "" : "");
  const at = (a: string) => (d.live ? addrUrl(a) ?? "" : "");
  const events = d.events.filter((e) => e.kind !== "NextDue" && inRange(e.time)).sort((a, b) => (a.time ?? 0) - (b.time ?? 0) || a.logIndex - b.logIndex);

  const activity: Cell[][] = events.map((e, i) => [
    i + 1, stamp(e.time), describe(e, d),
    byReactive(e) ? "Paid by Reactive" : e.kind === "InvoicePaid" ? "Paid by you" : RULES.has(e.kind) ? "Signed by you" : e.kind,
    PAID.has(e.kind) ? -units(e.args.amount as bigint) : null, PAID.has(e.kind) ? TOKEN_SYMBOL : "", e.tx, tx(e.tx),
  ]);

  const invoices: Cell[][] = d.invoices.filter((v) => inRange(v.filedAt)).sort((a, b) => Number(a.id - b.id)).map((v) => [
    Number(v.id), stamp(v.filedAt), v.payeeName || "", v.payee, v.ref, units(v.amount), TOKEN_SYMBOL,
    STATUS_TEXT[v.status].label, v.status === "Paid" ? "" : REASON_TEXT[v.reason], at(v.payee),
  ]);

  const recurring: Cell[][] = d.schedules.map((s) => [
    Number(s.id), s.label, s.payeeName || "", s.payee, units(s.amount), TOKEN_SYMBOL, every(s.everySeconds), s.active ? day(s.nextDue) : "", s.active ? "Active" : "Stopped",
  ]);

  const payees: Cell[][] = d.payees.map((p) => [p.name, p.address, p.approved ? "Approved" : "Not approved", at(p.address)]);

  const wallets: Cell[][] = [
    ["Company vault", d.vault, units(d.balance), TOKEN_SYMBOL, "Holds the company's cash. Pays approved payees under the line, or on your signature.", at(d.vault)],
    ["Owner", d.owner, null, "", "Signs every approval, rule change and withdrawal.", at(d.owner)],
  ];

  const count = (pred: (e: (typeof events)[number]) => boolean) => events.filter(pred).length;
  const sum = (pred: (e: (typeof events)[number]) => boolean) => events.filter(pred).reduce((a, e) => a + (e.args.amount as bigint), 0n);
  const sym = `(${TOKEN_SYMBOL})`;
  const summary: Cell[][] = [
    [`Weir treasury report: ${d.name}`, ""],
    ["Period", periodLabel(range)],
    ["Generated", `${stamp(now)} UTC`],
    ["Network", d.live ? NET_LABEL : "Demo data, not on chain"],
    ["Vault", d.vault],
    ["Owner", d.owner],
    ["", ""],
    ["Money", ""],
    [`In the vault now ${sym}`, units(d.balance)],
    [`Paid out in the period ${sym}`, units(sum((e) => PAID.has(e.kind)))],
    [`Withdrawn by you in the period ${sym}`, units(sum((e) => e.kind === "Withdrawn"))],
    ["", ""],
    ["What happened in the period", ""],
    ["Invoices filed", count((e) => e.kind === "InvoiceFiled")],
    ["Paid by Reactive alone", count(byReactive)],
    ["Paid by you", count((e) => e.kind === "InvoicePaid" && Boolean(e.args.byOwner))],
    ["Rejected", count((e) => e.kind === "InvoiceRejected")],
    ["Still waiting for you", waiting(d).length],
    ["Rule changes you signed", count((e) => RULES.has(e.kind))],
    ["", ""],
    ["Rules the vault enforces", ""],
    [`Your line, a payment ${sym}`, units(d.line)],
    [`Daily cap ${sym}`, units(d.dailyCap)],
    [`Spent today ${sym}`, units(d.spentToday)],
    ["Approved payees", d.payees.filter((p) => p.approved).length],
    ["Payments", d.paused ? "Paused" : "Running"],
  ];

  return [
    { name: "Summary", keyValue: true, columns: [{ header: "", width: 44 }, { header: "", width: 50 }], rows: summary },
    {
      name: "Activity",
      columns: [
        { header: "#", width: 5, kind: "count" }, { header: "When (UTC)", width: 17 }, { header: "What happened", width: 56 }, { header: "Outcome", width: 18 },
        { header: "Amount", width: 12, kind: "money" }, { header: "Token", width: 7 }, { header: "Transaction", width: 30 }, { header: "Link", width: 10, kind: "link" },
      ],
      rows: activity,
    },
    {
      name: "Invoices",
      columns: [
        { header: "#", width: 5, kind: "count" }, { header: "Filed (UTC)", width: 17 }, { header: "Payee", width: 24 }, { header: "Wallet", width: 44 }, { header: "Reference", width: 30 },
        { header: "Amount", width: 12, kind: "money" }, { header: "Token", width: 7 }, { header: "Status", width: 18 }, { header: "Why it waits", width: 26 }, { header: "Link", width: 10, kind: "link" },
      ],
      rows: invoices,
    },
    {
      name: "Recurring",
      columns: [
        { header: "#", width: 5, kind: "count" }, { header: "Bill", width: 30 }, { header: "Payee", width: 24 }, { header: "Wallet", width: 44 }, { header: "Amount", width: 12, kind: "money" },
        { header: "Token", width: 7 }, { header: "Repeats", width: 16 }, { header: "Next due", width: 11 }, { header: "Status", width: 10 },
      ],
      rows: recurring,
    },
    {
      name: "Payees",
      columns: [{ header: "Name", width: 30 }, { header: "Wallet", width: 44 }, { header: "Status", width: 14 }, { header: "Link", width: 10, kind: "link" }],
      rows: payees,
    },
    {
      name: "Wallets",
      columns: [
        { header: "Wallet", width: 24 }, { header: "Address", width: 44 }, { header: "Balance", width: 12, kind: "money" }, { header: "Token", width: 7 },
        { header: "Note", width: 70 }, { header: "Link", width: 10, kind: "link" },
      ],
      rows: wallets,
    },
  ];
}
