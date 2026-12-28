# Path to mainnet

Today everything runs on test networks. This is what stands between Moletrap and real bonds, in order.

| Step | State |
|---|---|
| Zama on BNB Smart Chain mainnet | [Planned for Q1 2027](https://www.zama.org/post/zama-is-now-multichain-bringing-confidentiality-to-the-bnb-chain-ecosystem) by Zama. Nothing real can start before |
| The contract | Has no owner, no pause and no upgrade: a new version is a new address. `ZamaBscConfig` in `@fhevm/solidity` 0.14.9 already has a branch for the mainnet (chain 56). We have not tried it: its addresses must be checked with Zama on launch day |
| An independent audit | Not done. Needed before any real bond |
| Limits per trap | 20 partners use 3.8 of the 20 million computing units (HCU) that Zama allows in a transaction |
| The relay | One server today, paid by us. See below |
| The pages | The site plays all the roles. A real team, a real partner and a real witness each need their own page, with the team and its partners using their own wallets |
| The Zcash wallet | The 24 words work the same with real ZEC. The team fills the wallet from any Zcash wallet |

## Who pays

The whole flow with three partners and two reports used 3,965,226 gas, that is 0.0004 BNB at 0.1 gwei, the price we paid on testnet. The protocol fees of Zama on mainnet are not included: we found no price for BNB Chain.

A report costs its relay the gas and the stake. A witness can already pay them in ZEC, at a fixed test price: a real relay would compute it, and would look for payments all the time instead of when a page asks. For real traps, the team would fund the relay when it opens a trap, and several relays would be better than one: a single relay can refuse to send a report.

## Who it is for

First, teams that launch a token on BNB Chain and share the plan with exchanges, market makers and influencers: they know their partners by name, and those partners already have BNB. The same trap fits any secret made of numbers, such as the terms of a private sale. We have not tested this demand with real teams.

## What will not change

The [limits](../README.md#limits) that come from the idea itself: rounded numbers, silent trading, and two partners who compare their versions.
