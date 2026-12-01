import { Amount, Card, Empty, PageHead, Pill, href, relTime, shortDate } from "../components.tsx";
import { NET_LABEL, reactiveUrl, TOKEN_SYMBOL } from "../config.ts";
import { byReactive, describe, every, money, num, payeeLabel, paidSince, REASON_TEXT, waiting } from "../model.ts";
import { ExportMenu } from "../ExportMenu.tsx";
import { useApp } from "../state.tsx";
import type { VaultData } from "../types.ts";

export default function Overview() {
  const { data } = useApp();
  if (!data) return null;
  const now = Math.floor(Date.now() / 1000);
  const items = needs(data);
  const open = waiting(data);
  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  const paidAlone = data.events.filter((e) => byReactive(e)).length;
  const dayPct = pct(data.spentToday, data.dailyCap);
  const recurring = data.schedules.filter((s) => s.active).sort((a, b) => a.nextDue - b.nextDue);
  const approved = data.payees.filter((p) => p.approved).length;

  return (
    <div className="page">
      <PageHead title="Overview" sub={`${today}, ${items.length} item${items.length === 1 ? "" : "s"} need${items.length === 1 ? "s" : ""} you`}>
        <ExportMenu />
        <a className="btn" href={href("vault")}>Invoice link</a>
      </PageHead>

      <div className="grid g-main">
        <Card>
          <p className="label">In the vault</p>
          <Amount value={num(data.balance)} unit={TOKEN_SYMBOL} />
          <p className="muted" style={{ margin: "6px 0 20px" }}>One vault on {NET_LABEL}. Paid out only to vendors you approved, under your line, or by you.</p>
          <ul className="kv">
            <li><span>Paid by Reactive, last 30 days</span><span>{money(paidSince(data, now - 30 * 86400))}</span></li>
            <li><span>Payments Reactive made alone</span><span>{paidAlone}</span></li>
            <li><span>Waiting for you</span><span>{open.length === 0 ? "Nothing" : money(open.reduce((a, v) => a + v.amount, 0n))}</span></li>
            <li><span>Gas for Reactive's callbacks</span><span>{(Number(data.gas) / 1e18).toFixed(4)} ETH</span></li>
          </ul>
        </Card>

        <Card variant="brass" className="needs" title="Needs you" action={<span style={{ color: "var(--brass)" }}>{items.length} open</span>}>
          {items.length === 0 ? <Empty>Nothing needs you. Reactive pays the rest inside your limits.</Empty> : (
            <>
              <div className="stack">
                {items.slice(0, 3).map((it) => (
                  <a key={it.key} className="item" href={it.href}>
                    <div><b style={{ fontWeight: 500 }}>{it.title}</b><span>{it.right}</span></div>
                    <p>{it.sub}</p>
                  </a>
                ))}
              </div>
              {open.length > 0 && <a className="btn block" href={href("invoices")}>{`Review ${open.length} invoice${open.length === 1 ? "" : "s"}`}</a>}
            </>
          )}
        </Card>
      </div>

      <div className="grid g-3">
        <Card>
          <div className="mini-top"><div><h3>Today</h3><span className="mono">resets at 00:00 UTC</span></div><span className="tag">Daily cap</span></div>
          <Amount size="md" value={num(data.spentToday)} unit={`of ${num(data.dailyCap)} today`} />
          <div className={`meter${dayPct > 85 ? " warn" : ""}`}><div style={{ width: `${dayPct}%` }} /></div>
          <p className="muted" style={{ margin: "0 0 14px" }}>Up to {money(data.line)} a payment without you</p>
          {data.paused ? <Pill tone="bad">Paused</Pill> : <Pill tone="good">Running</Pill>}
        </Card>
        <Card>
          <div className="mini-top"><div><h3>The payer</h3><span className="mono">a Reactive contract</span></div><span className="tag">Lasna</span></div>
          <Amount size="md" value={`${paidAlone}`} unit="payments, no server" />
          <p className="muted" style={{ margin: "8px 0 14px" }}>It watches this vault's invoices, its top-ups and the clock, and calls back to pay.</p>
          {reactiveUrl() ? <a className="link-btn" href={reactiveUrl()} target="_blank" rel="noreferrer">See it on Reactscan ↗</a> : <Pill tone="plain">Demo</Pill>}
        </Card>
        <Card>
          <div className="mini-top"><div><h3>Payees</h3><span className="mono">you approve each one</span></div><span className="tag">{data.payees.length} named</span></div>
          <Amount size="md" value={`${approved}`} unit="approved" />
          <p className="muted" style={{ margin: "8px 0 14px" }}>Only these are paid without you</p>
          <a className="link-btn" href={href("payees")}>Manage payees</a>
        </Card>
      </div>

      <div className="grid g-split">
        <Card title="What happened" sub="Straight from the vault's events" action={<a className="link-btn" href={href("activity")}>View all</a>}>
          {data.events.length === 0 ? <Empty>Nothing yet. Send a vendor your invoice link.</Empty> : (
            <ul className="rows">
              {data.events.filter((e) => e.kind !== "NextDue").slice(0, 6).map((e) => (
                <li key={`${e.tx}:${e.logIndex}`}>
                  <div className="row-top">
                    <span className="what">{tag(e.kind, !!e.args.byOwner)}<span>{describe(e, data)}</span></span>
                    <span className="amt"><span className="faint small">{relTime(e.time)}</span></span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="grid" style={{ alignContent: "start" }}>
          <Card title="Recurring bills" sub="Paid on Reactive's clock" action={<a className="link-btn" href={href("recurring")}>Manage</a>}>
            {recurring.length === 0 ? <Empty>No recurring bills.</Empty> : (
              <div className="table-scroll"><table className="table-soft">
                <thead><tr><th>Bill</th><th>Next</th><th className="num">Amount</th></tr></thead>
                <tbody>
                  {recurring.slice(0, 5).map((s) => <tr key={String(s.id)}><td className="wrap">{s.label}<span className="faint small"> · {every(s.everySeconds)}</span></td><td>{shortDate(s.nextDue)}</td><td className="num">{num(s.amount)}</td></tr>)}
                </tbody>
              </table></div>
            )}
          </Card>
          <Card title="Active rules" action={<span className="muted small">Enforced on chain</span>}>
            <ul className="kv">
              <li><span>Your line</span><span>{money(data.line)} a payment</span></li>
              <li><span>Per day</span><span>{num(data.spentToday)} of {money(data.dailyCap)} used</span></li>
              <li><span>Kept in reserve</span><span>{data.reserve > 0n ? money(data.reserve) : "None set"}</span></li>
              <li><span>Paid without you</span><span>Approved payees only</span></li>
              <li><span>Short of cash</span><span>Paid on the next top-up</span></li>
              <li><span>Past the daily cap</span><span>Paid after midnight UTC</span></li>
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}

function tag(kind: string, byOwner: boolean) {
  if (kind === "InvoicePaid") return <Pill tone="good">{byOwner ? "You paid" : "Paid alone"}</Pill>;
  if (kind === "SchedulePaid") return <Pill tone="good">Paid alone</Pill>;
  if (kind === "InvoiceWaiting" || kind === "ScheduleWaiting") return <Pill tone="warn">Waits</Pill>;
  if (kind === "ShortBy") return <Pill tone="warn">Short</Pill>;
  if (kind === "InvoiceRejected") return <Pill tone="bad">Rejected</Pill>;
  if (kind === "InvoiceQueued") return <Pill tone="ok">Queued</Pill>;
  return <Pill tone="plain">Note</Pill>;
}

function pct(a: bigint, b: bigint): number {
  if (b <= 0n) return 100;
  return Math.max(2, Math.min(100, Number((a * 100n) / b)));
}

interface Need { key: string; title: string; right: string; sub: string; href: string }

function needs(d: VaultData): Need[] {
  const out: Need[] = waiting(d).map((v) => ({
    key: `i${v.id}`, title: payeeLabel(v), right: money(v.amount),
    sub: v.status === "Short" ? "Short of cash (and reserve): Reactive pays it when you top up" : REASON_TEXT[v.reason] || "Waits for you",
    href: href("invoices"),
  }));
  for (const r of d.requests) out.push({ key: `r${r.wallet}`, title: `${r.name} asks to be approved`, right: "New vendor", sub: r.note || "Approve the wallet and it can file invoices.", href: href("payees") });
  if (d.live && d.payees.length === 0) out.push({ key: "payees", title: "Approve your first vendor", right: "Step 1", sub: "Only approved vendors under your line are paid without you.", href: href("payees") });
  if (d.live && d.balance === 0n) out.push({ key: "fund", title: "Add money to the vault", right: "Step 2", sub: "Bills are paid from here. Only your wallet can take it out.", href: href("vault") });
  if (d.live && d.invoices.length === 0) out.push({ key: "link", title: "Send vendors your invoice link", right: "Step 3", sub: "They file from their wallet; Reactive takes it from there.", href: href("vault") });
  if (d.live && d.gas < 200_000_000_000_000n) out.push({ key: "gas", title: "Gas for Reactive is low", right: `${(Number(d.gas) / 1e18).toFixed(4)} ETH`, sub: "Each payment Reactive makes costs a little ETH. Top it up on the Vault page.", href: href("vault") });
  return out;
}
