import { useRef, useState } from "react";
import type { Address } from "viem";
import { Card, Icon, Pill } from "../components.tsx";
import { ACCEPT, pool, scanFile, type ScanResult } from "../ai.ts";
import { TOKEN_SYMBOL } from "../config.ts";
import { explainError } from "../chain.ts";
import { money, parseMoney } from "../model.ts";
import { useApp } from "../state.tsx";

interface Row {
  id: number; file: File; state: "reading" | "done" | "error"; error?: string; result?: ScanResult;
  payee: number | null; amount: string; ref: string; include: boolean;
}
let seq = 0;

/** The owner drops invoices that arrived as PDFs or photos; Weir reads them, and the checked ones are filed in one signature. */
export default function ScanPanel({ onClose }: { onClose: () => void }) {
  const { data, account, connectWallet, sign, busy, isOwner, toast } = useApp();
  const [rows, setRows] = useState<Row[]>([]);
  const [over, setOver] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  if (!data) return null;
  const payees = data.payees.filter((p) => p.approved);
  const known = data.invoices.map((i) => ({ payee: i.payee, ref: i.ref }));
  const patch = (id: number, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...p } : r)));

  async function read(files: File[]) {
    if (!files.length) return;
    let a = account;
    if (!a) { await connectWallet(); return; }
    const fresh: Row[] = files.map((file) => ({ id: ++seq, file, state: "reading", payee: null, amount: "", ref: "", include: false }));
    setRows((rs) => [...rs, ...fresh]);
    await pool(fresh, 3, async (r) => {
      try {
        const res = await scanFile(a as Address, data!.vault, r.file, payees.map((p) => ({ name: p.name, address: p.address })), known);
        const stop = res.flags.some((f) => f.level === "stop");
        patch(r.id, {
          state: "done", result: res, payee: res.payeeIndex, amount: res.amount ?? "", ref: res.invoiceNumber ?? (res.description || "scanned invoice"),
          include: res.isInvoice && res.payeeIndex !== null && res.amount !== null && !stop,
        });
      } catch (e) { patch(r.id, { state: "error", error: (e as Error).message }); }
    });
  }

  const held = (r: Row) => !!r.result?.flags.some((f) => f.level === "stop");
  const dupInBatch = (r: Row) => r.payee !== null && !!r.ref && rows.some((o) => o.id < r.id && o.include && o.payee === r.payee && o.ref.trim().toLowerCase() === r.ref.trim().toLowerCase());
  const ready = rows.filter((r) => r.include && r.payee !== null && !dupInBatch(r));
  let total = 0n, bad = "";
  for (const r of ready) { try { total += parseMoney(r.amount); } catch { bad = "Check the amounts: use numbers like 12.50."; } }

  async function file() {
    if (bad || ready.length === 0) return;
    if (ready.length > 20) { toast("File at most 20 at a time.", "bad"); return; }
    const ok = await sign(`File ${ready.length} scanned invoice${ready.length === 1 ? "" : "s"}`, {
      fn: "fileMany", args: [ready.map((r) => payees[r.payee!].address), ready.map((r) => parseMoney(r.amount)), ready.map((r) => r.ref.trim().slice(0, 140))],
    });
    if (ok) setRows((rs) => rs.filter((r) => !ready.some((x) => x.id === r.id)));
  }

  return (
    <Card title="Scan invoices" sub="Invoices that came as PDFs or photos: Weir reads them, you check, and the ticked ones are filed for the vendor in one signature." action={<button className="link-btn" onClick={onClose}>Close</button>}>
      {payees.length === 0 && <p className="banner warn">Approve at least one vendor on the Payees page first: scanned invoices are filed for approved payees only.</p>}
      <div
        className={`scan-drop${over ? " over" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void read([...e.dataTransfer.files]); }}
        onClick={() => pick.current?.click()} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && pick.current?.click()}
      >
        <Icon name="doc" />
        <b>Drop invoices here, or click to choose</b>
        <span className="muted small">PDFs and photos (PNG, JPEG, WebP), as many as you like. {account ? "" : "You will be asked to connect your wallet."}</span>
        <input ref={pick} type="file" multiple accept={ACCEPT} hidden onChange={(e) => { void read([...(e.target.files ?? [])]); e.target.value = ""; }} />
      </div>
      <p className="muted small">The files are sent to Anthropic's API to be read, and not stored by Weir. The result is advice: the vault still checks every payment against your rules.</p>

      {rows.length > 0 && (
        <div className="table-scroll">
          <table className="table-soft scan-table">
            <thead><tr><th /><th>Document</th><th>Pay to</th><th className="num">Amount ({TOKEN_SYMBOL})</th><th>Invoice no.</th><th>Weir noticed</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={held(r) ? "row-warn" : undefined}>
                  <td><input type="checkbox" aria-label={`File ${r.file.name}`} checked={ready.some((x) => x.id === r.id)} disabled={r.state !== "done" || held(r) || r.payee === null} onChange={(e) => patch(r.id, { include: e.target.checked })} /></td>
                  <td className="wrap"><b>{r.file.name}</b>{r.result && <div className="faint small">{r.result.vendor || "Unknown vendor"}{r.result.dueDate ? `, due ${r.result.dueDate}` : ""} · {r.result.confidence} confidence</div>}</td>
                  {r.state === "reading" ? <td colSpan={4} className="muted">Reading…</td> : r.state === "error" ? <td colSpan={4} className="error">{r.error}</td> : (
                    <>
                      <td>
                        <select aria-label="Pay to" value={r.payee ?? ""} onChange={(e) => patch(r.id, { payee: e.target.value === "" ? null : Number(e.target.value), include: e.target.value !== "" && !held(r) })}>
                          <option value="">Not matched</option>
                          {payees.map((p, i) => <option key={p.address} value={i}>{p.name}</option>)}
                        </select>
                      </td>
                      <td className="num"><input className="amt-in" inputMode="decimal" aria-label="Amount" value={r.amount} onChange={(e) => patch(r.id, { amount: e.target.value })} /></td>
                      <td><input aria-label="Invoice number" maxLength={140} value={r.ref} onChange={(e) => patch(r.id, { ref: e.target.value })} /></td>
                      <td className="wrap">
                        {held(r) && <Pill tone="bad">Held</Pill>}
                        {dupInBatch(r) && <span className="flag stop">Same invoice number as another row in this batch.</span>}
                        {r.result?.flags.map((f, i) => <span key={i} className={`flag ${f.level}`}>{f.text}</span>)}
                        {r.result && r.result.flags.length === 0 && <Pill tone="good">Looks fine</Pill>}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.some(held) && <p className="muted small">Held invoices cannot be filed from here. Confirm them with the vendor by a channel you already trust; a vendor can file its own through your invoice link.</p>}
      {rows.length > 0 && (
        <div className="sign-bar">
          <div>
            <p>{ready.length} of {rows.length} ticked: {money(bad ? 0n : total)}</p>
            <p className="mono">Signs vault.fileMany: for approved payees only, each checked again by the vault</p>
          </div>
          <div className="head-actions">
            <button className="btn ghost" onClick={() => setRows([])} disabled={busy}>Clear</button>
            <button className="btn" disabled={busy || !isOwner || ready.length === 0 || !!bad} onClick={() => void file().catch((e) => toast(explainError(e), "bad"))}>{busy ? "Signing…" : `File ${ready.length} invoice${ready.length === 1 ? "" : "s"}`}</button>
          </div>
        </div>
      )}
      {bad && <p className="error small">{bad}</p>}
    </Card>
  );
}
