# Evidence: a live end-to-end run on testnet

One continuous, recorded run of the deployed contracts, driven through the real site ([`tools/demo/demo.cjs`](../tools/demo/demo.cjs); video: [`docs/weir-demo.mp4`](weir-demo.mp4), 2 min 46 s). Every step was asserted on chain: 22 of 22 checks passed. Nothing here is mocked: the founder, a vendor and a stranger are three wallets, and the payer is the reactive contract on Reactive Lasna.

| What | Where | Address |
|---|---|---|
| WeirReactive | Reactive Lasna (5318007) | [`0x09DA46e1b2C13b87337CfF56d1302aC40C7fcD85`](https://lasna.reactscan.net/address/0x09DA46e1b2C13b87337CfF56d1302aC40C7fcD85) |
| WeirFactory | Unichain Sepolia (1301) | [`0x077fAfd73c6b6a913CA8eCB6781cCaF75f608e77`](https://sepolia.uniscan.xyz/address/0x077fAfd73c6b6a913CA8eCB6781cCaF75f608e77) |
| The company's vault in this run | Unichain Sepolia | [`0xE2b2b2E7b698712171a54bfE1e70eEcEF79be281`](https://sepolia.uniscan.xyz/address/0xE2b2b2E7b698712171a54bfE1e70eEcEF79be281) |
| Callback proxy (Reactive's) | Unichain Sepolia | `0x775c9B990ADe401060B78D0e98684eEf8d2466C1` |

Deployment: reactive contract [`0x1c4ae9f4…bd0b3f`](https://lasna.reactscan.net/tx/0x1c4ae9f4d79ee724c6c716e56161f431fbb5de1a1f992624df4dd23811bd0b3f), `watchFactory` [`0x5684709b…44a1d6`](https://lasna.reactscan.net/tx/0x5684709bd61170d69c5ba63f6388de669568a3fe8ef879f124efd1ec2544a1d6).

## The full loop: origin event, reaction on Lasna, callback on Unichain

| # | Origin event on Unichain Sepolia | Reaction on Reactive Lasna | Callback on Unichain Sepolia |
|---|---|---|---|
| 1 | `createVault` [`0xb6988710…c36a2f`](https://sepolia.uniscan.xyz/tx/0xb69887105b23bb38e6c29f4448cd3d3db839b5c9d0ada14972c2c667fbc36a2f): emits `VaultCreated` | `react()` subscribes to the new vault: `Watching` [`0xae2c9d06…c7620d`](https://lasna.reactscan.net/tx/0xae2c9d069885b1983ec49ef597fad74087887226c5b7d1fbe102e3a9b1c7620d) | |
| 2 | An approved vendor files 1 USDC: `fileInvoice` [`0xd82414e5…86d53c`](https://sepolia.uniscan.xyz/tx/0xd82414e531435250ae5846be2cad1aede37197abc842fbd3d3373020c586d53c): emits `InvoiceQueued` | `PayRequested` [`0xd2a98de2…18b59e`](https://lasna.reactscan.net/tx/0xd2a98de2778797f2e6eafa280a5e05a934195a9627b3d81d41aee5b2b418b59e) | `settle()` pays the vendor: [`0x6ddad107…211f09`](https://sepolia.uniscan.xyz/tx/0x6ddad107b8ff864687d3ff3db38383656e9bba24ef192cde0667dafbb2211f09) (block 69248074, `InvoicePaid`) |
| 3 | The founder deposits 6 USDC: `transfer` [`0xe3cb92b0…a97e44`](https://sepolia.uniscan.xyz/tx/0xe3cb92b09e54ce7865693a92e451c08deba757f49075492c8f28b658dca97e44): a `Transfer` into the vault | `RetryRequested` [`0x9d7cb564…f40788`](https://lasna.reactscan.net/tx/0x9d7cb56492a8fcaa89826dca474840ffb1d8e4ef6ada83539d65c21ad3f40788) | `retryShort()` pays the bill that was short of cash plus reserve: [`0xf22b97b4…2dff0a`](https://sepolia.uniscan.xyz/tx/0xf22b97b4aac61e06d95bd27046c56ccaafb0a1ec18ebd23ea8c9ac40e12dff0a) (`InvoicePaid`) |
| 4 | The founder schedules a bill for a date and adds a recurring bill: `authorize` [`0xbb9b7c0d…0541ea`](https://sepolia.uniscan.xyz/tx/0xbb9b7c0d675da45a401a5fa22f3928926a584079183ffd1daf4b6e8b0f0541ea), `addSchedule` [`0x53683a74…700bc0`](https://sepolia.uniscan.xyz/tx/0x53683a74bb015022084fb0da299b42b99eabb2e60dfe13abb29febce50700bc0): both emit `NextDue`, and Reactive subscribes its clock | The Cron tick fires when the date arrives: `DueRequested` [`0x1a1e92df…35159c`](https://lasna.reactscan.net/tx/0x1a1e92df8ce70394c493d1772dd7253fa564d115fa395c272632d6c29735159c) | `runDue()` pays the scheduled invoice and the recurring bill in one callback: [`0x53fea816…62698f`](https://sepolia.uniscan.xyz/tx/0x53fea81666ac9c88465bb48ec37ef00b97c8f6d761eeb56fafa0630a9162698f) (`SchedulePaid`, `InvoicePaid`) |

Each callback is sent by Reactive's signer, through its callback proxy, from the reactive contract's `react()` on Lasna. No bot, server or key of ours sent any of them.

## Every transaction the founder and the vendors signed in the run

| Step | Signer | Transaction |
|---|---|---|
| Create the company (vault) | Founder | [`0xb6988710…c36a2f`](https://sepolia.uniscan.xyz/tx/0xb69887105b23bb38e6c29f4448cd3d3db839b5c9d0ada14972c2c667fbc36a2f) |
| Approve a vendor | Founder | [`0xa7b4a0ae…962bac`](https://sepolia.uniscan.xyz/tx/0xa7b4a0ae18e03764bf1bee2c7d413a12de85d364fd967934aa8cdf66ed962bac) |
| Set the reserve | Founder | [`0x5792fe49…87bf98`](https://sepolia.uniscan.xyz/tx/0x5792fe499c5e9dc643dd4a406dad9c40b604a8b7d2969e52c5e4f8ddd387bf98) |
| Deposit USDC | Founder | [`0xceaa4cb9…52c114`](https://sepolia.uniscan.xyz/tx/0xceaa4cb9b3db73588887aacbd07a7364bea00bb3bbbbd4abadf933a1d152c114) |
| An unapproved wallet asks to be approved | Vendor 2 (Greenleaf) | [`0x95de35cf…87d89c`](https://sepolia.uniscan.xyz/tx/0x95de35cf2b16b4cff77f649d7439e1283524b04b9269a62779be80f4d487d89c) |
| Approve a vendor | Founder | [`0x159dc094…cd0317`](https://sepolia.uniscan.xyz/tx/0x159dc09451e9b75da860c46b80b5bd29fc941fcf6dc08cdc3b4c857788cd0317) |
| File an invoice | Vendor 1 (Northwind) | [`0xd82414e5…86d53c`](https://sepolia.uniscan.xyz/tx/0xd82414e531435250ae5846be2cad1aede37197abc842fbd3d3373020c586d53c) |
| File an invoice | Vendor 2 (Greenleaf) | [`0x072cfc5e…7f0099`](https://sepolia.uniscan.xyz/tx/0x072cfc5e34de39fdcbdafcea88b80b115ed1a1467e5d345c0db8e09cbe7f0099) |
| Schedule a waiting bill | Founder | [`0x087edfe6…22831e`](https://sepolia.uniscan.xyz/tx/0x087edfe6aadd74fdd275a7b5e30ce28c1e24568f6b171fabbeeb5c72f222831e) |
| Deposit USDC | Founder | [`0xe3cb92b0…a97e44`](https://sepolia.uniscan.xyz/tx/0xe3cb92b09e54ce7865693a92e451c08deba757f49075492c8f28b658dca97e44) |
| File an invoice | Vendor 2 (Greenleaf) | [`0x95a292ac…72d962`](https://sepolia.uniscan.xyz/tx/0x95a292aca6b9e61be5538829a5b2a54e65e97f0f0b762ce54ee4a13d4472d962) |
| Schedule a waiting bill | Founder | [`0xbb9b7c0d…0541ea`](https://sepolia.uniscan.xyz/tx/0xbb9b7c0d675da45a401a5fa22f3928926a584079183ffd1daf4b6e8b0f0541ea) |
| Add a recurring bill | Founder | [`0x53683a74…700bc0`](https://sepolia.uniscan.xyz/tx/0x53683a74bb015022084fb0da299b42b99eabb2e60dfe13abb29febce50700bc0) |
| Stop the recurring bill | Founder | [`0xf9902985…370fc9`](https://sepolia.uniscan.xyz/tx/0xf99029852239f89ea66cd2f5eff5a66c981de8dfb668917d8322ec31d7370fc9) |

## What the run checked

- PASS: company created on chain (0xE2b2b2E7b698712171a54bfE1e70eEcEF79be281)
- PASS: Reactive on Lasna is watching the new vault
- PASS: approve Northwind
- PASS: reserve set
- PASS: deposit 6 USDC
- PASS: an unapproved wallet cannot file (the vault refuses) (NotApprovedPayee)
- PASS: Greenleaf's request is recorded
- PASS: founder approves Greenleaf
- PASS: Reactive paid the approved invoice (5.7s end to end)
- PASS: an over-the-line invoice waits for the owner (Waiting)
- PASS: scheduled 'as soon as we can cover it'
- PASS: it is Scheduled and short (4 + 3 reserve > 5 in the vault) (Scheduled reason 4)
- PASS: deposit 6 more USDC
- PASS: the deposit itself triggered Reactive to pay the waiting bill
- PASS: a second over-the-line invoice waits
- PASS: scheduled for a date
- PASS: recurring bill added
- PASS: Reactive subscribed its clock (the fast 2-minute tick, because a bill is due in 2 minutes) (0xb49937fb)
- PASS: on the date, Reactive's clock paid the invoice and the recurring bill
- PASS: stop the recurring bill
- PASS: with nothing due, Reactive dropped its clock (no idle tick bills)
- PASS: Excel treasury report downloads

## Also covered by the contract tests (`cd contracts && npm test`, 20 tests)

- A bill blocked only by the daily cap is paid after midnight UTC, and goes back to the owner if its payee was removed meanwhile (needs a UTC day boundary, so it is tested on a local chain).
- A scheduled bill is held while payments are paused, and wakes after the unpause.
- Reactive's clock is slow while the next bill is far away (about every 3 hours, then 17 minutes) and fast as it nears (about 2 minutes); with nothing due it is switched off.
- Access requests: at most 10 pending, one per wallet, dismissed wallets cannot ask again.
- Only Weir's reactive contract, through the callback proxy, can call the vault's callback functions.
