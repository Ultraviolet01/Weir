import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Address } from "viem";
import { configuredVault } from "./config.ts";
import { connect, connectedAccount, explainError, onAccountsChanged, ownerCall, readVault, type OwnerCall } from "./chain.ts";
import { demoData } from "./demo.ts";
import type { VaultData } from "./types.ts";

interface App {
  data?: VaultData;
  error?: string;
  account?: Address;
  isOwner: boolean;
  busy: boolean;
  msg?: { text: string; tone: "ok" | "bad" };
  reload(): Promise<void>;
  connectWallet(): Promise<void>;
  /** Sign one owner call: simulate, sign, wait, refresh. Returns false on failure. */
  sign(label: string, call: OwnerCall): Promise<boolean>;
  run(label: string, fn: (account: Address) => Promise<unknown>): Promise<boolean>;
  toast(text: string, tone?: "ok" | "bad"): void;
}

const Ctx = createContext<App | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<VaultData>();
  const [error, setError] = useState<string>();
  const [account, setAccount] = useState<Address>();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<App["msg"]>();
  const timer = useRef<number>();

  const toast = useCallback((text: string, tone: "ok" | "bad" = "ok") => {
    setMsg({ text, tone });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMsg(undefined), 6000);
  }, []);

  const reload = useCallback(async () => {
    const vault = configuredVault();
    if (!vault) {
      setData(demoData());
      return;
    }
    try {
      setData(await readVault(vault));
      setError(undefined);
    } catch (e) {
      setError(explainError(e));
    }
  }, []);

  useEffect(() => {
    void reload();
    void connectedAccount().then(setAccount);
    const offAccounts = onAccountsChanged(setAccount);
    const onHash = () => void reload();
    window.addEventListener("hashchange", onHash);
    const poll = window.setInterval(() => configuredVault() && void reload(), 30_000);
    return () => {
      offAccounts();
      window.removeEventListener("hashchange", onHash);
      window.clearInterval(poll);
    };
  }, [reload]);

  const connectWallet = useCallback(async () => {
    try {
      setAccount(await connect());
    } catch (e) {
      toast(explainError(e), "bad");
    }
  }, [toast]);

  const run = useCallback<App["run"]>(async (label, fn) => {
    if (!data?.live) {
      toast("This is demo data: open a live vault to sign.", "bad");
      return false;
    }
    let a = account;
    if (!a) {
      try {
        a = await connect();
        setAccount(a);
      } catch (e) {
        toast(explainError(e), "bad");
        return false;
      }
    }
    setBusy(true);
    try {
      await fn(a);
      toast(`${label}: done`);
      await reload();
      return true;
    } catch (e) {
      toast(`${label}: ${explainError(e)}`, "bad");
      return false;
    } finally {
      setBusy(false);
    }
  }, [account, data, reload, toast]);

  const sign = useCallback<App["sign"]>(
    (label, call) => run(label, (a) => ownerCall(a, data!.vault, call)),
    [run, data],
  );

  const isOwner = !!account && !!data && account.toLowerCase() === data.owner.toLowerCase();
  return (
    <Ctx.Provider value={{ data, error, account, isOwner, busy, msg, reload, connectWallet, sign, run, toast }}>
      {children}
    </Ctx.Provider>
  );
}

export function useApp(): App {
  const c = useContext(Ctx);
  if (!c) throw new Error("useApp outside AppProvider");
  return c;
}
