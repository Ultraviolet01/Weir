import { useState } from "react";
import { Amount, Glider, PageHead, Pill, Proof, shortTime } from "../components.tsx";
import { TOKEN_SYMBOL } from "../config.ts";
import { byReactive, describe, num, waiting, type Tone } from "../model.ts";
import { ExportMenu } from "../ExportMenu.tsx";
import { useApp } from "../state.tsx";
import type { VaultEvent } from "../types.ts";

const PAID = new Set(["InvoicePaid", "SchedulePaid"]);
const FILTERS: [string, (e: VaultEvent) => boolean][] = [
  ["All", (e) => e.kind !== "NextDue"],
  ["Paid by Reactive", (e) => byReactive(e)],
  ["Paid by you", (e) => e.kind === "InvoicePaid" && !!e.args.byOwner],
  ["Waits", (e) => e.kind === "InvoiceWaiting" || e.kind === "ScheduleWaiting" || e.kind === "ShortBy"],
  ["Filed", (e) => e.kind === "InvoiceFiled"],
  ["Rule changes", (e) => ["PayeeSet", "LimitsSet", "Paused", "ScheduleSet", "ScheduleStopped", "Withdrawn"].includes(e.kind)],
];

function outcome(e: VaultEvent): [string, Tone] {
  if (byReactive(e)) return ["Paid alone", "good"];
  if (e.kind === "InvoicePaid") return ["You paid", "good"];
  if (e.kind === "InvoiceQueued") return ["To Reactive", "ok"];
  if (e.kind === "InvoiceWaiting" || e.kind === "ScheduleWaiting") return ["Waits", "warn"];
  if (e.kind === "ShortBy") return ["Short", "warn"];
  if (e.kind === "InvoiceRejected") return ["Rejected", "bad"];
  if (e.kind === "InvoiceFiled") return ["Filed", "plain"];
  return ["Signed by you", "plain"];
}

export default function Activity() {
  const { data } = useApp();
  const [f, setF] = useState(0);
  const [shown, setShown] = useState(15);
  if (!data) return null;
  const since = Math.floor(Date.now() / 1000) - 30 * 86400;
  const paid = data.events.filter((e) => PAID.has(e.kind) && (e.time ?? 0) >= since);
  const moved = paid.reduce((a, e) => a + (e.args.amount as bigint), 0n);
  const alone = paid.filter(byReactive).length;
  const rows = data.events.filter(FILTERS[f][1]);

  return (
    <div className="page">
      <PageHead title="Activity" sub="Every event the vault emitted, with its transaction">
        <ExportMenu />
      </PageHead>

      <div className="grid g-4">
        <div className="stat-card"><p className="label">Paid, last 30 days</p><Amount size="md" value={num(moved)} unit={TOKEN_SYMBOL} /></div>
        <div className="stat-card"><p className="label">Paid by Reactive alone</p><p className="big md">{alone} of {paid.length}<span className="note" style={{ color: "var(--teal)" }}>{paid.length ? `${Math.round((alone * 100) / paid.length)}%` : ""}</span></p></div>
        <div className="stat-card"><p className="label">Waiting for you</p><p className="big md">{waiting(data).length}</p></div>
        <div className="stat-card"><p className="label">Invoices filed</p><p className="big md">{data.invoices.length}</p></div>
      </div>

      <section className="card flush">
        <div className="table-tools">
          <div className="seg" role="tablist">
            <Glider selector='[aria-selected="true"]' />
            {FILTERS.map(([label], i) => <button key={label} role="tab" aria-selected={i === f} onClick={() => { setF(i); setShown(15); }}>{label}</button>)}
          </div>
          <span className="tag">{data.name}</span>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table>
            <thead><tr><th>When</th><th>What happened</th><th className="num">Amount</th><th>Outcome</th><th>Proof</th></tr></thead>
            <tbody>
              {rows.slice(0, shown).map((e) => {
                const [label, tone] = outcome(e);
                return (
                  <tr key={`${f}-${e.tx}-${e.logIndex}`} className="row-in">
                    <td className="faint">{shortTime(e.time)}</td>
                    <td className="wrap">{describe(e, data)}</td>
                    <td className="num">{PAID.has(e.kind) ? `-${num(e.args.amount as bigint)}` : "—"}</td>
                    <td><Pill tone={tone}>{label}</Pill></td>
                    <td><Proof hash={e.tx} /></td>
                  </tr>
                );
              })}
              {rows.length === 0 && <tr><td colSpan={5} className="muted">Nothing here yet.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="table-foot">
          <span>Showing {Math.min(shown, rows.length)} of {rows.length}</span>
          {shown < rows.length && <button className="btn ghost" onClick={() => setShown((s) => s + 15)}>Load more</button>}
        </div>
      </section>
    </div>
  );
}
