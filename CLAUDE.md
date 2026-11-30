# Weir: notes for coding agents

- The user is Ultraviolet. Address them as Ultraviolet.
- Weir is an entry for the **Reactive Omni Buildathon** (DoraHacks: https://dorahacks.io/hackathon/reactive-omni-buildathon/detail). Re-read the page before submitting; rules can change.
- Deadline: the buildathon runs **5 Nov to 5 Dec 2026**. Prizes are paid in REACT.
- Track: **Set It and Forget It**. Every entry is scored 1 to 5 on four equal criteria:
  - Execution: does it run? Reactive transactions and the callbacks they trigger must be visible onchain. Entries without them aren't scored further.
  - Integration: does the reactive contract do real work?
  - Usefulness.
  - Craft: readable code, a working demo, docs someone else can follow.
- Submission: public repo, deployed contract addresses, a few transaction hashes showing the full loop (origin event to callback), and a demo video under 3 minutes.

## Chains

- Reactive contract: Reactive Lasna testnet (chain 5318007, RPC https://lasna-rpc.rnk.dev, system contract `0x8888…8888`).
- Origin and destination: Unichain Sepolia (chain 1301). Callback proxy `0x775c9B990ADe401060B78D0e98684eEf8d2466C1`. USDC `0x31d0220469e10c4E71834a79b1f276d740d3768F`.
- Mainnet and testnet can't be mixed in one reactive flow. Docs: https://dev.reactive.network
- Everything is built during the event. Reactive's base contracts in `contracts/contracts/reactive-lib/` are a dependency, copied unchanged.

## Rules for this repo

- Never commit secrets. `.env`, `*.key` and `.rehearsal/` are ignored.
- Never deploy to mainnet, sign mainnet transactions or spend real tokens without Ultraviolet's explicit OK. Testnet deploys are fine.
- Keep README.md in "do X, see Y" steps with no marketing copy. Judges run it first. Update script names in the README whenever they change.
- List new libraries in the README's "Libraries and AI-generated code" section.
- Work and push on `main` only. Do not create other branches. Ask Ultraviolet before every push.
- Commits are authored as `ultraviolet01 <ultravioletadewale@gmail.com>`. Set `git config user.name` and `user.email` to that before committing. Never add Co-Authored-By, Claude-Session or any other Claude attribution lines to commits or PRs.
