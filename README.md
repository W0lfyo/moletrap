# Moletrap

**Make the mole pay.** A leak trap for shared secrets, on BNB Chain with Zama and Zcash.

Before a token launch, a team shares the price, the date and the supply with exchanges, market makers and influencers. When it leaks, nobody knows who talked, and a witness has to give a name to be paid.

With Moletrap:

1. Every partner locks a bond and gets **its own version** of the secret. The contract moves the last digits at random, encrypted: even the team does not know who got what.
2. A partner leaks its version.
3. Anyone who sees it reports it from a browser, encrypted. **No name, no wallet, no BNB**: a relay pays the gas and cannot read the report.
4. The contract compares the leak with every version without decrypting them. It publishes one number, the leaker's, and **seizes the bond**. The witness gets the **24 words of a Zcash wallet** that the team filled in advance.

BNB Chain holds the bonds and decides. Zama keeps the versions, the report and the 24 words secret. Zcash pays the witness in private money.

## Check it

| What | Where |
|---|---|
| The site, no wallet needed | https://moletrap.vercel.app |
| Contract, BSC testnet | [`0x4792943c761AB5aC2aB242B5487ab3FC2987e3eB`](https://testnet.bscscan.com/address/0x4792943c761AB5aC2aB242B5487ab3FC2987e3eB) |
| Its source code, exact match | [Sourcify](https://sourcify.dev/server/repo-ui/97/0x4792943c761AB5aC2aB242B5487ab3FC2987e3eB) |
| The whole flow, 12 transactions | [`evidence/full-flow.json`](evidence/full-flow.json) |
| The right report | [`0xdb32…f54a`](https://testnet.bscscan.com/tx/0xdb32cc4f67ded57a10acd21e2ab6df658cae60a2855ee20879a42efd9752f54a) |
| The bond seized | [`0x5bb7…0f75`](https://testnet.bscscan.com/tx/0x5bb769e683382b326fe5cdaa4de5d31cdb642da0eb9577adadda9d0f63f50f75) |
| The same flow with a funded Zcash wallet as the reward | [`evidence/funded-run.json`](evidence/funded-run.json) |
| 0.005 test ZEC paid from that wallet afterwards | [`9d12b342…afcf91`](https://bonsai-testnet.zecblock.com/tx/9d12b3425c4ee7508d8b6d3a515cff495c2a64646e18c6ec89c816a1b4afcf91), [how to read it](docs/risk-tests.md#4-a-funded-zcash-wallet-as-the-reward) |
| 24 words that restore a Zcash wallet and spend from it | [`docs/risk-tests.md`](docs/risk-tests.md#2-a-zcash-wallet-restored-from-24-words) |
| Tests | `npm ci --ignore-scripts && npm test` |

## Who can see what

| | Team | Its partner | Witness | Relay | Everyone |
|---|---|---|---|---|---|
| The real plan | yes | to within 127 units | no | no | no |
| The version of a partner | no | yes | if it leaks | no | no |
| The reported leak | no | no | yes | no | no |
| The number of the leaker | yes | yes | yes | yes | yes |
| The 24 words | yes | no | if right and first | no | no |

The relay only gets the answer mixed with a random mask (`words XOR mask`). The witness made the mask in the browser and is the only one who can remove it.

## Five rules in the contract

| Rule | How |
|---|---|
| A leaker cannot win by reporting itself | The bond is at least twice the declared reward |
| Guessing does not pay | 2,097,152 versions, and a stake that makes a blind guess cost ten times its average gain. Lost stakes are burned: if the team earned them, it could guess for free |
| One reward, and the bonds come back | An encrypted boolean gives the words to the first right report only. Bonds are refunded after the deadline, once every report is settled, or 7 days later at most |
| Only the number of the leaker becomes public | Public decryption of that number, checked on chain with `FHE.checkSignatures` |
| The relay can steal nothing | One proof covers the leak and the mask, and a mask works once in the whole contract. Replaying a report would otherwise reveal the mask |

Each rule has tests that try to break it: [`test/Moletrap.test.ts`](test/Moletrap.test.ts).

## Real or simulated

| Part | Status |
|---|---|
| Encryption, random versions, comparison, bonds, seizure, refunds | Real, on BSC testnet with the Zama testnet |
| The partners and the leak in the demo | Played by the visitor. The browser creates three throwaway partner accounts |
| The team, the bonds and the relay in the demo | One server account, with test BNB |
| The 24 words in the demo | Valid words, made in the browser for each trap. Their wallet is **empty** |
| A funded Zcash wallet | Real, on the Zcash testnet, but by hand and not in the demo. The contract returned the 24 words of a wallet that holds test ZEC, then we paid from it. Restoring a wallet from its words was a separate test |

## Limits

- It only sees leaks that contain the marked digits. "About four cents" goes through, and so does a partner who trades in silence.
- Two partners who trust each other can mix their versions: the result matches nobody.
- The team knows the 24 words and could empty the wallet. The viewing key would show it, but the contract cannot prevent it.
- That key also shows where the money goes. The witness should send it to a new Zcash address.
- The value of the reward is declared by the team, not checked by the contract.
- A partner answers for its version, even if someone stole it.
- The relay and Zama see the internet address of the witness, not the report. A relay can also refuse to send.
- Secrecy depends on Zama: enough of its key holders together could decrypt everything.
- The contract is not audited, and we only ran it with Zama's testnet.

## Run it

Node 22.23 or later. Nothing else to install.

```sh
npm ci --ignore-scripts
npm test               # local, on the Zama mock, no key needed
npm run typecheck
```

To run the site and the scripts, you need test BNB:

```sh
npm run accounts       # creates four test accounts in .env and prints their addresses
npm start              # site and relay on http://localhost:5180, 0.0014 test BNB on the RELAY account
npm run full-flow      # the whole flow on BSC testnet, 0.0005 on RELAY and 0.0001 on TEAM
```

| Folder | Content |
|---|---|
| `contracts/Moletrap.sol` | The contract |
| `relay/` | The relay: it checks the price and the format, then sends |
| `web/` | The site |
| `shared/` | The 24 words, the versions and the contract description, used by all of them |
| `evidence/` | Transactions, gas and timings of every run |
| `contracts/risk-tests/`, `docs/risk-tests.md` | What we checked before building |

Main versions: Solidity 0.8.27, `@fhevm/solidity` and `@fhevm/sdk` 0.14.9, Hardhat 3.25.0, viem 2.55.19.

## Origin

All the code was written during the hackathon, with the help of an AI assistant. It uses the libraries listed in [`package.json`](package.json) and no earlier project.

The idea of marking each copy is old ("canary trap"), and researchers have proposed bonds seized on a leak ([2018/1050](https://eprint.iacr.org/2018/1050)). We searched GitHub, the hackathon gallery and the web on 28 December 2026. The closest project we found for the reward is [Zandglass](https://github.com/0xBadSign/zandglass), which seals the words of a Zcash wallet until a date.

[MIT licence](LICENSE)
