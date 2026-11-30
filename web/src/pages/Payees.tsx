import { useState } from "react";
import { isAddress, type Address } from "viem";
import { Addr, Card, Empty, OwnerNote, PageHead, Pill } from "../components.tsx";
import { useApp } from "../state.tsx";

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
        </Card>
      </div>
    </div>
  );
}
