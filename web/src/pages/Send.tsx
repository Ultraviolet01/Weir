import { useEffect, useRef, useState } from "react";
import { isAddress, type Address, type Hex } from "viem";
import { accessState, connect, connectedAccount, explainError, fileInvoice, invoiceStatus, isVault, onAccountsChanged, payeeOf, requestAccess, vaultName } from "../chain.ts";
import { Icon, Proof, ThemeToggle } from "../components.tsx";
import { CHAIN, NET_LABEL, TOKEN_SYMBOL } from "../config.ts";
import { money, parseMoney, REASON_TEXT, shortAddr } from "../model.ts";
import type { ReasonName } from "../abi.ts";

type Step = "wallet" | "form" | "filed";
type Live = { status: string; reason: string; id: bigint; tx: Hex; amount: bigint; since: number };

/**
 * The page behind a company's invoice link, for vendors. Connect the wallet you
 * want paid, file the invoice on chain, and watch it: if the company approved
 * this wallet and the bill is under its line, Reactive pays it in seconds.
 */
export default function Send({ vault }: { vault: string }) {
  const [company, setCompany] = useState<string | null | undefined>(undefined);
  const [wallet, setWallet] = useState<Address>();
  const [me, setMe] = useState<{ approved: boolean; name: string; line: bigint }>();
  const [step, setStep] = useState<Step>("wallet");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const [live, setLive] = useState<Live>();
  const [form, setForm] = useState({ amount: "", ref: "" });
  const [ask, setAsk] = useState({ name: "", note: "" });
  const [access, setAccess] = useState<{ requested: boolean; dismissed: boolean; open: boolean }>();
  const [asked, setAsked] = useState(false);
  const poll = useRef<number>();

  useEffect(() => {
    if (!isAddress(vault)) { setCompany(null); return; }
    (async () => {
      if (!(await isVault(vault))) return setCompany(null);
      setCompany((await vaultName(vault)) || "this company");
    })().catch(() => setCompany(null));
  }, [vault]);

  useEffect(() => { void connectedAccount().then((a) => a && setWallet(a)); }, []);
  // Switching account in the wallet starts over as that account.
  useEffect(() => onAccountsChanged((a) => {
    window.clearInterval(poll.current);
    setWallet(a); setLive(undefined); setAsked(false); setMe(undefined); setAccess(undefined); setErr(undefined);
    setStep(a ? "form" : "wallet");
  }), []);
  useEffect(() => {
    if (!wallet || !isAddress(vault)) return;
    setStep("form");
    payeeOf(vault, wallet).then(setMe).catch(() => setMe(undefined));
    accessState(vault, wallet).then(setAccess).catch(() => setAccess(undefined));
  }, [wallet, vault]);
  useEffect(() => () => window.clearInterval(poll.current), []);

  async function onConnect() {
    setErr(undefined);
    try { setWallet(await connect()); } catch (e) { setErr(explainError(e)); }
  }

  async function onAsk(e: React.FormEvent) {
    e.preventDefault();
    if (!wallet) return;
    setErr(undefined);
    setBusy(true);
    try {
      await requestAccess(wallet, vault as Address, ask.name.trim(), ask.note.trim());
      setAsked(true);
      setAccess(await accessState(vault as Address, wallet));
    } catch (x) {
      setErr(explainError(x));
    } finally {
      setBusy(false);
    }
  }

  async function onFile(e: React.FormEvent) {
    e.preventDefault();
    if (!wallet) return;
    setErr(undefined);
    setBusy(true);
    try {
      const amount = parseMoney(form.amount);
      if (amount <= 0n) throw new Error("Enter an amount above zero");
      const { hash, id } = await fileInvoice(wallet, vault as Address, amount, form.ref.trim());
      const first = await invoiceStatus(vault as Address, id);
      setLive({ ...first, id, tx: hash, amount, since: Date.now() });
      setStep("filed");
      // Watch Reactive pick it up: Queued becomes Paid without anyone else signing.
      window.clearInterval(poll.current);
      if (first.status === "Queued") {
        poll.current = window.setInterval(async () => {
          const s = await invoiceStatus(vault as Address, id).catch(() => undefined);
          if (!s) return;
          setLive((l) => (l ? { ...l, ...s } : l));
          if (s.status !== "Queued") window.clearInterval(poll.current);
        }, 1500);
      }
    } catch (x) {
      setErr(explainError(x));
    } finally {
      setBusy(false);
    }
  }

  const secs = live ? Math.round((Date.now() - live.since) / 1000) : 0;

  return (
    <div className="start">
      <header className="land-nav">
        <a className="wordmark" href="#/">WEIR</a>
        <nav><span className="tag">{NET_LABEL}</span><ThemeToggle /></nav>
      </header>
      <main className="wrap start-main send">
        {company === undefined ? <p className="muted">Looking up the company…</p> : company === null ? (
          <section className="card start-card"><h2>No company here</h2><p className="muted">This link does not point to a company on Weir. Ask them for their invoice link again.</p></section>
        ) : (
          <>
            <div className="start-head">
              <h1>Send an invoice to {company}</h1>
              <p>{company} pays its bills with Weir. You file the invoice on {NET_LABEL} from the wallet you want paid, once they have approved it. Under their line, it is paid automatically within seconds. Over it, it waits for them.</p>
            </div>

            <ol className="send-steps" aria-label="Steps">
              {[["Connect wallet", "wallet"], ["File the invoice", "form"], ["Get paid", "filed"]].map(([label, s], i) => {
                const order: Step[] = ["wallet", "form", "filed"];
                const done = order.indexOf(step) > order.indexOf(s as Step) || (s === "filed" && live?.status === "Paid");
                return <li key={s} className={done ? "done" : step === s ? "now" : ""}><span>{done ? <Icon name="check" /> : i + 1}</span>{label}</li>;
              })}
            </ol>

            {step === "wallet" && (
              <section className="card start-card">
                <h2>Connect the wallet you want to be paid in</h2>
                <p className="muted">{company} pays the invoice to this wallet in {TOKEN_SYMBOL}. Filing costs only a little {CHAIN.nativeCurrency.symbol} for gas.</p>
                <button className="btn" onClick={() => void onConnect()}><Icon name="wallet" />Connect wallet</button>
              </section>
            )}

            {step === "form" && wallet && me && !me.approved && (
              <section className="card start-card">
                <h2>Ask {company} to approve this wallet</h2>
                <p className="muted">Only wallets {company} has approved can file invoices here, which keeps fake invoices out. Send them this address. Once they approve it, come back to this link and file.</p>
                <p className="mono" style={{ wordBreak: "break-all" }}>{wallet}</p>
                {access?.requested || asked ? (
                  <p className="banner ok">Your request is in. {company} sees it on their dashboard. When they approve this wallet, come back here and file your invoice.</p>
                ) : access?.dismissed ? (
                  <p className="banner warn">{company} declined this wallet's request. Contact them directly if that is a mistake.</p>
                ) : access?.open ? (
                  <form className="form" onSubmit={(e) => void onAsk(e)}>
                    <label>Your business name<input required maxLength={60} value={ask.name} onChange={(e) => setAsk({ ...ask, name: e.target.value })} placeholder="Northwind Hosting" /></label>
                    <label>A note for them (optional)<input maxLength={140} value={ask.note} onChange={(e) => setAsk({ ...ask, note: e.target.value })} placeholder="Monthly hosting, about 4 USDC" /></label>
                    <button className="btn full" disabled={busy}>{busy ? "Sending…" : "Ask to be approved"}</button>
                    <p className="hint full muted">This sends {company} your name and note, nothing else: no invoice, no amount.</p>
                  </form>
                ) : null}
                <div className="head-actions" style={{ justifyContent: "flex-start" }}>
                  <button className="btn" onClick={() => void navigator.clipboard?.writeText(wallet).then(() => setErr(undefined)).catch(() => undefined)}>Copy my address</button>
                  <button className="btn ghost" onClick={() => void payeeOf(vault as Address, wallet).then(setMe)}>I've been approved: check again</button>
                </div>
              </section>
            )}

            {step === "form" && wallet && me?.approved && (
              <section className="card start-card">
                <h2>Your invoice</h2>
                <p className="banner ok">{company} approved this wallet{me.name ? ` as ${me.name}` : ""}. Invoices up to {money(me.line)} are paid automatically within seconds; larger ones wait for them.</p>
                <form className="form" onSubmit={(e) => void onFile(e)}>
                  <label>Amount ({TOKEN_SYMBOL})<input required inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="4.00" /></label>
                  <label>Reference<input maxLength={140} value={form.ref} onChange={(e) => setForm({ ...form, ref: e.target.value })} placeholder="INV-204, March hosting" /></label>
                  <p className="hint full muted">Paid to <span className="mono">{shortAddr(wallet)}</span>.</p>
                  <button className="btn full" disabled={busy}>{busy ? "Filing…" : "File invoice"}</button>
                </form>
              </section>
            )}

            {step === "filed" && live && (
              <section className={`card start-card send-result ${live.status === "Paid" ? "ok" : live.status === "Queued" ? "" : "warn"}`}>
                {live.status === "Paid" ? (
                  <><h2>Paid: {money(live.amount)}</h2><p>Reactive Network saw your invoice and the vault paid you{secs ? ` about ${secs} s after filing` : ""}. Nobody at {company} had to sign.</p></>
                ) : live.status === "Queued" ? (
                  <><h2>Filed: Reactive is paying it</h2><p>Your invoice passed {company}'s checks. Waiting for Reactive's callback… {secs} s</p></>
                ) : live.status === "Scheduled" ? (
                  <><h2>Filed: Reactive will pay it later</h2><p>{live.reason === "OverDailyCap" ? `${company} has paid out its daily limit. Reactive pays you right after midnight UTC.` : "It is scheduled. Reactive pays it at the time set, with no one signing."}</p></>
                ) : live.status === "Short" ? (
                  <><h2>Filed: paid when they top up</h2><p>{company}'s vault is short right now. Reactive pays you as soon as they add funds.</p></>
                ) : (
                  <><h2>Filed: it waits for {company}</h2><p>{REASON_TEXT[live.reason as ReasonName] || "It needs their approval"}. They see it on their dashboard and can pay it in one signature.</p></>
                )}
                <p className="muted small">Invoice #{String(live.id)} · <Proof hash={live.tx}>filing transaction</Proof></p>
                <button className="btn ghost" onClick={() => { setLive(undefined); setStep("form"); setForm({ amount: "", ref: "" }); }}>File another</button>
              </section>
            )}

            {err && <p className="error">{err}</p>}
          </>
        )}
      </main>
    </div>
  );
}
