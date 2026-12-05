import { useState } from "react";
import ScanPanel from "./Scan.tsx";
import { AiNote } from "../AiNote.tsx";
import { Addr, Amount, Card, Empty, Glider, Icon, OwnerNote, PageHead, Pill, href, relTime } from "../components.tsx";
import { NET_LABEL, TOKEN_SYMBOL } from "../config.ts";
import { money, num, payeeLabel, REASON_TEXT, scheduledNote, STATUS_TEXT, waiting } from "../model.ts";
import { useApp } from "../state.tsx";
import type { InvoiceView, VaultData } from "../types.ts";

/** Every invoice vendors filed. The ones that wait are the owner's to pay or reject. */
export default function Invoices() {
  const { data, sign, busy, isOwner } = useApp();
  const [tab, setTab] = useState<"waiting" | "scheduled" | "all">("waiting");
  const [sel, setSel] = useState<bigint | null>(null);
  const [scanning, setScanning] = useState(false);
  if (!data) return null;
  const open = waiting(data);
  const scheduled = data.invoices.filter((v) => v.status === "Scheduled");
  const list = tab === "waiting" ? open : tab === "scheduled" ? scheduled : data.invoices;
  const current = list.find((v) => v.id === sel) ?? list[0];

  return (
    <div className="page">
      <PageHead title="Invoices" sub={open.length ? `${open.length} waiting for you` : "Nothing waiting for you"}>
        <button className="btn" onClick={() => setScanning((s) => !s)}><Icon name="doc" />Scan invoices</button>
        <a className="btn ghost" href={href("vault")}>Invoice link</a>
      </PageHead>
      <OwnerNote />
      {scanning && <ScanPanel onClose={() => setScanning(false)} />}
      <div className="grid g-approvals">
        <section className="card flush queue">
          <Glider className="glider-q" selector='.q[aria-current="true"]' />
          <div className="seg" role="tablist" style={{ marginBottom: 10 }}>
            <Glider selector='[aria-selected="true"]' />
            <button role="tab" aria-selected={tab === "waiting"} onClick={() => setTab("waiting")}>Waiting ({open.length})</button>
            <button role="tab" aria-selected={tab === "scheduled"} onClick={() => setTab("scheduled")}>Scheduled ({scheduled.length})</button>
            <button role="tab" aria-selected={tab === "all"} onClick={() => setTab("all")}>All ({data.invoices.length})</button>
          </div>
          {list.length === 0 ? <p className="empty" style={{ padding: 18 }}>{tab === "waiting" ? "Nothing waits for you." : tab === "scheduled" ? "Nothing is scheduled." : "No invoices yet."}</p> : list.map((v) => (
            <button key={String(v.id)} className="q" aria-current={current?.id === v.id} onClick={() => setSel(v.id)}>
              <div className="top"><Pill tone={STATUS_TEXT[v.status].tone}>{STATUS_TEXT[v.status].label}</Pill><span className="faint small">{relTime(v.filedAt)}</span></div>
              <div className="mid"><span>{payeeLabel(v)}</span><span>{money(v.amount)}</span></div>
              <p>{v.ref || `Invoice #${v.id}`}{v.status === "Scheduled" ? ` · ${scheduledNote(v)}` : v.reason !== "None" && v.status !== "Paid" ? ` · ${REASON_TEXT[v.reason]}` : ""}</p>
            </button>
          ))}
        </section>

        {!current ? (
          <Card><Empty>When a vendor files an invoice, it shows here with the vault's checks.</Empty></Card>
        ) : (
          <section key={String(current.id)} className="card flush detail swap-in">
            <div>
              <div className="meta"><Pill tone={STATUS_TEXT[current.status].tone}>{STATUS_TEXT[current.status].label}</Pill><span>Invoice #{String(current.id)}, filed {relTime(current.filedAt)}</span></div>
              <h2 style={{ marginTop: 14 }}>{current.ref || `Invoice #${current.id}`}</h2>
              <Amount value={num(current.amount)} unit={TOKEN_SYMBOL} />
            </div>

            <div className="flow">
              <div className="end"><span className="muted small">{NET_LABEL}</span><span>{data.name}</span><span className="mono">{num(data.balance)} in the vault</span></div>
              <div className="arrow"><svg viewBox="0 0 84 20" aria-hidden="true"><path d="M2 10h78m-8-7 8 7-8 7" fill="none" stroke="currentColor" strokeWidth="2" /></svg>Direct {TOKEN_SYMBOL} transfer</div>
              <div className="end"><span className="muted small">Payee</span><span>{payeeLabel(current)}</span><span><Addr a={current.payee} /></span></div>
            </div>

            <div>
              <h3 className="sec-h"><Icon name="shield" />The vault's checks<span className="right">the same ones Reactive's callback runs</span></h3>
              <ul className="checks">
                {checks(data, current).map((c) => (
                  <li key={c.label} className={c.ok ? "ok" : "need"}>
                    <span className="ic"><Icon name={c.ok ? "check" : "shield"} /></span>
                    {c.label}
                    <span className="res">{c.ok ? "Pass" : "Needs you"}</span>
                  </li>
                ))}
              </ul>
            </div>

            {current.status === "Queued" && Date.now() / 1000 - current.filedAt > 600 && (
              <div className="sign-bar">
                <div>
                  <p>Reactive has not paid this yet</p>
                  <p className="mono">Its callback may not have landed. Send it to Reactive again (the vault pays for the callback)</p>
                </div>
                <div className="head-actions">
                  <button className="btn" disabled={busy || !isOwner} onClick={() => void sign(`Send invoice #${current.id} to Reactive again`, { fn: "requeue", args: [current.id] })}>{busy ? "Signing…" : "Send again"}</button>
                </div>
              </div>
            )}
            {current.status === "Scheduled" && (
              <>
                <p className="banner ok">{scheduledNote(current)}. {current.ownerScheduled ? "You scheduled it: it skips the line and the approved list, but not the daily cap or the reserve." : "Nothing for you to do."}</p>
                <div className="sign-bar">
                  <div><p>Changed your mind?</p><p className="mono">Pay it yourself now, or reject it</p></div>
                  <div className="head-actions">
                    <button className="btn danger" disabled={busy || !isOwner} onClick={() => void sign(`Reject invoice #${current.id}`, { fn: "reject", args: [current.id] })}>Reject</button>
                    <button className="btn" disabled={busy || !isOwner || data.balance < current.amount} onClick={() => void sign(`Pay ${payeeLabel(current)}`, { fn: "release", args: [current.id] })}>{busy ? "Signing…" : "Pay it now"}</button>
                  </div>
                </div>
              </>
            )}
            {(current.status === "Waiting" || current.status === "Short") && (
              <AiNote kind="invoice" data={noteData(data, current)} />
            )}
            {(current.status === "Waiting" || current.status === "Short") && (
              <PayLater invoice={current} reserve={data.reserve} />
            )}
            {(current.status === "Waiting" || current.status === "Short") && (
              <div className="sign-bar">
                <div>
                  <p>Signs vault.release({String(current.id)})</p>
                  <p className="mono">from the owner's wallet: your say-so skips the line, the approved list, the daily cap and the reserve</p>
                </div>
                <div className="head-actions">
                  <button className="btn danger" disabled={busy || !isOwner} onClick={() => void sign(`Reject invoice #${current.id}`, { fn: "reject", args: [current.id] })}>Reject</button>
                  <button className="btn" disabled={busy || !isOwner || data.balance < current.amount} title={data.balance < current.amount ? "Not enough in the vault" : undefined} onClick={() => void sign(`Pay ${payeeLabel(current)}`, { fn: "release", args: [current.id] })}>{busy ? "Signing…" : "Pay it now"}</button>
                </div>
              </div>
            )}
            {current.status === "Waiting" && current.reason === "NotApproved" && (
              <p className="note-line">Trust this vendor? <a href={href("payees", { payee: current.payee })}>Approve them</a> and their next invoice under your line is paid alone.</p>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

/** The facts the AI note is written from: the invoice, the rules, and what this payee did before. */
function noteData(d: VaultData, v: InvoiceView): Record<string, unknown> {
  const mine = d.invoices.filter((i) => i.payee.toLowerCase() === v.payee.toLowerCase() && i.id !== v.id).slice(0, 8);
  return {
    payee: v.payeeName || "unnamed", payeeApproved: d.payees.find((p) => p.address.toLowerCase() === v.payee.toLowerCase())?.approved ?? false,
    amountUsdc: Number(v.amount) / 1e6, reference: v.ref, status: v.status, whyItWaits: v.reason,
    lineUsdc: Number(d.line) / 1e6, dailyCapUsdc: Number(d.dailyCap) / 1e6, reserveUsdc: Number(d.reserve) / 1e6, vaultBalanceUsdc: Number(d.balance) / 1e6,
    earlierInvoicesFromThisPayee: mine.map((i) => ({ amountUsdc: Number(i.amount) / 1e6, status: i.status, reference: i.ref })),
    approvedPayees: d.payees.filter((p) => p.approved).map((p) => p.name),
  };
}

/** Pay a waiting bill later: on a date, or as soon as the vault can cover it and keep the reserve. */
function PayLater({ invoice, reserve }: { invoice: InvoiceView; reserve: bigint }) {
  const { sign, busy, isOwner } = useApp();
  const [mode, setMode] = useState<"asap" | "date">("asap");
  const [when, setWhen] = useState(() => new Date(Date.now() + 24 * 3600_000).toISOString().slice(0, 16));
  const at = mode === "asap" ? 0n : BigInt(Math.floor(new Date(when).getTime() / 1000));
  return (
    <div className="pay-later">
      <h3 className="sec-h"><Icon name="doc" />Pay it later</h3>
      <div className="seg" role="radiogroup" aria-label="When to pay">
        <button role="radio" aria-checked={mode === "asap"} className={mode === "asap" ? "on" : ""} onClick={() => setMode("asap")}>As soon as we can cover it</button>
        <button role="radio" aria-checked={mode === "date"} className={mode === "date" ? "on" : ""} onClick={() => setMode("date")}>On a date</button>
      </div>
      {mode === "date" && <label className="inline-label">Not before<input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></label>}
      <p className="muted small">
        {mode === "asap"
          ? `Reactive pays ${money(invoice.amount)} as soon as the vault holds that plus the ${money(reserve)} reserve, and a deposit alone triggers it.`
          : "On that date Reactive's clock pays it, if the vault can cover it and keep the reserve."} Your say-so skips the line and the approved list; the daily cap and the reserve still apply.
      </p>
      <button className="btn ghost" disabled={busy || !isOwner || (mode === "date" && at <= BigInt(Math.floor(Date.now() / 1000)))} onClick={() => void sign(mode === "asap" ? "Schedule the payment" : "Schedule for a date", { fn: "authorize", args: [invoice.id, at] })}>
        {busy ? "Signing…" : "Schedule it"}
      </button>
    </div>
  );
}

function checks(d: VaultData, v: InvoiceView): { label: string; ok: boolean }[] {
  const approved = d.payees.find((p) => p.address.toLowerCase() === v.payee.toLowerCase())?.approved ?? false;
  return [
    { label: "Payee is one you approved", ok: approved },
    { label: `Under your line of ${money(d.line)}`, ok: v.amount <= d.line },
    { label: "Payments are not paused", ok: !d.paused },
    { label: d.reserve > 0n ? `Enough in the vault, keeping ${money(d.reserve)} in reserve` : "Enough in the vault", ok: v.status === "Paid" || d.balance >= v.amount + d.reserve },
  ];
}
