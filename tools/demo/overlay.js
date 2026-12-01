(() => {
  if (window.__wvInit) return;
  window.__wvInit = true;
  const css = `
  .wv-layer{position:fixed;inset:0;pointer-events:none;z-index:2147483000;font-family:"Hanken Grotesk",system-ui,-apple-system,"Segoe UI",sans-serif;overflow:hidden}
  .wv-cursor,.wv-ring,.wv-card,.wv-cap,.wv-chip,.wv-hash{pointer-events:none!important}
  .wv-cursor{position:fixed;left:0;top:0;width:26px;height:26px;transform:translate(1100px,640px);transition:transform .05s linear;z-index:2147483600;filter:drop-shadow(0 3px 5px rgba(0,0,0,.35))}
  .wv-ring{position:fixed;width:12px;height:12px;border-radius:50%;border:3px solid #1f8a8a;margin:-6px 0 0 -6px;animation:wvring .55s ease-out forwards;z-index:2147483500}
  @keyframes wvring{from{transform:scale(.6);opacity:.95}to{transform:scale(4.4);opacity:0}}

  .wv-cap{position:fixed;left:50%;bottom:42px;transform:translateX(-50%);max-width:min(1000px,88vw);background:rgba(11,38,48,.94);color:#fff;border-radius:18px;padding:15px 28px;font-size:24px;font-weight:600;line-height:1.3;text-align:center;box-shadow:0 14px 40px rgba(0,0,0,.35);animation:wvcapin .5s cubic-bezier(.2,.9,.25,1.15) both}
  .wv-cap.out{animation:wvcapout .35s ease-in forwards}
  .wv-cap b{color:#7fe3d4;font-weight:700}
  .wv-cap .w{display:inline-block;opacity:0;transform:translateY(10px);animation:wvword .42s cubic-bezier(.2,.9,.3,1) forwards}
  @keyframes wvcapin{from{opacity:0;transform:translateX(-50%) translateY(26px) scale(.94)}to{opacity:1;transform:translateX(-50%) translateY(0) scale(1)}}
  @keyframes wvcapout{to{opacity:0;transform:translateX(-50%) translateY(14px) scale(.97)}}
  @keyframes wvword{to{opacity:1;transform:none}}

  .wv-chip{position:fixed;left:26px;top:22px;display:flex;align-items:center;gap:12px;background:rgba(255,255,255,.96);color:#0b2630;border-radius:999px;padding:9px 20px 9px 10px;font-size:18px;font-weight:700;box-shadow:0 8px 26px rgba(0,0,0,.22);animation:wvchip .6s cubic-bezier(.2,.9,.25,1.1) both}
  .wv-chip.out{animation:wvchipout .3s ease-in forwards}
  .wv-chip i{font-style:normal;display:grid;place-items:center;width:32px;height:32px;border-radius:50%;background:#c78a1d;color:#fff;font-size:16px}
  @keyframes wvchip{from{opacity:0;transform:translateX(-40px)}to{opacity:1;transform:none}}
  @keyframes wvchipout{to{opacity:0;transform:translateX(-30px)}}

  .wv-hash{position:fixed;right:26px;bottom:34px;display:flex;align-items:center;gap:12px;background:rgba(11,38,48,.95);color:#fff;border-radius:14px;padding:11px 18px;font-size:16px;box-shadow:0 10px 30px rgba(0,0,0,.3);animation:wvhash .5s cubic-bezier(.2,.9,.25,1.1) both}
  .wv-hash.out{animation:wvhashout .35s ease-in forwards}
  .wv-hash .dot{width:11px;height:11px;border-radius:50%;background:#4be0b1;box-shadow:0 0 0 0 rgba(75,224,177,.7);animation:wvpulse 1.2s infinite}
  .wv-hash code{font-family:"Geist Mono",ui-monospace,Menlo,monospace;color:#7fe3d4}
  .wv-hash small{opacity:.7;display:block;font-size:12px;letter-spacing:.04em}
  @keyframes wvhash{from{opacity:0;transform:translateX(50px)}to{opacity:1;transform:none}}
  @keyframes wvhashout{to{opacity:0;transform:translateX(40px)}}
  @keyframes wvpulse{70%{box-shadow:0 0 0 12px rgba(75,224,177,0)}100%{box-shadow:0 0 0 0 rgba(75,224,177,0)}}

  .wv-card{position:fixed;z-index:2147482000;inset:0;display:grid;place-items:center;background:radial-gradient(1200px 700px at 30% 20%,#14515e 0%,#0b2630 60%,#071a21 100%);color:#fff;text-align:center;animation:wvcardin .6s ease both;overflow:hidden}
  .wv-card.out{animation:wvcardout .5s ease forwards}
  .wv-card .inner{position:relative;z-index:2;max-width:1000px;padding:0 40px}
  .wv-card .k{font-size:17px;letter-spacing:.34em;text-transform:uppercase;color:#7fe3d4;opacity:0;animation:wvfade .6s .15s ease forwards}
  .wv-card h1{font:600 76px/1.06 Fraunces,Georgia,serif;margin:18px 0 8px}
  .wv-card h1 .w{display:inline-block;opacity:0;transform:translateY(46px) rotate(2deg);animation:wvrise .8s cubic-bezier(.2,.9,.25,1.05) forwards;margin:0 .12em}
  .wv-card p{font-size:26px;line-height:1.4;color:#cfe9ee;margin:10px auto 0;opacity:0;animation:wvfade .8s .9s ease forwards;max-width:880px}
  .wv-card .mono{font:500 22px/1.7 "Geist Mono",ui-monospace,Menlo,monospace;text-align:left;background:rgba(0,0,0,.35);border:1px solid rgba(127,227,212,.35);border-radius:16px;padding:22px 30px;display:inline-block;margin-top:22px;opacity:0;animation:wvfade .6s .5s ease forwards}
  .wv-card .mono .l{display:block;opacity:0;animation:wvfade .4s ease forwards}
  .wv-card .mono .bad{color:#ff8f7d}.wv-card .mono .good{color:#7fe3d4}
  .wv-card .waves{position:absolute;left:0;right:0;bottom:0;height:200px;z-index:1;opacity:.85}
  .wv-card .waves svg{position:absolute;left:0;bottom:0;width:200%;height:100%;animation:wvwave 9s linear infinite}
  .wv-card .waves svg.b{animation-duration:14s;opacity:.55;bottom:-14px}
  .wv-card .weir{position:absolute;right:15%;bottom:0;width:26px;height:150px;background:#06161c;border-radius:8px 8px 0 0;z-index:1}
  .wv-card .spin{width:92px;height:92px;margin:0 auto 18px;border-radius:50%;border:6px solid rgba(127,227,212,.2);border-top-color:#7fe3d4;animation:wvspin 1s linear infinite}
  .wv-card .bar{height:8px;width:560px;max-width:80vw;margin:26px auto 0;background:rgba(255,255,255,.15);border-radius:99px;overflow:hidden}
  .wv-card .bar i{display:block;height:100%;width:0;background:linear-gradient(90deg,#4be0b1,#7fe3d4);animation:wvbar var(--dur,8s) linear forwards}
  @keyframes wvbar{to{width:100%}}
  @keyframes wvspin{to{transform:rotate(360deg)}}
  @keyframes wvwave{to{transform:translateX(-50%)}}
  @keyframes wvcardin{from{opacity:0}to{opacity:1}}
  @keyframes wvcardout{to{opacity:0}}
  @keyframes wvfade{to{opacity:1}}
  @keyframes wvrise{to{opacity:1;transform:none}}
  `;
  const wave = (cls, fill) => `<svg class="${cls}" viewBox="0 0 2400 200" preserveAspectRatio="none"><path fill="${fill}" d="M0 90 Q150 40 300 90 T600 90 T900 90 T1200 90 T1500 90 T1800 90 T2100 90 T2400 90 V200 H0Z"/></svg>`;
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  const words = (s, step = 45, base = 0) => String(s).split(/\s+/).map((w, i) => `<span class="w" style="animation-delay:${base + i * step}ms">${w}</span>`).join(" ");
  let layer, cursor, cap, chip, hash, card;

  const mount = () => {
    const st = document.createElement("style"); st.textContent = css; document.documentElement.appendChild(st);
    layer = document.createElement("div"); layer.className = "wv-layer"; document.documentElement.appendChild(layer);
    cursor = document.createElement("div"); cursor.className = "wv-cursor";
    cursor.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26"><path d="M3 2l7.6 19 2.6-7.6L21 10.8z" fill="#fff" stroke="#0b2630" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    document.documentElement.appendChild(cursor);
    window.addEventListener("mousemove", (e) => { cursor.style.transform = `translate(${e.clientX - 3}px,${e.clientY - 2}px)`; }, true);
    window.addEventListener("mousedown", (e) => {
      const r = document.createElement("div"); r.className = "wv-ring"; r.style.left = e.clientX + "px"; r.style.top = e.clientY + "px";
      document.documentElement.appendChild(r); setTimeout(() => r.remove(), 700);
    }, true);
  };
  if (document.documentElement) mount(); else document.addEventListener("DOMContentLoaded", mount);

  const drop = (el, ms = 350) => { if (!el) return; el.classList.add("out"); setTimeout(() => el.remove(), ms); };

  window.__cap = (html) => {
    drop(cap); cap = document.createElement("div"); cap.className = "wv-cap";
    // **bold** markup becomes <b>, every word rises in turn
    const parts = String(html).split(/\*\*/);
    let i = 0, out = "";
    parts.forEach((p, idx) => { p.split(/\s+/).filter(Boolean).forEach((w) => { const span = `<span class="w" style="animation-delay:${i * 42}ms">${esc(w)}</span>`; out += (idx % 2 ? `<b>${span}</b>` : span) + " "; i++; }); });
    cap.innerHTML = out; layer.appendChild(cap);
  };
  window.__capOff = () => { drop(cap); cap = null; };
  window.__chapter = (n, title) => {
    drop(chip); chip = document.createElement("div"); chip.className = "wv-chip";
    chip.innerHTML = `<i>${n}</i>${esc(title)}`; layer.appendChild(chip);
  };
  window.__chapterOff = () => { drop(chip); chip = null; };
  window.__hash = (h, label) => {
    drop(hash); hash = document.createElement("div"); hash.className = "wv-hash";
    hash.innerHTML = `<span class="dot"></span><div><small>${esc(label)} · CONFIRMED ON UNICHAIN SEPOLIA</small><code>${esc(h.slice(0, 12))}…${esc(h.slice(-8))}</code></div>`;
    layer.appendChild(hash); const mine = hash; setTimeout(() => { if (hash === mine) { drop(hash); hash = null; } }, 4200);
  };
  window.__card = ({ kicker = "", title = "", sub = "", lines = null, wait = null, weir = true }) => {
    drop(card, 500);
    card = document.createElement("div"); card.className = "wv-card";
    let inner = "";
    if (wait) inner += `<div class="spin"></div>`;
    if (kicker) inner += `<div class="k">${esc(kicker)}</div>`;
    if (title) inner += `<h1>${words(title, 90, 250)}</h1>`;
    if (sub) inner += `<p>${esc(sub)}</p>`;
    if (lines) inner += `<div class="mono">${lines.map((l, i) => `<span class="l ${l.cls || ""}" style="animation-delay:${700 + i * 450}ms">${esc(l.t)}</span>`).join("")}</div>`;
    if (wait) inner += `<div class="bar" style="--dur:${wait}s"><i></i></div>`;
    card.innerHTML = `<div class="waves">${wave("", "#1f8a8a")}${wave("b", "#2fb5ab")}</div>${weir ? '<div class="weir"></div>' : ""}<div class="inner">${inner}</div>`;
    document.documentElement.appendChild(card);
  };
  window.__cardOff = () => { drop(card, 500); card = null; };
})();
