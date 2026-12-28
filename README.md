# Moletrap

**Make the mole pay.** A leak trap for shared secrets, on BNB Chain with Zama and Zcash.

Before a token launch, a team shares the price, the date and the supply with exchanges, market makers and influencers. When it leaks, nobody knows who talked, and a witness has to give a name to be paid.

With Moletrap:

1. Every partner locks a bond and gets **its own version** of the secret. The contract moves the last digits at random, encrypted: even the team does not know who got what.
2. A partner leaks its version.
3. Anyone who sees it reports it from a browser, encrypted. **No name, no BNB**: a relay pays the gas and cannot read the report. The report goes to the relay for free, without a wallet, or **inside the private message of a Zcash payment**, which pays for it.
4. The contract compares the leak with every version without decrypting them. It publishes one number, the leaker's, and **burns its bond**. The witness gets the **24 words of a Zcash wallet** that the team filled in advance.

The exact numbers go to everybody at the public announcement, when they are no longer a secret.

## Why three technologies

- **BNB Chain** holds the bonds, judges and punishes. For a team that launches a token there, the deterrent lives where the money of its partners already is, and every trap locks BNB.
- **Zama** makes the trap possible. If a version, a report or the 24 words were readable, the mole would see it is caught, or anyone would take the reward.
- **Zcash** carries the report and the reward. A payment in ZEC delivers the encrypted report: its chain shows neither who paid, nor how much, nor that it holds a report. In return, the contract can reward someone it cannot name. The witness has no address to give, so it receives a whole wallet. On a public chain, everyone could then follow that money for ever. Here, one payment to a new Zcash address ends the trail.

## Check it

| What | Where |
|---|---|
| The site, no wallet needed | https://moletrap.vercel.app. With other people: a page for [teams](https://moletrap.vercel.app/team), [partners](https://moletrap.vercel.app/partner) and [witnesses](https://moletrap.vercel.app/report) |
| Contract, BSC testnet | [`0x59364A7c786a6C659B7FE13EBc9E7189Eb59Ece2`](https://testnet.bscscan.com/address/0x59364A7c786a6C659B7FE13EBc9E7189Eb59Ece2), [source code, exact match](https://sourcify.dev/server/repo-ui/97/0x59364A7c786a6C659B7FE13EBc9E7189Eb59Ece2) |
| The whole flow, 11 transactions | [`evidence/full-flow.json`](evidence/full-flow.json): [the right report](https://testnet.bscscan.com/tx/0x6ab826fdeebe032e908a7af90de573de4a8902a2b76832670d98ba40ad932467), [the bond burned](https://testnet.bscscan.com/tx/0xe9dd9d455abe839a8d35d1d87c8531ce9e6af374acbc203fa6cff389e3f8edb3) |
| A report sent from the site inside a ZEC payment, with Noir Wallet | [`evidence/zec-site.json`](evidence/zec-site.json): [the payment](https://testnet.zecblock.com/tx/3f86a772ad3176af072a39a53cfb6de51a3038489ba579a4b731f96262d9618c), [the report](https://testnet.bscscan.com/tx/0xc1ae3e7c357e376f052e6130373c0c2b4d4057205daeefafeb425fdc5d78ebfc), [the bond burned](https://testnet.bscscan.com/tx/0x098c597f97893ab384d6d6304d04fbfbee2bd51f44e5cae90a61cb8c0aab2637), [how it works](docs/zcash.md#1-the-report-travels-in-a-zec-payment) |
| The same flow with a funded Zcash wallet, and the 0.0089 test ZEC it then sent to the witness | [`evidence/funded-run.json`](evidence/funded-run.json), [the payment](https://testnet.zecblock.com/tx/b8d14b785264825a58f0b7020a3993e36dec55c22602d9e72280105f3b8376e7), [step by step](docs/zcash.md#3-the-reward-is-a-funded-wallet) |
| Run the tests, open these ZEC payments and find the report yourself | `npm ci --ignore-scripts`, then `npm test` and `npm run check-zec` |

## Who can see what

| | Team | Its partner | Witness | Relay | Everyone |
|---|---|---|---|---|---|
| The exact plan | yes | a close one: at most $0.000127, 2 h 07 min and 127 tokens away | no | no | no |
| The version of a partner | no | yes | if it leaks | no | no |
| The reported leak | no | no | yes | no | no |
| The number of the leaker | yes | yes | yes | yes | yes |
| The 24 words | yes | no | if first | no | no |

The relay only gets the answer mixed with a random mask (`words XOR mask`). The witness made the mask in the browser and is the only one who can remove it.

## Six rules in the contract

| Rule | How |
|---|---|
| A leaker cannot win by reporting itself | The bond is at least twice the declared reward |
| A blind guess does not pay | 2,097,152 versions, and a stake that makes a blind guess cost ten times its average gain |
| The team earns nothing from an accusation | The bond of the mole and the lost stakes are burned. If the team earned them, it could guess for free, or trick an honest partner |
| One reward, and the bonds come back | An encrypted boolean gives the words to the first right report only. Bonds are refunded after the deadline, once every report is settled, or 7 days later at most |
| Only the number of the leaker becomes public | Public decryption of that number, checked on chain with `FHE.checkSignatures` |
| The relay can steal nothing | One proof covers the leak and the mask, and a mask works once in the whole contract. Replaying a report would otherwise reveal the mask |

Each rule has tests that try to break it: [`test/Moletrap.test.ts`](test/Moletrap.test.ts).

## Real or simulated

| Part | Status |
|---|---|
| Encryption, random versions, comparison, bonds, burning, refunds | Real, on BSC testnet with the Zama testnet |
| The people in the demo | The visitor plays the partners and the witness, with throwaway accounts made in the browser. One server account plays the team, pays the bonds in test BNB and relays. On the pages for teams and partners, nobody is played: each uses its own BNB Chain wallet |
| The 24 words in the demo | Valid words, made in the browser for each trap. Their wallet is **empty**. On the team page, Noir Wallet fills it |
| ZEC | Real, on the Zcash testnet. The demo sends a report inside a payment, with Noir Wallet and test ZEC. [Trap 24](https://moletrap.vercel.app/report?trap=24) was filled from the team page with Noir Wallet and stays open until 31 January 2027: the site reads its money live. See [`docs/zcash.md`](docs/zcash.md#how-a-team-fills-the-reward) |

## Limits

- It needs the three exact numbers. The price alone, or "about four cents", goes through, and so does a partner who trades in silence.
- Two partners who trust each other can mix their versions: the result matches nobody.
- A partner who confirms two of its numbers to someone, even to another partner, leaves 128 versions to try. That person can win the reward, and gets an honest partner's bond burned. Our relay even pays the stakes, up to its hourly limit.
- A mole can report itself first. It keeps the reward, loses at least twice as much, and the real witness gets nothing.
- The team chooses the 24 words. It could empty the wallet, which the site would show, or lock wrong words: the contract cannot check them, and nothing public proves what it gave.
- The viewing key is public in the trap. It also shows the address the reward is sent to, so the witness needs a new one.
- Only the mask opens the answer. The site keeps it in the browser: clear the browser too early, and the reward is lost.
- The team declares the value of the reward: the contract does not check it. A partner answers for its version, even if stolen.
- The relay and Zama see the internet address of the witness, not the report. A relay can also refuse to send, even after a ZEC payment.
- Secrecy depends on Zama: enough of its key holders together could decrypt everything.
- The contract is not audited, and we only ran it with Zama's testnet: see the [path to mainnet](docs/mainnet.md).

## Run it

Node 22.23 or later, nothing else to install. Main versions: Solidity 0.8.27, `@fhevm/solidity` and `@fhevm/sdk` 0.14.9, Hardhat 3.25.0, viem 2.55.19, `@noir-wallet/sdk` 2.2.1.

```sh
npm ci --ignore-scripts
npm test               # local, on the Zama mock, no key needed. Types: npm run typecheck
```

To run the site and the scripts, you need [test BNB](https://faucet.zalalena.com/bsc). For the Zcash run, see [`docs/zcash.md`](docs/zcash.md#5-run-it-yourself).

```sh
npm run accounts       # creates four test accounts in .env and prints their addresses
npm start              # site and relay on http://localhost:5180, 0.0014 test BNB on the RELAY account
npm run full-flow      # the whole flow on BSC testnet, 0.0005 on RELAY and 0.0001 on TEAM
npm run refund-demo    # gives back the bonds of the closed demo traps to RELAY
```

| Folder | Content |
|---|---|
| `contracts/Moletrap.sol`, `test/` | The contract, and tests that attack it |
| `web/`, `relay/`, `shared/`, `scripts/` | The site, the relay that pays the gas, what they share, and the testnet and Zcash commands |
| `evidence/` | Transactions, gas and timings of every run |
| `docs/`, `contracts/risk-tests/` | Zcash, path to mainnet, and what we checked before building |

## Origin

All the code was written during the hackathon, with the help of an AI assistant. It uses the libraries listed in [`package.json`](package.json) and no earlier project.

The idea of marking each copy is old ("canary trap"). Researchers have proposed a collateral lost on a leak ([2015](https://doi.org/10.1145/2810103.2813698), [2018/1050](https://eprint.iacr.org/2018/1050)) and a bounty for the informer ([2018/1166](https://eprint.iacr.org/2018/1166)). We searched GitHub, the hackathon gallery and the web on 28 December 2026. The closest we found: [Zandglass](https://github.com/0xBadSign/zandglass) seals the words of a Zcash wallet until a date, and [CipherBounty](https://www.hackquest.io/projects/CipherBounty) pays encrypted rewards for software bugs with Zama.

[MIT licence](LICENSE)
