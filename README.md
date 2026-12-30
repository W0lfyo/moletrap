# Moletrap

**Make the mole pay.** A leak trap for shared secrets, on BNB Chain with Zama and Zcash.

Before a token launch, a team shares the price, the date and the supply with exchanges, market makers and influencers. If it leaks, any of them may have talked.

Marked copies can answer. In April 2026, a list of close to three million voters of Alberta was found in an online database. The election agency hides fake names in every copy: three days after an anonymous tip, [it said whose copy it was](https://globalnews.ca/news/11823997/alberta-elector-list-breach/). That took no blockchain. Moletrap adds a bond that the mole loses, and a reward for the tip.

With Moletrap:

1. Every partner locks a bond and gets **its own version** of the secret: the contract moves the last digits at random, encrypted, and even the team does not know who got what.
2. A partner leaks its version. Anyone who sees it reports it from a browser, encrypted, with **no name and no BNB**: for free through a relay that cannot read it, or **inside the private message of a small Zcash payment**.
3. The contract compares the leak with every version without decrypting them. It publishes the number of the leaker and **burns its bond**. The witness gets the **24 words of a Zcash wallet** that the team filled in advance.

Why would a partner accept? To get the plan early: close enough to prepare, exact at the public announcement. Its bond comes back unless its version is reported.

**[Try it](https://moletrap.vercel.app)**: one minute, or two to four with a real payment in test ZEC. No wallet needed.

## The judging criteria

**Zama, Confidential Onchain Finance**

| Criterion | Our answer |
|---|---|
| Use case: what becomes possible when financial data stays confidential | Sharing a price before a launch, with money at stake if it leaks. Readable versions or reports would let anyone take the reward |
| Confidentiality design | [What stays encrypted and who can decrypt it](#who-can-see-what), [six rules](#six-rules-in-the-contract) |
| Functionality | The full application on BSC testnet: [the proofs](#check-it) |
| User experience | A witness needs no wallet. The browser encrypts and decrypts: nobody handles a key |
| Mainnet readiness | 108 tests (14 on trial contracts), run on GitHub at each change, a verified contract, a [path to mainnet](docs/mainnet.md) |

**Shielded Labs × NoirWallet, Bringing ZEC to BNB Chain**

| Criterion | Our answer |
|---|---|
| Functionality: a complete, verifiable ZEC flow | [One trap went all the way](docs/zcash.md#3-the-full-loop-in-one-trap) from the site, with one version to compare: reward filled, bond locked, report paid in ZEC, mole named, reward moved. `npm run check-zec` checks it on both chains |
| ZEC adoption: practical utility | ZEC carries a secret message to a contract on another chain, and rewards someone nobody can name: the witness gives no address, so it gets a whole wallet. One payment to a new address ends the trail |
| BNB Chain value | **Assets:** a trap locks one BNB bond per partner. **Users:** ZEC holders reach a contract without owning BNB. **Application:** token launches get a deterrent where their partners already have money |
| User experience | In the demo, one click sends a real report in test ZEC, without a wallet: [our practice wallet pays](docs/zcash.md#the-practice-wallet-of-the-demo). For a real trap, Noir Wallet opens with the payment filled in, or the site shows it |
| Adoption potential | Teams that launch a token on BNB Chain: they know their partners by name, and each launch has a new secret. The contract has no owner, and anyone can run a relay. Not yet tested with real teams |

## Check it

| What | Where |
|---|---|
| The site | https://moletrap.vercel.app, with pages for [teams](https://moletrap.vercel.app/team), [partners](https://moletrap.vercel.app/partner) and [witnesses](https://moletrap.vercel.app/report) |
| Contract, BSC testnet | [`0x59364A7c786a6C659B7FE13EBc9E7189Eb59Ece2`](https://testnet.bscscan.com/address/0x59364A7c786a6C659B7FE13EBc9E7189Eb59Ece2), [source code, exact match](https://sourcify.dev/server/repo-ui/97/0x59364A7c786a6C659B7FE13EBc9E7189Eb59Ece2) |
| The whole flow, 11 transactions | [`evidence/full-flow.json`](evidence/full-flow.json): [the right report](https://testnet.bscscan.com/tx/0x6ab826fdeebe032e908a7af90de573de4a8902a2b76832670d98ba40ad932467), [the bond burned](https://testnet.bscscan.com/tx/0xe9dd9d455abe839a8d35d1d87c8531ce9e6af374acbc203fa6cff389e3f8edb3) |
| The full ZEC loop in one trap, from the site with Noir Wallet | [`evidence/zec-loop.json`](evidence/zec-loop.json): [reward filled](https://testnet.zecblock.com/tx/b290e19b87c63a792f4ed2367f0d593ebdda014ea2f2865d7cfaed2ea32336a8), [report paid in ZEC](https://testnet.zecblock.com/tx/bdea9b590fc55b0432d6b83889d38bf5b589484d86993398951fe6a7b5b201f3), [bond burned](https://testnet.bscscan.com/tx/0x665903468e11adf314be18f52a63df379dc93c8d745f533d8f8ae7f2cb4248e4), [reward moved](https://testnet.zecblock.com/tx/834b5d8aa4d96c726d29cf64c911c8a5212d9936bb4731c84d7fdb5695cf8cb4), [step by step](docs/zcash.md#3-the-full-loop-in-one-trap) |
| Earlier runs with ZEC | [`evidence/zec-site.json`](evidence/zec-site.json), a paid report, and [`evidence/funded-run.json`](evidence/funded-run.json), a funded reward |

## Who can see what

| | Team | Its partner | Witness | Relay | Everyone |
|---|---|---|---|---|---|
| The exact plan | yes | a close one: at most $0.000127, 2 h 07 min and 127 tokens away | no | no | no |
| The version of a partner | no | yes | if it leaks | no | no |
| The reported leak | no | no | yes | no | no |
| The number of the leaker | yes | yes | yes | yes | yes |
| The 24 words | yes | no | if first | no | no |
| The internet address of the witness | no | no | yes | yes, with Zama and the BSC server | no |
| Accounts of the partners, payer of each bond, name and end of the trap, time of each report | yes | yes | yes | yes | yes |

The answer is public only as `words XOR mask`. The mask leaves the browser of the witness only encrypted.

## Six rules in the contract

| Rule | How |
|---|---|
| A mole loses money if it reports itself | The bond is at least twice the declared value of the reward |
| A blind guess does not pay | 2,097,152 versions, and a stake worth ten times the average gain |
| The team earns nothing from an accusation | The bond of the mole and lost stakes are burned: the team can neither guess for free, nor trick an honest partner |
| One reward, and the bonds come back | An encrypted boolean gives the words to the first right report only. Bonds come back after the deadline, 7 days later at most |
| Only the number of the leaker becomes public | Its public decryption is checked on chain with `FHE.checkSignatures` |
| The relay can steal nothing | One proof covers leak and mask, and a mask works once in the whole contract: a replay would reveal it |

[Tests](test/Moletrap.test.ts) try to break each rule.

## Real or simulated

| Part | Status |
|---|---|
| Encryption, versions, comparison, bonds, refunds | Real, on the BSC and Zama testnets |
| The people in the demo | The visitor plays partners and witness, our server team and relay |
| The ZEC payment in the demo | Real, on the Zcash testnet, but from our own practice wallet to our own relay |
| The 24 words in the demo | Valid, made in the browser, but their wallet is **empty** |
| ZEC | Real, on the Zcash testnet. [Trap 24](https://moletrap.vercel.app/report?trap=24) was filled from the team page with Noir Wallet, until 31 January 2027. Its bond is far too small ([details](docs/zcash.md#how-a-team-fills-the-reward)) |

## Limits

- It needs the three exact numbers. "About four cents", or one digit changed, goes through. So do silent trading, and two partners who mix their versions.
- From $0.042016, a partner guesses $0.042, and can leak the truth. The team page warns about round numbers.
- Whoever knows two numbers of a partner has 128 versions to try, and can win the reward and get the bond burned.
- A mole can report itself first: it wins the reward, loses at least twice its declared value, and the real witness gets nothing.
- The contract cannot check the 24 words: the team could lock wrong ones, or empty the wallet, which the site would show.
- The list of partners is public: for a secret one, each needs a new account. A partner answers for its version, even if stolen.
- The public viewing key shows where the reward goes: the witness needs a new address. If it clears its browser too early, the reward is lost.
- Whoever sees the internet address of the witness knows which report it sent, even paid in ZEC, not what it says.
- A relay can keep a ZEC payment and send nothing. Ours looks for payments only when a page asks, and loses late ones. A mole can fill its 60 free reports an hour: paid ones go on to 120.
- Enough of Zama's key holders together could decrypt everything. The contract is not audited, and only ran on test networks.

## Run it

Node 22.23.4 or later. Versions: Solidity 0.8.27, `@fhevm/solidity` and `@fhevm/sdk` 0.14.9, Hardhat 3.25.0, viem 2.55.19, `@noir-wallet/sdk` 2.2.1, `@zcashlabs/zcash.js` 2.0.1.

```sh
npm ci --ignore-scripts
npm test               # on the Zama mock, no key needed. Types: npm run typecheck
npm run check-zec      # opens the ZEC payments above, and finds the report
```

`npm audit`: 15 alerts, from `ws` and `zod`, absent from the site and the relay.

The rest needs [test BNB](https://faucet.zalalena.com/bsc) and [test ZEC](docs/zcash.md#5-run-it-yourself).

```sh
npm run accounts       # creates four test accounts in .env
npm start              # site and relay on http://localhost:5180, 0.0014 test BNB on RELAY
npm run full-flow      # the whole flow, 0.0005 on RELAY, 0.0001 on TEAM
npm run refund-demo    # takes back the bonds of closed demo traps
```

## Origin

All the code was written during the hackathon, with an AI assistant. It uses these [libraries](package.json) ([licences](https://moletrap.vercel.app/licenses.txt): Zama's grants no patent rights), the font [Host Grotesk](https://github.com/Element-Type/HostGrotesk) (SIL OFL), and no earlier project. The [fur](web/src/shaders.ts) is our own.

The idea of marking each copy is old ("canary trap"). Research has proposed a collateral lost on a leak ([2015](https://doi.org/10.1145/2810103.2813698), [2018/1050](https://eprint.iacr.org/2018/1050)) and a bounty for the informer ([2018/1166](https://eprint.iacr.org/2018/1166)). Closest projects found on GitHub, the hackathon gallery and the web (28-29 December 2026): [Zandglass](https://github.com/0xBadSign/zandglass) seals the words of a Zcash wallet until a date, [CipherBounty](https://www.hackquest.io/projects/CipherBounty) pays encrypted bug bounties and [Bounzy](https://github.com/Cassxbt/Bounzy) whistleblowers, both with Zama, and [Underdoor](https://github.com/LSUDOKO/underdoor) carries bug reports through Nym, which also hides the internet address. With [Zatgate](https://www.hackquest.io/projects/Zatgate), [ZecTopUpBNB](https://www.hackquest.io/projects/ZecTopUpBNB) and [ZecSettle](https://www.hackquest.io/projects/ZecSettle), a ZEC payment also acts on BNB Chain, but its receiver reads the message.

[MIT licence](LICENSE)
