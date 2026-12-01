# Weir

Weir pays a company's bills with Reactive Network. Vendors the owner approved file invoices straight to the company's vault on Unichain Sepolia; any other wallet is refused, so the invoice link cannot be spammed, but it can ask the owner to be approved (a name and a note, no invoice), and the owner is alerted. A reactive contract on Reactive Lasna sees each invoice within about a second and calls the vault back to pay it if it is under the owner's line. Bigger bills wait for the owner, who can pay them, or tell Reactive "pay this on a date" or "pay this as soon as we can cover it and still keep our reserve". Recurring bills are paid on Reactive's clock, a bill the daily cap held back is paid after midnight UTC, and a bill that was short of cash is paid as soon as the vault is topped up. No bot, no server.

Not every vendor will file through the link: some send a PDF or a photo. The owner drops those into **Scan invoices**; Claude reads each one, matches the vendor to an approved payee, and flags anything odd (changed bank details, a vendor name that only resembles an approved one, a repeated invoice number, pressure to pay today, hidden instructions aimed at an AI). The checked invoices are filed for the vendors in one signature, and from there Reactive pays them like any other. Claude only ever advises; it never moves money.

- Site: https://tryweir.vercel.app
- Buildathon: Reactive Omni Buildathon, track **Set It and Forget It**
- Demo video (2 min 46 s): [`docs/weir-demo.mp4`](docs/weir-demo.mp4)
- Evidence: every transaction of a live end-to-end run, origin event to callback: [`docs/EVIDENCE.md`](docs/EVIDENCE.md)

## How it works

```
Unichain Sepolia (origin and destination)            Reactive Lasna
────────────────────────────────────────            ──────────────────────────────
WeirFactory.createVault   ── VaultCreated ────────▶  WeirReactive.react
                                                       subscribes to the new vault
                                                       and to USDC Transfers into it
Vendor: vault.fileInvoice ── InvoiceQueued ───────▶  WeirReactive.react
                                                       requests callback ──┐
vault.settle(id)  ◀── callback proxy ─────────────────────────────────────┘
  pays if approved payee, under the line, inside the daily cap and cash
  short of cash ── ShortBy ───────────────────────▶  remembers the vault is short
USDC.transfer(vault) ── Transfer ─────────────────▶  callback vault.retryShort()
vault.addSchedule / authorize(id, date) / cap hit
                    ── NextDue(at) ───────────▶  remembers when the vault next needs the clock;
                                                     subscribes to a Cron tick only while something is due:
                                                     every ~3 h if far away, ~17 min if within 5 h, ~2 min if within 15 min
vault.runDue()  ◀── callback when due ─────────────  Cron tick: calls every due vault, re-picks the tick speed,
                                                     and drops the subscription when nothing is due
```

1. A founder creates a vault from the factory and sends a little ETH with it to pay for Reactive's callbacks. Reactive starts watching the new vault on its own.
2. The founder approves vendor wallets and sets two numbers: the line (most one payment may be) and the daily cap.
3. A vendor opens the founder's invoice link and connects the wallet it wants paid. Not approved yet: the vault refuses its invoices, so the page offers one thing: ask to be approved (a name and a note, no amount). The request appears under the founder's **Needs you** and on **Payees**, with Approve and Dismiss. At most 10 requests wait at once, a wallet can have one, and a dismissed wallet cannot ask again. Approved: the vendor files it. Under the line, the vault queues it and Reactive pays it. Over the line or past the daily cap, it waits on the founder's dashboard, with the reason.
4. On every callback the vault checks again: approved payee, under the line, daily cap, cash plus the owner's reserve, not paused. Only Weir's reactive contract, through Reactive's callback proxy, can call it.
5. Over the line, a bill waits for the owner. The owner can pay it now, or schedule it with one signature: on a date, or "as soon as the vault can cover it and still keep the reserve". A scheduled bill skips the line and the approved list, but not the daily cap, the cash or the reserve. Reactive pays it when the date arrives or the deposit that covers it lands.
6. Past the daily cap, an approved bill under the line is not left for the owner: it is paid after midnight UTC.

## Repository

| Path | What it is |
|---|---|
| `contracts/contracts/WeirVault.sol` | The company's vault, and the callback contract (`settle`, `retryShort`, `runDue`) |
| `contracts/contracts/WeirFactory.sol` | Creates one vault per company and emits `VaultCreated` |
| `contracts/contracts/WeirReactive.sol` | The reactive contract on Lasna: subscriptions, `react()`, callbacks, and a Cron tick it subscribes to only while a vault has something due |
| `contracts/contracts/reactive-lib/` | Reactive's Omni base contracts (`AbstractReactive`, `AbstractCallback`), copied unchanged from `Reactive-Network/reactive-lib-omni` |
| `contracts/test/Weir.test.cjs` | The full loop on one local chain, with a stand-in system contract and callback proxy (23 tests) |
| `contracts/scripts/loop-demo.cjs` | Creates a vault, approves a vendor, files an invoice and waits for Reactive's callback, on testnet |
| `tools/demo/` | The recorded, asserted, live end-to-end run through the real site (`demo.cjs`) and its video overlays |
| `docs/EVIDENCE.md`, `docs/weir-demo.mp4`, `docs/sample-treasury-report.xlsx` | Transaction evidence, the demo video, a sample Excel report from that run |
| `contracts/scripts/deploy.cjs` | Deploys to Lasna and Unichain Sepolia and wires them together |
| `web/` | Landing page, founder dashboard, vendor invoice page (React, Vite, viem) |
| `web/api/` | Two Vercel functions, `scan` (read one invoice document) and `note` (a short advisory note). They answer only the vault's owner, proved by a wallet signature, and keep the Anthropic key off the browser. `_core.ts` holds the logic; `core.test.ts` the tests |
| `web/scripts/` | `scan-live.ts` and `note-live.ts`: run the AI code against the real key |
| `docs/sample-invoices/`, `tools/sample-invoices.cjs` | Five sample invoices (two PDFs, two photos, one fraud attempt) and the script that makes them |

## Check it

1. Run `npm run verify`. See `VERIFY PASSED: contracts and web`. It runs the contract tests and the web tests, then builds the site.
2. Run `cd contracts && npm test`. See 23 passing tests, including:
   - "pays an approved payee under the line through a Reactive callback"
   - "refuses an invoice from a wallet the owner has not approved: no spam"
   - "pays a short bill as soon as the vault is topped up"
   - "pays a recurring bill on Reactive's clock"
   - "a bill blocked only by the daily cap pays itself after midnight UTC"
   - "keeps the reserve: an automatic payment that would dip into it waits for a top-up"
   - "pay this approved bill as soon as we can cover it and still keep the reserve"
   - "a bill scheduled for a date waits for it, then Reactive's clock pays it"
   - "an unapproved wallet can ask the owner for access, once, and the owner sees it"
   - "the owner files scanned invoices for approved payees, in one transaction, and Reactive pays them"
   - "the same invoice number from the same payee is refused, whoever files it"
   - "uses a slow clock while the next bill is far away and a faster one as it nears"
   - "refuses callbacks that are not from the proxy, or not from Weir's reactive contract"

3. Run `cd web && npm test`. See 18 passing tests, 8 of them for the AI functions: owner-only access, a hostile model answer clamped, duplicate and currency checks that do not depend on the model, and refusal of bad uploads before any AI call.
4. Optional, with a key: `cd web && ANTHROPIC_KEY=… npx tsx scripts/scan-live.ts <vault> <owner key file>` reads the sample invoices and prints what Weir noticed.

## Deploy it (testnet)

You need one key funded on two chains:

| Chain | What | Where to get it |
|---|---|---|
| Unichain Sepolia (1301) | ETH for gas | A Unichain Sepolia faucet |
| Reactive Lasna (5318007) | lREACT, about 3 | Send Sepolia ETH to the Reactive faucet: `0x9b9BB25f1A81078C544C829c5EB7822d747Cf434` on Ethereum Sepolia (1 ETH gives 100 lREACT) |

1. Run `DEPLOYER_PRIVATE_KEY=0x… npm run deploy:testnet`. See the `WeirReactive` and `WeirFactory` addresses and the `watchFactory` transaction. They are also written to `contracts/deployment.testnet.json`.
2. The deploy writes the addresses to `web/src/deployment.json`, which the site and the AI functions both read. Run the site with `cd web && npm run dev`. Open http://localhost:5173. The dev server also serves `/api/scan` and `/api/note`.
3. For the AI features, set `ANTHROPIC_API_KEY` (or `ANTHROPIC_KEY`) where the site runs: in Vercel, Project Settings, Environment Variables; locally, in your shell. Without a key the rest of Weir works and the AI panel says it is not set up.

## Use it (a founder)

1. Open https://tryweir.vercel.app/#/start and connect a wallet on Unichain Sepolia.
2. Create a company. See it open on its Overview.
3. On **Payees**, approve a vendor's wallet. On **Vault**, deposit test USDC (Circle faucet, Unichain Sepolia) and copy the invoice link.
4. Invoices that arrive as PDFs or photos: on **Invoices**, click **Scan invoices**, drop the files, check the table, and click **File N invoices** (one signature). Weir holds back anything suspicious, and **Ask Weir about this** on a waiting invoice or an access request gives a short note.
5. Send the link to the vendors who will file themselves. A new vendor's request shows under **Needs you**: approve it on **Payees**. Paid invoices show on **Activity**, with "Paid alone" and the transaction. Waiting ones show on **Invoices**, where **Pay it later** schedules one for a date, or for when the vault can cover it and keep the **reserve** (set on **Rules**).

## Use it (a vendor)

1. Open the founder's invoice link and connect the wallet you want paid.
2. Not approved yet? Enter your business name and a note and click **Ask to be approved**. After the founder approves it, click "I've been approved: check again".
3. File the invoice. Under the line, see "Paid" a few seconds later, with no one signing on the company's side.

## Reactive contract addresses

| Contract | Chain | Address |
|---|---|---|
| System contract | Reactive Lasna | `0x8888888888888888888888888888888888888888` |
| Callback proxy | Unichain Sepolia | `0x775c9B990ADe401060B78D0e98684eEf8d2466C1` |
| USDC (Circle) | Unichain Sepolia | `0x31d0220469e10c4E71834a79b1f276d740d3768F` |
| WeirReactive | Reactive Lasna | `0x09DA46e1b2C13b87337CfF56d1302aC40C7fcD85` |
| WeirFactory | Unichain Sepolia | `0x077fAfd73c6b6a913CA8eCB6781cCaF75f608e77` |

## The loop, on chain

1. Run `DEPLOYER_PRIVATE_KEY=0x… VENDOR_PRIVATE_KEY=0x… node contracts/scripts/loop-demo.cjs`. See `fileInvoice … status Queued`, then `callback tx …` about 2 seconds later.
2. Open [`docs/EVIDENCE.md`](docs/EVIDENCE.md): one recorded run through the real site, with every transaction linked, from the origin event on Unichain Sepolia, through the reaction on Reactive Lasna, to the callback on Unichain Sepolia. The core of it:

| Origin event (Unichain Sepolia) | Reaction (Reactive Lasna) | Callback (Unichain Sepolia) |
|---|---|---|
| `createVault`: `0xb69887105b23bb38e6c29f4448cd3d3db839b5c9d0ada14972c2c667fbc36a2f` | `Watching`: `0xae2c9d069885b1983ec49ef597fad74087887226c5b7d1fbe102e3a9b1c7620d` | |
| `fileInvoice` (`InvoiceQueued`): `0xd82414e531435250ae5846be2cad1aede37197abc842fbd3d3373020c586d53c` | `PayRequested`: `0xd2a98de2778797f2e6eafa280a5e05a934195a9627b3d81d41aee5b2b418b59e` | `settle()`: `0x6ddad107b8ff864687d3ff3db38383656e9bba24ef192cde0667dafbb2211f09` |
| USDC deposit (`Transfer`): `0xe3cb92b09e54ce7865693a92e451c08deba757f49075492c8f28b658dca97e44` | `RetryRequested`: `0x9d7cb56492a8fcaa89826dca474840ffb1d8e4ef6ada83539d65c21ad3f40788` | `retryShort()`: `0xf22b97b4aac61e06d95bd27046c56ccaafb0a1ec18ebd23ea8c9ac40e12dff0a` |
| `authorize` / `addSchedule` (`NextDue`): `0xbb9b7c0d675da45a401a5fa22f3928926a584079183ffd1daf4b6e8b0f0541ea` | Cron tick, `DueRequested`: `0x1a1e92df8ce70394c493d1772dd7253fa564d115fa395c272632d6c29735159c` | `runDue()`: `0x53fea81666ac9c88465bb48ec37ef00b97c8f6d761eeb56fafa0630a9162698f` |

3. Run the same recorded run yourself: `node tools/demo/demo.cjs <output dir>` (needs Playwright, the site on http://localhost:5174, and funded testnet keys in `.rehearsal/`; see the top of the script). It asserts 22 checks on chain and records the video.

## Submission checklist (Reactive Omni Buildathon)

| Requirement | Where |
|---|---|
| Track: Set It and Forget It | An automation anyone can set up: approve vendors, set a line, a daily cap and a reserve; bills pay themselves |
| Public, open-source repository | https://github.com/Ultraviolet01/weir, MIT licensed ([`LICENSE`](LICENSE)) |
| Built during the event | One squashed history dated 1 December 2026, within 5 Nov to 5 Dec; Reactive's base contracts are copied unchanged as a dependency (`contracts/contracts/reactive-lib/`) |
| Deployed contract addresses | The table above, and [`docs/EVIDENCE.md`](docs/EVIDENCE.md) |
| Transaction hashes showing the full loop, origin event to callback | The table above, and [`docs/EVIDENCE.md`](docs/EVIDENCE.md) |
| Demo video under 3 minutes | [`docs/weir-demo.mp4`](docs/weir-demo.mp4), 2 min 46 s |
| Reactive transactions and callbacks visible on chain (Execution) | `react()` on Lasna and the callbacks from Reactive's signer on Unichain Sepolia, all linked in the evidence |
| Reactive contract does real work (Integration) | It creates the subscriptions per vault, pays invoices, retries on deposits, and runs the clock itself, switching it on, faster, slower and off |
| Docs someone else can follow (Craft) | This README: "Check it", "Deploy it", "Use it", and the recorded-run script |

## Known limits

- Each callback is paid by the vault in Unichain Sepolia ETH. A vault with no ETH and some debt stops receiving callbacks until it is topped up (the Vault page shows the balance).
- Reactive's Cron tick is billed whether or not anything is due, so the reactive contract subscribes only while some vault has something due, and picks the tick by how far away that is: about every 2 minutes within 15 minutes, every 17 minutes within 5 hours, every 3 hours beyond. A tick serves at most 10 vaults and reads every watched vault's due time, so a single reactive contract suits a few hundred vaults. Every Reactive reaction costs it about 0.025 lREACT on Lasna at today's gas price; keep it funded (send lREACT to it, or `depositTo` on the system contract).
- A vault's callback can pay at most 8 scheduled invoices per call; the rest are served on the next tick.
- The AI is advice. Its notes and flags never block or release a payment: the vault's rules and the owner's signature do. Documents are sent to Anthropic's API to be read and are not stored by Weir. PDFs up to about 3 MB, photos are shrunk to 1,600 px (HEIC: share as JPEG); at most 20 invoices are filed per signature, and at most 80 AI requests an hour per vault. Each invoice filed from a scan that is under the line makes Reactive react once (about 0.025 lREACT).
- Access requests are the one thing a stranger can write to a vault: a name and a note, at most 10 pending, one per wallet. The owner can turn requests off on the Payees page.
- An approved vendor can file as many invoices as it likes. The line and the daily cap bound what it can be paid without the owner, and the owner can remove its approval at any time.
- Unichain Sepolia's public RPC serves logs for at most 1,000 blocks a request, so the dashboard reads history in 1,000-block ranges and shows the last 3.5 days or so.

## Libraries and AI-generated code

| Library | Used for |
|---|---|
| Reactive `reactive-lib-omni` (base contracts, copied in `contracts/contracts/reactive-lib/`) | `AbstractReactive`, `AbstractCallback`, `ISystemContract` |
| OpenZeppelin Contracts, Hardhat, `solc` 0.8.30 | Contracts and tests |
| `ethers` | The deploy script |
| `viem` | Chain reads and writes in the site |
| React, Vite | The site |
| `@anthropic-ai/sdk` | The scan and note functions (Claude Sonnet 5.5 reads invoice documents; Claude Haiku 5.5 writes the notes) |
| `exceljs` | The dashboard's Excel treasury report (loaded only when exporting) |
| `three` | The landing page's 3D weir (loaded only on the landing page; a flat SVG shows without WebGL) |
| Fraunces, Hanken Grotesk, Geist Mono (Google Fonts, OFL) | The site's type |

Code in this repository was written with the help of Claude Code (Anthropic), directed and reviewed by the author.

## License

MIT
