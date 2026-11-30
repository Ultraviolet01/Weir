import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { addrUrl, NET, NET_LABEL, reactiveUrl, txUrl } from "./config.ts";
import { shortAddr, waiting as waitingOf, type Tone } from "./model.ts";
import { useApp } from "./state.tsx";

export const PAGES = [
  ["overview", "Overview", "grid"],
  ["invoices", "Invoices", "inbox"],
  ["payees", "Payees", "person"],
  ["recurring", "Recurring", "doc"],
  ["activity", "Activity", "list"],
  ["rules", "Rules", "sliders"],
  ["vault", "Vault", "wallet"],
] as const;
export type Page = (typeof PAGES)[number][0];

export function href(page: string, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams(window.location.hash.split("?")[1] ?? "");
  for (const k of ["payee", "amount", "due", "label", "interval"]) if (!(k in extra)) q.delete(k);
  for (const [k, v] of Object.entries(extra)) q.set(k, v);
  const qs = q.toString();
  return `#/app/${page}${qs ? `?${qs}` : ""}`;
}

const PATHS: Record<string, ReactNode> = {
  grid: <><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.5" /></>,
  inbox: <><path d="M3.5 13.5 6 5.5h12l2.5 8v5a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5z" /><path d="M3.5 13.5H9l1 2h4l1-2h5.5" /></>,
  doc: <><path d="M6 3.5h8l4 4v13H6z" /><path d="M14 3.5v4h4M9 12h6M9 15.5h6" /></>,
  mail: <><rect x="3.5" y="5.5" width="17" height="13" rx="1.5" /><path d="m4 6.5 8 6 8-6" /></>,
  list: <><path d="M9 6.5h11M9 12h11M9 17.5h11" /><circle cx="4.75" cy="6.5" r=".75" /><circle cx="4.75" cy="12" r=".75" /><circle cx="4.75" cy="17.5" r=".75" /></>,
  sliders: <><path d="M4 6.5h9M17 6.5h3M4 12h3M11 12h9M4 17.5h11M19 17.5h1" /><path d="M13 4.5v4M7 10v4M15 15.5v4" /></>,
  wallet: <><path d="M4 7.5V18a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 18v-9a1.5 1.5 0 0 0-1.5-1.5H5.5A1.5 1.5 0 0 1 4 6a1.5 1.5 0 0 1 1.5-1.5H16" /><path d="M15 12.5h5v3h-5a1.5 1.5 0 0 1 0-3z" /></>,
  pause: <><rect x="7" y="5" width="3" height="14" rx="1" /><rect x="14" y="5" width="3" height="14" rx="1" /></>,
  play: <path d="M8 5.5v13l10-6.5z" />,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  shield: <><path d="M12 3.5 5 6v5.5c0 4.2 3 7.6 7 9 4-1.4 7-4.8 7-9V6z" /><path d="m9 12 2.2 2.2L15.5 10" /></>,
  x: <path d="m6.5 6.5 11 11m0-11-11 11" />,
  person: <><circle cx="12" cy="8.5" r="3.5" /><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" /></>,
  arrow: <path d="M4 12h15m-5-5 5 5-5 5" />,
  weir: <><path d="M4 9.5h16" /><circle cx="12" cy="9.5" r="3.5" /><path d="M6 16c2 1.3 4 1.3 6 0s4-1.3 6 0" /></>,
};

export function Icon({ name, title }: { name: keyof typeof PATHS | string; title?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden={title ? undefined : true} role={title ? "img" : undefined}>
      {title && <title>{title}</title>}
      {PATHS[name]}
    </svg>
  );
}

function ago(ms: number): string {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return `${Math.round(s / 3600)} h ago`;
}

export function Sidebar({ page }: { page: string }) {
  const { data, account, connectWallet, isOwner, sign, busy } = useApp();
  const [, tick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => tick((x) => x + 1), 5000);
    return () => window.clearInterval(t);
  }, []);
  useEffect(() => {
    // On phones the nav is a scrolling row: bring the current page's tab into view.
    const nav = document.querySelector<HTMLElement>(".sidebar .nav");
    const cur = nav?.querySelector<HTMLElement>('a[aria-current="page"]');
    if (nav && cur && nav.scrollWidth > nav.clientWidth) {
      const n = nav.getBoundingClientRect();
      const c = cur.getBoundingClientRect();
      nav.scrollTo({ left: nav.scrollLeft + c.left - n.left - (n.width - c.width) / 2, behavior: "smooth" });
    }
  }, [page]);
  if (!data) return null;
  const waiting = waitingOf(data).length;
  const running = !data.paused;
  return (
    <nav className="sidebar" aria-label="Dashboard">
      <div className="sidebar-top"><a className="wordmark" href="#/">WEIR</a><ThemeToggle /></div>
      <div className="company">
        <div className="company-top"><b>{data.name}</b><span className="tag">{NET === "testnet" ? "Testnet" : "Local"}</span></div>
        <span className="mono">{shortAddr(data.vault)} on {NET_LABEL}</span>
      </div>
      <ul className="nav">
        <Glider as="li" selector='a[aria-current="page"]' />
        {PAGES.map(([id, label, icon]) => (
          <li key={id}>
            <a href={href(id)} aria-current={page === id ? "page" : undefined}>
              <Icon name={icon} />
              {label}
              {id === "invoices" && waiting > 0 && <span key={waiting} className="badge" aria-label={`${waiting} waiting`}>{waiting}</span>}
            </a>
          </li>
        ))}
      </ul>
      <div className="running">
        <p><span className={`dot ${running ? "live " : ""}${data.paused ? "bad" : running ? "" : "warn"}`} />{data.paused ? "Payments are paused" : "Reactive is watching"}</p>
        <p className="sub">Checked {ago(data.readAt)}{reactiveUrl() && <> · <a href={reactiveUrl()} target="_blank" rel="noreferrer">Reactscan ↗</a></>}</p>
        {data.paused
          ? <button disabled={busy || !isOwner} onClick={() => void sign("Resume payments", { fn: "setPaused", args: [false] })}><Icon name="play" />Resume payments</button>
          : <button disabled={busy || !isOwner} onClick={() => void sign("Pause all payments", { fn: "setPaused", args: [true] })}><Icon name="pause" />Pause all payments</button>}
      </div>
      <div className="wallet-line">
        {account ? (
          <><span className="mono">{shortAddr(account)}</span><span className={`pill nodot ${isOwner ? "ok" : "plain"}`}>{isOwner ? "Owner" : "Viewer"}</span></>
        ) : (
          <button className="btn ghost block" onClick={() => void connectWallet()}>Connect wallet</button>
        )}
      </div>
    </nav>
  );
}

/**
 * A highlight that slides to whichever child matches `selector` (the current
 * sidebar link, the selected tab), so switching moves it instead of jumping.
 * Drop it inside a positioned container; it follows attribute changes itself.
 */
export function Glider({ selector, as = "span", className }: { selector: string; as?: "span" | "li"; className?: string }) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const box = el?.parentElement;
    if (!el || !box) return;
    let first = true;
    const place = () => {
      const t = box.querySelector<HTMLElement>(selector);
      if (!t) { el.style.opacity = "0"; first = true; return; }
      const b = box.getBoundingClientRect();
      const r = t.getBoundingClientRect();
      if (first) el.style.transition = "none";
      el.style.opacity = "1";
      el.style.width = `${r.width}px`;
      el.style.height = `${r.height}px`;
      el.style.transform = `translate(${r.left - b.left - box.clientLeft + box.scrollLeft}px, ${r.top - b.top - box.clientTop + box.scrollTop}px)`;
      if (first) { void el.offsetWidth; el.style.transition = ""; first = false; }
    };
    place();
    const mo = new MutationObserver(place);
    mo.observe(box, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-current", "aria-selected"] });
    const ro = new ResizeObserver(place);
    ro.observe(box);
    window.addEventListener("resize", place);
    void document.fonts?.ready.then(place);
    return () => { mo.disconnect(); ro.disconnect(); window.removeEventListener("resize", place); };
  }, [selector]);
  const Tag = as;
  return <Tag ref={ref as never} className={`glider${className ? ` ${className}` : ""}`} aria-hidden="true" role={as === "li" ? "presentation" : undefined} />;
}

type Theme = "light" | "dark";
const systemTheme = (): Theme => (window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light");
const chosenTheme = (): Theme | undefined => {
  const t = document.documentElement.getAttribute("data-theme");
  return t === "light" || t === "dark" ? t : undefined;
};

/** Light or dark by hand. Until someone chooses, the device setting decides (and keeps deciding as it changes). */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(() => chosenTheme() ?? systemTheme());
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    const follow = () => { if (!chosenTheme()) setTheme(systemTheme()); };
    mq?.addEventListener("change", follow);
    return () => mq?.removeEventListener("change", follow);
  }, []);
  function flip() {
    const next: Theme = theme === "dark" ? "light" : "dark";
    const root = document.documentElement;
    root.classList.add("theme-switching");
    root.setAttribute("data-theme", next);
    try { localStorage.setItem("weir-theme", next); } catch { /* storage off: this visit only */ }
    setTheme(next);
    window.setTimeout(() => root.classList.remove("theme-switching"), 400);
  }
  const label = theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
  return (
    <button type="button" className={`theme-btn${theme === "dark" ? " dark" : ""}`} onClick={flip} aria-label={label} title={label}>
      <svg className="sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4" /></svg>
      <svg className="moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" /></svg>
    </button>
  );
}

export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children && <div className="head-actions">{children}</div>}
    </header>
  );
}

export function Card({ title, sub, children, action, variant, className }: { title?: ReactNode; sub?: ReactNode; children: ReactNode; action?: ReactNode; variant?: "brass" | "deep" | "flush"; className?: string }) {
  return (
    <section className={`card${variant ? ` ${variant}` : ""}${className ? ` ${className}` : ""}`}>
      {(title || action) && (
        <header>
          <div>{title && <h2>{title}</h2>}{sub && <p className="sub">{sub}</p>}</div>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

export function Pill({ tone, children, title }: { tone: Tone; children: ReactNode; title?: string }) {
  return <span className={`pill ${tone}`} title={title}>{children}</span>;
}

export function Amount({ value, unit, size }: { value: string; unit?: string; size?: "md" | "sm" }) {
  return <p className={`big${size ? ` ${size}` : ""}`}>{value}{unit && <span className="unit">{unit}</span>}</p>;
}

export function Proof({ hash, children }: { hash: string; children?: ReactNode }) {
  const url = txUrl(hash);
  const label = children ?? shortAddr(hash);
  return url ? <a className="proof" href={url} target="_blank" rel="noreferrer">{label} ↗</a> : <span className="proof" title={hash}>{label}</span>;
}

export function Addr({ a }: { a: string }) {
  const url = addrUrl(a);
  return url ? <a className="mono" href={url} target="_blank" rel="noreferrer" title={a}>{shortAddr(a)}</a> : <span className="mono" title={a}>{shortAddr(a)}</span>;
}

export function OwnerNote() {
  const { isOwner, account, data } = useApp();
  if (!data?.live || isOwner) return null;
  return <p className="note-line">{account ? "This wallet is not the vault's owner: you can look, not sign." : "Connect the owner's wallet to sign."}</p>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

export function relTime(unix?: number): string {
  if (!unix) return "";
  const s = Math.floor(Date.now() / 1000) - unix;
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

export function shortTime(unix?: number): string {
  if (!unix) return "";
  return new Date(unix * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function shortDate(unix: bigint | number): string {
  return new Date(Number(unix) * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}
