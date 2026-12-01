import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { PAGES, Sidebar } from "./components.tsx";
import { configuredVault, NET_LABEL } from "./config.ts";
import { AppProvider, useApp } from "./state.tsx";
import Docs from "./pages/Docs.tsx";
import Landing from "./pages/Landing.tsx";
import Overview from "./pages/Overview.tsx";
import Invoices from "./pages/Invoices.tsx";
import Payees from "./pages/Payees.tsx";
import Recurring from "./pages/Recurring.tsx";
import Activity from "./pages/Activity.tsx";
import Rules from "./pages/Rules.tsx";
import Vault from "./pages/Vault.tsx";
import Start from "./pages/Start.tsx";
import Send from "./pages/Send.tsx";

function useRoute(): string {
  const read = () => window.location.hash.replace(/^#\/?/, "").split("?")[0];
  const [r, setR] = useState(read);
  useEffect(() => {
    const on = () => {
      setR(read());
      // In-page anchors on the landing page (#how, #line) glide to their section.
      const target = document.getElementById(window.location.hash.slice(1));
      if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
      else window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return r;
}

function Dashboard({ page }: { page: string }) {
  const { data, error, msg, reload } = useApp();
  if (!data) {
    return (
      <div className="loading">
        <p className="wordmark">WEIR</p>
        {error ? (
          <>
            <p>Couldn't read the vault at <span className="mono">{configuredVault()}</span>: {error}</p>
            <button className="btn ghost" onClick={() => void reload()}>Try again</button>
          </>
        ) : <p className="muted">Reading the vault on {NET_LABEL}…</p>}
      </div>
    );
  }
  const known = PAGES.some(([id]) => id === page) ? page : "overview";
  return (
    <div className="app">
      <Sidebar page={known} />
      <main className="main">
        {!data.live && <div className="banner warn">Demo company: nothing here is on chain. Open <code>#/app/overview?vault=0x…</code> to see a live vault on {NET_LABEL}.</div>}
        {error && <div className="banner warn">Last refresh failed: {error}</div>}
        <div key={known} className="page-in">
          {known === "overview" && <Overview />}
          {known === "invoices" && <Invoices />}
          {known === "payees" && <Payees />}
          {known === "recurring" && <Recurring />}
          {known === "activity" && <Activity />}
          {known === "rules" && <Rules />}
          {known === "vault" && <Vault />}
        </div>
      </main>
      {msg && <div key={msg.text} className={`toast ${msg.tone}`} role="status">{msg.text}</div>}
    </div>
  );
}

/** A soft ripple from the pointer on anything clickable, so a press visibly lands. */
const PRESSABLE = ".btn, .nav a, .seg button, .queue button.q, .running button, .needs .item, .link-btn, .q-like, .chip";
function useRipples() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const on = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest<HTMLElement>(PRESSABLE);
      if (!el || (el as HTMLButtonElement).disabled) return;
      const r = el.getBoundingClientRect();
      const size = Math.max(r.width, r.height) * 2;
      const dot = document.createElement("span");
      dot.className = "ripple";
      dot.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - r.left - size / 2}px;top:${e.clientY - r.top - size / 2}px`;
      el.appendChild(dot);
      dot.addEventListener("animationend", () => dot.remove());
    };
    document.addEventListener("pointerdown", on);
    return () => document.removeEventListener("pointerdown", on);
  }, []);
}

function Root() {
  useRipples();
  const route = useRoute();
  if (route === "start") return <Start />;
  if (route === "docs") return <Docs />;
  if (route.startsWith("send/")) return <Send vault={route.split("/")[1] ?? ""} />;
  if (!route.startsWith("app")) return <Landing />;
  return (
    <AppProvider>
      <Dashboard page={route.split("/")[1] ?? "overview"} />
    </AppProvider>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
