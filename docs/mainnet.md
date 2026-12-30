# Path to mainnet

Today everything runs on test networks. This is what stands between Moletrap and real bonds, in order.

| Step | State |
|---|---|
| Zama on BNB Smart Chain mainnet | [Planned for Q1 2027](https://www.zama.org/post/zama-is-now-multichain-bringing-confidentiality-to-the-bnb-chain-ecosystem) by Zama. Nothing real can start before |
| The contract | Has no owner, no pause and no upgrade: a new version is a new address. `ZamaBscConfig` in `@fhevm/solidity` 0.14.9 already has a branch for the mainnet (chain 56). We have not tried it: its addresses must be checked with Zama on launch day |
| An independent audit | Not done. Needed before any real bond |
| The licence of Zama's libraries | BSD-3-Clause-Clear: it grants no patent rights. To be settled with Zama before any commercial use |
| Limits per trap | 20 partners use 3.8 of the 20 million computing units (HCU) that Zama allows in a transaction. [Trap 60](../evidence/twenty.json) had 20 on BSC testnet: the contract named the last one, with one report of 1,767,731 gas. The contract accepts any closing date: only the team page refuses one after the opening, or more than a year away |
| The relay | One server today, paid by us. See below |
| The pages | Done on the test networks: a team opens a trap and a partner locks its bond, each with its own wallet, and a witness reports without one. Missing for real use: a way for a team to prove that a trap is its own. Today, a witness compares an address |
| The practice wallet of the demo | Stays on testnet: without `ZEC_PRACTICE_WORDS`, the relay does not offer it |
| The Zcash wallet | The 24 words work the same with real ZEC. The team page makes the wallet and fills it, on testnet. For real money, a team would rather make these words offline |

## Who pays

The whole flow with three partners and two reports used 3,965,226 gas, that is 0.0004 BNB at 0.1 gwei, the price we paid on testnet. The protocol fees of Zama on mainnet are not included: we found no price for BNB Chain.

A report costs its relay the gas and the stake. A witness can already pay them in ZEC, at a fixed test price: a real relay would compute it, change the ZEC into BNB, and look for payments all the time. Ours looks when someone opens the site, and about every ten minutes. For the free reports of a real trap, the team would fund the relay when it opens the trap. Several relays would be better than one: a single relay can refuse to send a report.

## What a launch brings to BNB Chain

An example, not a forecast: a launch with 20 partners, a bond of 10 BNB each, and a reward of 1.5 ZEC, declared at 5 BNB to leave a margin. The gas is what we measured on BSC testnet with [20 partners](../evidence/twenty.json), at 0.05 gwei, the price of the mainnet on 30 December 2026. Only the 19 refunds were not made: each one counts as [the dearest we have measured](../evidence/refund-demo.json). That day, a BNB was worth $460 and a ZEC $955 (CoinGecko). Zama's fees are not included.

| Who | What it puts in | What happens to it |
|---|---|---|
| The 20 partners | 200 BNB, about $92,000 | Locked in the contract until the trap closes. A leak burns 10 BNB, the rest comes back |
| The team | 1.5 ZEC, about $1,430, or 3.1 BNB | Goes to the first witness, or back to the team |
| Everybody | 9 million gas: the trap, 20 bonds, a report, its result, 19 refunds | 0.0005 BNB in all, about $0.21 |
| The relay, for a free report | 0.0015 BNB: the gas, and a stake of 0.0014 BNB | The stake comes back when the report is right, and burns when it is wrong. 100 wrong ones, the most for a trap, cost $71. Our test relay only takes stakes under 0.00002 BNB |
| A witness who pays in ZEC | 0.001 ZEC, or 0.0021 BNB | More than the gas and the stake: the ZEC of the witness pays for BNB Chain. For this report, the relay needs no money from the team |

In 2025, [221 tokens](https://coinmarketcap.com/academy/article/binance-alpha-2025-crypto-airdrops-token-launches) went through Binance Alpha. If one in ten had used such a trap, 4,400 BNB would have been locked at some point of the year, about $2 million.

A bond does not trade and earns no fee. What it brings is BNB that partners must hold for weeks, and a reason to launch where a promise can cost money.

## Who it is for

First, teams that launch a token on BNB Chain and share the plan with exchanges, market makers and influencers: they know their partners by name, and those partners already have BNB. The same trap fits any secret made of numbers, such as the terms of a private sale.

Two public facts point to a need:

- **Inside information about launches on BNB Chain is worth money, and so are tips about it.** In [March 2025](https://www.theblock.co/post/347890/binance-suspends-employee-for-allegedly-profiting-off-of-insider-information), Binance suspended an employee who had used such information before the launch of a token, and promised $100,000 to the four people who reported it. In [December 2025](https://www.theblock.co/news/markets/2025-12-08-binance-confirm-insider-trading-year-yellow-fruit-meme-token-higher-381752), it did so again, for five people. These were employees who traded, not partners who leaked a plan.
- **Marked copies find their reader.** In April 2026, the election agency of Alberta said [whose copy](https://www.elections.ab.ca/resources/media/news-releases/update-unauthorized-use-of-list-of-electors/) of its list was online, three days after an anonymous tip.

We have not tested this demand with real teams: section 6 of the [event terms](https://www.bnbchain.org/en/event-terms) forbids discussing a submission outside its own team.

## What will not change

The [limits](../README.md#limits) that come from the idea itself: rounded numbers, a digit changed before the leak, silent trading, and two partners who compare their versions.
