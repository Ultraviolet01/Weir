# Weir site

The landing page, the founder's dashboard and the vendor's invoice page. React, Vite and viem, talking straight to the chain: no backend.

| Route | What it is |
|---|---|
| `#/` | Landing page, with the 3D weir |
| `#/start` | Connect a wallet, open your companies, create a vault (sends a little ETH with it for Reactive's callbacks) |
| `#/send/<vault>` | A company's invoice link, for vendors: connect, file the invoice on chain, watch Reactive pay it |
| `#/app/<page>?vault=0x…` | The dashboard for one vault. With no `vault`, a demo company |

| Dashboard page | Shows | Owner can sign |
|---|---|---|
| Overview | Balance, what needs you, today's spend against the cap, the payer on Reactive, recent events, recurring bills, rules | |
| Invoices | Every invoice vendors filed, its status and the vault's checks | `release` (pay it now), `reject` |
| Payees | The wallets Reactive may pay without you | `setPayee` |
| Recurring | Bills paid on Reactive's clock | `addSchedule`, `stopSchedule` |
| Activity | Every vault event with its transaction | |
| Rules | The line and the daily cap; pause | `setLimits`, `setPaused` |
| Vault | Invoice link, deposit, withdraw, gas for Reactive | `withdraw`, `withdrawGas` (deposit and gas top-up: any wallet) |

Every action is simulated first (a refusal shows the vault's reason and costs nothing), then signed in the connected wallet. Anyone can view a vault; only its owner can sign.

## Run it

1. Run `npm ci && npm run dev`. Open http://localhost:5173.
2. Run `npm test` (unit tests) and `npm run build`.

Build-time settings (all optional; the deployed testnet contracts are the default):

| Variable | Meaning |
|---|---|
| `VITE_NETWORK` | `testnet` (Unichain Sepolia, default) or `local` (Hardhat) |
| `VITE_RPC_URL` | Override the RPC |
| `VITE_FACTORY_ADDRESS` | The WeirFactory to create and look up vaults with |
| `VITE_REACTIVE_ADDRESS` | The WeirReactive contract on Lasna (for the Reactscan link) |
| `VITE_USDC_ADDRESS` | The token vaults hold |
| `VITE_VAULT_ADDRESS` | A vault to show by default |
