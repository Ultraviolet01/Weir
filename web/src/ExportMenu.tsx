import { useEffect, useRef, useState } from "react";
import { toCsv } from "./model.ts";
import type { Range } from "./report.ts";
import { useApp } from "./state.tsx";

type Preset = "all" | "30d" | "month" | "last-month" | "custom";
const PRESETS: [Preset, string][] = [["all", "All time"], ["30d", "Last 30 days"], ["month", "This month"], ["last-month", "Last month"], ["custom", "Custom"]];

const iso = (d: Date) => d.toISOString().slice(0, 10);

function presetDates(p: Preset): { from: string; to: string } {
  const now = new Date();
  const y = now.getUTCFullYear(), m = now.getUTCMonth();
  if (p === "30d") return { from: iso(new Date(Date.now() - 29 * 86_400_000)), to: iso(now) };
  if (p === "month") return { from: iso(new Date(Date.UTC(y, m, 1))), to: iso(now) };
  if (p === "last-month") return { from: iso(new Date(Date.UTC(y, m - 1, 1))), to: iso(new Date(Date.UTC(y, m, 0))) };
  return { from: "", to: "" };
}

function toRange(from: string, to: string): Range {
  return { from: from ? Date.parse(`${from}T00:00:00Z`) / 1000 : null, to: to ? Date.parse(`${to}T23:59:59Z`) / 1000 : null };
}

/** "Export to Excel": a treasury report for a period, as an .xlsx workbook. */
export function ExportMenu({ align = "right" }: { align?: "left" | "right" }) {
  const { data, toast } = useApp();
  const [open, setOpen] = useState(false);
  const [preset, setPreset] = useState<Preset>("all");
  const [{ from, to }, setDates] = useState({ from: "", to: "" });
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);

  if (!data) return null;
  const bad = Boolean(from && to && from > to);
  const pick = (p: Preset) => { setPreset(p); if (p !== "custom") setDates(presetDates(p)); };

  const excel = async () => {
    setBusy(true);
    try {
      const mod = await import("./exportReport.ts").catch(() => {
        // A newer build was published while this page was open.
        window.location.reload();
        return null;
      });
      if (!mod) return;
      await mod.downloadReport(data, toRange(from, to));
      setOpen(false);
      toast("Treasury report downloaded");
    } catch (e) {
      toast(`Could not build the report: ${(e as Error).message}`, "bad");
    } finally {
      setBusy(false);
    }
  };

  const csv = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([toCsv(data)], { type: "text/csv" }));
    a.download = `weir-${data.vault.slice(0, 8)}-activity.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <div className="xp" ref={box}>
      <button className="btn ghost" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((o) => !o)}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="4" y="3.5" width="16" height="17" rx="2" /><path d="M4 9h16M4 14.5h16M10 9v11.5" />
        </svg>
        Export to Excel
      </button>
      {open && (
        <div className={`xp-menu ${align}`} role="dialog" aria-label="Export to Excel">
          <p className="xp-title">Treasury report (.xlsx)</p>
          <p className="muted small">Summary, activity, bills with each payee's Self status, the next 30 days, approvals, rule changes and wallets, with explorer links.</p>
          <div className="xp-presets" role="radiogroup" aria-label="Period">
            {PRESETS.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={preset === k} className={`chip${preset === k ? " on" : ""}`} onClick={() => pick(k)}>{l}</button>)}
          </div>
          {preset === "custom" && (
            <div className="xp-dates">
              <label>From <input type="date" value={from} onChange={(e) => setDates({ from: e.target.value, to })} /></label>
              <label>To <input type="date" value={to} onChange={(e) => setDates({ from, to: e.target.value })} /></label>
            </div>
          )}
          {bad && <p className="error small">The start date is after the end date.</p>}
          <button className="btn block" disabled={busy || bad} onClick={() => void excel()}>{busy ? "Building…" : "Download .xlsx"}</button>
          <button type="button" className="link-btn small xp-csv" onClick={csv}>Or the raw event log as CSV</button>
        </div>
      )}
    </div>
  );
}
