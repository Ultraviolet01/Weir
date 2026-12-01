import { useState } from "react";
import type { Address } from "viem";
import { askNote } from "./ai.ts";
import { useApp } from "./state.tsx";

/** "Ask Weir": a short plain-English note on one item, written by the AI from the vault's facts. Advice only. */
export function AiNote({ kind, data, label = "Ask Weir about this" }: { kind: "invoice" | "request"; data: Record<string, unknown>; label?: string }) {
  const { data: vd, account, connectWallet } = useApp();
  const [state, setState] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [text, setText] = useState("");
  if (!vd?.live) return null;
  async function go() {
    let a = account;
    if (!a) { await connectWallet(); return; }
    setState("loading");
    try { setText(await askNote(a as Address, vd!.vault, kind, data)); setState("done"); }
    catch (e) { setText((e as Error).message); setState("error"); }
  }
  return (
    <div className="ai-note">
      {state === "idle" && <button className="link-btn" onClick={() => void go()}>{label}</button>}
      {state === "loading" && <span className="muted small">Weir is looking…</span>}
      {state === "done" && <p><span className="tag">Advice</span> {text}<span className="faint small"> Written by AI from this vault's facts. Reactive pays by your rules, not by this note.</span></p>}
      {state === "error" && <p className="error small">{text} <button className="link-btn" onClick={() => setState("idle")}>Try again</button></p>}
    </div>
  );
}
