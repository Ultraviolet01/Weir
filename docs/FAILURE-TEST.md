# A callback that never happens, and the way back (live)

Reactive does not retry a callback that never happened, so Weir has its own way back. This run shows that on chain, on the current contracts, with nothing mocked. It was driven by [`tools/demo/failure-run.cjs`](../tools/demo/failure-run.cjs): 12 of 12 checks passed.

| | |
|---|---|
| Vault (Unichain Sepolia) | [`0x7fDe2d4bFeCd26c1019c26a1966e8F2C33543Ecc`](https://sepolia.uniscan.xyz/address/0x7fDe2d4bFeCd26c1019c26a1966e8F2C33543Ecc) |
| Reactive contract (Lasna) | [`0xd227bed6daA0c1E183fC39a454061763fA416e6A`](https://lasna.reactscan.net/address/0xd227bed6daA0c1E183fC39a454061763fA416e6A) |

## What was done, in order

1. **Starve Reactive.** The owner withdrew the reactive contract's lREACT down to 0.001 (from 0.187), too little to pay for a reaction: [`0xaec930b0…ca8ea3`](https://lasna.reactscan.net/tx/0xaec930b030612e0eb371701db78f450259e6ec74956b41adb67aeff71bca8ea3).
2. **Invoice #9 still gets its reaction.** The first reaction is allowed to run the contract into debt: `fileMany` [`0x1bee2e29…beedfd`](https://sepolia.uniscan.xyz/tx/0x1bee2e2958ab85eb920f7e36ab713ff4284055ef44d39a1f623514a360beedfd), `PayRequested` [`0xf46bef7e…cbef2ae`](https://lasna.reactscan.net/tx/0xf46bef7e799ac7fdcd3fa95929c356b6afdd57d7eade7ef6facfe9dacfbef2ae), and the invoice is paid.
3. **Invoice #10 gets nothing: the failure.** `fileMany` [`0x815b3303…f1a325e1a33`](https://sepolia.uniscan.xyz/tx/0x815b33036636d3836b6998bd8c10596d3066eb305696c31be37e0f00325e1a33) emits `InvoiceQueued`, but Reactive does not react. After two minutes there is no `PayRequested`, no callback, and the invoice is still `Queued`.
4. **Refund Reactive.** lREACT sent back [`0x6fb1a94f…8b11a66`](https://lasna.reactscan.net/tx/0x6fb1a94fee21c4dd4cd35a8f3de70e0b273387ea0402725c2e72dc4368b11a66) and `coverDebt()` [`0x5a35f653…ced3ba`](https://lasna.reactscan.net/tx/0x5a35f653190e09ded6af968ca05e19d3d6e170d8980d705e443a618180ced3ba).
5. **Send it again.** Ten minutes after filing, the owner calls `requeue(10)`: [`0xe230585b…a460a6`](https://sepolia.uniscan.xyz/tx/0xe230585b60a30d22c8607db0b076a3c55bc3d279c07f0e34dbb469e500a460a6). It re-emits `InvoiceQueued`.
6. **Recovered.** Reactive reacts (`PayRequested` [`0x19571d2d…e0859b`](https://lasna.reactscan.net/tx/0x19571d2d4262f7446f479c62a505f430eec5e9bc945223aeff6859c9bde0859b)) and its callback pays the invoice through the callback proxy: [`0x13a01c16…358042`](https://sepolia.uniscan.xyz/tx/0x13a01c16291e793cf6c98984ffc6baba3d0970c758036a075b6cf2e357358042).

## What it shows, and what it does not

- A reactive contract that runs out of lREACT does not lose money or state: the invoice waits as `Queued` and the vault's rules are untouched. Nothing is paid wrongly.
- Funding the reactive contract again and pressing **Send again** (`requeue`) is enough to recover. It is allowed to the owner or the payee, once every 10 minutes per invoice.
- The recurring-bill clock has the matching way back: after `GaveUp`, the owner's `resync()` (the **Wake Reactive** button) announces the next due time again. The local tests cover it; the main live run calls `resync()` once.
- Not shown live: a callback that reaches the vault and then reverts, or runs out of gas. The local tests cover those paths with the gas limits the callback proxy leaves the vault.
- Reactive reacted to the first invoice despite the empty balance and ran into debt. That is how the network behaved on the day; it can change.

Run it yourself (about 14 minutes, a funded testnet key that owns the vault and the reactive contract): `DEPLOYER_PRIVATE_KEY=0x… node tools/demo/failure-run.cjs <output dir> <vault>`.
