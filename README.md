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
| `contracts/contracts/WeirVault.sol` | The company's vault, and the callback contract (`settle`, `retryShort`, `runDue`) |
| `contracts/contracts/WeirFactory.sol` | Creates one vault per company and emits `VaultCreated` |
| `contracts/contracts/WeirReactive.sol` | The reactive contract on Lasna: subscriptions, `react()`, callbacks, and a Cron tick it subscribes to only while a vault has something due |
| `contracts/contracts/reactive-lib/` | Reactive's Omni base contracts (`AbstractReactive`, `AbstractCallback`), copied unchanged from `Reactive-Network/reactive-lib-omni` |
| `contracts/test/Weir.test.cjs` | The full loop on one local chain, with a stand-in system contract and callback proxy (27 tests) |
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
2. Run `cd contracts && npm test`. See 27 passing tests, including:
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
   - "refuses callbacks that are not from the proxy, or not from Weir's reactive contract"

3. Run `cd web && npm test`. See 21 passing tests, 11 of them for the AI functions: owner-only access, vendor names matching apart from a legal suffix, a payee the model picked being checked against the vendor name, a foreign currency being flagged, a hostile model answer clamped, duplicate and currency checks that do not depend on the model, and refusal of bad uploads before any AI call.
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
| WeirReactive | Reactive Lasna | `0x925E718EA3faB96a4181FD650a08a150D20316Df` |
| WeirFactory | Unichain Sepolia | `0x2d1aFcf2F63B640b157Fe98AE84E6148a293D2DB` |

## The loop, on chain

1. Run `DEPLOYER_PRIVATE_KEY=0x… VENDOR_PRIVATE_KEY=0x… node contracts/scripts/loop-demo.cjs`. See `fileInvoice … status Queued`, then `callback tx …` about 2 seconds later.
2. Open [`docs/EVIDENCE.md`](docs/EVIDENCE.md): one recorded run through the real site, with every transaction linked, from the origin event on Unichain Sepolia, through the reaction on Reactive Lasna, to the callback on Unichain Sepolia. The core of it:

| Origin event (Unichain Sepolia) | Reaction (Reactive Lasna) | Callback (Unichain Sepolia) |
|---|---|---|
| `createVault`: `0x55e5fb351d4422d8afc83df58848656fb1d4a6e43105375fc53e47e2a3abf3d7` | `Watching`: `0xdc5a0c5a62a602787a420043785cc69627ffc8a17f0beb4a0ad6f86dc2124c5d` | |
| `fileInvoice` (`InvoiceQueued`): `0xe608b28c513df50c9f3b254583b0c43b9add35b44dc76e1bbd5ebabfbdf5f0a2` | `PayRequested`: `0x923c31c4f84d6bef4973a13bdbf446c804107b675b04be29b4a058fbe9827bb0` | `settle()`: `0x26a23292e6ad4e04af01ec02f0527c20590e060ee87317c86da9d7d51e4cfe8d` |
| `fileMany` of two scanned invoices (`InvoiceQueued` x2): `0xd9494714ede67edeb5595d9644e8a96716e5c84d06888d168f9e3346177d2e9b` | `PayRequested`: `0x8858f434b6d4361ab84211b3ca1267e215f4ad6ff7bc84dc80272d30b71d3d4f` | `settle()`: `0x7a240248d7cfcf15fb548122092b569147eec8eed5889179d432e1617cda809c` |
| USDC deposit (`Transfer`): `0xd5c12232a89df8665f0d2537e18ff25d04f2145a311ada93f6b1e5f67e69a700` | `RetryRequested`: `0x23d4614b35b37ded514bb98ac23f47b2c91b9dfe0a2a1808bb62b667cf368831` | `retryShort()`: `0x5071a3b1d98e085d698e953986173ca92bc4cca8b7d794c32bf026bfe30ed644` |
| `authorize` / `addSchedule` (`NextDue`): `0xa3ffbcb2c5ffb7e5fc9d0ddfc5892ca31417e38af756ff4ad78bc1fb6d8051fa` | Cron tick, `DueRequested`: `0xd198f2be9d2bd9dcae034aa2ed1005ee06e14a534503a99532f1d5340aabd0b7` | `runDue()`: `0x725f14e67ada93237dea1bbf3e70d01e42d564c7d15fc5c7609b21f44f45b159` |

3. Run the same recorded run yourself: `node tools/demo/demo.cjs <output dir>` (needs Playwright, the site on http://localhost:5174, and funded testnet keys in `.rehearsal/`; see the top of the script). It asserts 26 checks on chain and records the video. Then `node tools/demo/evidence.cjs <output dir> "2 min 50 s"` rewrites `docs/EVIDENCE.md` from what the run saw.

## Submission checklist (Reactive Omni Buildathon)

| Requirement | Where |
|---|---|
| Track: Set It and Forget It | One person, no contract experience: connect a wallet, create a vault, approve a vendor, set a limit. After that, bills pay themselves |
| Public, open-source repository | https://github.com/Ultraviolet01/weir, MIT licensed ([`LICENSE`](LICENSE)) |
| Built during the event | Git history starts 30 November 2026, within 5 Nov to 5 Dec; Reactive's base contracts are copied unchanged as a dependency (`contracts/contracts/reactive-lib/`) |
| Deployed contract addresses | The table above, and [`docs/EVIDENCE.md`](docs/EVIDENCE.md) |
| Transaction hashes showing the full loop, origin event to callback | The table above, and [`docs/EVIDENCE.md`](docs/EVIDENCE.md) |
| Demo video under 3 minutes | [YouTube](https://youtu.be/gHsOfeOkCYw) (2 min 50 s, with a voice-over) |
| Reactive transactions and callbacks visible on chain (Execution) | `react()` on Lasna and the callbacks from Reactive's signer on Unichain Sepolia, all linked in the evidence |
| Reactive contract does real work (Integration) | It creates the subscriptions per vault, pays invoices, retries on deposits, and runs the clock itself, switching it on, faster, slower and off |
| Docs someone else can follow (Craft) | The site's own page at `#/docs`, and this README: "Check it", "Deploy it", "Use it", and the recorded-run script |

## Known limits

- Each callback is paid by the vault in Unichain Sepolia ETH. A vault with no ETH and some debt stops receiving callbacks until it is topped up (the Vault page shows the balance).
- Reactive's Cron tick is billed whether or not anything is due, so the reactive contract subscribes only while some vault has something due, and picks the tick by how far away that is: about every 2 minutes within 15 minutes, every 17 minutes within 5 hours, every 3 hours beyond. A tick serves at most 10 vaults and reads every watched vault's due time, so a single reactive contract suits a few hundred vaults. Every Reactive reaction costs it about 0.025 lREACT on Lasna at today's gas price; keep it funded (send lREACT to it, or `depositTo` on the system contract).
- A vault's callback can pay at most 8 scheduled invoices per call; the rest are served on the next tick.
- A recurring bill that cannot be paid (the vault is paused, short of cash, over the daily cap, or the payee is not approved) does not make Reactive call the vault on every tick. It waits for what could change the outcome: a deposit, an unpause, an approval, a change to the limits or the reserve, or the next UTC day for the daily cap. Until then Reactive's clock is off for it. A missed bill is paid once the block clears, and a bill that missed several periods catches up one period per tick.
- Reactive keeps retrying a short vault on every deposit until the vault emits `ShortCleared`, so a retry callback that fails (for example when the vault has no ETH for callbacks) is tried again on the next deposit. Each of those deposits costs one callback.
- The scan: an invoice in another currency stays locked until the owner types its USDC amount (Weir does not convert), and a row whose payee name differs from the vendor on the document is not ticked by default. The model's payee choice is never trusted on its own: the name is compared in code.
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
| `piper-tts` (Piper, open-source text to speech, MIT) with the `en_US-lessac-medium` voice from `rhasspy/piper-voices` | The demo video's voice-over (`tools/demo/narration.py`, `tools/demo/voiceover.py`). Not needed to run the app |
| `@anthropic-ai/sdk` | The scan and note functions (Claude Haiku 5.5 reads invoice documents and writes the notes) |
| `exceljs` | The dashboard's Excel treasury report (loaded only when exporting) |
| Brevo transactional email API (HTTPS, called directly; no SDK) | The notifier's email notices, sent from the verified sender |
| `pg` (node-postgres) | The notifier's database |
| `three` | The landing page's 3D weir (loaded only on the landing page; a flat SVG shows without WebGL) |
| Fraunces, Hanken Grotesk, Geist Mono (Google Fonts, OFL) | The site's type |

Code in this repository was written with the help of Claude Code (Anthropic), directed and reviewed by the author.

## License

MIT
