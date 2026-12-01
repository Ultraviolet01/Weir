// Email notices for a vault's owner. The owner types an email and signs with the vault's wallet to confirm it.
import type { Address } from "viem";
import { signText } from "./chain.ts";

const env: Record<string, string | undefined> = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
/** The notifier service (see notifier/). Notices are sent from its Gmail account to the email the owner typed. */
export const NOTIFY_URL = env.VITE_NOTIFY_URL ?? "https://notifier-production-99c15b3e.up.railway.app";

/** Turns notices on or off for an email, signed by the owner's wallet. Throws with the notifier's reason if refused. */
export async function setNotices(account: Address, vault: Address, email: string, on: boolean): Promise<void> {
  const action = on ? "on" : "off";
  const ts = Math.floor(Date.now() / 1000);
  const message = `Weir notices ${action}\nVault: ${vault}\nEmail: ${email}\nIssued: ${ts}`;
  const sig = await signText(account, message);
  const r = await fetch(`${NOTIFY_URL}/${on ? "subscribe" : "unsubscribe"}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ vault, email, ts, sig }),
  });
  const body = (await r.json().catch(() => ({}))) as { error?: string };
  if (!r.ok) throw new Error(body.error ?? `The notice service answered ${r.status}`);
}
