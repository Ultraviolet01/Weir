import { useState } from "react";
import { isAddress, type Address } from "viem";
import { Addr, Card, Empty, OwnerNote, PageHead, Pill } from "../components.tsx";
import { useApp } from "../state.tsx";
import { AiNote } from "../AiNote.tsx";

function payeeFromHash(): string {
  return new URLSearchParams(window.location.hash.split("?")[1] ?? "").get("payee") ?? "";
}

/** The vendors Reactive may pay without you. Anyone else waits. */
export default function Payees() {
  const { data, sign, busy, isOwner } = useApp();
  const [addr, setAddr] = useState(payeeFromHash);
  const [name, setName] = useState("");
  if (!data) return null;
  const valid = isAddress(addr.trim());

  return (
    <div className="page">
      <PageHead title="Payees" sub="Only approved payees under your line are paid without you" />
      <OwnerNote />
      {data.requests.length > 0 && (
        <Card title="Asking to be approved" sub={`${data.requests.length} wallet${data.requests.length === 1 ? "" : "s"} waiting for you`}>
          <ul className="rows">
            {data.requests.map((r) => (
              <li key={r.wallet}>
                <div className="row-top">
                  <span className="what"><Pill tone="warn">New</Pill><span><b>{r.name}</b> <Addr a={r.wallet} /></span></span>
                  <span className="amt">
                    <button className="btn sm" disabled={busy || !isOwner} onClick={() => void sign(`Approve ${r.name}`, { fn: "setPayee", args: [r.wallet, true, r.name] })}>Approve</button>
                    <button className="btn ghost sm" disabled={busy || !isOwner} onClick={() => void sign(`Dismiss ${r.name}`, { fn: "dismissRequest", args: [r.wallet] })}>Dismiss</button>
                  </span>
                </div>
                {r.note && <p className="row-sub">"{r.note}"</p>}
                <AiNote kind="request" data={{ name: r.name, note: r.note, wallet: r.wallet, approvedPayees: data.payees.filter((p) => p.approved).map((p) => p.name), pendingRequests: data.requests.length }} />
              </li>
            ))}
          </ul>
          <p className="hint muted">Approving lets this wallet file invoices; dismissing stops it asking again.</p>
        </Card>
      )}
      <div className="grid g-split">
        <Card title="Your payees" sub={`${data.payees.filter((p) => p.approved).length} approved`}>
          {data.payees.length === 0 ? <Empty>No payees yet. Approve the wallets your vendors file invoices from.</Empty> : (
            <div className="table-scroll"><table className="table-soft">
              <thead><tr><th>Name</th><th>Wallet</th><th>Status</th><th /></tr></thead>
              <tbody>
                {data.payees.map((p) => (
                  <tr key={p.address}>
                    <td className="wrap">{p.name || "Unnamed"}</td>
                    <td><Addr a={p.address} /></td>
                    <td><Pill tone={p.approved ? "good" : "plain"}>{p.approved ? "Approved" : "Not approved"}</Pill></td>
                    <td className="num">
                      <button className="btn ghost sm" disabled={busy || !isOwner} onClick={() => void sign(p.approved ? `Remove ${p.name || "payee"}` : `Approve ${p.name || "payee"}`, { fn: "setPayee", args: [p.address, !p.approved, p.name] })}>
                        {p.approved ? "Remove" : "Approve"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </Card>
        <Card title="Approve a vendor" sub="Their invoices under your line are then paid alone">
          <form className="form" onSubmit={async (e) => {
            e.preventDefault();
            if (await sign(`Approve ${name.trim()}`, { fn: "setPayee", args: [addr.trim() as Address, true, name.trim()] })) { setAddr(""); setName(""); }
          }}>
            <label className="full">Vendor name<input required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="Northwind Hosting" /></label>
            <label className="full">Their wallet<input required className="mono" value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="0x…" /></label>
            {addr && !valid && <p className="hint full error">That is not a wallet address.</p>}
            <p className="hint full muted">Ask the vendor for the wallet they file invoices from. A new wallet "for the same vendor" is a new payee: it waits until you approve it.</p>
            <button className="btn full" disabled={busy || !isOwner || !valid || !name.trim()}>{busy ? "Signing…" : "Approve and sign"}</button>
          </form>
          <p className="muted small" style={{ marginTop: 14 }}>
            {data.requestsOpen ? "Unapproved wallets can send you a request (a name and a note, no invoice). At most 10 wait at once." : "Requests from unapproved wallets are turned off."}{" "}
            <button className="link-btn" disabled={busy || !isOwner} onClick={() => void sign(data.requestsOpen ? "Turn requests off" : "Turn requests on", { fn: "setRequestsOpen", args: [!data.requestsOpen] })}>{data.requestsOpen ? "Turn off" : "Turn on"}</button>
          </p>
        </Card>
      </div>
    </div>
  );
}
