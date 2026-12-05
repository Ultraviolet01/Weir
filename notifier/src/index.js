// Weir notifier: watches every Weir vault and emails the owner when a bill needs them.
// Runs as one service: a watcher loop (once a minute) and a small HTTP API the site uses to save an owner's email.
// Env: DATABASE_URL, BREVO_API_KEY, SENDER_EMAIL (a sender verified in Brevo), SENDER_NAME, FACTORY, FACTORY_BLOCK, RPC_URL, SITE_URL, PORT, CORS_ORIGIN.
import http from "node:http";
import pg from "pg";
import { createPublicClient, http as viemHttp, parseAbi, parseEventLogs, recoverMessageAddress, getAddress, isAddress } from "viem";
import { unichainSepolia } from "viem/chains";

const env = process.env;
const FACTORY = getAddress(env.FACTORY ?? "0x2d1aFcf2F63B640b157Fe98AE84E6148a293D2DB");
const FACTORY_BLOCK = BigInt(env.FACTORY_BLOCK ?? "69591037");
const RPC = env.RPC_URL ?? "https://sepolia.unichain.org";
const SITE = env.SITE_URL ?? "https://tryweir.vercel.app";
const SENDER = { email: env.SENDER_EMAIL ?? "weiralerts@gmail.com", name: env.SENDER_NAME ?? "Weir" };
const CHUNK = 1000n; // the public RPC serves logs for 1,000 blocks at a time
const TICK_MS = 60_000;

export const REASON = ["none", "not approved", "over the line", "over the daily cap", "not enough cash after the reserve", "paused", "not due yet"];

const VAULT_EVENTS = parseAbi([
  "event AccessRequested(address indexed wallet, string name, string note)",
  "event InvoiceWaiting(uint256 indexed id, uint8 reason)",
  "event InvoicePaid(uint256 indexed id, address indexed payee, uint256 amount, bool byOwner)",
  "event SchedulePaid(uint256 indexed scheduleId, address indexed payee, uint256 amount, uint64 forDue)",
  "event ScheduleWaiting(uint256 indexed scheduleId, uint8 reason)",
  "event ShortBy(uint256 indexed id, uint256 amount)",
]);
const FACTORY_EVENTS = parseAbi(["event VaultCreated(address indexed creator, address indexed vault, string name)"]);
const VAULT_READS = parseAbi(["function owner() view returns (address)", "function name() view returns (string)"]);

const chain = createPublicClient({ chain: unichainSepolia, transport: viemHttp(RPC) });
const pool = env.DATABASE_URL ? new pg.Pool({ connectionString: env.DATABASE_URL, ssl: { rejectUnauthorized: false } }) : null;

/** Creates the tables the notifier needs. Safe to run on every start. */
export async function migrate(db = pool) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS vaults (address text PRIMARY KEY, cursor_block bigint NOT NULL);
    CREATE TABLE IF NOT EXISTS subscriptions (
      vault text NOT NULL, email text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (vault, email));
    CREATE TABLE IF NOT EXISTS state (k text PRIMARY KEY, v bigint NOT NULL);
  `);
}

/** Sends one email through Brevo's HTTPS API. With no key set, it only logs (for local runs). */
export async function sendMail({ to, subject, text }) {
  if (!env.BREVO_API_KEY) { console.log(`[mail, not sent: no BREVO_API_KEY] to=${to} subject=${subject}`); return; }
  const r = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": env.BREVO_API_KEY, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ sender: SENDER, to: [{ email: to }], subject, textContent: text }),
  });
  if (!r.ok) throw new Error(`Brevo ${r.status}: ${(await r.text()).slice(0, 200)}`);
}

/** The text of the email for one vault event (null for events that do not need an email). */
export function describe(log, vault, name) {
  const link = `${SITE}/#/app/${log.eventName === "AccessRequested" ? "payees" : "invoices"}?vault=${vault}`;
  const where = `${name || "Your company"} (${vault})`;
  switch (log.eventName) {
    case "AccessRequested":
      return { subject: "Weir: a vendor asks to be approved", text: `${log.args.name} (${log.args.wallet}) asked to be approved to send invoices to ${where}.\n\nNote: "${log.args.note}"\n\nApprove or dismiss it: ${link}` };
    case "InvoiceWaiting":
      return { subject: "Weir: an invoice is waiting for you", text: `Invoice #${log.args.id} is waiting for you at ${where}: ${REASON[Number(log.args.reason)] ?? "needs you"}.\n\nReview it: ${link}` };
    case "ScheduleWaiting":
      return { subject: "Weir: a recurring bill is waiting", text: `A recurring bill at ${where} is waiting: ${REASON[Number(log.args.reason)] ?? "needs you"}.\n\nReview it: ${link}` };
    case "InvoicePaid":
      return log.args.byOwner ? null : { subject: "Weir: an invoice was paid", text: `Reactive paid invoice #${log.args.id} (${Number(log.args.amount) / 1e6} USDC) from ${where}.\n\nSee it on Activity: ${link}` };
    case "SchedulePaid":
      return { subject: "Weir: a recurring bill was paid", text: `Reactive paid a recurring bill (${Number(log.args.amount) / 1e6} USDC) from ${where}.\n\nSee it on Activity: ${link}` };
    case "ShortBy": {
      const what = log.args.id === 2n ** 256n - 1n ? "a recurring bill" : `invoice #${log.args.id}`;
      return { subject: "Weir: the vault is short of cash", text: `${where} is short by ${Number(log.args.amount) / 1e6} USDC for ${what}. It will be paid when you add USDC.\n\nAdd funds: ${link}` };
    }
    default:
      return null;
  }
}

async function subscribersOf(vault, db = pool) {
  return (await db.query("SELECT email FROM subscriptions WHERE vault = $1", [vault])).rows.map((r) => r.email);
}

/** One pass: find new vaults, then send the emails for events since each vault's last checked block. */
export async function tick({ db = pool, client = chain, send = sendMail } = {}) {
  const head = await client.getBlockNumber();
  // 1. New vaults from the factory. A vault seen for the first time starts at the head: no old history is emailed.
  const fromF = BigInt((await db.query("SELECT v FROM state WHERE k = 'factory'")).rows[0]?.v ?? FACTORY_BLOCK);
  for (let from = fromF; from <= head; from += CHUNK) {
    const to = from + CHUNK - 1n > head ? head : from + CHUNK - 1n;
    const logs = parseEventLogs({ abi: FACTORY_EVENTS, logs: await client.getLogs({ address: FACTORY, fromBlock: from, toBlock: to }) });
    for (const l of logs) await db.query("INSERT INTO vaults (address, cursor_block) VALUES ($1, $2) ON CONFLICT DO NOTHING", [getAddress(l.args.vault), head]);
  }
  await db.query("INSERT INTO state (k, v) VALUES ('factory', $1) ON CONFLICT (k) DO UPDATE SET v = $1", [head + 1n]);

  // 2. Each vault: emails for the events since its cursor. The cursor moves only after the emails were sent.
  for (const { address, cursor_block } of (await db.query("SELECT address, cursor_block FROM vaults")).rows) {
    let from = BigInt(cursor_block) + 1n;
    if (from > head) continue;
    const subs = await subscribersOf(address, db);
    let name = "";
    for (; from <= head; from += CHUNK) {
      const to = from + CHUNK - 1n > head ? head : from + CHUNK - 1n;
      const logs = parseEventLogs({ abi: VAULT_EVENTS, logs: await client.getLogs({ address, fromBlock: from, toBlock: to }) });
      if (subs.length && logs.length && !name) name = await client.readContract({ address, abi: VAULT_READS, functionName: "name" }).catch(() => "");
      for (const log of logs) {
        const mail = describe(log, address, name);
        if (!mail) continue;
        for (const to_ of subs) await send({ to: to_, ...mail });
      }
      await db.query("UPDATE vaults SET cursor_block = $2 WHERE address = $1", [address, to]);
    }
  }
  return head;
}

// ---------------------------------------------------------------- the owner's sign-up (signed with the wallet)

const MAX_AGE_S = 600;
/** Checks that the request is signed by the vault's owner, and is fresh. Returns the signed message. */
export async function checkOwner({ vault, email, ts, sig, action }, client = chain) {
  if (!isAddress(String(vault ?? ""))) throw new Error("bad vault address");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email ?? ""))) throw new Error("bad email");
  const age = Math.abs(Date.now() / 1000 - Number(ts));
  if (!Number.isFinite(age) || age > MAX_AGE_S) throw new Error("the signature is too old");
  const message = `Weir notices ${action}\nVault: ${getAddress(vault)}\nEmail: ${email}\nIssued: ${ts}`;
  const signer = await recoverMessageAddress({ message, signature: sig }).catch(() => null);
  if (!signer) throw new Error("the signature is not valid");
  const owner = await client.readContract({ address: getAddress(vault), abi: VAULT_READS, functionName: "owner" });
  if (owner.toLowerCase() !== signer.toLowerCase()) throw new Error("only the vault's owner can set notices");
  return message;
}

export function handler(db = pool, client = chain) {
  return async (req, res) => {
    const cors = env.CORS_ORIGIN ?? "*";
    res.setHeader("Access-Control-Allow-Origin", cors);
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    if (req.method === "OPTIONS") return res.end();
    const json = (code, body) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
    if (req.method !== "POST" || !["/subscribe", "/unsubscribe"].includes(req.url)) return json(404, { error: "not found" });
    let body = "";
    for await (const c of req) body += c;
    let input;
    try { input = JSON.parse(body); } catch { return json(400, { error: "bad json" }); }
    const subscribe = req.url === "/subscribe";
    try {
      const vault = getAddress(input.vault);
      await checkOwner({ vault, email: input.email, ts: input.ts, sig: input.sig, action: subscribe ? "on" : "off" }, client);
      const email = String(input.email).trim().toLowerCase();
      if (subscribe) {
        await db.query("INSERT INTO subscriptions (vault, email) VALUES ($1, $2) ON CONFLICT DO NOTHING", [vault, email]);
        await sendMail({ to: email, subject: "Weir: email notices are on", text: `You'll get an email here when a bill or a vendor request needs you at ${vault}.\n\nTurn these off any time from the Vault page.` }).catch((e) => console.error("confirmation mail failed", e.message));
      } else {
        await db.query("DELETE FROM subscriptions WHERE vault = $1 AND email = $2", [vault, email]);
      }
      return json(200, { ok: true, subscribed: subscribe });
    } catch (e) {
      return json(400, { error: e.message });
    }
  };
}

// ---------------------------------------------------------------- start

async function main() {
  if (!pool) throw new Error("DATABASE_URL is not set");
  await migrate();
  const server = http.createServer(handler());
  server.listen(Number(env.PORT ?? 8080), () => console.log(`notifier listening on ${env.PORT ?? 8080}`));
  const run = async () => {
    try { const head = await tick(); console.log(`checked up to block ${head}`); }
    catch (e) { console.error("tick failed, will retry:", e.message); }
  };
  await run();
  setInterval(run, TICK_MS);
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });
