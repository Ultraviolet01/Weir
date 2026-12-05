
# Weir

Weir pays a company's bills by itself. The owner approves vendors and sets a limit. A vendor files an invoice. A reactive contract on Reactive Lasna sees it about a second later and calls the vault back to pay it. Nobody signs.

Built for the Reactive Omni Buildathon, track **Set It and Forget It**.

- Site: https://tryweir.vercel.app
- Demo video (under 3 minutes): https://youtu.be/2slag6uFAhk
- Full evidence, every transaction: [`docs/EVIDENCE.md`](docs/EVIDENCE.md)
- A failure and its recovery, live: [`docs/FAILURE-TEST.md`](docs/FAILURE-TEST.md)

https://github.com/user-attachments/assets/e2625d13-8afb-4557-9f62-cb4a766a352a

## The problem, and what we did about it

**The problem.** Paying bills on chain is manual. Someone has to be online to review each invoice, send each payment, remember each due date, and top up when cash runs short. Automating it usually means writing contracts or running a bot with a key, which a small company or one person won't do. And an open invoice link invites spam and fraud.

**The scale.** The FBI's Internet Crime Complaint Center recorded $20.877 billion in reported losses in 2025, up 26% from 2024 ([2025 Internet Crime Report](https://www.ic3.gov/AnnualReport/Reports/2025_IC3Report.pdf)). Business email compromise, where a fraudster takes over or imitates a business email account to redirect a payment, was $3.05 billion of that, and $2.77 billion in 2024 ([2024 report](https://www.ic3.gov/AnnualReport/Reports/2024_IC3Report.pdf)).

**What we did.**
- **Rules instead of clicks.** The owner sets the rules once: approved vendors, a line, a daily cap, a reserve. Inside them, bills pay themselves. Outside them, they wait for the owner.
- **Reactive is the payer.** No bot and no server of ours sends a payment. A reactive contract on Reactive Lasna watches the vault on Unichain Sepolia and calls it back to pay, about 2 seconds after the invoice.
- **Time and cash handled by Reactive too.** Scheduled and recurring bills run on Reactive's clock, and a deposit makes it pay what was waiting for cash.
- **No spam, less fraud.** Only approved wallets can file. Strangers can only ask to be approved. Claude reads PDF and photo invoices and flags odd ones, but only advises.
- **When Reactive misses, the owner can recover.** A stuck invoice can be sent again, and the clock can be restarted. Both were proven live ([`docs/FAILURE-TEST.md`](docs/FAILURE-TEST.md)).

## What it does

- **Rules, set once.** The line (the most one payment can be without the owner), a daily cap, a cash reserve, a pause switch, and a list of approved payees.
- **Under the line:** paid within seconds by Reactive. **Over it:** waits for the owner, who can pay it, or schedule it for a date, or for "as soon as the vault can cover it and keep the reserve".
- **Recurring bills** and **scheduled bills** are paid on Reactive's clock. The clock runs only while something is due.
- **Short of cash:** the next deposit makes Reactive pay the waiting bills.
- **Scan invoices:** the owner drops PDFs or photos in. Claude reads them and flags anything odd. It only advises; the vault's rules decide.
- **Several companies, one wallet.** Each company is its own vault with its own USDC, vendors and rules, and Reactive watches every one. A wallet can own up to 20.
- **Email notices** from a small notifier service when a vendor asks for approval, a bill waits, is paid, or the vault runs short.

## Weir at work

Screens from the demo run. The owner signs once to set the rules; after that, nobody signs for the company.

**1. Set the rules once.** The line, the daily cap and the reserve.
![Rules page: the line, the daily cap and the reserve](docs/images/1-set-the-rules.jpg)

**2. A vendor files an invoice. Reactive pays it in about 2 seconds.** Nobody at the company signs.
![Paid: 1.00 USDC, about 2 seconds after filing](docs/images/2-paid-in-two-seconds.jpg)

**3. Over the line, it waits for the owner, with the reason.**
![A bill over the line waits for the owner](docs/images/3-over-the-line-waits.jpg)

**4. Paid by Reactive.** The invoice list shows each bill paid, with the vault's checks.
![Invoices page: bills paid by Reactive](docs/images/4-paid-by-reactive.jpg)

**5. Scheduled and recurring bills run on Reactive's clock.** The vault tells Reactive when it next needs the clock, and the clock switches off when nothing is due.
![Reactive's clock: two minutes later](docs/images/5-reactives-clock.jpg)

**6. Everything is on record.** Every payment, with its transaction.
![Activity page: every payment with its transaction](docs/images/6-every-payment-on-record.jpg)

## How it works

![How Weir works: the owner sets the rules, invoices arrive by link or scan, the vault queues them, Reactive sees them and calls back, and the vault pays or waits for the owner](docs/images/architecture.png)

1. The owner sets the rules once: which vendors are approved, the line (the most one payment can be without the owner), the daily cap and the reserve.
2. Invoices arrive two ways. A vendor files through the owner's link, or the owner drops in PDFs and photos, Claude reads them and flags anything odd, and the owner files the good ones with one signature. Claude only advises; the vault's rules decide.
3. Reactive sees each invoice on Unichain and calls the vault back. Only Weir's reactive contract can.
4. The vault checks the rules again (approved payee, under the line, daily cap, cash and reserve, not paused). If all pass it pays. If not, the bill waits for the owner.
5. Scheduled bills, recurring bills and bills waiting for cash are paid later by the same loop, on Reactive's clock or when a deposit arrives.

## Deployed contracts (testnet)

| Contract | Chain | Address |
|---|---|---|
| WeirReactive | Reactive Lasna (5318007) | [`0xd227bed6daA0c1E183fC39a454061763fA416e6A`](https://lasna.reactscan.net/address/0xd227bed6daA0c1E183fC39a454061763fA416e6A) |
| WeirFactory | Unichain Sepolia (1301) | [`0x75C16981357877E426dC5BbA57e950762260952e`](https://sepolia.uniscan.xyz/address/0x75C16981357877E426dC5BbA57e950762260952e) |
| Demo vault | Unichain Sepolia | [`0x7fDe2d4bFeCd26c1019c26a1966e8F2C33543Ecc`](https://sepolia.uniscan.xyz/address/0x7fDe2d4bFeCd26c1019c26a1966e8F2C33543Ecc) |
| Callback proxy (Reactive's) | Unichain Sepolia | `0x775c9B990ADe401060B78D0e98684eEf8d2466C1` |
| USDC (Circle) | Unichain Sepolia | `0x31d0220469e10c4E71834a79b1f276d740d3768F` |

## Evidence: origin event, reaction, callback

One live run on these contracts, 25 of 25 checks passed. Every callback was sent by Reactive's signer, not by us.

| What happens | Origin (Unichain Sepolia) | Reaction (Reactive Lasna) | Callback (Unichain Sepolia) |
|---|---|---|---|
| `createVault`: Reactive starts watching the new vault | [`7a507b30ce…fb2ef6`](https://sepolia.uniscan.xyz/tx/7a507b30ce4db9386edd5235f2c4da90a10258d9ca8c8989cedb79a576fb2ef6) | [`2e152a6382…d32f9a`](https://lasna.reactscan.net/tx/2e152a6382e917de21f187b08f7c3d91a24cc4b81c3b991899bcdbc4c7d32f9a) | — |
| Vendor files an invoice: `settle()` pays it | [`3b9a9f2d07…6f7062`](https://sepolia.uniscan.xyz/tx/3b9a9f2d075d3f126590f3467c97ffa99adb553dd3333a9aa38457bd896f7062) | [`a3901132e6…026243`](https://lasna.reactscan.net/tx/a3901132e62871b84c3605ce1394b1c4c14c79852aa06f21de2acda298026243) | [`218fbae616…3eb4fc`](https://sepolia.uniscan.xyz/tx/218fbae616add01de109d7d175c9d976dac3aa8194f149928a4c0f3dcb3eb4fc) |
| Owner files two invoices, one signature: `settle()` pays the first; the second follows | [`cb02b362e0…142ae7`](https://sepolia.uniscan.xyz/tx/cb02b362e062d4f914271537531f4569054ae354c97e8ba7e723ebcdaa142ae7) | [`d0bc796a58…935e2e`](https://lasna.reactscan.net/tx/d0bc796a585a76b5efb1754714c0d986888e3deae383198e4f291a1a99935e2e) | [`d3819ade56…845689`](https://sepolia.uniscan.xyz/tx/d3819ade5663b10cfe702f2f1ae8d0a2412b844c1dd4b72cf8b5c4f11e845689) |
| USDC deposit into a short vault: `retryShort()` pays the waiting bill | [`e66f5afb50…4bc194`](https://sepolia.uniscan.xyz/tx/e66f5afb50cfe8ee34e91b80f364a7dff93d00cdaa944c29e99d8771004bc194) | [`c8c43e8945…7db907`](https://lasna.reactscan.net/tx/c8c43e89450225549e897fd3096d20ecd5898d00338c0c6ca797945a0e7db907) | [`41d0a5cb11…e92475`](https://sepolia.uniscan.xyz/tx/41d0a5cb111525251601fc1f15fd54f13eaa04b5efcb5d24bbcb1a030fe92475) |
| Schedule a bill, add a recurring bill: Reactive's clock fires; `runDue()` pays both | [`9270b508f1…fd0cad`](https://sepolia.uniscan.xyz/tx/9270b508f1fe8f5df5e56a26b095cfa48592b93b51091206a9d69b699cfd0cad) | [`8adf1aa48b…86520c`](https://lasna.reactscan.net/tx/8adf1aa48bba045a85b36b4f72e1d4215fdc8a099006d9c16f47add36c86520c) | [`6b5dd52caf…835810`](https://sepolia.uniscan.xyz/tx/6b5dd52caf2d2122e60496d32f26597e4809fd684a3c173cc80b75d425835810) |

The same run measured origin to callback at **2 seconds** (Lasna blocks are about 1.1 s, Unichain about 1 s; timestamps are whole seconds, so read it as plus or minus 1 s). Run `node tools/demo/latency.cjs` to see it. All 25 checks and every other transaction are in [`docs/EVIDENCE.md`](docs/EVIDENCE.md).

**Failure and recovery, live:** Reactive was starved of lREACT, so an invoice got no reaction and stayed `Queued`. After a refund, **Send again** (`requeue`) paid it through the callback proxy. 12 of 12 checks: [`docs/FAILURE-TEST.md`](docs/FAILURE-TEST.md).

## Try it

1. Open https://tryweir.vercel.app/#/start and connect a wallet on Unichain Sepolia.
2. Create a company. On **Payees**, approve a vendor wallet. On **Vault**, deposit test USDC (Circle faucet) and copy the invoice link.
3. As the vendor, open the link, connect the approved wallet and file an invoice under the line. See "Paid" a few seconds later with no one signing for the company.
4. File one over the line. See it wait on **Invoices**, then use **Pay it later**.

## Check it

1. `npm run verify`. See `VERIFY PASSED: contracts and web` (contract tests, web tests, site build).
2. `cd contracts && npm test`. See 39 passing tests of the full loop on a local chain.
3. `cd web && npm test` (23 tests) and `cd notifier && npm test` (2 tests).
4. `DEPLOYER_PRIVATE_KEY=0x… VENDOR_PRIVATE_KEY=0x… node contracts/scripts/loop-demo.cjs`. See `fileInvoice … status Queued`, then `callback tx …` about 2 seconds later.
5. The whole run again: `DEPLOYER_PRIVATE_KEY=0x… node tools/demo/onchain-run.cjs <output dir>` (about 6 minutes; needs `cd web && npm ci`, 0.005 Unichain Sepolia ETH and 16 test USDC).

## Deploy it

Fund one key with Unichain Sepolia ETH and about 3 lREACT (send Sepolia ETH to the Reactive faucet `0x9b9BB25f1A81078C544C829c5EB7822d747Cf434`; 1 ETH gives 100 lREACT). Then:

1. `DEPLOYER_PRIVATE_KEY=0x… npm run deploy:testnet`. This writes the addresses to `contracts/deployment.testnet.json` and `web/src/deployment.json`.
2. `cd web && npm run dev`, open http://localhost:5173.
3. Optional: set `ANTHROPIC_API_KEY` for the scan and notes. For email, deploy `notifier/` (variables are listed at the top of `notifier/src/index.js`).

## Repository

| Path | What it is |
|---|---|
| `contracts/contracts/WeirVault.sol` | The company's vault and its callbacks (`settle`, `retryShort`, `runDue`) |
| `contracts/contracts/WeirFactory.sol` | One vault per company |
| `contracts/contracts/WeirReactive.sol` | The reactive contract: subscriptions, `react()`, callbacks and the Cron clock |
| `contracts/contracts/reactive-lib/` | Reactive's base contracts, copied unchanged |
| `contracts/test/Weir.test.cjs` | The 39 contract tests |
| `web/` | The site (React, Vite, viem) and two Vercel functions for the AI scan and notes |
| `notifier/` | The email service (Node, Postgres) |
| `tools/demo/` | The live-run, failure-test, latency and evidence scripts |
| `docs/` | `EVIDENCE.md`, `FAILURE-TEST.md`, sample invoices, a sample Excel report |

## Known limits

- Each callback is paid by the vault in Unichain Sepolia ETH, and each reaction costs the reactive contract about 0.025 lREACT. Keep both funded.
- Reactive does not retry a failed callback. Weir covers it: a stuck invoice can be sent again after 10 minutes, and the owner's **Wake Reactive** restarts the clock after Reactive gives up on a recurring bill.
- Lists are capped so a callback always fits in its gas: 15 recurring bills, 15 scheduled bills, 20 bills waiting for cash.
- Not proven live: a callback that reaches the vault and then reverts. The local tests cover it.
- The AI only advises. Invoices in another currency stay locked until the owner types the USDC amount; Weir does no conversion.

## License

MIT

## Roadmap (not built)

- **Scheduled cross-chain payments.** Swap or bridge USDC when a deposit arrives, or at an exact date and time, then pay a vendor on another chain. Weir does none of this today: it holds and pays USDC on Unichain Sepolia only.
- **Other tokens and chains.** Pay in USDT and other stablecoins, and run vaults on more chains Reactive supports.
- **Mainnet.** A separate deployment (Reactive's mainnet and testnet can't be mixed in one flow), after an audit and with a hard cap on what a vault can hold.
- **More than one owner.** A multisig-style owner, or an approver role that can release waiting bills but can't change the rules.
- **Per-vendor limits.** A line and a daily cap for each payee, not one for the whole vault.
- **Approve by email.** Release a waiting bill from the alert email, with a signature, without opening the site.
- **Invoice-to-contract matching.** Check an invoice against a purchase order or contract amount before it can be paid.
