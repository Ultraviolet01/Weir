# Evidence: a live end-to-end run on testnet

One continuous live run of the deployed contracts, driven by [`tools/demo/onchain-run.cjs`](../tools/demo/onchain-run.cjs) with separate wallets for the founder and two vendors (a third wallet, not approved, is refused). Every step was asserted on chain: 24 of 24 checks passed. Nothing here is mocked: the payer is the reactive contract on Reactive Lasna. The [demo video](https://youtu.be/gHsOfeOkCYw) (2 min 50 s) shows the same flow through the site, with the AI scan, on the previous deployment.

This run is on the deployment of 5 December 2026, which adds recovery for failed callbacks and bounds what a callback has to read (see Known limits in the README). The video shows the same flow through the site on earlier deployments (reactive `0x02D3FA98…5cE37E`, factory `0xE0bcd65A…fa14C4`, and before this one reactive `0x925E718E…0316Df`, factory `0x2d1aFcf2…93D2DB`). Its transaction hashes below were read back from Unichain Sepolia and Reactive Lasna after the run: the vault's logs, the callbacks sent through the callback proxy, and the reactive contract's events for this vault.

| What | Where | Address |
|---|---|---|
| WeirReactive | Reactive Lasna (5318007) | [`0x6580c3E9B20ab03Ec426233F2c8d6b4B3d7f38A2`](https://lasna.reactscan.net/address/0x6580c3E9B20ab03Ec426233F2c8d6b4B3d7f38A2) |
| WeirFactory | Unichain Sepolia (1301) | [`0x9FcDEA91a400FB40306474b628FC2849004b4ae4`](https://sepolia.uniscan.xyz/address/0x9FcDEA91a400FB40306474b628FC2849004b4ae4) |
| The company's vault in this run | Unichain Sepolia | [`0xCe6F55C200f39A1C0Df0A2f6b3990cF8731BBD3D`](https://sepolia.uniscan.xyz/address/0xCe6F55C200f39A1C0Df0A2f6b3990cF8731BBD3D) |
| Callback proxy (Reactive's) | Unichain Sepolia | `0x775c9B990ADe401060B78D0e98684eEf8d2466C1` |

Deployment: reactive contract [`0x814c3f3f…72701a`](https://lasna.reactscan.net/tx/0x814c3f3f0150ff14e209a106678484974534e03492f1603ba21fd4064b72701a), `watchFactory` [`0x41966aa6…b9d047`](https://lasna.reactscan.net/tx/0x41966aa6e85afeee93f304f693da0629c4d9acf9085c1e6f44a4ab77c3b9d047). The factory was deployed in block 69615495.

## The full loop: origin event, reaction on Lasna, callback on Unichain

| # | Origin event on Unichain Sepolia | Reaction on Reactive Lasna | Callback on Unichain Sepolia |
|---|---|---|---|
| 1 | `createVault` [`0xe9629120…9c6cc6`](https://sepolia.uniscan.xyz/tx/0xe96291200c1741aa47736b5a4e8759b4236ff19c115792dc99fddf973c9c6cc6): emits `VaultCreated` | `Watching` [`0x4bf17c3f…81118f`](https://lasna.reactscan.net/tx/0x4bf17c3f8e9bee517f12affa1b086d146eb933c136a53dbcbc31401e6881118f): `react()` subscribes to the new vault | (none needed) |
| 2 | An approved vendor files 1 USDC: `fileInvoice` [`0xb749e6a9…7d1cdb`](https://sepolia.uniscan.xyz/tx/0xb749e6a9c269718c09a4655754a4846a99e2e40c1ee40369493a39ba9a7d1cdb): emits `InvoiceQueued` | `PayRequested` [`0x21eea3f6…43d35d`](https://lasna.reactscan.net/tx/0x21eea3f68902ebe43c6552a22dd56d9c458a4e483656a8d18db051f51343d35d) | `settle()` pays the vendor: [`0x3be49483…ce856c`](https://sepolia.uniscan.xyz/tx/0x3be494835162865543fa42aa6124c2273a162e9fe4169cec1ba681aa55ce856c) (block 69615705, `InvoicePaid`) |
| 3 | The founder files two invoices for approved payees in one signature: `fileMany` [`0xfa723614…3c83c6`](https://sepolia.uniscan.xyz/tx/0xfa72361417e5a5eb035c95165e76b94223a237ab1b7b27f8419def16eb3c83c6): emits two `InvoiceQueued` | `PayRequested` [`0x6fe7efbb…65a62b`](https://lasna.reactscan.net/tx/0x6fe7efbbd8b1fc6b7a4bf9009993288afcf5cb4d95b8f9497431dfeb8265a62b) | `settle()` pays the first invoice from the batch: [`0xfc7e1396…1d0f63`](https://sepolia.uniscan.xyz/tx/0xfc7e1396a05cc893122b8a0e8639fc467b9f0e7e69b8ac595750cd3f6d1d0f63) (block 69615710, `InvoicePaid`) |
| 4 | The same `fileMany` transaction: its second `InvoiceQueued` | `PayRequested` [`0x7913f7a9…7ad965`](https://lasna.reactscan.net/tx/0x7913f7a9b941fb785a27f0c6c28737f3157afdb23b5eab99aa74251a1e7ad965) | `settle()` pays the second invoice from the batch: [`0x2d287040…a43bea`](https://sepolia.uniscan.xyz/tx/0x2d287040f42a94c71960b1b99cc32d331f936e267d47d81aee01c95e83a43bea) (block 69615710, `InvoicePaid`) |
| 5 | The founder deposits 8 USDC: `transfer` [`0x9042e8dc…a614a6`](https://sepolia.uniscan.xyz/tx/0x9042e8dccdf4450ab44a580fad8f561acd1500fede8f3e49e24beed764a614a6): a `Transfer` into the vault | `RetryRequested` [`0xe02ff46e…3a46ab`](https://lasna.reactscan.net/tx/0xe02ff46ee691ef1380e2eb14662bc7626fcd0248fcd1d36a0617a7df4e3a46ab) | `retryShort()` pays the bill that was short of cash plus reserve: [`0xbafd59eb…a23be8`](https://sepolia.uniscan.xyz/tx/0xbafd59eb908939724dcc8d23ed470f835dd190110090a2a0b46163f3c6a23be8) (block 69615722, `InvoicePaid`, `ShortCleared`, `NextDue`) |
| 6 | The founder schedules a bill for a date [`0xd992685b…50e309`](https://sepolia.uniscan.xyz/tx/0xd992685b453b52978218d38b379f14f0f48114e3e240482a902de9daef50e309) and adds a recurring bill [`0xf2a026e3…52aba7`](https://sepolia.uniscan.xyz/tx/0xf2a026e3b55d12803cdbe3a1cfbf4627e6716f037eb0eee6ee0386dc3952aba7): both emit `NextDue`, and Reactive subscribes its clock | `DueRequested` [`0x1513d182…e19a9a`](https://lasna.reactscan.net/tx/0x1513d182f1f4b7440472f73e5fc59cb1708685a05d63f3c4a342f18c16e19a9a) | `runDue()` pays the scheduled invoice and the recurring bill in one callback: [`0x4d36080e…1b3e7e`](https://sepolia.uniscan.xyz/tx/0x4d36080e3f86f7247948f6db26efa92af64d4c0ca50a4df2d0f9fc6b7a1b3e7e) (block 69615906, `SchedulePaid`, `InvoicePaid`, `NextDue`) |

Each callback is sent by Reactive's signer, through its callback proxy, from the reactive contract's `react()` on Lasna. No bot, server or key of ours sent any of them.

## Every transaction the founder and the vendors signed in the run

| Step | Signer | Transaction |
|---|---|---|
| Create the company (vault) | Founder | [`0xe9629120…9c6cc6`](https://sepolia.uniscan.xyz/tx/0xe96291200c1741aa47736b5a4e8759b4236ff19c115792dc99fddf973c9c6cc6) |
| Approve a vendor | Founder | [`0x3550e740…ad0d4b`](https://sepolia.uniscan.xyz/tx/0x3550e740608017f58e6a826fc69c9c19100a893253800da38ce58fb01ead0d4b) |
| Set the reserve | Founder | [`0xb8aafcb8…842375`](https://sepolia.uniscan.xyz/tx/0xb8aafcb879d9845df45afd4642f6778bf406ddce40fb54feb8f7471fa3842375) |
| Deposit USDC | Founder | [`0xd30bd001…f41181`](https://sepolia.uniscan.xyz/tx/0xd30bd001e7fc6cc9764b9982d9f2b16244f6f6a2a65b6346da47e8b373f41181) |
| An unapproved wallet asks to be approved | Vendor 2 (Greenleaf) | [`0x1395c519…bd0fc2`](https://sepolia.uniscan.xyz/tx/0x1395c5198db86bc23df3b3ab0d7dca10b02b6815065417f36ec989da0ebd0fc2) |
| Approve a vendor | Founder | [`0x484eb839…b711ac`](https://sepolia.uniscan.xyz/tx/0x484eb83910617acf77830f23abc5a93996b6067bd9be8bcf6757d5032cb711ac) |
| File an invoice | Vendor 1 (Northwind) | [`0xb749e6a9…7d1cdb`](https://sepolia.uniscan.xyz/tx/0xb749e6a9c269718c09a4655754a4846a99e2e40c1ee40369493a39ba9a7d1cdb) |
| File two invoices for approved payees (one signature) | Founder | [`0xfa723614…3c83c6`](https://sepolia.uniscan.xyz/tx/0xfa72361417e5a5eb035c95165e76b94223a237ab1b7b27f8419def16eb3c83c6) |
| File an invoice | Vendor 2 (Greenleaf) | [`0xbdadc7ef…90f60a`](https://sepolia.uniscan.xyz/tx/0xbdadc7ef82619a01c864173f9da1aa4f591f4ab76b1aad6398c827a21b90f60a) |
| Schedule a waiting bill | Founder | [`0x2a9a9415…2844e0`](https://sepolia.uniscan.xyz/tx/0x2a9a9415da998baf21039429a24a86cc5e0fcf875ec5c790c5a39dc2b02844e0) |
| Deposit USDC | Founder | [`0x9042e8dc…a614a6`](https://sepolia.uniscan.xyz/tx/0x9042e8dccdf4450ab44a580fad8f561acd1500fede8f3e49e24beed764a614a6) |
| File an invoice | Vendor 2 (Greenleaf) | [`0x5ef3a99b…7a5e65`](https://sepolia.uniscan.xyz/tx/0x5ef3a99b3081620225ef18bf5d5ea840f75ea4a6ff87f5362f0aebb6fe7a5e65) |
| Schedule a waiting bill | Founder | [`0xd992685b…50e309`](https://sepolia.uniscan.xyz/tx/0xd992685b453b52978218d38b379f14f0f48114e3e240482a902de9daef50e309) |
| Add a recurring bill | Founder | [`0xf2a026e3…52aba7`](https://sepolia.uniscan.xyz/tx/0xf2a026e3b55d12803cdbe3a1cfbf4627e6716f037eb0eee6ee0386dc3952aba7) |
| Stop the recurring bill | Founder | [`0xeaaff4bd…92adc6`](https://sepolia.uniscan.xyz/tx/0xeaaff4bd6e2bbbf0a027f864f5fd4b795d723651db619b0caeb40c6dde92adc6) |

## What the run checked

- PASS: company created on chain (0xCe6F55C200f39A1C0Df0A2f6b3990cF8731BBD3D)
- PASS: Reactive on Lasna is watching the new vault
- PASS: approve Northwind
- PASS: reserve set
- PASS: deposit 8 USDC (on-chain transfer into the vault)
- PASS: an unapproved wallet cannot file (the vault refuses) (NotApprovedPayee)
- PASS: Greenleaf's request is recorded
- PASS: founder approves Greenleaf
- PASS: Reactive paid the approved invoice (5.4s end to end)
- PASS: the founder files two invoices for approved payees in one signature
- PASS: Reactive paid both owner-filed invoices (no vendor signed anything)
- PASS: an over-the-line invoice waits for the owner
- PASS: it is Scheduled and short (4 + 3 reserve > what the vault holds) (Scheduled reason 4)
- PASS: deposit 8 more USDC (on-chain transfer into the vault)
- PASS: the deposit itself triggered Reactive to pay the waiting bill
- PASS: the vault is no longer short, so Reactive stopped retrying on deposits
- PASS: a second over-the-line invoice waits
- PASS: scheduled for a date
- PASS: recurring bill added
- PASS: Reactive subscribed its clock (the fast 2-minute tick, because a bill is due in 2 minutes) (0xb49937fb)
- PASS: on the date, Reactive's clock paid the invoice and the recurring bill
- PASS: Reactive's record of the due time was cleared by the vault's answer, with no retry needed
- PASS: stop the recurring bill
- PASS: with nothing due, Reactive dropped its clock (no idle tick bills)

## Also covered by the contract tests (`cd contracts && npm test`, 36 tests)

- A bill blocked only by the daily cap is paid after midnight UTC, and goes back to the owner if its payee was removed meanwhile (needs a UTC day boundary, so it is tested on a local chain).
- A scheduled bill is held while payments are paused, and wakes after the unpause.
- Reactive's clock is slow while the next bill is far away (about every 3 hours, then 17 minutes) and fast as it nears (about 2 minutes); with nothing due it is switched off.
- Access requests: at most 10 pending, one per wallet, dismissed wallets cannot ask again.
- Owner-filed invoices (`fileMany`) go only to approved payees, and the same invoice number from the same payee is refused twice.
- A recurring bill that cannot be paid (short of cash, over the daily cap, paused, payee removed) does not make Reactive call the vault on every tick: it waits for a deposit, the next UTC day, an unpause or an approval.
- Reactive keeps retrying a short vault on every deposit until the vault says `ShortCleared`, so a retry callback that never arrives is not lost.
- A `runDue()` callback that gets no answer is asked for again after 5 minutes, up to 3 times; Reactive then stops until the vault announces a due time again. A callback that lands answers Reactive and ends the retrying.
- A vault keeps at most 15 recurring bills, 15 scheduled bills and 20 bills waiting for cash; past that a bill waits for the owner. Every loop in a callback stops starting work when gas runs low and leaves a backlog, which makes the vault ask for another callback at once. A test with every list full and everything due at once pays all of it over several callbacks, none above 770,000 gas (what the vault gets of the 900,000 requested, after the proxy's own reserve).
- A queued bill whose callback never landed can be sent to Reactive again (`requeue`) by its owner or payee, once every 10 minutes.
- Only Weir's reactive contract, through the callback proxy, can call the vault's callback functions.

Known limit: rejecting a bill that was scheduled for a later date does not make the vault re-announce its next wake time, so Reactive's clock stays on until its next tick and then corrects itself.
