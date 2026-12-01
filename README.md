# Weir

Weir pays a company's bills with Reactive Network. Vendors the owner approved file invoices straight to the company's vault on Unichain Sepolia; any other wallet is refused, so the invoice link cannot be spammed. A reactive contract on Reactive Lasna sees each invoice within about a second and calls the vault back to pay it if it is under the owner's line. Bigger bills wait for the owner, who can pay them, or tell Reactive "pay this on a date" or "pay this as soon as we can cover it and still keep our reserve". Recurring bills are paid on Reactive's clock, a bill the daily cap held back is paid after midnight UTC, and a bill that was short of cash is paid as soon as the vault is topped up. No bot, no server.

- Site: https://tryweir.vercel.app
- Buildathon: Reactive Omni Buildathon, track **Set It and Forget It**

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
                                                     subscribes to Cron100 only while something is due
vault.runDue()  ◀── callback when due ─────────────  Cron100 tick (about every 2 min): calls every due vault;
                                                     drops the Cron subscription when nothing is due
```

1. A founder creates a vault from the factory and sends a little ETH with it to pay for Reactive's callbacks. Reactive starts watching the new vault on its own.
2. The founder approves vendor wallets and sets two numbers: the line (most one payment may be) and the daily cap.
3. A vendor opens the founder's invoice link and connects the wallet it wants paid. Not approved yet: the page shows the address to send the founder, and the vault would refuse the invoice anyway. Approved: the vendor files it. Under the line, the vault queues it and Reactive pays it. Over the line or past the daily cap, it waits on the founder's dashboard, with the reason.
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
| `contracts/test/Weir.test.cjs` | The full loop on one local chain, with a stand-in system contract and callback proxy |
| `contracts/scripts/deploy.cjs` | Deploys to Lasna and Unichain Sepolia and wires them together |
| `web/` | Landing page, founder dashboard, vendor invoice page (React, Vite, viem) |

## Check it

1. Run `npm run verify`. See `VERIFY PASSED: contracts and web`. It runs the contract tests and the web tests, then builds the site.
2. Run `cd contracts && npm test`. See 16 passing tests, including:
   - "pays an approved payee under the line through a Reactive callback"
   - "refuses an invoice from a wallet the owner has not approved: no spam"
   - "pays a short bill as soon as the vault is topped up"
   - "pays a recurring bill on Reactive's clock"
   - "a bill blocked only by the daily cap pays itself after midnight UTC"
   - "keeps the reserve: an automatic payment that would dip into it waits for a top-up"
   - "pay this approved bill as soon as we can cover it and still keep the reserve"
   - "a bill scheduled for a date waits for it, then Reactive's clock pays it"
   - "refuses callbacks that are not from the proxy, or not from Weir's reactive contract"

## Deploy it (testnet)

You need one key funded on two chains:

| Chain | What | Where to get it |
|---|---|---|
| Unichain Sepolia (1301) | ETH for gas | A Unichain Sepolia faucet |
| Reactive Lasna (5318007) | lREACT, about 3 | Send Sepolia ETH to the Reactive faucet: `0x9b9BB25f1A81078C544C829c5EB7822d747Cf434` on Ethereum Sepolia (1 ETH gives 100 lREACT) |

1. Run `DEPLOYER_PRIVATE_KEY=0x… npm run deploy:testnet`. See the `WeirReactive` and `WeirFactory` addresses and the `watchFactory` transaction. They are also written to `contracts/deployment.testnet.json`.
2. Run the site with `cd web && npm run dev` (for your own deployment, add `VITE_FACTORY_ADDRESS=<factory> VITE_REACTIVE_ADDRESS=<reactive>`). Open http://localhost:5173.

## Use it (a founder)

1. Open https://tryweir.vercel.app/#/start and connect a wallet on Unichain Sepolia.
2. Create a company. See it open on its Overview.
3. On **Payees**, approve a vendor's wallet. On **Vault**, deposit test USDC (Circle faucet, Unichain Sepolia) and copy the invoice link.
4. Send the link to the vendor. Their paid invoices show on **Activity**, with "Paid alone" and the transaction. Waiting ones show on **Invoices**.

## Use it (a vendor)

1. Open the founder's invoice link and connect the wallet you want paid.
2. Not approved yet? Copy your address from the page and send it to the founder. After they approve it, click "I've been approved: check again".
3. File the invoice. Under the line, see "Paid" a few seconds later, with no one signing on the company's side.

## Reactive contract addresses

| Contract | Chain | Address |
|---|---|---|
| System contract | Reactive Lasna | `0x8888888888888888888888888888888888888888` |
| Callback proxy | Unichain Sepolia | `0x775c9B990ADe401060B78D0e98684eEf8d2466C1` |
| USDC (Circle) | Unichain Sepolia | `0x31d0220469e10c4E71834a79b1f276d740d3768F` |
| WeirReactive | Reactive Lasna | `0xf1F6fced5eccb7dA5Cb2a22831438A86311D4887` |
| WeirFactory | Unichain Sepolia | `0xd227bed6daA0c1E183fC39a454061763fA416e6A` |

## The loop, on chain

1. Run `DEPLOYER_PRIVATE_KEY=0x… VENDOR_PRIVATE_KEY=0x… node contracts/scripts/loop-demo.cjs`. It creates a vault, approves the vendor, files an invoice and waits for Reactive's callback. See `fileInvoice … status` and `callback tx …`.
2. Recorded runs on the current deployment:

| Step | Chain | Transaction |
|---|---|---|
| Reactive contract deployed | Lasna | `0xf806f9399925e7ac5b699deb98ed21cb2047d39a23767f8102ce06e0633b08c3` |
| `watchFactory` (subscribes to `VaultCreated`) | Lasna | `0x44d6298304e7c7087056e6fd1479fa07f4908cc3316f6fa1fac7d8e446081fdd` |
| `createVault` (origin event `VaultCreated`) | Unichain Sepolia | `0x3fa0e39a7d9f28632b544b98d30a6abebd54f2a2ab917bfaa323d35f429724ce` |
| Approved vendor `fileInvoice` (origin event `InvoiceQueued`) | Unichain Sepolia | `0x8b69a09ea2e9ee4763d819ae169e8b462b08c1a9b31da4d27941b74c0b1ecc0b` |
| Reactive callback `settle()` via the proxy, 2 s later | Unichain Sepolia | `0xfbcda58b361c7a5bf68b3923a606a252a25b0534e559235e334507e76453ddf8` |
| Owner schedules a bill for a date (`authorize`, origin event `NextDue`: Reactive subscribes its clock) | Unichain Sepolia | `0x568416187badf49d803b0797e61ba80295ce40831bb3f6c1e8cd1ce174332e7d` |
| The date arrives: Reactive's Cron tick calls `runDue()` through the proxy (the vault holds no USDC, so it reports `ShortBy`); the clock is then dropped | Unichain Sepolia | `0xa19eb1553621eaec4b1cedf6f154634684906b356eb36237c0505307e0829dd9` |
| Reactive callback `settle()` for a bill short of cash plus reserve (`ShortBy`) | Unichain Sepolia | `0x28db4ad9010de24417fa3fea125152584a37880bd23516c9b1b4de0773e86604` |

The full browser test (create a company, approve, set limits and reserve, pause, file, schedule, wait for the clock, reject, export) ran against these contracts on testnet and passed.

## Known limits

- Each callback is paid by the vault in Unichain Sepolia ETH. A vault with no ETH and some debt stops receiving callbacks until it is topped up (the Vault page shows the balance).
- The Cron tick runs about every 2 minutes, only while some vault has something due (every tick is billed, due or not), and serves at most 10 vaults per tick, carrying on from where it stopped. Every Reactive reaction costs the reactive contract about 0.025 lREACT on Lasna at today's gas price; keep it funded (`depositTo` on the system contract, or send lREACT to it).
- A vault's callback can pay at most 8 scheduled invoices per call; the rest are served on the next tick.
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
| `exceljs` | The dashboard's Excel treasury report (loaded only when exporting) |
| `three` | The landing page's 3D weir (loaded only on the landing page; a flat SVG shows without WebGL) |
| Fraunces, Hanken Grotesk, Geist Mono (Google Fonts, OFL) | The site's type |

Code in this repository was written with the help of Claude Code (Anthropic), directed and reviewed by the author.

## License

MIT
