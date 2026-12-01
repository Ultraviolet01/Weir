# Evidence: a live end-to-end run on testnet

One continuous, recorded run of the deployed contracts, driven through the real site ([`tools/demo/demo.cjs`](../tools/demo/demo.cjs); video: [YouTube](https://youtu.be/gHsOfeOkCYw), 2 min 50 s). Every step was asserted on chain: 26 of 26 checks passed. Nothing here is mocked: the founder, two vendors and a stranger are separate wallets, and the payer is the reactive contract on Reactive Lasna. The scan chapter calls the real Anthropic API (Claude Haiku 5.5) on the sample files in [`docs/sample-invoices`](sample-invoices).

| What | Where | Address |
|---|---|---|
| WeirReactive | Reactive Lasna (5318007) | [`0x02D3FA989cA91819D91B9F4bA6eb6d71c75cE37E`](https://lasna.reactscan.net/address/0x02D3FA989cA91819D91B9F4bA6eb6d71c75cE37E) |
| WeirFactory | Unichain Sepolia (1301) | [`0xE0bcd65A94F5399c657DC5e8A9C2415BB9fa14C4`](https://sepolia.uniscan.xyz/address/0xE0bcd65A94F5399c657DC5e8A9C2415BB9fa14C4) |
| The company's vault in this run | Unichain Sepolia | [`0x62BAF1749da47827315fB4F195D479e68Cb91846`](https://sepolia.uniscan.xyz/address/0x62BAF1749da47827315fB4F195D479e68Cb91846) |
| Callback proxy (Reactive's) | Unichain Sepolia | `0x775c9B990ADe401060B78D0e98684eEf8d2466C1` |

Deployment: reactive contract [`0xf1c99add…c04f31`](https://lasna.reactscan.net/tx/0xf1c99add0231f307834fb02617da45460be969ebd277eb8453423fcb44c04f31), `watchFactory` [`0x8b5fb1e8…e7995a`](https://lasna.reactscan.net/tx/0x8b5fb1e883c58aaf94fc29fa195d38128b420f9da912cbffa25ea86860e7995a). The factory was deployed in block 69250289.

## The full loop: origin event, reaction on Lasna, callback on Unichain

| # | Origin event on Unichain Sepolia | Reaction on Reactive Lasna | Callback on Unichain Sepolia |
|---|---|---|---|
| 1 | `createVault` [`0x55e5fb35…abf3d7`](https://sepolia.uniscan.xyz/tx/0x55e5fb351d4422d8afc83df58848656fb1d4a6e43105375fc53e47e2a3abf3d7): emits `VaultCreated` | `Watching` [`0xdc5a0c5a…124c5d`](https://lasna.reactscan.net/tx/0xdc5a0c5a62a602787a420043785cc69627ffc8a17f0beb4a0ad6f86dc2124c5d): `react()` subscribes to the new vault | (none needed) |
| 2 | An approved vendor files 1 USDC: `fileInvoice` [`0xe608b28c…f5f0a2`](https://sepolia.uniscan.xyz/tx/0xe608b28c513df50c9f3b254583b0c43b9add35b44dc76e1bbd5ebabfbdf5f0a2): emits `InvoiceQueued` | `PayRequested` [`0x923c31c4…827bb0`](https://lasna.reactscan.net/tx/0x923c31c4f84d6bef4973a13bdbf446c804107b675b04be29b4a058fbe9827bb0) | `settle()` pays the vendor: [`0x26a23292…4cfe8d`](https://sepolia.uniscan.xyz/tx/0x26a23292e6ad4e04af01ec02f0527c20590e060ee87317c86da9d7d51e4cfe8d) (block 69264846, `InvoicePaid`) |
| 3 | The founder files the two checked scanned invoices in one signature: `fileMany` [`0xd9494714…7d2e9b`](https://sepolia.uniscan.xyz/tx/0xd9494714ede67edeb5595d9644e8a96716e5c84d06888d168f9e3346177d2e9b): emits two `InvoiceQueued` | `PayRequested` [`0x8858f434…1d3d4f`](https://lasna.reactscan.net/tx/0x8858f434b6d4361ab84211b3ca1267e215f4ad6ff7bc84dc80272d30b71d3d4f) | `settle()` pays the first scanned invoice: [`0x7a240248…da809c`](https://sepolia.uniscan.xyz/tx/0x7a240248d7cfcf15fb548122092b569147eec8eed5889179d432e1617cda809c) (block 69264908, `InvoicePaid`) |
| 4 | The same `fileMany` transaction: its second `InvoiceQueued` | `PayRequested` [`0x82733a3f…da0e84`](https://lasna.reactscan.net/tx/0x82733a3f42bc5f6c62f62c0ba445ccdd8b7ec3b8752c83fbb736fcbee8da0e84) | `settle()` pays the second scanned invoice: [`0xa91bb3db…84fa21`](https://sepolia.uniscan.xyz/tx/0xa91bb3db080a92fc991a6af1d53c5438ae1fe9f2320f9f380a156e41ef84fa21) (block 69264908, `InvoicePaid`) |
| 5 | The founder deposits 8 USDC: `transfer` [`0xd5c12232…69a700`](https://sepolia.uniscan.xyz/tx/0xd5c12232a89df8665f0d2537e18ff25d04f2145a311ada93f6b1e5f67e69a700): a `Transfer` into the vault | `RetryRequested` [`0x23d4614b…368831`](https://lasna.reactscan.net/tx/0x23d4614b35b37ded514bb98ac23f47b2c91b9dfe0a2a1808bb62b667cf368831) | `retryShort()` pays the bill that was short of cash plus reserve: [`0x5071a3b1…0ed644`](https://sepolia.uniscan.xyz/tx/0x5071a3b1d98e085d698e953986173ca92bc4cca8b7d794c32bf026bfe30ed644) (block 69265003, `InvoicePaid`) |
| 6 | The founder schedules a bill for a date [`0xdef49581…6cc4b2`](https://sepolia.uniscan.xyz/tx/0xdef49581b202da509a839875a5eac5d1af0e27c306dc7c1de484c5f4086cc4b2) and adds a recurring bill [`0xa3ffbcb2…8051fa`](https://sepolia.uniscan.xyz/tx/0xa3ffbcb2c5ffb7e5fc9d0ddfc5892ca31417e38af756ff4ad78bc1fb6d8051fa): both emit `NextDue`, and Reactive subscribes its clock | `DueRequested` [`0xd198f2be…abd0b7`](https://lasna.reactscan.net/tx/0xd198f2be9d2bd9dcae034aa2ed1005ee06e14a534503a99532f1d5340aabd0b7) | `runDue()` pays the scheduled invoice and the recurring bill in one callback: [`0x725f14e6…45b159`](https://sepolia.uniscan.xyz/tx/0x725f14e67ada93237dea1bbf3e70d01e42d564c7d15fc5c7609b21f44f45b159) (block 69265182, `SchedulePaid`, `InvoicePaid`, `NextDue`) |

Each callback is sent by Reactive's signer, through its callback proxy, from the reactive contract's `react()` on Lasna. No bot, server or key of ours sent any of them.

## Every transaction the founder and the vendors signed in the run

| Step | Signer | Transaction |
|---|---|---|
| Create the company (vault) | Founder | [`0x55e5fb35…abf3d7`](https://sepolia.uniscan.xyz/tx/0x55e5fb351d4422d8afc83df58848656fb1d4a6e43105375fc53e47e2a3abf3d7) |
| Approve a vendor | Founder | [`0x69c5d08c…4f892d`](https://sepolia.uniscan.xyz/tx/0x69c5d08c86cbe66518d057cfc27e9b9df42446b9e4f863d3c86516b7694f892d) |
| Set the reserve | Founder | [`0x2d33dd35…f9e329`](https://sepolia.uniscan.xyz/tx/0x2d33dd359b56cbfc969531a87a0b1eb9b7119658fdd32608feecb097d1f9e329) |
| Deposit USDC | Founder | [`0x074e63e3…265f74`](https://sepolia.uniscan.xyz/tx/0x074e63e3ed2a5222a8d68a3fe1942018536b3b1671780614d594c50b21265f74) |
| An unapproved wallet asks to be approved | Vendor 2 (Greenleaf) | [`0xa236ea1a…956941`](https://sepolia.uniscan.xyz/tx/0xa236ea1a85119ee66c6853c1b153dfb2d3b9a6427c17d2c00a23f06d0b956941) |
| Approve a vendor | Founder | [`0x42a9932c…0e21bf`](https://sepolia.uniscan.xyz/tx/0x42a9932c71fce579c05186f7ae67db55c74c025f2d10f878f44683c5b20e21bf) |
| File an invoice | Vendor 1 (Northwind) | [`0xe608b28c…f5f0a2`](https://sepolia.uniscan.xyz/tx/0xe608b28c513df50c9f3b254583b0c43b9add35b44dc76e1bbd5ebabfbdf5f0a2) |
| File the checked scanned invoices (one signature) | Founder | [`0xd9494714…7d2e9b`](https://sepolia.uniscan.xyz/tx/0xd9494714ede67edeb5595d9644e8a96716e5c84d06888d168f9e3346177d2e9b) |
| File an invoice | Vendor 2 (Greenleaf) | [`0x2abd5126…22e8e5`](https://sepolia.uniscan.xyz/tx/0x2abd512610d40f3c408ba7387826c5bc7c933246dcc38ec65b103f523422e8e5) |
| Schedule a waiting bill | Founder | [`0x5582f699…63817a`](https://sepolia.uniscan.xyz/tx/0x5582f699a4e7a15b02203eb143f2f711f048351c9f3827ea204fe929c763817a) |
| Deposit USDC | Founder | [`0xd5c12232…69a700`](https://sepolia.uniscan.xyz/tx/0xd5c12232a89df8665f0d2537e18ff25d04f2145a311ada93f6b1e5f67e69a700) |
| File an invoice | Vendor 2 (Greenleaf) | [`0xd92f0681…033cb8`](https://sepolia.uniscan.xyz/tx/0xd92f068112a022b8f8d0a42b836465b22b8411aa47a4e153a815ed2b83033cb8) |
| Schedule a waiting bill | Founder | [`0xdef49581…6cc4b2`](https://sepolia.uniscan.xyz/tx/0xdef49581b202da509a839875a5eac5d1af0e27c306dc7c1de484c5f4086cc4b2) |
| Add a recurring bill | Founder | [`0xa3ffbcb2…8051fa`](https://sepolia.uniscan.xyz/tx/0xa3ffbcb2c5ffb7e5fc9d0ddfc5892ca31417e38af756ff4ad78bc1fb6d8051fa) |
| Stop the recurring bill | Founder | [`0xe5fb2d2e…caf4c6`](https://sepolia.uniscan.xyz/tx/0xe5fb2d2eef916fe9ec771b480d9319a959b8dd09b1cd913cd7c88fefa9caf4c6) |

## What the run checked

- PASS: company created on chain (0x62BAF1749da47827315fB4F195D479e68Cb91846)
- PASS: Reactive on Lasna is watching the new vault
- PASS: approve Northwind
- PASS: reserve set
- PASS: deposit 8 USDC (on-chain transfer into the vault)
- PASS: an unapproved wallet cannot file (the vault refuses) (NotApprovedPayee)
- PASS: Greenleaf's request is recorded
- PASS: founder approves Greenleaf
- PASS: Reactive paid the approved invoice (5.8s end to end)
- PASS: the scan reads all five files and ticks only the safe, matched ones (brightside-photo.png:held greenleaf-gl-88.pdf:ticked northwind-inv-301-photo-copy.jpg:ticked northwind-inv-301.pdf:off northwind-inv-302-new-bank.pdf:held)
- PASS: file the two checked invoices in one signature
- PASS: Reactive paid both scanned invoices (no vendor signed anything)
- PASS: an over-the-line invoice waits for the owner (Waiting)
- PASS: Ask Weir writes a plain-English note on the waiting invoice
- PASS: scheduled 'as soon as we can cover it'
- PASS: it is Scheduled and short (4 + 3 reserve > what the vault holds) (Scheduled reason 4)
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

## Also covered by the contract tests (`cd contracts && npm test`, 23 tests)

- A bill blocked only by the daily cap is paid after midnight UTC, and goes back to the owner if its payee was removed meanwhile (needs a UTC day boundary, so it is tested on a local chain).
- A scheduled bill is held while payments are paused, and wakes after the unpause.
- Reactive's clock is slow while the next bill is far away (about every 3 hours, then 17 minutes) and fast as it nears (about 2 minutes); with nothing due it is switched off.
- Access requests: at most 10 pending, one per wallet, dismissed wallets cannot ask again.
- Owner-filed invoices (`fileMany`) go only to approved payees, and the same invoice number from the same payee is refused twice.
- Only Weir's reactive contract, through the callback proxy, can call the vault's callback functions.

Known limit: rejecting a bill that was scheduled for a later date does not make the vault re-announce its next wake time, so Reactive's clock stays on until its next tick and then corrects itself.
