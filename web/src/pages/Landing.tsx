import { useEffect } from "react";
import { ThemeToggle } from "../components.tsx";
import Water from "./Water.tsx";

const GITHUB = "https://github.com/Ultraviolet01/Weir";

/** Sections rise into view as they scroll in. */
function useReveal() {
  useEffect(() => {
    const els = Array.from(document.querySelectorAll<HTMLElement>(".reveal"));
    if (!("IntersectionObserver" in window)) { els.forEach((e) => e.classList.add("in")); return; }
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); }
    }, { threshold: 0.15 });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, []);
}

export default function Landing() {
  useReveal();
  return (
    <div>
      <header className="land-nav">
        <a className="wordmark" href="#/">WEIR</a>
        <nav>
          <a href="#how">How it works</a>
          <a href="#line">Security</a>
          <a href="#/docs">Docs</a>
          <a href={GITHUB}>GitHub</a>
          <ThemeToggle />
          <a className="btn ghost pill-btn" href="#/start">Get started</a>
        </nav>
      </header>

      <section className="wrap hero">
        <h1>Pays your bills.<br />Only the ones you trust.</h1>
        <p>Vendors you approve file invoices straight to your company's vault. A contract on Reactive Network sees each one and pays it, about two seconds after it is filed, if it is under your line. Anything bigger waits for you, and wallets you never approved cannot file at all. No bot, no server, nothing to run.</p>
        <div className="head-actions">
          <a className="btn pill-btn" href="#/start">Get started</a>
          <a className="btn ghost pill-btn" href="#/app/overview">See the demo</a>
        </div>
      </section>

      <section className="scene reveal" aria-label="Paying Northwind Hosting, 4 USDC: an approved payee, under the line, so Reactive pays it alone">
        <div className="caption"><b>Paying Northwind Hosting, 4 USDC</b><span>An approved payee, under the line, so Reactive pays it alone</span></div>
        <Water fallback={<Scene />} />
      </section>

      <section id="how" className="wrap steps reveal">
        <h2>How it works</h2>
        <div className="three">
          <div><div className="n">1</div><h3>Set the line</h3><p>Create your vault, approve your vendors and set what one payment and one day may be. Only your wallet can change them.</p></div>
          <div><div className="n">2</div><h3>Reactive pays on time</h3><p>A vendor files an invoice from your link, or you drop in their PDF or photo and Claude reads it for you to check. Reactive Network sees the event and calls your vault back to pay it, checked again on the way. Recurring bills run on Reactive's clock.</p></div>
          <div><div className="n">3</div><h3>You sign the rest</h3><p>A bill over your line waits for you, with the reason attached: pay it, or tell Reactive "pay it on Friday" or "pay it as soon as we can cover it and keep our reserve". Past the daily cap or short of cash, it pays itself later, no one signing.</p></div>
        </div>
        <p className="steps-more"><a href="#/docs">Read how it works in full</a></p>
      </section>

      <section id="line" className="dark-band reveal">
        <div className="wrap">
          <div>
            <h2>It can't pay a stranger</h2>
            <p>Not "won't". Can't. The only thing Reactive can do is call your vault back, and only Weir's reactive contract, through Reactive's own proxy, is let in. Even then the vault checks the payee, your line and the daily cap before any money moves.</p>
          </div>
          <div>
            <p className="perm-h">What Reactive can call on your vault</p>
            <ul className="perm">
              <li><code>settle(invoice)</code><span className="allowed">Allowed</span></li>
              <li><code>runDue()</code><span className="allowed">Allowed</span></li>
              <li><code>setPayee</code><span className="owner">Owner only</span></li>
              <li><code>release</code><span className="owner">Owner only</span></li>
              <li><code>withdraw</code><span className="never">Never</span></li>
            </ul>
          </div>
        </div>
      </section>

      <section className="cta-band reveal">
        <div className="wrap">
          <h2>Give your treasury a weir</h2>
          <div className="head-actions" style={{ justifyContent: "flex-start" }}>
            <a className="btn pill-btn" href="#/start">Get started</a>
            <a className="btn ghost pill-btn" href="#/app/overview">See the demo</a>
          </div>
        </div>
      </section>

      <footer className="land-foot"><a href={GITHUB}>Source on GitHub</a></footer>
    </div>
  );
}

/** A weir: the vault's water held at your line; only what clears it flows on. */
function Scene() {
  const W = 1440;
  const waves = (y: number, off: number, color: string) =>
    Array.from({ length: 13 }, (_, i) => <path key={`${y}-${i}`} d={`M ${i * 120 + off} ${y} q 15 -7 30 0`} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" />);
  return (
    <svg viewBox={`0 0 ${W} 640`} role="img" aria-hidden="true">
      {/* sky grid */}
      {Array.from({ length: 12 }, (_, i) => <line key={`v${i}`} x1={i * 120 + 120} x2={i * 120 + 120} y1="0" y2="360" stroke="var(--sky-line)" />)}
      {[120, 240].map((y) => <line key={`h${y}`} x1="0" x2={W} y1={y} y2={y} stroke="var(--sky-line)" />)}

      {/* compass */}
      <g transform="translate(1290 110)" stroke="var(--faint)" fill="none" opacity="0.9">
        <circle r="46" /><circle r="34" />
        <path d="M0 -60 V60 M-60 0 H60" />
        <path d="M0 -40 L7 0 L0 6 L-7 0 Z" fill="var(--brass)" stroke="none" />
        <path d="M0 40 L7 0 L0 -6 L-7 0 Z" fill="var(--faint)" stroke="none" />
        <text y="-66" textAnchor="middle" fontSize="15" fill="var(--ink)" stroke="none" fontFamily="var(--serif)">N</text>
      </g>

      {/* upstream: the vault, held at your line */}
      <rect x="0" y="330" width="790" height="310" fill="var(--sea)" />
      <line x1="0" x2="790" y1="330" y2="330" stroke="var(--sea-edge)" strokeWidth="2" />
      <g className="drift">{waves(372, 20, "var(--surface)")}</g>
      <g className="drift slow">{waves(440, 70, "var(--surface)")}</g>

      {/* downstream, lower */}
      <rect x="790" y="470" width={W - 790} height="170" fill="var(--sea)" opacity="0.85" />
      <line x1="900" x2={W} y1="470" y2="470" stroke="var(--sea-edge)" strokeWidth="2" />

      {/* the weir: a concrete crest the water must clear */}
      <path d="M 770 640 L 770 338 Q 770 326 782 326 L 840 326 Q 852 326 856 338 L 930 640 Z" fill="var(--deep)" />
      <path d="M 776 640 L 776 346" stroke="#1d4a57" strokeWidth="2" />
      <text x="808" y="420" textAnchor="middle" fill="#ffffff" fontFamily="var(--serif)" fontSize="22" fontWeight="600" letterSpacing="4" transform="rotate(90 808 420)">WEIR</text>

      {/* the flow over the crest, only what passed the checks */}
      <path d="M 790 330 C 840 326, 852 340, 870 380 C 885 420, 900 455, 940 470 L 1000 470 C 940 455, 915 420, 896 376 C 880 340, 866 326, 830 322 Z" fill="var(--sea-edge)" opacity="0.75" />
      {[0, 1, 2].map((i) => <path key={i} className="flowline" style={{ animationDelay: `${i * 0.4}s` }} d={`M ${862 + i * 9} ${350 + i * 6} C ${874 + i * 9} ${390 + i * 6}, ${886 + i * 9} ${430}, ${920 + i * 12} ${462}`} fill="none" stroke="var(--surface)" strokeWidth="2" opacity="0.8" />)}
      <g className="drift">{waves(510, 940, "var(--surface)")}</g>
      <rect x="0" y="560" width={W} height="80" fill="var(--reflection)" opacity="0.25" />

      {/* gauge post and your line */}
      <g transform="translate(310 170)">
        <rect x="-4" y="0" width="8" height="300" fill="var(--deep)" />
        {Array.from({ length: 9 }, (_, i) => <line key={i} x1="4" x2={i % 2 ? 14 : 22} y1={30 + i * 30} y2={30 + i * 30} stroke="var(--deep)" strokeWidth="2" />)}
        <circle cx="0" cy="-10" r="6" fill="var(--brass)" />
      </g>
      <line x1="380" x2="770" y1="326" y2="326" stroke="var(--teal)" strokeWidth="5" />
      <g transform="translate(450 326)">
        <line x1="-26" x2="26" y1="0" y2="0" stroke="var(--brass)" strokeWidth="3" />
        <circle r="13" fill="none" stroke="var(--brass)" strokeWidth="3" />
      </g>
      <text x="478" y="312" fontFamily="var(--serif)" fontWeight="600" fontSize="19" fill="var(--ink)">Your line</text>
      <text x="572" y="312" fontSize="14" fill="var(--ink-2)">10 USDC per payment, approved payees only</text>

      {/* a bill riding the flow: an approved payee */}
      <g transform="translate(1060 432)"><g className="bob">
        <rect x="-62" y="-26" width="124" height="38" rx="8" fill="var(--surface)" stroke="var(--line-2)" />
        <circle cx="-40" cy="-7" r="9" fill="var(--teal-tint)" stroke="var(--teal)" strokeWidth="2" />
        <path d="M -44 -7 l 3 3 l 6 -6" fill="none" stroke="var(--teal)" strokeWidth="2" strokeLinecap="round" />
        <text x="-24" y="-2" fontSize="14" fill="var(--ink)">4 USDC</text>
      </g></g>

      {/* a held bill upstream: an unknown payee waits */}
      <g transform="translate(240 300)"><g className="bob slow">
        <rect x="-70" y="-22" width="140" height="36" rx="8" fill="var(--surface)" stroke="var(--brass-line)" />
        <circle cx="-48" cy="-4" r="8" fill="var(--brass-tint)" stroke="var(--brass)" strokeWidth="2" />
        <text x="-32" y="1" fontSize="14" fill="var(--brass-ink)">Waits for you</text>
      </g></g>
    </svg>
  );
}
