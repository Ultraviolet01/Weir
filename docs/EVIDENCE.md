# Evidence: a live end-to-end run on testnet

One continuous live run of the deployed contracts, driven by [`tools/demo/onchain-run.cjs`](../tools/demo/onchain-run.cjs) with separate wallets for the founder and two vendors (a third wallet, not approved, is refused). Every step was asserted on chain: 25 of 25 checks passed. Nothing here is mocked: the payer is the reactive contract on Reactive Lasna. The [demo video](https://youtu.be/gHsOfeOkCYw) (2 min 50 s) shows the same flow through the site, with the AI scan, on the previous deployment.

| What | Where | Address |
|---|---|---|
| WeirReactive | Reactive Lasna (5318007) | [`0xd227bed6daA0c1E183fC39a454061763fA416e6A`](https://lasna.reactscan.net/address/0xd227bed6daA0c1E183fC39a454061763fA416e6A) |
| WeirFactory | Unichain Sepolia (1301) | [`0x75C16981357877E426dC5BbA57e950762260952e`](https://sepolia.uniscan.xyz/address/0x75C16981357877E426dC5BbA57e950762260952e) |
| The company's vault in this run | Unichain Sepolia | [`0x7fDe2d4bFeCd26c1019c26a1966e8F2C33543Ecc`](https://sepolia.uniscan.xyz/address/0x7fDe2d4bFeCd26c1019c26a1966e8F2C33543Ecc) |
| Callback proxy (Reactive's) | Unichain Sepolia | `0x775c9B990ADe401060B78D0e98684eEf8d2466C1` |

Deployment: reactive contract [`0xebe12924…f89b76`](https://lasna.reactscan.net/tx/0xebe12924d7fff9b6e06eb26498911ae656eb67979fdb9277ee82b2b69af89b76), `watchFactory` [`0xae66fb4e…9f4cb9`](https://lasna.reactscan.net/tx/0xae66fb4ef106f7cdf80eee6494621846c5eae168dff97d5b30f622df189f4cb9). The factory was deployed in block 69617042.

## The full loop: origin event, reaction on Lasna, callback on Unichain

| # | Origin event on Unichain Sepolia | Reaction on Reactive Lasna | Callback on Unichain Sepolia |
|---|---|---|---|
| 1 | `createVault` [`0x7a507b30…fb2ef6`](https://sepolia.uniscan.xyz/tx/0x7a507b30ce4db9386edd5235f2c4da90a10258d9ca8c8989cedb79a576fb2ef6): emits `VaultCreated` | `Watching` [`0x2e152a63…d32f9a`](https://lasna.reactscan.net/tx/0x2e152a6382e917de21f187b08f7c3d91a24cc4b81c3b991899bcdbc4c7d32f9a): `react()` subscribes to the new vault | (none needed) |
| 2 | An approved vendor files 1 USDC: `fileInvoice` [`0x3b9a9f2d…6f7062`](https://sepolia.uniscan.xyz/tx/0x3b9a9f2d075d3f126590f3467c97ffa99adb553dd3333a9aa38457bd896f7062): emits `InvoiceQueued` | `PayRequested` [`0xa3901132…026243`](https://lasna.reactscan.net/tx/0xa3901132e62871b84c3605ce1394b1c4c14c79852aa06f21de2acda298026243) | `settle()` pays the vendor: [`0x218fbae6…3eb4fc`](https://sepolia.uniscan.xyz/tx/0x218fbae616add01de109d7d175c9d976dac3aa8194f149928a4c0f3dcb3eb4fc) (block 69617132, `InvoicePaid`) |
| 3 | The founder files two invoices for approved payees in one signature: `fileMany` [`0xcb02b362…142ae7`](https://sepolia.uniscan.xyz/tx/0xcb02b362e062d4f914271537531f4569054ae354c97e8ba7e723ebcdaa142ae7): emits two `InvoiceQueued` | `PayRequested` [`0xd0bc796a…935e2e`](https://lasna.reactscan.net/tx/0xd0bc796a585a76b5efb1754714c0d986888e3deae383198e4f291a1a99935e2e) | `settle()` pays the first invoice from the batch: [`0xd3819ade…845689`](https://sepolia.uniscan.xyz/tx/0xd3819ade5663b10cfe702f2f1ae8d0a2412b844c1dd4b72cf8b5c4f11e845689) (block 69617137, `InvoicePaid`) |
| 4 | The same `fileMany` transaction: its second `InvoiceQueued` | `PayRequested` [`0xb0c5a87d…ce8408`](https://lasna.reactscan.net/tx/0xb0c5a87d33aafa013adb086bdb8cf6469177fb959759faf2cfb499896bce8408) | `settle()` pays the second invoice from the batch: [`0x2e92d423…52fd82`](https://sepolia.uniscan.xyz/tx/0x2e92d423dfa2526b968106974268444e61467767eabc4f68d770be1a6052fd82) (block 69617137, `InvoicePaid`) |
| 5 | The founder deposits 8 USDC: `transfer` [`0xe66f5afb…4bc194`](https://sepolia.uniscan.xyz/tx/0xe66f5afb50cfe8ee34e91b80f364a7dff93d00cdaa944c29e99d8771004bc194): a `Transfer` into the vault | `RetryRequested` [`0xc8c43e89…7db907`](https://lasna.reactscan.net/tx/0xc8c43e89450225549e897fd3096d20ecd5898d00338c0c6ca797945a0e7db907) | `retryShort()` pays the bill that was short of cash plus reserve: [`0x41d0a5cb…e92475`](https://sepolia.uniscan.xyz/tx/0x41d0a5cb111525251601fc1f15fd54f13eaa04b5efcb5d24bbcb1a030fe92475) (block 69617149, `InvoicePaid`, `ShortCleared`, `NextDue`) |
| 6 | The founder schedules a bill for a date [`0xd7bb1143…4c82fa`](https://sepolia.uniscan.xyz/tx/0xd7bb11436f199699f18f68ce7af9f53aab147a0b18f3ead204fc9323534c82fa) and adds a recurring bill [`0x9270b508…fd0cad`](https://sepolia.uniscan.xyz/tx/0x9270b508f1fe8f5df5e56a26b095cfa48592b93b51091206a9d69b699cfd0cad): both emit `NextDue`, and Reactive subscribes its clock | `DueRequested` [`0x8adf1aa4…86520c`](https://lasna.reactscan.net/tx/0x8adf1aa48bba045a85b36b4f72e1d4215fdc8a099006d9c16f47add36c86520c) | `runDue()` pays the scheduled invoice and the recurring bill in one callback: [`0x6b5dd52c…835810`](https://sepolia.uniscan.xyz/tx/0x6b5dd52caf2d2122e60496d32f26597e4809fd684a3c173cc80b75d425835810) (block 69617321, `SchedulePaid`, `InvoicePaid`, `NextDue`) |

Each callback is sent by Reactive's signer, through its callback proxy, from the reactive contract's `react()` on Lasna. No bot, server or key of ours sent any of them.

## Every transaction the founder and the vendors signed in the run

| Step | Signer | Transaction |
|---|---|---|
| Create the company (vault) | Founder | [`0x7a507b30…fb2ef6`](https://sepolia.uniscan.xyz/tx/0x7a507b30ce4db9386edd5235f2c4da90a10258d9ca8c8989cedb79a576fb2ef6) |
| Approve a vendor | Founder | [`0xaca829aa…4dc035`](https://sepolia.uniscan.xyz/tx/0xaca829aa864ec26ea3e5da5407a05497e0cb1c438bac6c0e781a0638a54dc035) |
| Set the reserve | Founder | [`0xf94e87ba…51e48f`](https://sepolia.uniscan.xyz/tx/0xf94e87bab064d61d50aa054b3a904b7db20dfe8db85706d23fe90efb1651e48f) |
| Deposit USDC | Founder | [`0xdf5e8a3e…818bdf`](https://sepolia.uniscan.xyz/tx/0xdf5e8a3e62b419eac1b0ef40881b76d10b1b0da9a801dd03e40ee08e6e818bdf) |
| An unapproved wallet asks to be approved | Vendor 2 (Greenleaf) | [`0xb628c48b…0eebc1`](https://sepolia.uniscan.xyz/tx/0xb628c48be97c132e5801deae8dfced0c572b2f2522234f8477c4ffc8610eebc1) |
| Approve a vendor | Founder | [`0xaa3ded90…3fb043`](https://sepolia.uniscan.xyz/tx/0xaa3ded90023de0cdb2ed27eede8c33e91298738418775363e70c47637a3fb043) |
| File an invoice | Vendor 1 (Northwind) | [`0x3b9a9f2d…6f7062`](https://sepolia.uniscan.xyz/tx/0x3b9a9f2d075d3f126590f3467c97ffa99adb553dd3333a9aa38457bd896f7062) |
| File two invoices for approved payees (one signature) | Founder | [`0xcb02b362…142ae7`](https://sepolia.uniscan.xyz/tx/0xcb02b362e062d4f914271537531f4569054ae354c97e8ba7e723ebcdaa142ae7) |
| File an invoice | Vendor 2 (Greenleaf) | [`0xa539084f…2f865c`](https://sepolia.uniscan.xyz/tx/0xa539084fde0d9a23f6b811b942e2e95c4e8641bb539dd005e40401d72b2f865c) |
| Schedule a waiting bill | Founder | [`0xbeb303de…2e55ab`](https://sepolia.uniscan.xyz/tx/0xbeb303def31fc744e1d8b65660d3e286349e1d190c836aebe4c89677232e55ab) |
| Deposit USDC | Founder | [`0xe66f5afb…4bc194`](https://sepolia.uniscan.xyz/tx/0xe66f5afb50cfe8ee34e91b80f364a7dff93d00cdaa944c29e99d8771004bc194) |
| File an invoice | Vendor 2 (Greenleaf) | [`0x44a8bcd8…8f5fd2`](https://sepolia.uniscan.xyz/tx/0x44a8bcd804742b55e7e3a0f399fc965c16e4c815a1065cf8a75e68f5998f5fd2) |
| Schedule a waiting bill | Founder | [`0xd7bb1143…4c82fa`](https://sepolia.uniscan.xyz/tx/0xd7bb11436f199699f18f68ce7af9f53aab147a0b18f3ead204fc9323534c82fa) |
| Add a recurring bill | Founder | [`0x9270b508…fd0cad`](https://sepolia.uniscan.xyz/tx/0x9270b508f1fe8f5df5e56a26b095cfa48592b93b51091206a9d69b699cfd0cad) |
| Tell Reactive the next due time again (resync) | Founder | [`0xd93c6f69…8dc016`](https://sepolia.uniscan.xyz/tx/0xd93c6f69d58369cc5d5a6605a26a194b5401b58b7900b6d4f7ba1d39638dc016) |
| Stop the recurring bill | Founder | [`0xbb798173…c0459a`](https://sepolia.uniscan.xyz/tx/0xbb79817336b8627b09b522f2a9765e162356238ca2c0f5f867d58823abc0459a) |

## What the run checked

- PASS: company created on chain (0x7fDe2d4bFeCd26c1019c26a1966e8F2C33543Ecc)
- PASS: Reactive on Lasna is watching the new vault
- PASS: approve Northwind
- PASS: reserve set
- PASS: deposit 8 USDC (on-chain transfer into the vault)
- PASS: an unapproved wallet cannot file (the vault refuses) (NotApprovedPayee)
- PASS: Greenleaf's request is recorded
- PASS: founder approves Greenleaf
- PASS: Reactive paid the approved invoice (4.9s end to end)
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
- PASS: resync(): the vault announced its next due time again and Reactive still holds it, with no retry pending
- PASS: stop the recurring bill
- PASS: with nothing due, Reactive dropped its clock (no idle tick bills)

## Also covered by the contract tests (`cd contracts && npm test`, 39 tests)

- A bill blocked only by the daily cap is paid after midnight UTC, and goes back to the owner if its payee was removed meanwhile (needs a UTC day boundary, so it is tested on a local chain).
- A scheduled bill is held while payments are paused, and wakes after the unpause.
- Reactive's clock is slow while the next bill is far away (about every 3 hours, then 17 minutes) and fast as it nears (about 2 minutes); with nothing due it is switched off.
- Access requests: at most 10 pending, one per wallet, dismissed wallets cannot ask again.
- Owner-filed invoices (`fileMany`) go only to approved payees, and the same invoice number from the same payee is refused twice.
- A recurring bill that cannot be paid (short of cash, over the daily cap, paused, payee removed) does not make Reactive call the vault on every tick: it waits for a deposit, the next UTC day, an unpause or an approval.
- Reactive keeps retrying a short vault on every deposit until the vault says `ShortCleared`, so a retry callback that never arrives is not lost.
- A `runDue()` callback that gets no answer is asked for again after 5 minutes, up to 3 times; Reactive then stops until the vault announces a due time again. A callback that lands answers Reactive and ends the retrying.
- A vault keeps at most 15 recurring bills, 15 scheduled bills and 20 bills waiting for cash; past that a bill waits for the owner. Every loop in a callback stops starting work when gas runs low and leaves a backlog, which makes the vault ask for another callback at once. A test with every list full and everything due at once pays all of it over several callbacks, none above 770,000 gas (what the vault gets of the 900,000 requested, after the proxy's own reserve).
- After Reactive gives up, the owner's `resync()` announces the due time again and the clock restarts, even when limits and approvals announce nothing (the live run also calls it).
- A tick reads only vaults that have something due, at most 40: with 200 more vaults watched it costs the same gas, and 60 due vaults are all served over several ticks.
- A queued bill whose callback never landed can be sent to Reactive again (`requeue`) by its owner or payee, once every 10 minutes.
- Only Weir's reactive contract, through the callback proxy, can call the vault's callback functions.

Known limit: rejecting a bill that was scheduled for a later date does not make the vault re-announce its next wake time, so Reactive's clock stays on until its next tick and then corrects itself.
