# The Zcash side

Everything here is on the Zcash testnet, with test ZEC. The payments are made by hand in Noir Wallet: the site does not move ZEC.

## 1. Why a wallet and not a payment

A contract on BNB Chain cannot send ZEC, and the witness must not give an address. So the team fills a Zcash wallet in advance and encrypts its 24 words in the contract. The right report opens them, once.

With words of a public chain, everyone could follow the reward from the wallet to the witness, then every payment after it. With Zcash:

- the viewing key, public in the trap, lets anyone check **before reporting** that the reward is there, without being able to spend it;
- it also shows the first payment out of the wallet: amount and receiving address;
- after that payment, to a new address, the key shows nothing more.

So the witness is not invisible: the one address it moves the reward to can be read by all. It must be new, and used for nothing else.

## 2. The reward is a funded wallet

Run of 28 December 2026 on [`0x4792…e3eB`](https://testnet.bscscan.com/address/0x4792943c761AB5aC2aB242B5487ab3FC2987e3eB), our previous contract. It gave the bond of the mole to the team; the [current one](../README.md#check-it) burns it. The reward works the same way. Hashes in [`evidence/funded-run.json`](../evidence/funded-run.json).

1. The 24 words were typed in the script, encrypted, and stored in trap 4 ([`0xd933…5bf7`](https://testnet.bscscan.com/tx/0xd93395a1a53e5c8cdaae3c8ae96a3310d5f059bd5558b6a876df5718917d5bf7)). The viewing key of the wallet is public in the same trap, in `rewardWallet`.
2. The right report ([`0x3bd2…6444`](https://testnet.bscscan.com/tx/0x3bd2716f33e90370b8e07eb24db3a73ba5342a3d0192b043944e8456c5c56444)) gave the witness the same 24 words. The bond of partner 2 was seized ([`0x43a4…d5e5`](https://testnet.bscscan.com/tx/0x43a48072f42d82845a4aa83f43d316192587e8585ba8b8c8547793fbbf11d5e5)).
3. The wallet then paid 0.005 ZEC to a new address: [`9d12b342…afcf91`](https://testnet.zecblock.com/tx/9d12b3425c4ee7508d8b6d3a515cff495c2a64646e18c6ec89c816a1b4afcf91), block 4,792,000.

What this run does not show: the payment was sent from a Noir Wallet where this wallet was already open. Restoring it from its 24 words was a [separate test](risk-tests.md#2-a-zcash-wallet-restored-from-24-words).

## 3. Check the payments

An explorer shows that a private payment exists, not what it holds. This command does, with public data only:

```sh
npm ci --ignore-scripts
npm run check-zec
```

It reads the viewing key in the trap on BSC testnet, downloads the payments of [`evidence/zcash.json`](../evidence/zcash.json) from a public Zcash server, and opens them. A payment opens only if this wallet sent it. The code is in [`scripts/zcash/`](../scripts/zcash), and [`test/zcash.test.ts`](../test/zcash.test.ts) checks its keys with the official [Zcash test vectors](https://github.com/zcash/zcash-test-vectors).

## 4. Run it yourself

You need Node 22.23 or later, [Noir Wallet](https://zknoir.com) in testnet mode, [test ZEC](https://faucet.testnet.valargroup.dev) and [test BNB](https://faucet.zalalena.com/bsc).

1. In Noir Wallet, create a **throwaway** wallet and send it some test ZEC. Copy its 24 words and its viewing key.
2. `npm run accounts`, then send about 0.001 test BNB to the RELAY and TEAM addresses it prints.
3. `npm run funded-run`. It asks for the 24 words, hidden while you type, then for the viewing key, and refuses a key of another wallet. The words are not written to any file.
4. It plays the whole flow, then shows the 24 words that the contract gave back to the witness.
5. Import these words in an empty Noir Wallet, and pay a new address.

The viewing key of this wallet becomes public for ever: never use a wallet that holds real money.
