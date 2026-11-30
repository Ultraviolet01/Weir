# Weir

Weir pays a company's bills with Reactive Network. Vendors the owner approved file invoices straight to the company's vault on Unichain Sepolia; any other wallet is refused, so the invoice link cannot be spammed. A reactive contract on Reactive Lasna sees each invoice within about a second and calls the vault back to pay it if it is under the owner's line. Bigger bills wait for the owner. Recurring bills are paid on Reactive's clock, and a bill that was short of cash is paid as soon as the vault is topped up. No bot, no server.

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
3. A vendor opens the founder's invoice link and connects the wallet it wants paid. Not approved yet: the page shows the address to send the founder, and the vault would refuse the invoice anyway. Approved: the vendor files it. Under the line, the vault queues it and Reactive pays it. Over the line or past the daily cap, it waits on the founder's dashboard, with the reason.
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
2. Run `cd contracts && npm test`. See 10 passing tests, including:
   - "pays an approved payee under the line through a Reactive callback"
   - "refuses an invoice from a wallet the owner has not approved: no spam"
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
2. Not approved yet? Copy your address from the page and send it to the founder. After they approve it, click "I've been approved: check again".
3. File the invoice. Under the line, see "Paid" a few seconds later, with no one signing on the company's side.

## Reactive contract addresses

| Contract | Chain | Address |
|---|---|---|
| System contract | Reactive Lasna | `0x8888888888888888888888888888888888888888` |
| Callback proxy | Unichain Sepolia | `0x775c9B990ADe401060B78D0e98684eEf8d2466C1` |
| USDC (Circle) | Unichain Sepolia | `0x31d0220469e10c4E71834a79b1f276d740d3768F` |
| WeirReactive | Reactive Lasna | `0x7E7476ef39eA70D1B3F2A1AF7fD93c3e65b6B6d6` |
| WeirFactory | Unichain Sepolia | `0x09DA46e1b2C13b87337CfF56d1302aC40C7fcD85` |

## The loop, on chain

1. Run `DEPLOYER_PRIVATE_KEY=0x… VENDOR_PRIVATE_KEY=0x… node contracts/scripts/loop-demo.cjs`. It creates a vault, approves the vendor, files an invoice and waits for Reactive's callback. See `fileInvoice … status` and `callback tx …`.
2. Recorded runs:

| Step | Chain | Transaction |
|---|---|---|
| Reactive contract deployed | Lasna | `0x7e667d957ef77f74896123d34989ad8800fe0515213e0433729ae622a1dc821c` |
| `watchFactory` (subscribes to `VaultCreated`) | Lasna | `0x6567af2a412619793360e8391b1a144f78e5987fc4c514b914ba020dee4919cf` |
| `setCron(true)` (subscribes to Cron100) | Lasna | `0x77f35b21d8bbdaa7ed7fbe67981f114cfe7cc65c2bbffecff96bf6f25e6e7205` |
| `createVault` (origin event `VaultCreated`) | Unichain Sepolia | `0x54e490323208408342df8e5f98b911ddc4afb815764d71146d4acb1b14b31b48` |
| Approved vendor `fileInvoice` (origin event `InvoiceQueued`) | Unichain Sepolia | `0x6ee6e83c923e164ae818801c495a9dee0f55aaeb3f091303f34abf4b49ace252` |
| Reactive callback `settle()` via the proxy, 2 s later | Unichain Sepolia | `0x74bc37c04eebeb1b9a03a2ce76e1757229162eefc572a1bf4780c00d50ca149d` |
| Reactive callback `runDue()` on the Cron tick (earlier deployment) | Unichain Sepolia | `0x724ff128d969a7a01060b2b6740a0890c4687ad8524ac4e0f5ea75617f084614` |

## Known limits

- Each callback is paid by the vault in Unichain Sepolia ETH. A vault with no ETH and some debt stops receiving callbacks until it is topped up (the Vault page shows the balance).
- The Cron tick runs about every 2 minutes and pays at most 10 vaults per tick, carrying on from where it stopped.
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
