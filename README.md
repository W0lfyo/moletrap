# Moletrap

**Make the mole pay.** A leak trap for shared secrets, on BNB Chain with Zama and Zcash.

[![Moletrap: make the mole pay](web/share.jpg)](https://moletrap.vercel.app)

**[Try it](https://moletrap.vercel.app)** (one minute, or two to four with a real payment in test ZEC, no wallet needed) · **[Video](https://youtu.be/vj55nIC9M_0)** (2 min 15) · [Contract](https://testnet.bscscan.com/address/0x59364A7c786a6C659B7FE13EBc9E7189Eb59Ece2) · [Proofs](#check-it) · [Who can see what](#who-can-see-what) · [Limits](#limits) · [Zcash](docs/zcash.md) · [Path to mainnet](docs/mainnet.md)

Before a token launch, a team shares the price, the date and the supply with exchanges, market makers and influencers. If it leaks, any of them may have talked. With Moletrap:

1. Every partner locks a bond and gets **its own version** of the secret: the contract moves the last digits at random, encrypted, and even the team does not know who got what.
2. A partner leaks its version. Anyone who sees it reports it from a browser, encrypted, with **no name and no BNB**: for free through a relay that cannot read it, or **inside the private message of a small Zcash payment**.
3. The contract compares the leak with every version without decrypting them. It publishes the number of the leaker and **burns its bond**. The witness gets the **24 words of a Zcash wallet** that the team filled in advance.

```mermaid
sequenceDiagram
    participant T as Team
    participant P as Partners
    participant C as Contract (BSC, Zama)
    participant R as Relay
    participant W as Witness
    T->>C: Encrypted plan, and the 24 words of a filled Zcash wallet
    P->>C: One bond each
    C->>P: A different version each, encrypted
    Note over P,W: One version leaks
    W->>R: Encrypted report, inside a private ZEC payment
    R->>C: The report, which the relay cannot read
    C->>C: Compares it with every version, encrypted
    C->>C: Names the mole, burns its bond
    C->>W: The 24 words, under a mask that only the witness knows
```

Why would a partner accept? To get the plan early: close enough to prepare, exact at the public announcement. Its bond comes back unless its version is reported.

## Why a contract

Marked copies and paid tips already work. In April 2026, a list of close to three million voters of Alberta was found in an online database. The election agency hides fake names in every copy: three days after an anonymous tip, it said whose copy it was ([Elections Alberta](https://www.elections.ab.ca/resources/media/news-releases/update-unauthorized-use-of-list-of-electors/), [Global News](https://globalnews.ca/news/11823997/alberta-elector-list-breach/)). Such a mark names who received the copy, not who passed it on. And in 2025, Binance promised $100,000 to people who reported an employee using inside information about a token on BNB Chain, [in March](https://www.theblock.co/post/347890/binance-suspends-employee-for-allegedly-profiting-off-of-insider-information) and [in December](https://www.theblock.co/news/markets/2025-12-08-binance-confirm-insider-trading-year-yellow-fruit-meme-token-higher-381752). None of this needed a blockchain, but a promised reward rests on the word of whoever promises it. Moletrap puts both in a contract: the mole loses a bond, and the reward is locked before anyone speaks.

## The judging criteria

**Zama, Confidential Onchain Finance**

| Criterion | Our answer |
|---|---|
| Use case: what becomes possible when financial data stays confidential | Sharing a price before a launch, with money at stake if it leaks. Readable versions or reports would let anyone take the reward |
| Confidentiality design | [What stays encrypted and who can decrypt it](#who-can-see-what), [six rules](#six-rules-in-the-contract) |
| Functionality | The full application on BSC testnet: [the proofs](#check-it) |
| User experience | A witness needs no wallet. The browser encrypts and decrypts. Anyone can try the [team page](https://moletrap.vercel.app/team) without a wallet, up to its last step |
| Mainnet readiness | 119 tests (14 on trial contracts), run on GitHub at each change, a verified contract, its largest trap [tried on BSC testnet](evidence/twenty.json) with 20 partners, a [path to mainnet](docs/mainnet.md) with its costs |

**Shielded Labs × NoirWallet, Bringing ZEC to BNB Chain**

| Criterion | Our answer |
|---|---|
| Functionality: a complete, verifiable ZEC flow | [Trap 59 went all the way](docs/zcash.md#3-the-full-loop-in-one-trap): reward filled, three bonds locked, report paid in ZEC, mole named, wallet opened with the words of the contract, reward moved. `npm run zec-loop` does it again in three minutes, `npm run check-zec` checks it on both chains. Trap 29 did it by hand, from the site with Noir Wallet |
| ZEC adoption: practical utility | ZEC carries a secret message to a contract on another chain, and pays its gas. When a witness pays, closes the page and comes back later, [the relay can only guess which report is its own](docs/zcash.md#1-the-report-travels-in-a-zec-payment): the free way tells it. And ZEC rewards someone who gives no address: it gets a whole wallet, and one payment to a new address ends the trail |
| BNB Chain value | **Assets:** a launch with 20 partners and bonds of 10 BNB locks 200 BNB, and a leak burns 10 of them: [the example in numbers](docs/mainnet.md#what-a-launch-brings-to-bnb-chain). **Users:** ZEC holders reach a contract without owning BNB. **Application:** token launches get a deterrent where their partners already have money |
| User experience | In the demo, one click sends a real report in test ZEC, without a wallet: [our practice wallet pays](docs/zcash.md#the-practice-wallet-of-the-demo). For a real trap, Noir Wallet opens with the payment filled in, or the site shows it |
| Adoption potential | Teams that launch a token on BNB Chain: they know their partners by name, and each launch has a new secret. [221 tokens](https://coinmarketcap.com/academy/article/binance-alpha-2025-crypto-airdrops-token-launches) went through Binance Alpha alone in 2025. The contract has no owner, and anyone can run a relay. Not yet tested with real teams: section 6 of the [event terms](https://www.bnbchain.org/en/event-terms) forbids discussing a submission outside its own team |

## Check it

| What | Where |
|---|---|
| The site | https://moletrap.vercel.app, with pages for [teams](https://moletrap.vercel.app/team), [partners](https://moletrap.vercel.app/partner) and [witnesses](https://moletrap.vercel.app/report) |
| Contract, BSC testnet | [`0x59364A7c786a6C659B7FE13EBc9E7189Eb59Ece2`](https://testnet.bscscan.com/address/0x59364A7c786a6C659B7FE13EBc9E7189Eb59Ece2), [source code, exact match](https://sourcify.dev/server/repo-ui/97/0x59364A7c786a6C659B7FE13EBc9E7189Eb59Ece2) |
| The whole flow, 11 transactions | [`evidence/full-flow.json`](evidence/full-flow.json): [the right report](https://testnet.bscscan.com/tx/0x6ab826fdeebe032e908a7af90de573de4a8902a2b76832670d98ba40ad932467), [the bond burned](https://testnet.bscscan.com/tx/0xe9dd9d455abe839a8d35d1d87c8531ce9e6af374acbc203fa6cff389e3f8edb3) |
| The full ZEC loop, with three versions to compare | [`evidence/zec-three.json`](evidence/zec-three.json): [reward filled](https://testnet.zecblock.com/tx/cfa327eafbca497f36684691f52ecd344d64cfe0f45282567f829f893f7ca4b0), [report paid in ZEC](https://testnet.zecblock.com/tx/2d46ade351c8116584964f647e4cd3b8ce08aa21a6074b7912c8a6ba448d4bf0), [bond burned](https://testnet.bscscan.com/tx/0x946a576352706c939f3fb1f059fbf51a5ef11923f3f86c8269e51cbc5da3adb2), [reward moved](https://testnet.zecblock.com/tx/fcfb48f1821458d74a05d71b0ca5c87b143674031f7fef0c81daf9f5a3f03760) |
| The same by hand, from the site with Noir Wallet, one version | [`evidence/zec-loop.json`](evidence/zec-loop.json): [reward filled](https://testnet.zecblock.com/tx/b290e19b87c63a792f4ed2367f0d593ebdda014ea2f2865d7cfaed2ea32336a8), [report paid in ZEC](https://testnet.zecblock.com/tx/bdea9b590fc55b0432d6b83889d38bf5b589484d86993398951fe6a7b5b201f3), [bond burned](https://testnet.bscscan.com/tx/0x665903468e11adf314be18f52a63df379dc93c8d745f533d8f8ae7f2cb4248e4), [reward moved](https://testnet.zecblock.com/tx/834b5d8aa4d96c726d29cf64c911c8a5212d9936bb4731c84d7fdb5695cf8cb4), [step by step](docs/zcash.md#3-the-full-loop-in-one-trap) |
| Earlier runs with ZEC | [`evidence/zec-site.json`](evidence/zec-site.json), a paid report, and [`evidence/funded-run.json`](evidence/funded-run.json), a funded reward |

## Who can see what

| | Team | Its partner | Witness | Relay | Everyone |
|---|---|---|---|---|---|
| The exact plan | yes | a close one: at most $0.000127, 2 h 07 min and 127 tokens away | no | no | no |
| The version of a partner | no | yes | if it leaks | no | no |
| The reported leak | no | no | yes | no | no |
| The number of the leaker | yes | yes | yes | yes | yes |
| The 24 words | yes | no | if first | no | no |
| The internet address of the witness | no | no | yes | yes, with Zama and the BSC server. Not next to its report, if it pays in ZEC and closes the page | no |
| Accounts of the partners, payer of each bond, name and end of the trap, time of each report | yes | yes | yes | yes | yes |

The answer is public only as `words XOR mask`. The mask leaves the browser of the witness only encrypted.

## Six rules in the contract

| Rule | How |
|---|---|
| A mole loses money if it reports itself | The bond is at least twice the declared value of the reward |
| A blind guess does not pay | 2,097,152 versions, and a stake worth ten times the average gain. Our relay pays this stake for the witness: so it sends 100 free reports for a trap in its whole life, less than one chance in 1,000 to hit one of 20 partners. After that, each try costs 0.001 ZEC |
| The team earns nothing from an accusation | The bond of the mole and lost stakes are burned: tricking an honest partner brings nothing |
| One reward, and the bonds come back | An encrypted boolean gives the words to the first right report only. Bonds come back after the deadline, 7 days later at most |
| Only the number of the leaker becomes public | Its public decryption is checked on chain with `FHE.checkSignatures` |
| The relay cannot take the reward | One proof covers leak and mask, and a mask works once in the whole contract: a replay would reveal it |

[Tests](test/Moletrap.test.ts) try to break each rule.

## Real or simulated

| Part | Status |
|---|---|
| Encryption, versions, comparison, bonds, refunds | Real, on the BSC and Zama testnets |
| The people in the demo | The visitor plays partners and witness, our server team and relay |
| The ZEC payment in the demo | Real, on the Zcash testnet, but from our own practice wallet to our own relay |
| The 24 words in the demo | Valid, made in the browser, but their wallet is **empty** |
| ZEC | Real, on the Zcash testnet. [Trap 61](https://moletrap.vercel.app/report?trap=61) waits for a witness until 31 January 2027, with a bond worth three times its reward ([details](docs/zcash.md#how-a-team-fills-the-reward)) |

## Limits

- It catches copies: a screenshot, a forwarded message, a pasted plan. It needs the three exact numbers: "about four cents", or one digit changed, goes through. So do silent trading, and two partners who mix their versions.
- From $0.042016, a partner guesses $0.042, and can leak the truth. The team page warns about round numbers.
- Whoever knows two numbers of a partner has 128 versions to try, and can win the reward and get the bond burned.
- A mole can report itself first: it wins the reward, loses at least twice its declared value, and the real witness gets nothing.
- The contract cannot check the 24 words: the team could lock wrong ones, or empty the wallet, which the site would show. The price of ZEC moves while a trap is open: a reward too close to half of the bond can end above it.
- The list of partners is public: for a secret one, each needs a new account. A partner answers for its version, even if stolen.
- The public viewing key shows where the reward goes: the witness needs a new address. If it clears its browser too early, the reward is lost.
- Zama and the BSC server see the internet address of the witness, and which report it sent, even paid in ZEC, not what it says. The relay sees who opens the page of a trap.
- A relay can keep a ZEC payment and send nothing. Ours looks for payments when anyone opens the site, and about every ten minutes, when [a GitHub task](.github/workflows/wake-relay.yml) asks. One that arrives after the end of its trap is lost. A mole can fill the 60 free reports of an hour, or the 100 of a trap: paid ones go on.
- Enough of Zama's key holders together could decrypt everything. The contract is not audited, and only ran on test networks.

## Run it

Node 22.23.4 or later. Versions: Solidity 0.8.27, `@fhevm/solidity` and `@fhevm/sdk` 0.14.9, Hardhat 3.25.0, viem 2.55.19, `@noir-wallet/sdk` 2.2.1, `@zcashlabs/zcash.js` 2.0.1.

```sh
npm ci --ignore-scripts
npm test               # on the Zama mock, no key needed. Types: npm run typecheck
npm run check-zec      # opens the ZEC payments above, and finds the reports
```

`npm audit`: 15 alerts, from `ws` and `zod`, absent from the site and the relay.

The rest needs [test BNB](https://faucet.zalalena.com/bsc) and [test ZEC](docs/zcash.md#5-run-it-yourself).

```sh
npm run accounts       # creates four test accounts in .env
npm start              # site and relay on http://localhost:5180, 0.0014 test BNB on RELAY
npm run full-flow      # the whole flow, 0.0005 on RELAY, 0.0001 on TEAM
npm run zec-loop       # the full ZEC loop, 0.031 on RELAY (0.02 comes back), and a practice wallet
npm run twenty         # a trap with 20 partners, 0.0012 on RELAY
npm run refund-demo    # takes back the bonds of closed traps
```

## Origin

All the code was written during the hackathon, with an AI assistant. It uses these [libraries](package.json) ([licences](https://moletrap.vercel.app/licenses.txt): Zama's grants no patent rights), the font [Host Grotesk](https://github.com/Element-Type/HostGrotesk) (SIL OFL), and no earlier project. The [fur](web/src/shaders.ts) is our own.

The idea of marking each copy is old ("canary trap"). Research has proposed a collateral lost on a leak ([2015](https://doi.org/10.1145/2810103.2813698), [2018/1050](https://eprint.iacr.org/2018/1050)) and a bounty for the informer ([2018/1166](https://eprint.iacr.org/2018/1166)). Closest projects found on GitHub, the hackathon gallery and the web (28-29 December 2026): [Zandglass](https://github.com/0xBadSign/zandglass) seals the words of a Zcash wallet until a date, [CipherBounty](https://www.hackquest.io/projects/CipherBounty) pays encrypted bug bounties and [Bounzy](https://github.com/Cassxbt/Bounzy) whistleblowers, both with Zama, and [Underdoor](https://github.com/LSUDOKO/underdoor) carries bug reports through Nym, which also hides the internet address. With [Zatgate](https://www.hackquest.io/projects/Zatgate), [ZecTopUpBNB](https://www.hackquest.io/projects/ZecTopUpBNB) and [ZecSettle](https://www.hackquest.io/projects/ZecSettle), a ZEC payment also acts on BNB Chain, but its receiver reads the message.

[MIT licence](LICENSE)
