# Evidence: a live end-to-end run on testnet

One continuous, recorded run of the deployed contracts, driven through the real site ([`tools/demo/demo.cjs`](../tools/demo/demo.cjs); video: [YouTube](https://youtu.be/gHsOfeOkCYw), 2 min 50 s). Every step was asserted on chain: 26 of 26 checks passed. Nothing here is mocked: the founder, two vendors and a stranger are separate wallets, and the payer is the reactive contract on Reactive Lasna. The scan chapter calls the real Anthropic API (Claude Haiku 5.5) on the sample files in [`docs/sample-invoices`](sample-invoices).

This run is on the current deployment (5 December 2026). The video shows the same script on the previous deployment (reactive `0x02D3FA98…5cE37E`, factory `0xE0bcd65A…fa14C4`), before the fixes in the latest contracts. The run passed 26 of 26 checks. Its transaction hashes below were read back from Unichain Sepolia and Reactive Lasna after the run: the vault's logs, the callbacks sent through the callback proxy, and the reactive contract's events for this vault.

| What | Where | Address |
|---|---|---|
| WeirReactive | Reactive Lasna (5318007) | [`0x925E718EA3faB96a4181FD650a08a150D20316Df`](https://lasna.reactscan.net/address/0x925E718EA3faB96a4181FD650a08a150D20316Df) |
| WeirFactory | Unichain Sepolia (1301) | [`0x2d1aFcf2F63B640b157Fe98AE84E6148a293D2DB`](https://sepolia.uniscan.xyz/address/0x2d1aFcf2F63B640b157Fe98AE84E6148a293D2DB) |
| The company's vault in this run | Unichain Sepolia | [`0x291dE4cC0e1b533B3180605c45a90969Cbb40f49`](https://sepolia.uniscan.xyz/address/0x291dE4cC0e1b533B3180605c45a90969Cbb40f49) |
| Callback proxy (Reactive's) | Unichain Sepolia | `0x775c9B990ADe401060B78D0e98684eEf8d2466C1` |

Deployment: reactive contract [`0x63fa469f…7f273e`](https://lasna.reactscan.net/tx/0x63fa469fd0ccb01712bb3e4880acf47f8c80bf124d96d84d36416a97667f273e), `watchFactory` [`0x287db10e…f1cbd1`](https://lasna.reactscan.net/tx/0x287db10eec4598197cd6bf5f61cff5a3148233ce0c221d0f7549c88309f1cbd1). The factory was deployed in block 69591037.

## The full loop: origin event, reaction on Lasna, callback on Unichain

| # | Origin event on Unichain Sepolia | Reaction on Reactive Lasna | Callback on Unichain Sepolia |
|---|---|---|---|
| 1 | `createVault` [`0x8dbe235d…1864c6`](https://sepolia.uniscan.xyz/tx/0x8dbe235d0b0b105670cc9bf152a665d6710d70cee32432aeb89057d0e61864c6): emits `VaultCreated` | `Watching` [`0xeba01de7…e9bcd2`](https://lasna.reactscan.net/tx/0xeba01de73992f418d8935156e5956daceb2d0be6e68ab7ba9cd8a13053e9bcd2): `react()` subscribes to the new vault | (none needed) |
| 2 | An approved vendor files 1 USDC: `fileInvoice` [`0xb12b2831…9187e8`](https://sepolia.uniscan.xyz/tx/0xb12b2831aabe68bc3d7059f5a872909f383e7e018b4bc958b46049d5be9187e8): emits `InvoiceQueued` | `PayRequested` [`0xe885d358…958214`](https://lasna.reactscan.net/tx/0xe885d358efc1dabc3440fe276863818d3bce744a65386778ad3fb3f373958214) | `settle()` pays the vendor: [`0xcac943e3…7fb636`](https://sepolia.uniscan.xyz/tx/0xcac943e3ddb1b175af05dae6cf8924d9131e87929157230ee74b841e687fb636) (block 69592639, `InvoicePaid`) |
| 3 | The founder files the two checked scanned invoices in one signature: `fileMany` [`0x4ba338cb…eec8ea`](https://sepolia.uniscan.xyz/tx/0x4ba338cb52ab2ab50bbc0c5c28fe3caea77b0002a5f77da1b6aed8b16feec8ea): emits two `InvoiceQueued` | `PayRequested` [`0xe02127ad…0a0a58`](https://lasna.reactscan.net/tx/0xe02127ad4cb79e71c5b68f940d9942968127790d040854f4acc6f7172e0a0a58) | `settle()` pays the first scanned invoice: [`0xcee8e65f…67e5d4`](https://sepolia.uniscan.xyz/tx/0xcee8e65ff98e3f1a06b5c9111a864fe0b8df0d2c6da75a4f68fd610d1567e5d4) (block 69592701, `InvoicePaid`) |
| 4 | The same `fileMany` transaction: its second `InvoiceQueued` | `PayRequested` [`0xd47d33bf…6ac02a`](https://lasna.reactscan.net/tx/0xd47d33bfad69ce25d9add11229fd466236c83f968972e3ad42ea5975546ac02a) | `settle()` pays the second scanned invoice: [`0xd9ac8415…7aeab5`](https://sepolia.uniscan.xyz/tx/0xd9ac8415728d8e890bf60f1494d6b7d0df5f868c6edbf3f39a8dd4e0607aeab5) (block 69592702, `InvoicePaid`) |
| 5 | The founder deposits 8 USDC: `transfer` [`0x2d3faf64…976edd`](https://sepolia.uniscan.xyz/tx/0x2d3faf64d444286ec7eb7a252462cd050f02da722a97562e7e1d2daf6d976edd): a `Transfer` into the vault | `RetryRequested` [`0x9672407a…cf840a`](https://lasna.reactscan.net/tx/0x9672407af11108fa78abce3caab83c204a92db5e75138e50c7989f3c60cf840a) | `retryShort()` pays the bill that was short of cash plus reserve: [`0x2bc487a1…0be397`](https://sepolia.uniscan.xyz/tx/0x2bc487a1fe96f180f57595bfd4a4db930cd5b8c150c7b677e0c9cf80370be397) (block 69592799, `InvoicePaid`, `ShortCleared`, `NextDue`) |
| 6 | The founder schedules a bill for a date [`0x3a9d9d58…4cabca`](https://sepolia.uniscan.xyz/tx/0x3a9d9d58ff73208660745eaa2319a8ffcf08e3c8674291032508f8ddda4cabca) and adds a recurring bill [`0xc07864a2…76b789`](https://sepolia.uniscan.xyz/tx/0xc07864a25f0a54bece177a939616ed70ac489cf2cf52b8a919465e302d76b789): both emit `NextDue`, and Reactive subscribes its clock | `DueRequested` [`0x90e5be19…7e4734`](https://lasna.reactscan.net/tx/0x90e5be19ee507c166ed9e9ba1457e31f92cfb29ef79f9a4b2fecff60287e4734) | `runDue()` pays the scheduled invoice and the recurring bill in one callback: [`0x408ab1df…47e04c`](https://sepolia.uniscan.xyz/tx/0x408ab1dfa5462aaea784d129e52d0351ae108e71929db028ac43b3cb6b47e04c) (block 69593033, `SchedulePaid`, `InvoicePaid`, `NextDue`) |

Each callback is sent by Reactive's signer, through its callback proxy, from the reactive contract's `react()` on Lasna. No bot, server or key of ours sent any of them.

## Every transaction the founder and the vendors signed in the run

| Step | Signer | Transaction |
|---|---|---|
| Create the company (vault) | Founder | [`0x8dbe235d…1864c6`](https://sepolia.uniscan.xyz/tx/0x8dbe235d0b0b105670cc9bf152a665d6710d70cee32432aeb89057d0e61864c6) |
| Approve a vendor | Founder | [`0xcb523a0e…c8965d`](https://sepolia.uniscan.xyz/tx/0xcb523a0e7e2dd065dd7e9f3e9f720256da451afa11741851dd4e1b6990c8965d) |
| Set the reserve | Founder | [`0xec72a2cc…287fbe`](https://sepolia.uniscan.xyz/tx/0xec72a2cc97b3f281a312ccd5820ef5c1207ffccc11329a2a123b8935ee287fbe) |
| Deposit USDC | Founder | [`0xc19a49b5…1f9ec7`](https://sepolia.uniscan.xyz/tx/0xc19a49b57fe18f75f519b9c042781ec7b3090b9fc8c35302cce4e5c1701f9ec7) |
| An unapproved wallet asks to be approved | Vendor 2 (Greenleaf) | [`0xc8f583f1…703668`](https://sepolia.uniscan.xyz/tx/0xc8f583f1582e06eb06fd859d2dafae8ec50f6b68c6b6efea43f6979c36703668) |
| Approve a vendor | Founder | [`0x7f2def16…e7986e`](https://sepolia.uniscan.xyz/tx/0x7f2def16d12adad82b88afd814d0fb97d9b0ba96dd7ca0334e36a945cfe7986e) |
| File an invoice | Vendor 1 (Northwind) | [`0xb12b2831…9187e8`](https://sepolia.uniscan.xyz/tx/0xb12b2831aabe68bc3d7059f5a872909f383e7e018b4bc958b46049d5be9187e8) |
| File the checked scanned invoices (one signature) | Founder | [`0x4ba338cb…eec8ea`](https://sepolia.uniscan.xyz/tx/0x4ba338cb52ab2ab50bbc0c5c28fe3caea77b0002a5f77da1b6aed8b16feec8ea) |
| File an invoice | Vendor 2 (Greenleaf) | [`0xd95b6b34…959425`](https://sepolia.uniscan.xyz/tx/0xd95b6b34206b46bb9f7dd27d8aec888c514cb5aba408dbfd18faced065959425) |
| Schedule a waiting bill | Founder | [`0x5e5eb8bd…bb551f`](https://sepolia.uniscan.xyz/tx/0x5e5eb8bd1180fb4b1eaf97d53c52ce5716d17a4ab873662fef8f75afa1bb551f) |
| Deposit USDC | Founder | [`0x2d3faf64…976edd`](https://sepolia.uniscan.xyz/tx/0x2d3faf64d444286ec7eb7a252462cd050f02da722a97562e7e1d2daf6d976edd) |
| File an invoice | Vendor 2 (Greenleaf) | [`0xced94a39…fa9f2d`](https://sepolia.uniscan.xyz/tx/0xced94a39b95d6bfc2adf6b8a78aa1c0bbf8726fa6d7f2d9734e8badc51fa9f2d) |
| Schedule a waiting bill | Founder | [`0x3a9d9d58…4cabca`](https://sepolia.uniscan.xyz/tx/0x3a9d9d58ff73208660745eaa2319a8ffcf08e3c8674291032508f8ddda4cabca) |
| Add a recurring bill | Founder | [`0xc07864a2…76b789`](https://sepolia.uniscan.xyz/tx/0xc07864a25f0a54bece177a939616ed70ac489cf2cf52b8a919465e302d76b789) |
| Stop the recurring bill | Founder | [`0x78125e6c…831f9d`](https://sepolia.uniscan.xyz/tx/0x78125e6c62674802a65adef0d8003bcbd8535d5ee8057db31c1d953c78831f9d) |

## What the run checked

- PASS: company created on chain (0x291dE4cC0e1b533B3180605c45a90969Cbb40f49)
- PASS: Reactive on Lasna is watching the new vault
- PASS: approve Northwind
- PASS: reserve set
- PASS: deposit 8 USDC (on-chain transfer into the vault)
- PASS: an unapproved wallet cannot file (the vault refuses) (NotApprovedPayee)
- PASS: Greenleaf's request is recorded
- PASS: founder approves Greenleaf
- PASS: Reactive paid the approved invoice (2 s from the filing block to the payment block)
- PASS: the scan reads all five files and ticks only the safe, matched ones
- PASS: file the two checked invoices in one signature
- PASS: Reactive paid both scanned invoices (no vendor signed anything)
- PASS: an over-the-line invoice waits for the owner (Waiting)
- PASS: Ask Weir writes a plain-English note on the waiting invoice
- PASS: scheduled 'as soon as we can cover it'
- PASS: it is Scheduled and short (4 + 3 reserve > what the vault holds) (ShortBy 3.25 USDC)
- PASS: deposit 8 more USDC (on-chain transfer into the vault)
- PASS: the deposit itself triggered Reactive to pay the waiting bill
- PASS: a second over-the-line invoice waits
- PASS: scheduled for a date
- PASS: recurring bill added
- PASS: Reactive subscribed its clock (the fast 2-minute tick, because a bill is due in 2 minutes) (0xb49937fb)
- PASS: on the date, Reactive's clock paid the invoice and the recurring bill
- PASS: stop the recurring bill
- PASS: with nothing due, Reactive dropped its clock (no idle tick bills)
- PASS: Excel treasury report downloads

## Also covered by the contract tests (`cd contracts && npm test`, 27 tests)

- A bill blocked only by the daily cap is paid after midnight UTC, and goes back to the owner if its payee was removed meanwhile (needs a UTC day boundary, so it is tested on a local chain).
- A scheduled bill is held while payments are paused, and wakes after the unpause.
- Reactive's clock is slow while the next bill is far away (about every 3 hours, then 17 minutes) and fast as it nears (about 2 minutes); with nothing due it is switched off.
- Access requests: at most 10 pending, one per wallet, dismissed wallets cannot ask again.
- Owner-filed invoices (`fileMany`) go only to approved payees, and the same invoice number from the same payee is refused twice.
- A recurring bill that cannot be paid (short of cash, over the daily cap, paused, payee removed) does not make Reactive call the vault on every tick: it waits for a deposit, the next UTC day, an unpause or an approval.
- Reactive keeps retrying a short vault on every deposit until the vault says `ShortCleared`, so a retry callback that never arrives is not lost.
- Only Weir's reactive contract, through the callback proxy, can call the vault's callback functions.

Known limit: rejecting a bill that was scheduled for a later date does not make the vault re-announce its next wake time, so Reactive's clock stays on until its next tick and then corrects itself.
