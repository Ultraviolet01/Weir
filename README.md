# Weir

Weir pays a company's bills with Reactive Network. Vendors the owner approved file invoices straight to the company's vault on Unichain Sepolia; any other wallet is refused, so the invoice link cannot be spammed, but it can ask the owner to be approved (a name and a note, no invoice), and the owner is alerted. A reactive contract on Reactive Lasna sees each invoice within about a second and calls the vault back to pay it if it is under the owner's line. Bigger bills wait for the owner, who can pay them, or tell Reactive "pay this on a date" or "pay this as soon as we can cover it and still keep our reserve". Recurring bills are paid on Reactive's clock, a bill the daily cap held back is paid after midnight UTC, and a bill that was short of cash is paid as soon as the vault is topped up. No bot, no server.

Not every vendor will file through the link: some send a PDF or a photo. The owner drops those into **Scan invoices**; Claude reads each one, matches the vendor to an approved payee, and flags anything odd (changed bank details, a vendor name that only resembles an approved one, a repeated invoice number, pressure to pay today, hidden instructions aimed at an AI). The checked invoices are filed for the vendors in one signature, and from there Reactive pays them like any other. Claude only ever advises; it never moves money.

https://github.com/user-attachments/assets/019c7628-1da4-4929-ad1b-1e74ff719aa4

- Site: https://tryweir.vercel.app
- Buildathon: Reactive Omni Buildathon, track **Set It and Forget It**
- Demo video: https://youtu.be/gHsOfeOkCYw
- Email notices: the owner can have an email sent when a vendor asks to be approved, a bill waits, is paid, or the vault is short of cash (see **Vault** on the site)
- Evidence: every transaction of a live end-to-end run, origin event to callback: [`docs/EVIDENCE.md`](docs/EVIDENCE.md)

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser (site)"]
    Founder["Founder<br/>(owner wallet)"]
    Vendor["Vendor<br/>(invoice link)"]
  end

  subgraph Vercel["Vercel"]
    Site["Site<br/>React + viem"]
    Api["/api/scan, /api/note<br/>(owner-signed)"]
  end

  subgraph Unichain["Unichain Sepolia (1301)"]
    Factory["WeirFactory"]
    Vault["WeirVault<br/>(one per company)"]
    USDC["USDC"]
    Proxy["Callback proxy"]
  end

  subgraph Reactive["Reactive Lasna (5318007)"]
    RX["WeirReactive<br/>react() + Cron clock"]
  end

  subgraph Railway["Railway"]
    Notifier["notifier<br/>watches vaults, sends email"]
    DB[("Postgres<br/>email subscriptions")]
  end

  Anthropic["Anthropic API<br/>(Claude Haiku 5.5)"]
  Brevo["Brevo<br/>(email API)"]
  Owner["Owner inbox"]

  Founder -->|"create, approve, deposit, schedule"| Site
  Vendor -->|"file invoice / ask to be approved"| Site
  Site -->|"signed transactions"| Factory
  Site -->|"signed transactions"| Vault
  Site -->|"sign-up, turn off"| Notifier
  Site --> Api
  Api --> Anthropic

  Factory -->|"VaultCreated"| RX
  Vault -->|"InvoiceQueued, ShortBy, NextDue, requests"| RX
  USDC -->|"Transfer into vault"| RX
  RX -->|"via callback proxy: settle, retryShort, runDue"| Proxy
  Proxy --> Vault
  Vault -->|"USDC payments"| Vendor

  Notifier -->|"reads events"| Vault
  Notifier --> DB
  Notifier -->|"emails"| Brevo
  Brevo --> Owner
```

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
USDC.transfer(vault) ── Transfer ─────────────────▶  callback vault.retryShort(), on every deposit
                                                       until the vault says ShortCleared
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
5. Over the line, a bill waits for the owner. The owner can pay it now (an owner override: it skips the line, the approved list, the daily cap and the reserve, and does not count toward the daily cap), or schedule it with one signature: on a date, or "as soon as the vault can cover it and still keep the reserve". A scheduled bill skips the line and the approved list, but not the daily cap, the cash or the reserve. Reactive pays it when the date arrives or the deposit that covers it lands.
6. Past the daily cap, an approved bill under the line is not left for the owner: it is paid after midnight UTC.

## Repository

| Path | What it is |
|---|---|
| `contracts/contracts/WeirVault.sol` | The company's vault, and the callback contract (`settle`, `retryShort`, `runDue`). Its lists are capped and its loops stop when gas runs low, so a callback always fits (see Known limits) |
| `contracts/contracts/WeirFactory.sol` | Creates one vault per company and emits `VaultCreated` |
| `contracts/contracts/WeirReactive.sol` | The reactive contract on Lasna: subscriptions, `react()`, callbacks, and a Cron tick it subscribes to only while a vault has something due. A `runDue()` request that gets no answer is asked again, up to 3 times |
| `contracts/contracts/reactive-lib/` | Reactive's Omni base contracts (`AbstractReactive`, `AbstractCallback`), copied unchanged from `Reactive-Network/reactive-lib-omni` |
| `contracts/test/Weir.test.cjs` | The full loop on one local chain, with a stand-in system contract and callback proxy (39 tests) |
| `tools/demo/latency.cjs` | Origin-to-callback time for the flows in `docs/EVIDENCE.md`, from block timestamps |
| `tools/demo/failure-run.cjs` | A live failure and its recovery: the reactive contract is starved of lREACT, an invoice gets no reaction, then it is refunded and the invoice is sent again ([`docs/FAILURE-TEST.md`](docs/FAILURE-TEST.md)) |
| `tools/demo/onchain-run.cjs`, `tools/demo/evidence.cjs` | The live run without a browser, and the script that writes the evidence from it |
| `docs/EVIDENCE.md`, `docs/sample-treasury-report.xlsx` | Transaction evidence and a sample Excel report from that run |
| `contracts/scripts/deploy.cjs` | Deploys to Lasna and Unichain Sepolia and wires them together |
| `web/` | Landing page, founder dashboard, vendor invoice page (React, Vite, viem) |
| `web/api/` | Two Vercel functions, `scan` (read one invoice document) and `note` (a short advisory note). They answer only the vault's owner, proved by a wallet signature, and keep the Anthropic key off the browser. `_core.ts` holds the logic; `core.test.ts` the tests |
| `web/scripts/` | `scan-live.ts` and `note-live.ts`: run the AI code against the real key |
| `web/src/notify.ts`, the Vault page's **Email notices** box | The owner types an email and signs with the vault's wallet to confirm it. The signed request goes to the notifier |
| `notifier/` | A Node service on Railway. It watches every vault once a minute and emails the owner when a vendor asks to be approved, a bill waits, is paid, or the vault is short of cash. It also saves and removes emails for signed requests from the owner. Its tests: `cd notifier && npm test` |
| `docs/sample-invoices/`, `tools/sample-invoices.cjs` | Five sample invoices (two PDFs, two photos, one fraud attempt) and the script that makes them |

## Check it

1. Run `npm run verify`. See `VERIFY PASSED: contracts and web`. It runs the contract tests and the web tests, then builds the site.
2. Run `cd contracts && npm test`. See 39 passing tests, including:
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
   - "a recurring bill that cannot be paid waits for its trigger instead of firing on every tick"
   - "a recurring bill short of cash waits for a deposit, then pays"
   - "a recurring bill blocked by the daily cap waits for the next UTC day, not for every tick"
   - "the retry flag survives a retry callback that never arrives"
   - "a runDue callback that gets no answer is asked for again, then Reactive gives up until the vault speaks"
   - "a runDue callback that lands answers Reactive: it is asked once, and the bill is paid"
   - "at most 20 bills wait for cash; the rest wait for the owner, and a top-up pays them over several callbacks"
   - "recurring bills and scheduled invoices all due at once, every list full, are paid over several callbacks with no failure"
   - "the most a callback has to read (every capped list full, none due) stays inside what a callback can spare"
   - "a queued bill whose callback never landed can be sent again, by its owner or payee, after 10 minutes"
   - "after Reactive gives up, resync() starts the clock again even when limits and approvals say nothing"
   - "a tick reads only vaults with something due: its gas does not grow with the number of vaults watched"
   - "more vaults due than a tick reads: every one is served over successive ticks and the clock stays fast meanwhile"
   - "refuses callbacks that are not from the proxy, or not from Weir's reactive contract"

3. Run `cd web && npm test`. See 23 passing tests, 13 of them for the AI functions: owner-only access, vendor names matching apart from a legal suffix, a payee the model picked being checked against the vendor name, a currency that is not clearly US dollars (none, a bare "$", USDT, another) locking the row, a blank vendor name needing a deliberate tick, a hostile model answer clamped, duplicate and currency checks that do not depend on the model, and refusal of bad uploads before any AI call.
4. Run `cd notifier && npm test`. See 2 passing tests: the email text for each vault event, and that a sign-up is accepted only from the vault's owner with a fresh signature.
5. Optional, with a key: `cd web && ANTHROPIC_KEY=… npx tsx scripts/scan-live.ts <vault> <owner key file>` reads the sample invoices and prints what Weir noticed.

## Deploy it (testnet)

You need one key funded on two chains:

| Chain | What | Where to get it |
|---|---|---|
| Unichain Sepolia (1301) | ETH for gas | A Unichain Sepolia faucet |
| Reactive Lasna (5318007) | lREACT, about 3 | Send Sepolia ETH to the Reactive faucet: `0x9b9BB25f1A81078C544C829c5EB7822d747Cf434` on Ethereum Sepolia (1 ETH gives 100 lREACT) |

1. Run `DEPLOYER_PRIVATE_KEY=0x… npm run deploy:testnet`. See the `WeirReactive` and `WeirFactory` addresses and the `watchFactory` transaction. They are also written to `contracts/deployment.testnet.json`.
2. The deploy writes the addresses to `web/src/deployment.json`, which the site and the AI functions both read. Run the site with `cd web && npm run dev`. Open http://localhost:5173. The dev server also serves `/api/scan` and `/api/note`.
3. For the AI features, set `ANTHROPIC_API_KEY` (or `ANTHROPIC_KEY`) where the site runs: in Vercel, Project Settings, Environment Variables; locally, in your shell. Without a key the rest of Weir works and the AI panel says it is not set up.
4. For email notices, deploy `notifier/` as a Railway service in the same project as its Postgres database. Set these variables on the service:
   - `DATABASE_URL`: reference the Postgres service's `DATABASE_URL`
   - `BREVO_API_KEY`: a Brevo API key (secret; set it in the dashboard)
   - `SENDER_EMAIL`: a sender verified in Brevo, for example `weiralerts@gmail.com`
   - `FACTORY`, `FACTORY_BLOCK`, `RPC_URL`: the factory address, its deploy block, and `https://sepolia.unichain.org`
   - `SITE_URL` and `CORS_ORIGIN`: `https://tryweir.vercel.app`
   Generate a public domain for the service, and set `VITE_NOTIFY_URL` on the site to that domain if it differs from the default in `web/src/notify.ts`. Without `BREVO_API_KEY` the service logs each email instead of sending it.

## Use it (a founder)

1. Open https://tryweir.vercel.app/#/start and connect a wallet on Unichain Sepolia.
2. Create a company. See it open on its Overview.
3. On **Payees**, approve a vendor's wallet. On **Vault**, deposit test USDC (Circle faucet, Unichain Sepolia) and copy the invoice link.
4. Invoices that arrive as PDFs or photos: on **Invoices**, click **Scan invoices**, drop the files, check the table, and click **File N invoices** (one signature). Weir holds back anything suspicious, and **Ask Weir about this** on a waiting invoice or an access request gives a short note.
5. Send the link to the vendors who will file themselves. A new vendor's request shows under **Needs you**: approve it on **Payees**. Paid invoices show on **Activity**, with "Paid alone" and the transaction. Waiting ones show on **Invoices**, where **Pay it later** schedules one for a date, or for when the vault can cover it and keep the **reserve** (set on **Rules**).
6. Email notices: on **Vault**, type your email and confirm with your wallet. Your wallet signs a message, which proves the wallet is the owner's, and a confirmation email is sent. You'll get an email when a vendor asks to be approved, a bill waits, is paid, or the vault is short of cash. Turn them off the same way.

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
| WeirReactive | Reactive Lasna | `0xd227bed6daA0c1E183fC39a454061763fA416e6A` |
| WeirFactory | Unichain Sepolia | `0x75C16981357877E426dC5BbA57e950762260952e` |

## The loop, on chain

1. Run `DEPLOYER_PRIVATE_KEY=0x… VENDOR_PRIVATE_KEY=0x… node contracts/scripts/loop-demo.cjs`. See `fileInvoice … status Queued`, then `callback tx …` about 2 seconds later.
2. Open [`docs/EVIDENCE.md`](docs/EVIDENCE.md): one live run on the current contracts (vault `0x7fDe2d4bFeCd26c1019c26a1966e8F2C33543Ecc`, 25 of 25 checks), with every transaction linked, from the origin event on Unichain Sepolia, through the reaction on Reactive Lasna, to the callback on Unichain Sepolia. The core of it:

| Origin event (Unichain Sepolia) | Reaction (Reactive Lasna) | Callback (Unichain Sepolia) |
|---|---|---|
| `createVault`: `0x7a507b30ce4db9386edd5235f2c4da90a10258d9ca8c8989cedb79a576fb2ef6` | `Watching`: `0x2e152a6382e917de21f187b08f7c3d91a24cc4b81c3b991899bcdbc4c7d32f9a` | |
| `fileInvoice` (`InvoiceQueued`): `0x3b9a9f2d075d3f126590f3467c97ffa99adb553dd3333a9aa38457bd896f7062` | `PayRequested`: `0xa3901132e62871b84c3605ce1394b1c4c14c79852aa06f21de2acda298026243` | `settle()`: `0x218fbae616add01de109d7d175c9d976dac3aa8194f149928a4c0f3dcb3eb4fc` |
| `fileMany` of two invoices (`InvoiceQueued` x2): `0xcb02b362e062d4f914271537531f4569054ae354c97e8ba7e723ebcdaa142ae7` | `PayRequested`: `0xd0bc796a585a76b5efb1754714c0d986888e3deae383198e4f291a1a99935e2e` | `settle()`: `0xd3819ade5663b10cfe702f2f1ae8d0a2412b844c1dd4b72cf8b5c4f11e845689` |
| USDC deposit (`Transfer`): `0xe66f5afb50cfe8ee34e91b80f364a7dff93d00cdaa944c29e99d8771004bc194` | `RetryRequested`: `0xc8c43e89450225549e897fd3096d20ecd5898d00338c0c6ca797945a0e7db907` | `retryShort()`: `0x41d0a5cb111525251601fc1f15fd54f13eaa04b5efcb5d24bbcb1a030fe92475` |
| `authorize` / `addSchedule` (`NextDue`): `0x9270b508f1fe8f5df5e56a26b095cfa48592b93b51091206a9d69b699cfd0cad` | Cron tick, `DueRequested`: `0x8adf1aa48bba045a85b36b4f72e1d4215fdc8a099006d9c16f47add36c86520c` | `runDue()`: `0x6b5dd52caf2d2122e60496d32f26597e4809fd684a3c173cc80b75d425835810` |

3. Run the same flow yourself, with no browser: `DEPLOYER_PRIVATE_KEY=0x… node tools/demo/onchain-run.cjs <output dir>` (needs `cd web && npm ci`, and a funded key: about 0.005 Unichain Sepolia ETH and 16 test USDC; the two vendor wallets are created for you and send their USDC back). It asserts 25 checks on chain and takes about 6 minutes, most of it waiting for Reactive's clock. Then `node tools/demo/evidence.cjs <output dir> "2 min 50 s"` rewrites `docs/EVIDENCE.md` from what the run saw.
4. The failure and its recovery, live: [`docs/FAILURE-TEST.md`](docs/FAILURE-TEST.md) (12 of 12 checks). Run it yourself with `DEPLOYER_PRIVATE_KEY=0x… node tools/demo/failure-run.cjs <output dir> <vault>` (about 14 minutes; the key must own the vault and the reactive contract).

## Submission checklist (Reactive Omni Buildathon)

| Requirement | Where |
|---|---|
| Track: Set It and Forget It | One person, no contract experience: connect a wallet, create a vault, approve a vendor, set a limit. After that, bills pay themselves |
| Public, open-source repository | https://github.com/Ultraviolet01/weir, MIT licensed ([`LICENSE`](LICENSE)) |
| Built during the event | Git history starts 30 November 2026, within 5 Nov to 5 Dec; Reactive's base contracts are copied unchanged as a dependency (`contracts/contracts/reactive-lib/`) |
| Deployed contract addresses | The table above, and [`docs/EVIDENCE.md`](docs/EVIDENCE.md) |
| Transaction hashes showing the full loop, origin event to callback | The table above, and [`docs/EVIDENCE.md`](docs/EVIDENCE.md) |
| Demo video under 3 minutes | [YouTube](https://youtu.be/gHsOfeOkCYw) (2 min 50 s, with a voice-over). It shows the same flow through the site on the previous deployment; [`docs/EVIDENCE.md`](docs/EVIDENCE.md) has the run on the current one |
| Reactive transactions and callbacks visible on chain (Execution) | `react()` on Lasna and the callbacks from Reactive's signer on Unichain Sepolia, all linked in the evidence ([`docs/EVIDENCE.md`](docs/EVIDENCE.md)). A failure and its recovery, live: [`docs/FAILURE-TEST.md`](docs/FAILURE-TEST.md) |
| Reactive contract does real work (Integration) | It creates the subscriptions per vault, pays invoices, retries on deposits, and runs the clock itself, switching it on, faster, slower and off |
| Docs someone else can follow (Craft) | The site's own page at `#/docs`, and this README: "Check it", "Deploy it", "Use it" |

## Omni: what the 1-second blocks change for Weir

1. Run `node tools/demo/latency.cjs` (needs `cd web && npm ci`). See **origin → callback: 2 s** for each of the three flows in `docs/EVIDENCE.md` (an invoice filed by a vendor, an invoice filed by the owner, a deposit that retries a short bill), and a block time of about 1.1 s on Lasna and 1.0 s on Unichain Sepolia. Block timestamps are whole seconds, so read each figure as plus or minus 1 s. The failure test's recovery (`requeue`) measured the same, 2 s.
2. What it means in use: a vendor files an invoice and the callback pays it about 2 seconds later, so "Paid" appears while the vendor is still on the invoice page. The buildathon page puts the earlier Reactive at about 7 s per block, so the reaction alone would have taken a block of that length.
3. Where Weir depends on the block time: Reactive's Cron events are counted in Lasna blocks (every 100, 1,000 and 10,000 blocks). The clock tiers in this README (about 2 minutes, 17 minutes, 3 hours) are those counts at about 1 s a block; at 7 s a block the fast tick would be about 12 minutes apart, too slow for "pay on the date" to land in a window of minutes.
4. Where it does not: the vault never counts blocks. Its due times, the daily cap and the 10-minute **Send again** wait all use `block.timestamp` (UTC), as the buildathon asks for chains with very short blocks. Weir does not need sub-second timing, and nothing in it relies on a finality guarantee beyond Reactive reacting to origin events as they arrive.

## Known limits

- Each callback is paid by the vault in Unichain Sepolia ETH. A vault with no ETH and some debt stops receiving callbacks until it is topped up (the Vault page shows the balance).
- Reactive's Cron tick is billed whether or not anything is due, so the reactive contract subscribes only while some vault has something due, and picks the tick by how far away that is: about every 2 minutes within 15 minutes, every 17 minutes within 5 hours, every 3 hours beyond. A tick calls back at most 10 vaults and reads at most 40 vaults that have a due time; vaults with nothing due are never read, so a tick costs the same with 1 vault watched or 200 (a test measures it: about 60,000 gas either way). If more than 40 are due, the clock stays on its fast tick until all are served. Every Reactive reaction costs it about 0.025 lREACT on Lasna at today's gas price; keep it funded (send lREACT to it, or `depositTo` on the system contract).
- A vault's callback pays at most 8 scheduled invoices per call (fewer if gas runs low); the rest are served on the next tick.
- A recurring bill that cannot be paid (the vault is paused, short of cash, over the daily cap, or the payee is not approved) does not make Reactive call the vault on every tick. It waits for what could change the outcome: a deposit, an unpause, an approval, a change to the limits or the reserve, or the next UTC day for the daily cap. Until then Reactive's clock is off for it. A missed bill is paid once the block clears, and a bill that missed several periods catches up one period per tick.
- Reactive Network does not retry a failed callback, and charges it. Weir covers that itself. For `runDue()`, Reactive keeps a vault's due time until the vault answers with the next one, and asks again after 5 minutes, up to 3 times; after that it stops until the vault announces a due time again: adding or stopping a schedule, an unpause, or **Wake Reactive** on the Recurring page (the owner's `resync()`, which always announces the vault's next due time). Changing a payee, the limits or the reserve announces it only when a recurring bill was waiting on a reason, so after a give-up use Wake Reactive. For `settle()`, a queued invoice whose callback never landed can be sent again with **Send again** on the Invoices page; the vault allows it every 10 minutes, to its owner or the payee.
- Proven live, with transactions: Reactive was starved of lREACT, an invoice then got no reaction and stayed `Queued`, and after a refund **Send again** (`requeue`) paid it through the callback proxy ([`docs/FAILURE-TEST.md`](docs/FAILURE-TEST.md), 12 of 12 checks). Not proven live: a callback that reaches the vault and then reverts or runs out of gas. Those paths are covered by the local tests with the gas the proxy leaves the vault.
- A callback must fit in its gas, so the vault's lists are capped: 15 recurring bills, 15 scheduled invoices, 20 invoices waiting for cash. Past that, a bill waits for the owner (the Invoices page shows it as waiting, with the reason) and a new recurring bill is refused until one is stopped. Each callback also stops starting new payments when gas runs low and leaves a backlog, which makes the vault ask Reactive's clock for another callback at once, so a large batch due together is paid over several callbacks about 2 minutes apart, not in one. The callback limit is 900,000 gas and the callback proxy keeps about 130,000 of it; in the tests, with every list full and everything due at once, the busiest callback used about 555,000.
- Reactive keeps retrying a short vault on every deposit until the vault emits `ShortCleared`, so a retry callback that fails (for example when the vault has no ETH for callbacks) is tried again on the next deposit. Each of those deposits costs one callback.
- The scan: an invoice in another currency, or with no clear currency (none, a bare "$", USDT), stays locked until the owner types its USDC amount (Weir does not convert), and a row whose payee name differs from the vendor on the document is not ticked by default. The model's payee choice is never trusted on its own: the name is compared in code.
- The AI is advice. Its notes and flags never block or release a payment: the vault's rules and the owner's signature do. Documents are sent to Anthropic's API to be read and are not stored by Weir. PDFs up to about 3 MB, photos are shrunk to 1,600 px (HEIC: share as JPEG); at most 20 invoices are filed per signature, and at most 80 AI requests an hour per vault. Each invoice filed from a scan that is under the line makes Reactive react once (about 0.025 lREACT).
- Access requests are the one thing a stranger can write to a vault: a name and a note, at most 10 pending, one per wallet. The owner can turn requests off on the Payees page.
- An approved vendor can file as many invoices as it likes. The line and the daily cap bound what it can be paid without the owner, and the owner can remove its approval at any time.
- Unichain Sepolia's public RPC serves logs for at most 1,000 blocks a request, so the dashboard reads history in 1,000-block ranges and shows the last 3.5 days or so.

## Roadmap (not built)

- Scheduled cross-chain payments: swap or bridge USDC when a deposit arrives, or at an exact date and time, then pay an approved vendor on another chain. Reactive already reacts to deposits and runs Weir's clock, so both triggers fit. It would need a swap or bridge call limited to approved routes and payees, a slippage limit, a pending state until funds arrive, and a refund-and-requeue path if the swap fails. Weir does none of this today: it holds and pays USDC on Unichain Sepolia only, and the testnet has no dependable liquidity or bridge route to prove it.

## Libraries and AI-generated code

| Library | Used for |
|---|---|
| Reactive `reactive-lib-omni` (base contracts, copied in `contracts/contracts/reactive-lib/`) | `AbstractReactive`, `AbstractCallback`, `ISystemContract` |
| OpenZeppelin Contracts, Hardhat, `solc` 0.8.30 | Contracts and tests |
| `ethers` | The deploy script |
| `viem` | Chain reads and writes in the site |
| React, Vite | The site |
| `@anthropic-ai/sdk` | The scan and note functions (Claude Haiku 5.5 reads invoice documents and writes the notes) |
| `exceljs` | The dashboard's Excel treasury report (loaded only when exporting) |
| Brevo transactional email API (HTTPS, called directly; no SDK) | The notifier's email notices, sent from the verified sender |
| `pg` (node-postgres) | The notifier's database |
| `three` | The landing page's 3D weir (loaded only on the landing page; a flat SVG shows without WebGL) |
| Fraunces, Hanken Grotesk, Geist Mono (Google Fonts, OFL) | The site's type |

Code in this repository was written with the help of Claude Code (Anthropic), directed and reviewed by the author.

## License

MIT
