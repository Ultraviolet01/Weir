import { useState } from "react";
import { setNotices } from "../notify.ts";
import { Amount, Card, PageHead, Pill } from "../components.tsx";
import { addGas, deposit } from "../chain.ts";
import { NET_LABEL, reactiveUrl, TOKEN_SYMBOL } from "../config.ts";
import { money, num, parseMoney, shortAddr } from "../model.ts";
import { useApp } from "../state.tsx";

export function invoiceLink(vault: string): string {
  return `${window.location.origin}${window.location.pathname}#/send/${vault}`;
}

export default function Vault() {
  const { data, account, isOwner, busy, run, sign, toast } = useApp();
  const [notifyEmail, setNotifyEmail] = useState("");
  const [notifyNote, setNotifyNote] = useState("");
  const [notifyBusy, setNotifyBusy] = useState(false);
  const [dep, setDep] = useState("");
  const [wd, setWd] = useState("");
  const [gas, setGas] = useState("0.002");
  if (!data) return null;
  const link = invoiceLink(data.vault);

  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${what} copied`);
    } catch {
      toast(text);
    }
  }

  return (
    <div className="page">
      <PageHead title="Vault" sub={`Your company's money on ${NET_LABEL}, and the link vendors file invoices with`}>
        <button className="btn" onClick={() => void copy(link, "Invoice link")}>Copy invoice link</button>
      </PageHead>

      <div className="stat-strip">
        <div><p className="label">In the vault</p><Amount size="md" value={num(data.balance)} unit={TOKEN_SYMBOL} /><p className="muted small" style={{ margin: 0 }}>One vault on {NET_LABEL}</p></div>
        <div><p className="label">Spent today</p><Amount size="md" value={num(data.spentToday)} unit={`of ${num(data.dailyCap)}`} /><p className="muted small" style={{ margin: 0 }}>Paid without you</p></div>
        <div><p className="label">Your line</p><Amount size="md" value={num(data.line)} unit={TOKEN_SYMBOL} /><p className="muted small" style={{ margin: 0 }}>Above it, a bill waits</p></div>
        <div><p className="label">Gas for Reactive</p><p className="big md">{(Number(data.gas) / 1e18).toFixed(4)}<span className="unit">ETH</span></p><p className="muted small" style={{ margin: 0 }}>Pays for each callback</p></div>
      </div>

      <div className="grid g-half" style={{ alignItems: "start" }}>
        <div className="grid" style={{ gap: 16 }}>
          <Card title="Invoice link" sub="Send it to your vendors">
            <p className="mono small" style={{ wordBreak: "break-all" }}>{link}</p>
            <p className="muted">A vendor opens it, connects the wallet they want paid and files the invoice on chain. If you approved that wallet and the bill is under your line, Reactive pays it within seconds. Otherwise it waits here for you.</p>
            <button className="btn ghost" onClick={() => void copy(link, "Invoice link")}>Copy link</button>
          </Card>
          <div className="vault-card">
            <div className="mini-top"><div><h3 style={{ fontSize: 20, fontWeight: 500 }}>The payer</h3><span className="mono">Reactive Network, Lasna</span></div><span className="tag">No server</span></div>
            <p className="muted" style={{ margin: "12px 0 0" }}>A reactive contract watches this vault's invoices, its {TOKEN_SYMBOL} top-ups and the clock. It can only call the vault's own pay functions, and the vault runs the same checks again before any money moves. {reactiveUrl() && <a href={reactiveUrl()} target="_blank" rel="noreferrer">Reactscan ↗</a>}</p>
          </div>
          <div className="vault-card">
            <div className="mini-top"><div><h3 style={{ fontSize: 20, fontWeight: 500 }}>Email notices</h3><span className="mono">Sent from weiralerts@gmail.com</span></div><span className="tag">Owner only</span></div>
            <p className="muted" style={{ margin: "12px 0 0" }}>Get an email when a vendor asks to be approved, a bill waits, a bill is paid, or the vault is short of cash. Your wallet signs to confirm the address is yours. Nothing is stored on chain.</p>
            <form className="form" style={{ marginTop: 12 }} onSubmit={async (e) => {
              e.preventDefault();
              if (!account) return setNotifyNote("Connect the owner's wallet first.");
              setNotifyBusy(true); setNotifyNote("");
              try {
                await setNotices(account, data.vault as `0x${string}`, notifyEmail.trim(), true);
                setNotifyNote(`Notices are on for ${notifyEmail.trim()}. A confirmation was sent there.`);
              } catch (err) { setNotifyNote(err instanceof Error ? err.message : "Could not turn notices on."); }
              finally { setNotifyBusy(false); }
            }}>
              <label className="full">Your email<input type="email" required value={notifyEmail} onChange={(e) => setNotifyEmail(e.target.value)} placeholder="you@example.com" /></label>
              <button className="btn full" disabled={notifyBusy || !isOwner || !notifyEmail.trim()}>{notifyBusy ? "Waiting for the wallet…" : "Confirm with wallet and turn on"}</button>
            </form>
            <button className="link-btn" style={{ marginTop: 10 }} disabled={notifyBusy || !isOwner || !notifyEmail.trim()} onClick={async () => {
              if (!account) return setNotifyNote("Connect the owner's wallet first.");
              setNotifyBusy(true); setNotifyNote("");
              try { await setNotices(account, data.vault as `0x${string}`, notifyEmail.trim(), false); setNotifyNote("Notices are off for that email."); }
              catch (err) { setNotifyNote(err instanceof Error ? err.message : "Could not turn notices off."); }
              finally { setNotifyBusy(false); }
            }}>Turn these notices off</button>
            {notifyNote && <p className="hint" style={{ marginTop: 10 }}>{notifyNote}</p>}
          </div>
          <div className="vault-card">
            <div className="mini-top"><div><h3 style={{ fontSize: 20, fontWeight: 500 }}>Owner</h3><span className="mono">{shortAddr(data.owner)}</span></div><span className="tag">{isOwner ? "You" : "Signs rules"}</span></div>
            <p className="muted" style={{ margin: "12px 0 0" }}>The only wallet that can approve payees, pay a waiting bill, change a rule or withdraw. {account && !isOwner ? "The connected wallet is not the owner." : ""}</p>
          </div>
        </div>

        <Card>
          <div className="mini-top"><div><h2 style={{ fontSize: 26 }}>{data.name} <span className="tag" style={{ verticalAlign: "middle" }}>{NET_LABEL}</span></h2><span className="mono">{data.vault}</span></div></div>
          <Amount value={num(data.balance)} unit={TOKEN_SYMBOL} />
          <ul className="kv" style={{ marginTop: 16 }}>
            <li><span>Paid alone</span><span>Approved payees, up to {money(data.line)}</span></li>
            <li><span>Daily cap</span><span>{money(data.dailyCap)}</span></li>
            <li><span>Holds</span><span>{TOKEN_SYMBOL} on {NET_LABEL}</span></li>
            <li><span>Status</span><span>{data.paused ? <Pill tone="bad">Paused</Pill> : <Pill tone="good">Running</Pill>}</span></li>
          </ul>

          <div id="deposit" className="grid" style={{ gap: 12, marginTop: 22 }}>
            <p className="muted small" style={{ margin: 0 }}>A deposit also wakes Reactive: any bill that was short of cash is paid right after.</p>
            <div className="inline">
              <input aria-label="Deposit amount" inputMode="decimal" placeholder={`Deposit ${TOKEN_SYMBOL}`} value={dep} onChange={(e) => setDep(e.target.value)} />
              <button className="btn ghost" disabled={busy || !dep} onClick={() => void run("Deposit", async (a) => deposit(a, data.vault, data.token, parseMoney(dep)))}>Sign: deposit</button>
            </div>
            <div className="inline">
              <input aria-label="Withdraw amount" inputMode="decimal" placeholder={`Withdraw ${TOKEN_SYMBOL}`} value={wd} onChange={(e) => setWd(e.target.value)} />
              <button className="btn ghost" disabled={busy || !isOwner || !wd} onClick={() => void sign("Withdraw", { fn: "withdraw", args: [account!, parseMoney(wd)] })}>Sign: withdraw to my wallet</button>
            </div>
            <div className="inline">
              <input aria-label="Gas top-up in ETH" inputMode="decimal" value={gas} onChange={(e) => setGas(e.target.value)} />
              <button className="btn ghost" disabled={busy || !gas} onClick={() => void run("Gas top-up", (a) => addGas(a, data.vault, gas))}>Sign: add ETH for Reactive</button>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
