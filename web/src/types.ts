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
  /** For a scheduled invoice: the earliest time Reactive may pay it (unix seconds). 0 otherwise. */
  payAfter: number;
  /** True when the owner scheduled it; false when the daily cap rolled it over. */
  ownerScheduled: boolean;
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

export interface AccessRequest {
  wallet: Address;
  name: string;
  note: string;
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
  /** Cash automatic payments must leave in the vault. */
  reserve: bigint;
  spentToday: bigint;
  payees: Payee[];
  /** Wallets that asked to be approved, waiting for the owner. */
  requests: AccessRequest[];
  requestsOpen: boolean;
  invoices: InvoiceView[];
  schedules: ScheduleView[];
  /** Newest first. May be empty if the RPC would not serve the logs. */
  events: VaultEvent[];
  readAt: number;
}
