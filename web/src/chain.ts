import { createPublicClient, createWalletClient, custom, decodeEventLog, http, parseEther, type Address, type Hex } from "viem";
import { erc20Abi, factoryAbi, REASON, STATUS, vaultAbi } from "./abi.ts";
import { CHAIN, FACTORY, RPC, STARTING_GAS } from "./config.ts";
import type { AccessRequest, InvoiceView, Payee, ScheduleView, VaultData, VaultEvent } from "./types.ts";

export const publicClient = createPublicClient({ chain: CHAIN, transport: http(RPC) });

const read = <T,>(address: Address, functionName: string, args: unknown[] = []) =>
  publicClient.readContract({ address, abi: vaultAbi, functionName: functionName as never, args: args as never }) as Promise<T>;

type RawInvoice = { payee: Address; amount: bigint; filedAt: bigint; status: number; reason: number; ref: string };
type RawSchedule = { payee: Address; amount: bigint; nextDue: bigint; everySeconds: number; active: boolean; label: string };

/** Read everything the dashboard shows about one vault. */
export async function readVault(vault: Address): Promise<VaultData> {
  const [owner, token, paused, balance, line, dailyCap, reserve, spentToday, payeeList, invoiceCount, scheduleCount, gas, requestList, requestsOpen] = await Promise.all([
    read<Address>(vault, "owner"),
    read<Address>(vault, "token"),
    read<boolean>(vault, "paused"),
    read<bigint>(vault, "balance"),
    read<bigint>(vault, "line"),
    read<bigint>(vault, "dailyCap"),
    read<bigint>(vault, "reserve"),
    read<bigint>(vault, "spentToday"),
    read<readonly Address[]>(vault, "payees"),
    read<bigint>(vault, "invoiceCount"),
    read<bigint>(vault, "scheduleCount"),
    publicClient.getBalance({ address: vault }),
    read<readonly Address[]>(vault, "requests"),
    read<boolean>(vault, "requestsOpen"),
  ]);
  const requests: AccessRequest[] = await Promise.all(
    requestList.map(async (wallet) => {
      const [name, note] = await Promise.all([read<string>(vault, "requestName", [wallet]), read<string>(vault, "requestNote", [wallet])]);
      return { wallet, name, note };
    }),
  );

  const payees: Payee[] = await Promise.all(
    payeeList.map(async (a) => {
      const [name, approved] = await Promise.all([read<string>(vault, "payeeName", [a]), read<boolean>(vault, "approved", [a])]);
      return { address: a, name, approved };
    }),
  );
  const nameOf = (a: Address) => payees.find((p) => p.address.toLowerCase() === a.toLowerCase())?.name ?? "";

  const invoices: InvoiceView[] = await Promise.all(
    Array.from({ length: Number(invoiceCount) }, async (_, i) => {
      const v = await read<RawInvoice>(vault, "getInvoice", [BigInt(i)]);
      const status = STATUS[v.status] ?? "None";
      const [after, byOwner] = status === "Scheduled"
        ? await Promise.all([read<bigint>(vault, "payAfter", [BigInt(i)]), read<boolean>(vault, "ownerOk", [BigInt(i)])])
        : [0n, false];
      return {
        id: BigInt(i), payee: v.payee, payeeName: nameOf(v.payee), amount: v.amount, filedAt: Number(v.filedAt),
        status, reason: REASON[v.reason] ?? "None", ref: v.ref, payAfter: Number(after), ownerScheduled: byOwner,
      };
    }),
  );
  invoices.reverse();

  const schedules: ScheduleView[] = await Promise.all(
    Array.from({ length: Number(scheduleCount) }, async (_, i) => {
      const s = await read<RawSchedule>(vault, "getSchedule", [BigInt(i)]);
      return {
        id: BigInt(i), payee: s.payee, payeeName: nameOf(s.payee), amount: s.amount, nextDue: Number(s.nextDue),
        everySeconds: Number(s.everySeconds), active: s.active, label: s.label,
      };
    }),
  );

  let name = "Your company";
  if (FACTORY) {
    try {
      name = (await publicClient.readContract({ address: FACTORY, abi: factoryAbi, functionName: "nameOf", args: [vault] })) || name;
    } catch { /* not a factory vault */ }
  }

  let events: VaultEvent[] = [];
  try {
    events = await readEvents(vault, await read<bigint>(vault, "createdBlock"));
  } catch { /* history is a bonus: the views above are the truth */ }

  return {
    live: true, vault, name, owner, token, paused, balance, gas, line, dailyCap, reserve, spentToday,
    payees, requests, requestsOpen, invoices, schedules, events, readAt: Date.now(),
  };
}

/** Unichain Sepolia's public RPC serves logs for at most 1,000 blocks (about 17 minutes) a request. */
const CHUNK = 1000n;
/** How far back history goes: 300 chunks, about 3.5 days at 1-second blocks. */
const MAX_CHUNKS = 300;
const PARALLEL = 10;

/** The vault's own events since it was created (or the last few days), newest first. */
async function readEvents(vault: Address, from: bigint): Promise<VaultEvent[]> {
  const head = await publicClient.getBlockNumber();
  const ranges: [bigint, bigint][] = [];
  for (let end = head; end >= from && ranges.length < MAX_CHUNKS; end -= CHUNK) {
    const start = end - CHUNK + 1n > from ? end - CHUNK + 1n : from;
    ranges.push([start, end]);
    if (start === from) break;
  }
  const out: VaultEvent[] = [];
  for (let i = 0; i < ranges.length; i += PARALLEL) {
    const batch = await Promise.all(ranges.slice(i, i + PARALLEL).map(([a, b]) => publicClient.getLogs({ address: vault, fromBlock: a, toBlock: b })));
    for (const logs of batch) {
      for (const l of logs) {
        try {
          const ev = decodeEventLog({ abi: vaultAbi, data: l.data, topics: l.topics });
          out.push({ kind: ev.eventName, block: l.blockNumber!, tx: l.transactionHash!, logIndex: l.logIndex!, args: (ev.args ?? {}) as Record<string, unknown> });
        } catch { /* not one of ours */ }
      }
    }
  }
  const blocks = [...new Set(out.slice(-150).map((e) => e.block))];
  const times = new Map<bigint, number>();
  await Promise.all(blocks.map(async (b) => times.set(b, Number((await publicClient.getBlock({ blockNumber: b })).timestamp))));
  for (const e of out) e.time = times.get(e.block);
  return out.sort((a, z) => (a.block === z.block ? z.logIndex - a.logIndex : a.block > z.block ? -1 : 1));
}

// ------------------------------------------------------------------ wallet

type Eip1193 = { request(args: { method: string; params?: unknown[] }): Promise<unknown> };

function injected(): Eip1193 {
  const eth = (typeof window !== "undefined" ? (window as unknown as { ethereum?: Eip1193 }).ethereum : undefined);
  if (!eth) throw new Error("No wallet found. Install MetaMask or another browser wallet.");
  return eth;
}

function wallet(account: Address) {
  return createWalletClient({ account, chain: CHAIN, transport: custom(injected()) });
}

export async function connect(): Promise<Address> {
  const eth = injected();
  const [account] = (await eth.request({ method: "eth_requestAccounts" })) as Address[];
  const hexId = `0x${CHAIN.id.toString(16)}`;
  try {
    await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hexId }] });
  } catch {
    await eth.request({
      method: "wallet_addEthereumChain",
      params: [{ chainId: hexId, chainName: CHAIN.name, nativeCurrency: CHAIN.nativeCurrency, rpcUrls: [RPC], blockExplorerUrls: CHAIN.blockExplorers ? [CHAIN.blockExplorers.default.url] : [] }],
    });
  }
  return account;
}

/** Call back when the wallet's selected account changes (the user switches account in MetaMask). */
export function onAccountsChanged(cb: (a: Address | undefined) => void): () => void {
  type Provider = { on?: (e: string, f: (a: string[]) => void) => void; removeListener?: (e: string, f: (a: string[]) => void) => void };
  const eth = typeof window !== "undefined" ? (window as unknown as { ethereum?: Provider }).ethereum : undefined;
  if (!eth?.on) return () => {};
  const f = (accts: string[]) => cb(accts[0] as Address | undefined);
  eth.on("accountsChanged", f);
  return () => eth.removeListener?.("accountsChanged", f);
}

/** A plain-text signature from the connected wallet. No transaction, no gas. */
export async function signText(account: Address, message: string): Promise<Hex> {
  return wallet(account).signMessage({ account, message });
}

export async function connectedAccount(): Promise<Address | undefined> {
  try {
    const [a] = (await injected().request({ method: "eth_accounts" })) as Address[];
    return a;
  } catch {
    return undefined;
  }
}

export type OwnerCall =
  | { fn: "release" | "reject" | "stopSchedule" | "requeue"; args: [bigint] }
  | { fn: "setPayee"; args: [Address, boolean, string] }
  | { fn: "setLimits"; args: [bigint, bigint] }
  | { fn: "setReserve"; args: [bigint] }
  | { fn: "resync"; args: [] }
  | { fn: "fileMany"; args: [Address[], bigint[], string[]] }
  | { fn: "dismissRequest"; args: [Address] }
  | { fn: "setRequestsOpen"; args: [boolean] }
  | { fn: "authorize"; args: [bigint, bigint] }
  | { fn: "addSchedule"; args: [Address, bigint, number, bigint, string] }
  | { fn: "setPaused"; args: [boolean] }
  | { fn: "withdraw" | "withdrawGas"; args: [Address, bigint] };

/** Simulate first (a refusal costs nothing and says why), then sign. */
async function send(account: Address, address: Address, abi: typeof vaultAbi | typeof factoryAbi | typeof erc20Abi, functionName: string, args: unknown[], value?: bigint): Promise<{ hash: Hex; logs: { data: Hex; topics: [Hex, ...Hex[]] | [] }[] }> {
  const { request } = await publicClient.simulateContract({ account, address, abi: abi as never, functionName: functionName as never, args: args as never, value } as never);
  const hash = await wallet(account).writeContract(request as never);
  const rc = await publicClient.waitForTransactionReceipt({ hash });
  if (rc.status !== "success") throw new Error("The transaction reverted");
  await caughtUp(rc.blockNumber);
  return { hash, logs: rc.logs as never };
}

/**
 * Public RPCs sit behind load balancers: the node that answers the next read may
 * not have the block the receipt came from yet. Wait until reads see it.
 */
export async function caughtUp(block: bigint): Promise<void> {
  let seen = 0;
  for (let i = 0; i < 20 && seen < 3; i++) {
    const head = await publicClient.getBlockNumber({ cacheTime: 0 }).catch(() => 0n);
    seen = head >= block ? seen + 1 : 0;
    if (seen < 3) await new Promise((r) => setTimeout(r, 400));
  }
}

/** Retry a read a few times: a lagging node can briefly miss state a receipt already shows. */
async function retry<T>(fn: () => Promise<T>, tries = 5): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) { if (i >= tries - 1) throw e; await new Promise((r) => setTimeout(r, 800)); }
  }
}

export async function ownerCall(account: Address, vault: Address, call: OwnerCall): Promise<Hex> {
  return (await send(account, vault, vaultAbi, call.fn, call.args)).hash;
}

export async function deposit(account: Address, vault: Address, token: Address, amount: bigint): Promise<Hex> {
  return (await send(account, token, erc20Abi, "transfer", [vault, amount])).hash;
}

/** Top up the ETH the vault spends on Reactive's callbacks. */
export async function addGas(account: Address, vault: Address, eth: string): Promise<Hex> {
  const hash = await wallet(account).sendTransaction({ account, to: vault, value: parseEther(eth), chain: CHAIN });
  const rc = await publicClient.waitForTransactionReceipt({ hash });
  await caughtUp(rc.blockNumber);
  return hash;
}

export async function createVault(account: Address, name: string, line: bigint, dailyCap: bigint): Promise<Address> {
  if (!FACTORY) throw new Error("No factory configured");
  const { logs } = await send(account, FACTORY, factoryAbi, "createVault", [name, line, dailyCap], parseEther(STARTING_GAS));
  for (const l of logs) {
    try {
      const ev = decodeEventLog({ abi: factoryAbi, data: l.data, topics: l.topics });
      if (ev.eventName === "VaultCreated") return ev.args.vault;
    } catch { /* other log */ }
  }
  throw new Error("Vault created, but its address was not found in the receipt");
}

/** A vendor files an invoice from the wallet it wants paid. */
export async function fileInvoice(account: Address, vault: Address, amount: bigint, ref: string): Promise<{ hash: Hex; id: bigint }> {
  const { hash, logs } = await send(account, vault, vaultAbi, "fileInvoice", [amount, ref]);
  for (const l of logs) {
    try {
      const ev = decodeEventLog({ abi: vaultAbi, data: l.data, topics: l.topics });
      if (ev.eventName === "InvoiceFiled") return { hash, id: ev.args.id };
    } catch { /* other log */ }
  }
  return { hash, id: -1n };
}

/** A wallet that is not approved asks the owner to approve it. */
export async function requestAccess(account: Address, vault: Address, name: string, note: string): Promise<Hex> {
  return (await send(account, vault, vaultAbi, "requestAccess", [name, note])).hash;
}

export async function accessState(vault: Address, wallet: Address): Promise<{ requested: boolean; dismissed: boolean; open: boolean }> {
  const [requested, dismissed, open] = await Promise.all([read<boolean>(vault, "requested", [wallet]), read<boolean>(vault, "dismissed", [wallet]), read<boolean>(vault, "requestsOpen")]);
  return { requested, dismissed, open };
}

export async function invoiceStatus(vault: Address, id: bigint): Promise<{ status: string; reason: string }> {
  const v = await retry(() => read<RawInvoice>(vault, "getInvoice", [id]));
  return { status: STATUS[v.status] ?? "None", reason: REASON[v.reason] ?? "None" };
}

export async function vaultsOf(account: Address): Promise<Address[]> {
  if (!FACTORY) return [];
  return [...(await publicClient.readContract({ address: FACTORY, abi: factoryAbi, functionName: "vaultsCreatedBy", args: [account] }))];
}

export async function isVault(vault: Address): Promise<boolean> {
  if (!FACTORY) return true;
  return publicClient.readContract({ address: FACTORY, abi: factoryAbi, functionName: "isVault", args: [vault] });
}

export async function vaultName(vault: Address): Promise<string> {
  if (!FACTORY) return "";
  return publicClient.readContract({ address: FACTORY, abi: factoryAbi, functionName: "nameOf", args: [vault] });
}

export async function payeeOf(vault: Address, payee: Address): Promise<{ approved: boolean; name: string; line: bigint }> {
  const [approved, name, line] = await Promise.all([read<boolean>(vault, "approved", [payee]), read<string>(vault, "payeeName", [payee]), read<bigint>(vault, "line")]);
  return { approved, name, line };
}

const ERRORS: Record<string, string> = {
  NotOwner: "only the vault's owner can do that",
  NotApprovedPayee: "this wallet is not an approved payee of this company",
  RequestRefused: "this company is not taking requests from this wallet right now",
  DuplicateInvoice: "that invoice number from this payee was already filed",
  NotWaiting: "that invoice is not waiting",
  BadInvoice: "the amount or reference is missing or too long",
  BadSchedule: "check the payee, amount and interval",
  TooMany: "that list is full: at most 15 recurring bills and 15 scheduled bills at once. Stop, pay or reject one first",
  TooSoon: "that invoice was queued or sent again less than 10 minutes ago. Wait a little, then try again",
  TooManyVaults: "this wallet already has 20 vaults",
};

/** Turn a viem error into the vault's own words. */
export function explainError(e: unknown): string {
  const err = e as { shortMessage?: string; message?: string };
  let c: unknown = e;
  for (let i = 0; i < 6 && c; i++) {
    const x = c as { data?: { errorName?: string }; cause?: unknown };
    if (x.data?.errorName) return `The vault refused: ${ERRORS[x.data.errorName] ?? x.data.errorName}`;
    c = x.cause;
  }
  const m = err.shortMessage ?? err.message ?? String(e);
  if (/User rejected|denied/i.test(m)) return "You cancelled the signature.";
  if (/insufficient funds/i.test(m)) return `Not enough ETH on ${CHAIN.name} for gas.`;
  return m.split("\n")[0];
}
