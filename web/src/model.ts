import { TOKEN_DECIMALS, TOKEN_SYMBOL } from "./config.ts";
import type { ReasonName, StatusName } from "./abi.ts";
import type { InvoiceView, VaultData, VaultEvent } from "./types.ts";


export type Tone = "ok" | "good" | "warn" | "bad" | "plain";

export function money(units: bigint, opts: { sign?: boolean } = {}): string {
  const neg = units < 0n;
  const v = neg ? -units : units;
  const base = 10n ** BigInt(TOKEN_DECIMALS);
  const cents = (v * 100n + base / 2n) / base;
  const whole = (cents / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const s = `${whole}.${(cents % 100n).toString().padStart(2, "0")} ${TOKEN_SYMBOL}`;
  return neg ? `-${s}` : opts.sign ? `+${s}` : s;
}

/** Same as money() without the unit. */
export function num(units: bigint): string {
  return money(units).replace(` ${TOKEN_SYMBOL}`, "");
}

/** Parse "12.5" into token base units. Throws on anything else. */
export function parseMoney(text: string): bigint {
  const t = text.trim().replace(/,/g, "");
  if (!/^\d+(\.\d{1,6})?$/.test(t)) throw new Error("Enter an amount like 12.50");
  const [w, f = ""] = t.split(".");
  return BigInt(w) * 10n ** BigInt(TOKEN_DECIMALS) + BigInt(f.padEnd(TOKEN_DECIMALS, "0"));
}

export function shortAddr(a: string): string {
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}

export function date(unix: bigint | number): string {
  return new Date(Number(unix) * 1000).toISOString().slice(0, 10);
}

/** Why a bill is not paid alone, in the owner's words. */
export const REASON_TEXT: Record<ReasonName, string> = {
  None: "",
  NotApproved: "Not an approved payee",
  OverLine: "Over your line",
  OverDailyCap: "Over today's cap",
  NoFunds: "Not enough in the vault",
  Paused: "Payments are paused",
  NotYet: "Waiting for its date",
};

export const STATUS_TEXT: Record<StatusName, { label: string; tone: Tone }> = {
  None: { label: "Filed", tone: "plain" },
  Queued: { label: "Reactive is paying", tone: "ok" },
  Waiting: { label: "Waits for you", tone: "warn" },
  Short: { label: "Pays on top-up", tone: "warn" },
  Paid: { label: "Paid", tone: "good" },
  Rejected: { label: "Rejected", tone: "bad" },
  Scheduled: { label: "Scheduled", tone: "ok" },
};

/** What a scheduled invoice is waiting for, in plain words. */
export function scheduledNote(v: { reason: ReasonName; payAfter: number; ownerScheduled: boolean }): string {
  const when = (u: number) => new Date(u * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  switch (v.reason) {
    case "NotYet": return `Reactive pays it on ${when(v.payAfter)}`;
    case "OverDailyCap": return `Today's cap is used: Reactive pays it after midnight UTC (${when(v.payAfter)})`;
    case "NoFunds": return "Reactive pays it as soon as the vault can cover it and keep the reserve";
    case "Paused": return "Held while payments are paused";
    default: return v.ownerScheduled ? "Reactive pays it as soon as the checks pass" : "Reactive pays it when the checks pass";
  }
}

export function payeeLabel(v: { payee: string; payeeName: string }): string {
  return v.payeeName || shortAddr(v.payee);
}

/** "every 30 days", "every hour", … */
export function every(seconds: number): string {
  const units: [number, string][] = [[86400 * 7, "week"], [86400, "day"], [3600, "hour"], [60, "minute"]];
  for (const [s, n] of units) {
    if (seconds % s === 0) {
      const k = seconds / s;
      return k === 1 ? `every ${n}` : `every ${k} ${n}s`;
    }
  }
  return `every ${seconds} seconds`;
}

export function waiting(d: VaultData): InvoiceView[] {
  return d.invoices.filter((v) => v.status === "Waiting" || v.status === "Short");
}

export function paidSince(d: VaultData, sinceUnix: number): bigint {
  let sum = 0n;
  for (const e of d.events) {
    if ((e.kind === "InvoicePaid" || e.kind === "SchedulePaid") && (e.time ?? 0) >= sinceUnix) sum += e.args.amount as bigint;
  }
  return sum;
}

/** Was this payment made by Reactive (alone), or by the owner? */
export function byReactive(e: VaultEvent): boolean {
  return e.kind === "SchedulePaid" || (e.kind === "InvoicePaid" && !e.args.byOwner);
}

export function describe(e: VaultEvent, d: Pick<VaultData, "payees" | "invoices">): string {
  const who = (a: unknown) => {
    const p = d.payees.find((x) => x.address.toLowerCase() === String(a).toLowerCase());
    return p?.name || shortAddr(String(a));
  };
  const inv = (id: unknown) => d.invoices.find((v) => v.id === id);
  const a = e.args;
  switch (e.kind) {
    case "InvoiceFiled": return `${who(a.payee)} filed ${a.ref ? `"${a.ref}" for ` : ""}${money(a.amount as bigint)}`;
    case "InvoiceFiledByOwner": return `You filed invoice #${a.id} from a scanned document`;
    case "AccessRequested": return `${a.name} (${shortAddr(String(a.wallet))}) asked to be approved${a.note ? `: "${a.note}"` : ""}`;
    case "AccessDismissed": return `You dismissed the request from ${shortAddr(String(a.wallet))}`;
    case "RequestsOpen": return a.open ? "Access requests turned on" : "Access requests turned off";
    case "InvoiceQueued": return `Invoice #${a.id} cleared the checks: sent to Reactive`;
    case "InvoicePaid": return a.byOwner ? `You paid ${who(a.payee)} ${money(a.amount as bigint)}` : `Reactive paid ${who(a.payee)} ${money(a.amount as bigint)}`;
    case "InvoiceWaiting": return `Invoice #${a.id} waits for you: ${REASON_TEXT[REASONS[Number(a.reason)]] || "check it"}`;
    case "ShortBy": return (a.id as bigint) === 2n ** 256n - 1n
      ? `A recurring bill is short by ${money(a.amount as bigint)}: Reactive pays it on the next top-up`
      : `Invoice #${a.id} is short by ${money(a.amount as bigint)}: Reactive pays it on the next top-up`;
    case "InvoiceScheduled": return a.byOwner ? `You scheduled invoice #${a.id}: ${Number(a.reason) === 6 ? `Reactive pays it on ${new Date(Number(a.payAfter) * 1000).toLocaleString("en-GB")}` : "Reactive pays it as soon as the vault can cover it"}` : `Invoice #${a.id} hit today's cap: Reactive pays it after midnight UTC`;
    case "ReserveSet": return `Reserve set to ${money(a.reserve as bigint)}`;
    case "InvoiceRejected": { const v = inv(a.id); return `You rejected invoice #${a.id}${v ? ` from ${payeeLabel(v)}` : ""}`; }
    case "SchedulePaid": return `Reactive paid ${who(a.payee)} ${money(a.amount as bigint)} (recurring)`;
    case "ScheduleWaiting": return `A recurring bill could not run: ${REASON_TEXT[REASONS[Number(a.reason)]] || "check it"}`;
    case "ScheduleSet": return `Recurring bill "${a.label}" to ${who(a.payee)}: ${money(a.amount as bigint)} ${every(Number(a.everySeconds))}`;
    case "ScheduleStopped": return `Recurring bill #${a.scheduleId} stopped`;
    case "NextDue": return Number(a.at) ? `Next recurring bill due ${new Date(Number(a.at) * 1000).toLocaleString("en-GB")}` : "No recurring bills due";
    case "PayeeSet": return a.approved ? `Approved ${a.name || shortAddr(String(a.payee))}` : `Removed approval for ${a.name || shortAddr(String(a.payee))}`;
    case "LimitsSet": return `Line ${money(a.line as bigint)} a payment, cap ${money(a.dailyCap as bigint)} a day`;
    case "Paused": return a.paused ? "Payments paused" : "Payments resumed";
    case "Withdrawn": return `Withdrew ${money(a.amount as bigint)} to ${shortAddr(String(a.to))}`;
    default: return e.kind;
  }
}

const REASONS: ReasonName[] = ["None", "NotApproved", "OverLine", "OverDailyCap", "NoFunds", "Paused", "NotYet"];

export function toCsv(d: VaultData): string {
  const rows = [["time", "block", "event", "description", "tx"]];
  for (const e of [...d.events].reverse()) {
    rows.push([e.time ? new Date(e.time * 1000).toISOString() : "", e.block.toString(), e.kind, describe(e, d), e.tx]);
  }
  return rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n") + "\n";
}
