// The browser side of Weir's AI helpers. Files and facts go to /api/scan and /api/note, which only answer the
// vault's owner (a wallet signature), and whatever comes back is advice: the vault enforces the rules.
import { getAddress, type Address, type Hex } from "viem";
import { signText } from "./chain.ts";
import type { ScanResult } from "../api/_core.ts";

export type { ScanResult };
export interface PayeeRef { name: string; address: string }
export interface KnownRef { payee: string; ref: string }

const MAX_RAW = 3 * 1024 * 1024; // the function's request body limit is 4.5 MB, and base64 adds a third
export const ACCEPT = "application/pdf,image/png,image/jpeg,image/webp,image/gif,image/*";

const authMessage = (vault: string, ts: number) => `Weir AI access\nVault: ${getAddress(vault)}\nIssued: ${ts}`;
let cached: { vault: string; ts: number; sig: Hex } | undefined;

/** One signature covers a few minutes of AI requests. */
export async function aiAccess(account: Address, vault: Address): Promise<{ ts: number; sig: Hex }> {
  if (cached && cached.vault === vault && Date.now() - cached.ts < 8 * 60_000) return cached;
  const ts = Date.now();
  cached = { vault, ts, sig: await signText(account, authMessage(vault, ts)) };
  return cached;
}

const b64 = (bytes: ArrayBuffer) => {
  let s = ""; const a = new Uint8Array(bytes);
  for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000));
  return btoa(s);
};

/** A PDF as it is; a photo shrunk to 1,600 px and re-encoded as JPEG, which is what the reader needs and fits the limit. */
export async function prepareFile(file: File): Promise<{ name: string; type: string; data: string }> {
  if (file.type === "application/pdf") {
    if (file.size > MAX_RAW) throw new Error("This PDF is over 3 MB. Export it smaller, or scan it as a photo.");
    return { name: file.name, type: file.type, data: b64(await file.arrayBuffer()) };
  }
  if (!file.type.startsWith("image/")) throw new Error("Use a PDF or a photo (PNG, JPEG, WebP).");
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file); } catch { throw new Error("This image could not be opened. HEIC photos: share as JPEG."); }
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(bmp.width * scale)); c.height = Math.max(1, Math.round(bmp.height * scale));
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
  const blob: Blob = await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("could not encode the image"))), "image/jpeg", 0.85));
  return { name: file.name, type: "image/jpeg", data: b64(await blob.arrayBuffer()) };
}

async function post<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) throw new Error(j.error ?? `The AI service answered ${res.status}`);
  return j;
}

export async function scanFile(account: Address, vault: Address, file: File, payees: PayeeRef[], known: KnownRef[]): Promise<ScanResult> {
  const [prepared, access] = await Promise.all([prepareFile(file), aiAccess(account, vault)]);
  return (await post<{ result: ScanResult }>("/api/scan", { vault, ...access, file: prepared, payees, known })).result;
}

export async function askNote(account: Address, vault: Address, kind: "invoice" | "request", data: Record<string, unknown>): Promise<string> {
  const access = await aiAccess(account, vault);
  return (await post<{ note: string }>("/api/note", { vault, ...access, kind, data })).note;
}

/** Run `fn` over `items`, at most `n` at a time, keeping order. */
export async function pool<T, R>(items: T[], n: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } }));
  return out;
}
