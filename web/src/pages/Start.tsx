import { useEffect, useState } from "react";
import type { Address } from "viem";
import { connect, connectedAccount, createVault, explainError, vaultName, vaultsOf } from "../chain.ts";
import { Icon, ThemeToggle } from "../components.tsx";
import { FACTORY, NET_LABEL, STARTING_GAS, TOKEN_SYMBOL } from "../config.ts";
import { parseMoney, shortAddr } from "../model.ts";

const open = (vault: string) => { window.location.hash = `#/app/overview?vault=${vault}`; };

/**
 * Where a founder starts: connect a wallet, then open their company or create
 * one. Reactive Network does the paying; the founder runs nothing.
 */
export default function Start() {
  const [account, setAccount] = useState<Address>();
  const [vaults, setVaults] = useState<{ vault: Address; name: string }[] | null>(null);
  const [name, setName] = useState("");
  const [line, setLine] = useState("10");
  const [cap, setCap] = useState("50");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();

  useEffect(() => { void connectedAccount().then(setAccount); }, []);
  useEffect(() => {
    if (!account) return;
    let alive = true;
    setVaults(null);
    vaultsOf(account)
      .then((vs) => Promise.all(vs.map(async (vault) => ({ vault, name: await vaultName(vault) }))))
      .then((v) => alive && setVaults(v))
      .catch((e) => alive && (setErr(explainError(e)), setVaults([])));
    return () => { alive = false; };
  }, [account]);

  async function onConnect() {
    setErr(undefined);
    try { setAccount(await connect()); } catch (e) { setErr(explainError(e)); }
  }

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!account) return;
    setBusy(true);
    setErr(undefined);
    try {
      open(await createVault(account, name.trim(), parseMoney(line), parseMoney(cap)));
    } catch (x) {
      setErr(explainError(x));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="start">
      <header className="land-nav">
        <a className="wordmark" href="#/">WEIR</a>
        <nav><a href="#/app/overview">See the demo</a><ThemeToggle /></nav>
      </header>
      <main className="wrap start-main">
        <div className="start-head">
          <h1>Start with Weir</h1>
          <p>Your vendors file invoices straight to your vault on {NET_LABEL}. A contract on Reactive Network sees each one within about a second and pays it if the vendor is one you approved and the bill is under your line. Nothing to run, and only your wallet controls the money.</p>
        </div>

        {!FACTORY ? (
          <p className="banner warn">This site has no Weir factory configured.</p>
        ) : !account ? (
          <section className="card start-card">
            <ol className="start-steps">
              <li><b>Connect your wallet.</b> It becomes the owner of your company's vault.</li>
              <li><b>Create your company.</b> One transaction makes your vault, and Reactive starts watching it.</li>
              <li><b>Approve your vendors and add {TOKEN_SYMBOL}.</b> Only approved vendors under your line are paid without you.</li>
              <li><b>Send vendors your invoice link.</b> They connect a wallet and file. Reactive does the rest.</li>
            </ol>
            <button className="btn" onClick={() => void onConnect()}><Icon name="wallet" />Connect wallet</button>
          </section>
        ) : (
          <div className="grid g-half">
            <section className="card start-card">
              <h2>Your companies</h2>
              <p className="muted small">Owned by {shortAddr(account)}</p>
              {vaults === null ? <p className="muted">Looking for your vaults…</p> : vaults.length === 0 ? <p className="muted">None yet. Create one.</p> : (
                <ul className="start-list">
                  {vaults.map((v) => (
                    <li key={v.vault}>
                      <button className="q-like" onClick={() => open(v.vault)}>
                        <span><b>{v.name || "Unnamed company"}</b><span className="mono">{shortAddr(v.vault)}</span></span>
                        <Icon name="arrow" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className="card start-card">
              <h2>Create a company</h2>
              <form className="form" onSubmit={(e) => void onCreate(e)}>
                <label className="full">Company name<input required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Studio" /></label>
                <label>Your line, a payment ({TOKEN_SYMBOL})<input required inputMode="decimal" value={line} onChange={(e) => setLine(e.target.value)} /></label>
                <label>Most a day ({TOKEN_SYMBOL})<input required inputMode="decimal" value={cap} onChange={(e) => setCap(e.target.value)} /></label>
                <p className="hint full muted">A bill above your line waits for you, and so does anything past the daily total. The vault starts with {STARTING_GAS} ETH to pay for Reactive's callbacks. You can change all of it later.</p>
                <button className="btn full" disabled={busy || !name.trim()}>{busy ? "Creating…" : "Create my company"}</button>
              </form>
            </section>
          </div>
        )}
        {err && <p className="error">{err}</p>}
      </main>
    </div>
  );
}
