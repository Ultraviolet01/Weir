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
  if (!data) return null;
  const l = line ?? toUnits(data.line);
  const c = cap ?? toUnits(data.dailyCap);
  const changed = l !== toUnits(data.line) || c !== toUnits(data.dailyCap);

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
        <Card title="Limits">
          <form className="form" onSubmit={(e) => void save(e)}>
            <label>Your line, a payment ({TOKEN_SYMBOL})<input inputMode="decimal" value={l} onChange={(e) => setLine(e.target.value)} /></label>
            <label>Most a day ({TOKEN_SYMBOL})<input inputMode="decimal" value={c} onChange={(e) => setCap(e.target.value)} /></label>
            <p className="hint full muted">A bill above your line waits for you, however trusted the payee. Once the day's total reaches the cap, the rest wait until tomorrow (UTC) or until you pay them.</p>
            <button className="btn full" disabled={busy || !isOwner || !changed}>{busy ? "Signing…" : "Save and sign"}</button>
          </form>
        </Card>
        <div className="grid" style={{ alignContent: "start" }}>
          <Card title="How a bill is decided">
            <ol className="why">
              <li>A vendor files an invoice on chain from their own wallet.</li>
              <li>The vault checks it at once: an approved payee, under {money(data.line)}, not paused. If so it is queued; if not, it waits for you.</li>
              <li>Reactive sees the queued invoice within about a second and calls the vault back to pay.</li>
              <li>On the callback, the vault checks again, plus the daily cap of {money(data.dailyCap)} and the cash. Short of cash, it pays on your next top-up.</li>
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
