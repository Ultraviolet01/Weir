# Weir

Weir pays a company's bills with Reactive Network. Vendors file invoices straight to the company's vault on Unichain Sepolia. A reactive contract on Reactive Lasna sees each invoice within about a second and calls the vault back to pay it: if the vendor is one the owner approved and the bill is under the owner's line. Everything else waits for the owner. Recurring bills are paid on Reactive's clock, and a bill that was short of cash is paid as soon as the vault is topped up. No bot, no server.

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
vault.addSchedule ── NextDue(at) ─────────────────▶  remembers when the next bill is due
                                                     Cron100 tick (about every 2 min)
vault.runDue()  ◀── callback when due ─────────────  callback for every vault that is due
```

1. A founder creates a vault from the factory and sends a little ETH with it to pay for Reactive's callbacks. Reactive starts watching the new vault on its own.
2. The founder approves vendor wallets and sets two numbers: the line (most one payment may be) and the daily cap.
3. A vendor opens the founder's invoice link, connects the wallet it wants paid and files the invoice. Approved and under the line: the vault queues it and Reactive pays it. Anything else waits on the founder's dashboard, with the reason.
4. On every callback the vault checks again: approved payee, under the line, daily cap, cash, not paused. Only Weir's reactive contract, through Reactive's callback proxy, can call it.

## Repository

| Path | What it is |
|---|---|
| `contracts/contracts/WeirVault.sol` | The company's vault, and the callback contract (`settle`, `retryShort`, `runDue`) |
| `contracts/contracts/WeirFactory.sol` | Creates one vault per company and emits `VaultCreated` |
| `contracts/contracts/WeirReactive.sol` | The reactive contract on Lasna: subscriptions, `react()`, callbacks, the Cron tick |
| `contracts/contracts/reactive-lib/` | Reactive's Omni base contracts (`AbstractReactive`, `AbstractCallback`), copied unchanged from `Reactive-Network/reactive-lib-omni` |
| `contracts/test/Weir.test.cjs` | The full loop on one local chain, with a stand-in system contract and callback proxy |
| `contracts/scripts/deploy.cjs` | Deploys to Lasna and Unichain Sepolia and wires them together |
| `web/` | Landing page, founder dashboard, vendor invoice page (React, Vite, viem) |

## Check it

1. Run `npm run verify`. See `VERIFY PASSED: contracts and web`. It runs the contract tests and the web tests, then builds the site.
2. Run `cd contracts && npm test`. See 9 passing tests, including:
   - "pays an approved payee under the line through a Reactive callback"
   - "keeps an unknown payee waiting, with no callback at all"
   - "pays a short bill as soon as the vault is topped up"
   - "pays a recurring bill on Reactive's clock"
   - "refuses callbacks that are not from the proxy, or not from Weir's reactive contract"

## Deploy it (testnet)

You need one key funded on two chains:

| Chain | What | Where to get it |
|---|---|---|
| Unichain Sepolia (1301) | ETH for gas | A Unichain Sepolia faucet |
| Reactive Lasna (5318007) | lREACT, about 3 | Send Sepolia ETH to the Reactive faucet: `0x9b9BB25f1A81078C544C829c5EB7822d747Cf434` on Ethereum Sepolia (1 ETH gives 100 lREACT) |

1. Run `DEPLOYER_PRIVATE_KEY=0x… npm run deploy:testnet`. See the `WeirReactive` and `WeirFactory` addresses and the `watchFactory` and `setCron` transactions. They are also written to `contracts/deployment.testnet.json`.
2. Run the site with `cd web && npm run dev` (for your own deployment, add `VITE_FACTORY_ADDRESS=<factory> VITE_REACTIVE_ADDRESS=<reactive>`). Open http://localhost:5173.

## Use it (a founder)

1. Open https://tryweir.vercel.app/#/start and connect a wallet on Unichain Sepolia.
2. Create a company. See it open on its Overview.
3. On **Payees**, approve a vendor's wallet. On **Vault**, deposit test USDC (Circle faucet, Unichain Sepolia) and copy the invoice link.
4. Send the link to the vendor. Their paid invoices show on **Activity**, with "Paid alone" and the transaction. Waiting ones show on **Invoices**.

## Use it (a vendor)

1. Open the founder's invoice link and connect the wallet you want paid.
2. File the invoice. If you are approved and under the line, see "Paid" a few seconds later, with no one signing on the company's side.

## Reactive contract addresses

| Contract | Chain | Address |
|---|---|---|
| System contract | Reactive Lasna | `0x8888888888888888888888888888888888888888` |
| Callback proxy | Unichain Sepolia | `0x775c9B990ADe401060B78D0e98684eEf8d2466C1` |
| USDC (Circle) | Unichain Sepolia | `0x31d0220469e10c4E71834a79b1f276d740d3768F` |
| WeirReactive | Reactive Lasna | `0xF33E6aDDa4CBe67d83fB68bbB852d40b9171Af15` |
| WeirFactory | Unichain Sepolia | `0xF33E6aDDa4CBe67d83fB68bbB852d40b9171Af15` (same address: first transaction of the same deployer on each chain) |

## The loop, on chain

1. Run `DEPLOYER_PRIVATE_KEY=0x… VENDOR_PRIVATE_KEY=0x… node contracts/scripts/loop-demo.cjs`. It creates a vault, approves the vendor, files an invoice and waits for Reactive's callback. See `fileInvoice … status` and `callback tx …`.
2. Recorded run:

| Step | Chain | Transaction |
|---|---|---|
| Reactive contract deployed | Lasna | `0x71f1d1a61e318b4a232bc4cd93ba4b7cadeede24abba90bf6f008978c8ad6f62` |
| `watchFactory` (subscribes to `VaultCreated`) | Lasna | `0x037806480e93efc8d434756e813a7e2b5a6984a59cd05bff8ac1e44af0b62ca7` |
| `setCron(true)` (subscribes to Cron100) | Lasna | `0xa53ace53077fe5e9e437aecc8d1a9e57339e7b39010c374e268dc62c3db4e9df` |
| `createVault` (origin event `VaultCreated`) | Unichain Sepolia | `0xda580ed0da36c83f9d91bc654965144c4fab052e0391a35063d4c6e7a241ff88` |
| Vendor `fileInvoice` (origin event `InvoiceQueued`), block 69225374 | Unichain Sepolia | `0xb7aa60633134e439031561295343a4c1492bcf5125f8becda76735d59bf8f1cc` |
| Reactive callback `settle()` via the proxy, block 69225376, 2 s later | Unichain Sepolia | `0xdee80c83c0384d727ad26f874aa60b04fd684d8ff85d32a1aae82bed6b6f5ace` |

## Known limits

- Each callback is paid by the vault in Unichain Sepolia ETH. A vault with no ETH and some debt stops receiving callbacks until it is topped up (the Vault page shows the balance).
- The Cron tick runs about every 2 minutes and pays at most 10 vaults per tick, carrying on from where it stopped.
- An approved vendor can file as many invoices as it likes. The line and the daily cap bound what it can be paid without the owner.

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
