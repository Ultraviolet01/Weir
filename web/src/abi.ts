import { parseAbi } from "viem";

/** Invoice.status in WeirVault. */
export const STATUS = ["None", "Queued", "Waiting", "Short", "Paid", "Rejected", "Scheduled"] as const;
export type StatusName = (typeof STATUS)[number];

/** Invoice.reason in WeirVault: why a bill is not paid alone. */
export const REASON = ["None", "NotApproved", "OverLine", "OverDailyCap", "NoFunds", "Paused", "NotYet"] as const;
export type ReasonName = (typeof REASON)[number];

export const vaultAbi = parseAbi([
  "struct Invoice { address payee; uint128 amount; uint64 filedAt; uint8 status; uint8 reason; string ref; }",
  "struct Schedule { address payee; uint128 amount; uint64 nextDue; uint32 everySeconds; bool active; string label; }",
  "function token() view returns (address)",
  "function owner() view returns (address)",
  "function paused() view returns (bool)",
  "function line() view returns (uint256)",
  "function dailyCap() view returns (uint256)",
  "function spentToday() view returns (uint256)",
  "function balance() view returns (uint256)",
  "function createdBlock() view returns (uint256)",
  "function reserve() view returns (uint256)",
  "function requests() view returns (address[])",
  "function requestName(address) view returns (string)",
  "function requestNote(address) view returns (string)",
  "function requested(address) view returns (bool)",
  "function dismissed(address) view returns (bool)",
  "function requestsOpen() view returns (bool)",
  "function payAfter(uint256) view returns (uint64)",
  "function ownerOk(uint256) view returns (bool)",
  "function payees() view returns (address[])",
  "function payeeName(address) view returns (string)",
  "function approved(address) view returns (bool)",
  "function invoiceCount() view returns (uint256)",
  "function getInvoice(uint256 id) view returns (Invoice)",
  "function scheduleCount() view returns (uint256)",
  "function getSchedule(uint256 sid) view returns (Schedule)",
  "function _CALLBACK_SENDER() view returns (address)",
  "function fileInvoice(uint128 amount, string ref) returns (uint256)",
  "function setPayee(address payee, bool ok, string name)",
  "function setLimits(uint256 line, uint256 dailyCap)",
  "function setReserve(uint256 reserve)",
  "function requestAccess(string name, string note)",
  "function dismissRequest(address wallet)",
  "function setRequestsOpen(bool open)",
  "function authorize(uint256 id, uint64 at)",
  "function release(uint256 id)",
  "function reject(uint256 id)",
  "function addSchedule(address payee, uint128 amount, uint32 everySeconds, uint64 firstDue, string label) returns (uint256)",
  "function stopSchedule(uint256 sid)",
  "function setPaused(bool p)",
  "function withdraw(address to, uint256 amount)",
  "function withdrawGas(address to, uint256 amount)",
  "event InvoiceQueued(uint256 indexed id, address indexed payee, uint256 amount)",
  "event ShortBy(uint256 indexed id, uint256 amount)",
  "event NextDue(uint64 at)",
  "event InvoiceFiled(uint256 indexed id, address indexed payee, uint256 amount, string ref)",
  "event InvoiceWaiting(uint256 indexed id, uint8 reason)",
  "event InvoicePaid(uint256 indexed id, address indexed payee, uint256 amount, bool byOwner)",
  "event InvoiceRejected(uint256 indexed id)",
  "event InvoiceScheduled(uint256 indexed id, uint64 payAfter, bool byOwner, uint8 reason)",
  "event ReserveSet(uint256 reserve)",
  "event AccessRequested(address indexed wallet, string name, string note)",
  "event AccessDismissed(address indexed wallet)",
  "event RequestsOpen(bool open)",
  "event SchedulePaid(uint256 indexed scheduleId, address indexed payee, uint256 amount, uint64 forDue)",
  "event ScheduleWaiting(uint256 indexed scheduleId, uint8 reason)",
  "event ScheduleSet(uint256 indexed scheduleId, address indexed payee, uint256 amount, uint32 everySeconds, uint64 firstDue, string label)",
  "event ScheduleStopped(uint256 indexed scheduleId)",
  "event PayeeSet(address indexed payee, bool approved, string name)",
  "event LimitsSet(uint256 line, uint256 dailyCap)",
  "event Paused(bool paused)",
  "event Withdrawn(address indexed to, uint256 amount)",
  "error NotOwner()",
  "error NotApprovedPayee()",
  "error RequestRefused()",
  "error BadInvoice()",
  "error NotWaiting()",
  "error BadSchedule()",
]);

export const factoryAbi = parseAbi([
  "function createVault(string name, uint256 line, uint256 dailyCap) payable returns (address)",
  "function vaultsCreatedBy(address creator) view returns (address[])",
  "function nameOf(address vault) view returns (string)",
  "function isVault(address vault) view returns (bool)",
  "event VaultCreated(address indexed creator, address indexed vault, string name)",
  "error TooManyVaults()",
]);

export const erc20Abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function transfer(address to, uint256 amount) returns (bool)",
]);
