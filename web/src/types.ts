import type { Address, Hex } from "viem";
import type { ReasonName, StatusName } from "./abi.ts";

export interface InvoiceView {
  id: bigint;
  payee: Address;
  payeeName: string;
  amount: bigint;
  filedAt: number; // unix seconds
  status: StatusName;
  reason: ReasonName;
  ref: string;
}

export interface ScheduleView {
  id: bigint;
  payee: Address;
  payeeName: string;
  amount: bigint;
  nextDue: number; // unix seconds
  everySeconds: number;
  active: boolean;
  label: string;
}

export interface Payee {
  address: Address;
  name: string;
  approved: boolean;
}

export interface VaultEvent {
  kind: string;
  block: bigint;
  tx: Hex;
  logIndex: number;
  time?: number; // unix seconds
  args: Record<string, unknown>;
}

export interface VaultData {
  live: boolean;
  vault: Address;
  name: string;
  owner: Address;
  token: Address;
  paused: boolean;
  balance: bigint;
  /** ETH the vault holds to pay for Reactive's callbacks. */
  gas: bigint;
  line: bigint;
  dailyCap: bigint;
  spentToday: bigint;
  payees: Payee[];
  invoices: InvoiceView[];
  schedules: ScheduleView[];
  /** Newest first. May be empty if the RPC would not serve the logs. */
  events: VaultEvent[];
  readAt: number;
}
