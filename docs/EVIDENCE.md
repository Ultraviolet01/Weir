# Evidence: a live end-to-end run on testnet

One continuous, recorded run of the deployed contracts, driven through the real site ([`tools/demo/demo.cjs`](../tools/demo/demo.cjs); video: [`docs/weir-demo.mp4`](weir-demo.mp4), 2 min 44 s). Every step was asserted on chain: 26 of 26 checks passed. Nothing here is mocked: the founder, two vendors and a stranger are separate wallets, and the payer is the reactive contract on Reactive Lasna. The scan chapter calls the real Anthropic API (Claude Haiku 5.5) on the sample files in [`docs/sample-invoices`](sample-invoices).

| What | Where | Address |
|---|---|---|
| WeirReactive | Reactive Lasna (5318007) | [`0x02D3FA989cA91819D91B9F4bA6eb6d71c75cE37E`](https://lasna.reactscan.net/address/0x02D3FA989cA91819D91B9F4bA6eb6d71c75cE37E) |
| WeirFactory | Unichain Sepolia (1301) | [`0xE0bcd65A94F5399c657DC5e8A9C2415BB9fa14C4`](https://sepolia.uniscan.xyz/address/0xE0bcd65A94F5399c657DC5e8A9C2415BB9fa14C4) |
| The company's vault in this run | Unichain Sepolia | [`0x43E043085702D4e0f726e1A5ce970D4B0BAA2342`](https://sepolia.uniscan.xyz/address/0x43E043085702D4e0f726e1A5ce970D4B0BAA2342) |
| Callback proxy (Reactive's) | Unichain Sepolia | `0x775c9B990ADe401060B78D0e98684eEf8d2466C1` |

Deployment: reactive contract [`0xf1c99add…c04f31`](https://lasna.reactscan.net/tx/0xf1c99add0231f307834fb02617da45460be969ebd277eb8453423fcb44c04f31), `watchFactory` [`0x8b5fb1e8…e7995a`](https://lasna.reactscan.net/tx/0x8b5fb1e883c58aaf94fc29fa195d38128b420f9da912cbffa25ea86860e7995a). The factory was deployed in block 69250289.

## The full loop: origin event, reaction on Lasna, callback on Unichain

| # | Origin event on Unichain Sepolia | Reaction on Reactive Lasna | Callback on Unichain Sepolia |
|---|---|---|---|
| 1 | `createVault` [`0xfc57dce9…3fc75f`](https://sepolia.uniscan.xyz/tx/0xfc57dce94ea3a0597cd4762341b505ff61c9d09c3fa54c14bf50f3fe613fc75f): emits `VaultCreated` | `Watching` [`0xf66c6631…3bac82`](https://lasna.reactscan.net/tx/0xf66c6631969cf623e33a00ecb8c0f65a9a48c153a64ab8097164c05bac3bac82): `react()` subscribes to the new vault | (none needed) |
| 2 | An approved vendor files 1 USDC: `fileInvoice` [`0x46b5ec8d…57b777`](https://sepolia.uniscan.xyz/tx/0x46b5ec8d2d8461691786803c46031f10688c5d216efa24904ca7c83b2d57b777): emits `InvoiceQueued` | `PayRequested` [`0x5f144711…3cac7f`](https://lasna.reactscan.net/tx/0x5f1447117023b60302823a79e39a5007d7d3e3770125c13c994dda72a03cac7f) | `settle()` pays the vendor: [`0xf8a9766d…292951`](https://sepolia.uniscan.xyz/tx/0xf8a9766d4845da1e7e798e050b94c0618183b99cc61232ff128bffb8c9292951) (block 69253946, `InvoicePaid`) |
| 3 | The founder files the two checked scanned invoices in one signature: `fileMany` [`0xdc01537c…82ef78`](https://sepolia.uniscan.xyz/tx/0xdc01537c7547b844a031346c6b30576d6ea54706d8ffded769802cb80c82ef78): emits two `InvoiceQueued` | `PayRequested` [`0x304932b3…ce10c7`](https://lasna.reactscan.net/tx/0x304932b362b053ff3895ef2fbde721891e0d40a417fc657fec66a0aef7ce10c7) | `settle()` pays the first scanned invoice: [`0x044a4e3b…b9b5b5`](https://sepolia.uniscan.xyz/tx/0x044a4e3bcedd47cc4098f6c8527913a71374d13e3addd0f7c9777cbef1b9b5b5) (block 69253972, `InvoicePaid`) |
| 4 | The same `fileMany` transaction: its second `InvoiceQueued` | `PayRequested` [`0x0b954dc8…11acf9`](https://lasna.reactscan.net/tx/0x0b954dc8f1d1ccb723591e074686855ca87783913c62ca0237319fa02c11acf9) | `settle()` pays the second scanned invoice: [`0xfad93074…af96da`](https://sepolia.uniscan.xyz/tx/0xfad930742291341691f5451647654e3c67f7ba3c062a9af1f424739914af96da) (block 69253972, `InvoicePaid`) |
| 5 | The founder deposits 8 USDC: `transfer` [`0xc2f00aec…d4365f`](https://sepolia.uniscan.xyz/tx/0xc2f00aec2b0381643f55838d0a292d1ab1ef8228d72b5c0721167a3ab2d4365f): a `Transfer` into the vault | `RetryRequested` [`0x623283aa…5b1e5a`](https://lasna.reactscan.net/tx/0x623283aabade4e63d34916a17aa932264988a15eab1e1f1ee5a19f9fc25b1e5a) | `retryShort()` pays the bill that was short of cash plus reserve: [`0xf60151c5…5ee2d2`](https://sepolia.uniscan.xyz/tx/0xf60151c5b3cc88edaf018337a802f5967d148422ca48e8cf795971ec615ee2d2) (block 69254017, `InvoicePaid`) |
| 6 | The founder schedules a bill for a date [`0xf1e971dc…a89a7f`](https://sepolia.uniscan.xyz/tx/0xf1e971dc85d0465ab51f73e6936519ab7c78d6ec5148996b820649313da89a7f) and adds a recurring bill [`0x8e8322c6…35eebe`](https://sepolia.uniscan.xyz/tx/0x8e8322c6ba0855734caf055b943cd502a0ab043a168f09973f43e98a0c35eebe): both emit `NextDue`, and Reactive subscribes its clock | `DueRequested` [`0xb2da33ae…1d7182`](https://lasna.reactscan.net/tx/0xb2da33ae3421c1e666228664e4d153addceec06cb89e4dc9fd83342cc71d7182) | `runDue()` pays the scheduled invoice and the recurring bill in one callback: [`0xb6b04a15…0a33ec`](https://sepolia.uniscan.xyz/tx/0xb6b04a15129fddddb05cea634166207f7a4fc206a35af25216c13bc0a30a33ec) (block 69254122, `SchedulePaid`, `InvoicePaid`, `NextDue`) |

Each callback is sent by Reactive's signer, through its callback proxy, from the reactive contract's `react()` on Lasna. No bot, server or key of ours sent any of them.

## Every transaction the founder and the vendors signed in the run

| Step | Signer | Transaction |
|---|---|---|
| Create the company (vault) | Founder | [`0xfc57dce9…3fc75f`](https://sepolia.uniscan.xyz/tx/0xfc57dce94ea3a0597cd4762341b505ff61c9d09c3fa54c14bf50f3fe613fc75f) |
| Approve a vendor | Founder | [`0x831aa44e…647222`](https://sepolia.uniscan.xyz/tx/0x831aa44e752e7883b23e756e38b5fbee6bbbbb53ec499af4a8c2c8c56a647222) |
| Set the reserve | Founder | [`0x93fa505a…b91915`](https://sepolia.uniscan.xyz/tx/0x93fa505a42f464401584466b3fb281e26082341402599b8a6c58447203b91915) |
| Deposit USDC | Founder | [`0xde5d8517…90cd56`](https://sepolia.uniscan.xyz/tx/0xde5d8517d27c9224fd0ec4b60e478dcf0a74dab721831043676e15f47590cd56) |
| An unapproved wallet asks to be approved | Vendor 2 (Greenleaf) | [`0xaf84a043…e8ec16`](https://sepolia.uniscan.xyz/tx/0xaf84a04371f79e98d0140377c169a6b665757db1a982929ebc8ae6c5f3e8ec16) |
| Approve a vendor | Founder | [`0x81a061eb…b616e0`](https://sepolia.uniscan.xyz/tx/0x81a061eb4e7e767e7e245ad87e47d03edb007bf910fab85f16ccb5e5b0b616e0) |
| File an invoice | Vendor 1 (Northwind) | [`0x46b5ec8d…57b777`](https://sepolia.uniscan.xyz/tx/0x46b5ec8d2d8461691786803c46031f10688c5d216efa24904ca7c83b2d57b777) |
| File the checked scanned invoices (one signature) | Founder | [`0xdc01537c…82ef78`](https://sepolia.uniscan.xyz/tx/0xdc01537c7547b844a031346c6b30576d6ea54706d8ffded769802cb80c82ef78) |
| File an invoice | Vendor 2 (Greenleaf) | [`0x29f63a44…d664c9`](https://sepolia.uniscan.xyz/tx/0x29f63a44440104385862ca777d2e2493a2287bc222562188d12dac04aed664c9) |
| Schedule a waiting bill | Founder | [`0x7902a4cd…552d9f`](https://sepolia.uniscan.xyz/tx/0x7902a4cd925ee88143f4b230c75a73b8b3969136b2fb438e1e9207640f552d9f) |
| Deposit USDC | Founder | [`0xc2f00aec…d4365f`](https://sepolia.uniscan.xyz/tx/0xc2f00aec2b0381643f55838d0a292d1ab1ef8228d72b5c0721167a3ab2d4365f) |
| File an invoice | Vendor 2 (Greenleaf) | [`0x66778b09…1d8f1c`](https://sepolia.uniscan.xyz/tx/0x66778b095c6419ef9df88e6bb274285ad43421a2e0c28a4a2e04dad8191d8f1c) |
| Schedule a waiting bill | Founder | [`0xf1e971dc…a89a7f`](https://sepolia.uniscan.xyz/tx/0xf1e971dc85d0465ab51f73e6936519ab7c78d6ec5148996b820649313da89a7f) |
| Add a recurring bill | Founder | [`0x8e8322c6…35eebe`](https://sepolia.uniscan.xyz/tx/0x8e8322c6ba0855734caf055b943cd502a0ab043a168f09973f43e98a0c35eebe) |
| Stop the recurring bill | Founder | [`0x48c10910…e79d71`](https://sepolia.uniscan.xyz/tx/0x48c109108c2ea8c19ff43511c3d16ff001b3ed9fa5879a5537d26a1cbde79d71) |

## What the run checked

- PASS: company created on chain (0x43E043085702D4e0f726e1A5ce970D4B0BAA2342)
- PASS: Reactive on Lasna is watching the new vault
- PASS: approve Northwind
- PASS: reserve set
- PASS: deposit 8 USDC
- PASS: an unapproved wallet cannot file (the vault refuses) (NotApprovedPayee)
- PASS: Greenleaf's request is recorded
- PASS: founder approves Greenleaf
- PASS: Reactive paid the approved invoice (5.4s end to end)
- PASS: the scan reads all five files and ticks only the safe, matched ones (brightside-photo.png:off greenleaf-gl-88.pdf:ticked northwind-inv-301-photo-copy.jpg:ticked northwind-inv-301.pdf:off northwind-inv-302-new-bank.pdf:held)
- PASS: file the two checked invoices in one signature
- PASS: Reactive paid both scanned invoices (no vendor signed anything)
- PASS: an over-the-line invoice waits for the owner (Waiting)
- PASS: Ask Weir writes a plain-English note on the waiting invoice
- PASS: scheduled 'as soon as we can cover it'
- PASS: it is Scheduled and short (4 + 3 reserve > what the vault holds) (Scheduled reason 4)
- PASS: deposit 8 more USDC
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
