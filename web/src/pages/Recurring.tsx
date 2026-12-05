import { useState } from "react";
import type { Address } from "viem";
import { Card, Empty, OwnerNote, PageHead, Pill, shortTime } from "../components.tsx";
import { TOKEN_SYMBOL } from "../config.ts";
import { every, money, parseMoney } from "../model.ts";
import { useApp } from "../state.tsx";

const INTERVALS: [string, number][] = [["Every 5 minutes (demo)", 300], ["Every hour", 3600], ["Every day", 86400], ["Every week", 604800], ["Every 30 days", 2592000]];

/** Bills that repeat. Reactive's clock pays them when due: no keeper, no cron job. */
export default function Recurring() {
  const { data, sign, busy, isOwner, toast } = useApp();
  const [payee, setPayee] = useState("");
  const [amount, setAmount] = useState("");
  const [label, setLabel] = useState("");
  const [interval, setInterval] = useState(86400);
  const [first, setFirst] = useState(() => new Date(Date.now() + 10 * 60_000).toISOString().slice(0, 16));
  if (!data) return null;
  const approved = data.payees.filter((p) => p.approved);

  async function onAdd(e: React.FormEvent) {
    e.preventDefault();
    let units: bigint;
    try { units = parseMoney(amount); } catch (x) { toast((x as Error).message, "bad"); return; }
    const at = BigInt(Math.floor(new Date(first).getTime() / 1000));
    if (await sign(`Add "${label.trim()}"`, { fn: "addSchedule", args: [payee as Address, units, interval, at, label.trim()] })) {
      setAmount(""); setLabel("");
    }
  }

  return (
    <div className="page">
      <PageHead title="Recurring bills" sub="Reactive's clock pays these when they fall due, inside your line and daily cap" />
      <OwnerNote />
      <div className="grid g-split">
        <Card title="Scheduled">
          {data.schedules.length === 0 ? <Empty>No recurring bills yet.</Empty> : (
            <div className="table-scroll"><table className="table-soft">
              <thead><tr><th>Bill</th><th>Payee</th><th>Next</th><th className="num">Amount</th><th /></tr></thead>
              <tbody>
                {data.schedules.map((s) => (
                  <tr key={String(s.id)}>
                    <td className="wrap">{s.label}<span className="faint small"> · {every(s.everySeconds)}</span></td>
                    <td className="wrap">{s.payeeName || s.payee.slice(0, 8)}</td>
                    <td>{s.active ? shortTime(s.nextDue) : <Pill tone="plain">Stopped</Pill>}</td>
                    <td className="num">{money(s.amount)}</td>
                    <td className="num">{s.active && <button className="btn ghost sm" disabled={busy || !isOwner} onClick={() => void sign(`Stop "${s.label}"`, { fn: "stopSchedule", args: [s.id] })}>Stop</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
          {data.schedules.some((s) => s.active) && (
            <p className="hint muted">
              A bill past its date and still unpaid? Reactive may have given up after callbacks that never landed.{" "}
              <button className="btn ghost sm" disabled={busy || !isOwner} onClick={() => void sign("Tell Reactive when the next bill is due", { fn: "resync", args: [] })}>Wake Reactive</button>
            </p>
          )}
        </Card>
        <Card title="Add a recurring bill" sub="To an approved payee">
          {approved.length === 0 ? <Empty>Approve a payee first.</Empty> : (
            <form className="form" onSubmit={(e) => void onAdd(e)}>
              <label className="full">What it is<input required maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Monthly hosting" /></label>
              <label className="full">Payee
                <select required value={payee} onChange={(e) => setPayee(e.target.value)}>
                  <option value="">Choose…</option>
                  {approved.map((p) => <option key={p.address} value={p.address}>{p.name || p.address}</option>)}
                </select>
              </label>
              <label>Amount ({TOKEN_SYMBOL})<input required inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="4.00" /></label>
              <label>How often
                <select value={interval} onChange={(e) => setInterval(Number(e.target.value))}>
                  {INTERVALS.map(([l, s]) => <option key={s} value={s}>{l}</option>)}
                </select>
              </label>
              <label className="full">First payment<input type="datetime-local" required value={first} onChange={(e) => setFirst(e.target.value)} /></label>
              <p className="hint full muted">Reactive checks the clock about every two minutes. Above your line or past the daily cap, it waits and tells you.</p>
              <button className="btn full" disabled={busy || !isOwner || !payee || !label.trim() || !amount}>{busy ? "Signing…" : "Add and sign"}</button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
