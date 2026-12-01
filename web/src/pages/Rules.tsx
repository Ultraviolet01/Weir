import { useState } from "react";
import { Card, OwnerNote, PageHead, Pill } from "../components.tsx";
import { TOKEN_SYMBOL } from "../config.ts";
import { money, parseMoney } from "../model.ts";
import { useApp } from "../state.tsx";

const toUnits = (v: bigint) => (Number(v) / 1e6).toString();

/** The two numbers the vault enforces on every payment Reactive makes. */
export default function Rules() {
  const { data, busy, isOwner, sign, toast } = useApp();
  const [line, setLine] = useState<string>();
  const [cap, setCap] = useState<string>();
  const [res, setRes] = useState<string>();
  if (!data) return null;
  const l = line ?? toUnits(data.line);
  const c = cap ?? toUnits(data.dailyCap);
  const changed = l !== toUnits(data.line) || c !== toUnits(data.dailyCap);
  const r = res ?? toUnits(data.reserve);
  const resChanged = r !== toUnits(data.reserve);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    let a: bigint, b: bigint;
    try { a = parseMoney(l); b = parseMoney(c); } catch (x) { toast((x as Error).message, "bad"); return; }
    if (await sign("Change your limits", { fn: "setLimits", args: [a, b] })) { setLine(undefined); setCap(undefined); }
  }

  return (
    <div className="page">
      <PageHead title="Rules" sub="Enforced by the vault itself, on every payment Reactive asks for" />
      <OwnerNote />
      <div className="grid g-split">
        <div className="grid" style={{ alignContent: "start" }}>
        <Card title="Limits">
          <form className="form" onSubmit={(e) => void save(e)}>
            <label>Your line, a payment ({TOKEN_SYMBOL})<input inputMode="decimal" value={l} onChange={(e) => setLine(e.target.value)} /></label>
            <label>Most a day ({TOKEN_SYMBOL})<input inputMode="decimal" value={c} onChange={(e) => setCap(e.target.value)} /></label>
            <p className="hint full muted">A bill above your line waits for you, however trusted the payee. Once the day's total reaches the cap, the rest are paid by Reactive after midnight UTC, or by you sooner.</p>
            <button className="btn full" disabled={busy || !isOwner || !changed}>{busy ? "Signing…" : "Save and sign"}</button>
          </form>
        </Card>
        <Card title="Reserve" sub="Cash Reactive never spends">
          <form className="form" onSubmit={async (e) => {
            e.preventDefault();
            let v: bigint;
            try { v = parseMoney(r); } catch (x) { toast((x as Error).message, "bad"); return; }
            if (await sign("Set the reserve", { fn: "setReserve", args: [v] })) setRes(undefined);
          }}>
            <label className="full">Keep in the vault ({TOKEN_SYMBOL})<input inputMode="decimal" value={r} onChange={(e) => setRes(e.target.value)} /></label>
            <p className="hint full muted">An automatic payment waits until the vault can cover it and still hold this much. A deposit that gets it there triggers the payment by itself, with no one signing. Paying a bill by hand ignores the reserve.</p>
            <button className="btn full" disabled={busy || !isOwner || !resChanged}>{busy ? "Signing…" : "Save and sign"}</button>
          </form>
        </Card>
        </div>
        <div className="grid" style={{ alignContent: "start" }}>
          <Card title="How a bill is decided">
            <ol className="why">
              <li>A vendor files an invoice on chain from their own wallet.</li>
              <li>The vault checks it at once: an approved payee, under {money(data.line)}, not paused. If so it is queued; if not, it waits for you.</li>
              <li>Reactive sees the queued invoice within about a second and calls the vault back to pay.</li>
              <li>On the callback, the vault checks again, plus the daily cap of {money(data.dailyCap)} and the cash with the {money(data.reserve)} reserve left over. Short of cash, it pays on your next top-up. Past the daily cap, it pays after midnight UTC.</li>
              <li>A bill over your line waits for you. You can pay it now, or schedule it: on a date, or as soon as the vault can cover it.</li>
            </ol>
          </Card>
          <Card title="Pause" action={data.paused ? <Pill tone="bad">Paused</Pill> : <Pill tone="good">Running</Pill>}>
            <p className="muted">While paused, nothing is paid without you: new invoices wait, and Reactive's callbacks find nothing to pay.</p>
            {data.paused
              ? <button className="btn" disabled={busy || !isOwner} onClick={() => void sign("Resume payments", { fn: "setPaused", args: [false] })}>Resume payments</button>
              : <button className="btn danger" disabled={busy || !isOwner} onClick={() => void sign("Pause all payments", { fn: "setPaused", args: [true] })}>Pause all payments</button>}
          </Card>
        </div>
      </div>
    </div>
  );
}
