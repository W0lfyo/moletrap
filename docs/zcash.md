# The Zcash side

Everything here is on the Zcash testnet, with test ZEC. ZEC has two jobs: it carries the report to the relay, and it is the reward.

## 1. The report travels in a ZEC payment

A witness has no BNB, and a free relay must limit its visitors. So a witness can pay in ZEC, and the payment itself is the envelope:

1. The browser encrypts the leak and the mask with Zama, for the contract and this relay only.
2. The result fits in the private message of a shielded payment: 363 characters, of 512 allowed. Format: `moletrap1.<trap>.<proof>`, in [`shared/memo.ts`](../shared/memo.ts).
3. The site hands the payment to Noir Wallet, address, amount and message filled in. Without Noir Wallet, it shows the three to copy.
4. The relay opens every private payment of the last 150 blocks with its viewing key, and sends the reports it finds to the contract: [`relay/zcash.ts`](../relay/zcash.ts). The contract did not change.

| Who | What they learn |
|---|---|
| The Zcash chain | That a private payment exists. Not who paid, how much, to whom, or the message |
| The relay | The amount, the number of the trap, and encrypted values it cannot open. Not the address that paid |
| The Zcash server that the relay asks | Nothing about our payments: the relay downloads all the private ones |

The relay checks the amount against the commitment written on chain, so a payment that announces more than it holds is ignored. It needs no database: the contract takes a mask once, so a report cannot be sent twice.

Three real runs on 28 December 2026, 0.001 test ZEC each:

- **From the public site, with its button and Noir Wallet**: [`3f86a772…d9618c`](https://testnet.zecblock.com/tx/3f86a772ad3176af072a39a53cfb6de51a3038489ba579a4b731f96262d9618c), block 4,796,457. The relay found the payment alone, and its report was on BSC testnet 32 seconds after the time of the Zcash block. The contract named partner 1 and burned its bond: [`evidence/zec-site.json`](../evidence/zec-site.json).
- The same with the site on our computer: [`17a072df…7e7e0e`](https://testnet.zecblock.com/tx/17a072df3b50928a55977e683abbfde304492ebba48d0190a294d1d4b47e7e0e).
- Before them, with the message pasted by hand and a script in place of the site: [`b5d94b01…f7509b`](https://testnet.zecblock.com/tx/b5d94b016c2dbeb53fbf2625ffb869bf7c548eac946c2766604f360146f7509b), [`evidence/zec-report.json`](../evidence/zec-report.json).

**Anyone can check the first one.** We published the key of that single payment, not the viewing key of the relay. `npm run check-zec` uses it to open the message, checks the amount against the commitment, and finds the same encrypted report on BSC testnet.

What it does not do:

- The relay could keep the ZEC and send nothing. The witness would see that its report is not on chain, but would not be paid back.
- Zama sees an internet address when the browser encrypts. In our demo, the page also asks the relay to look for new payments, without saying which one is its own. With few visitors, the relay can guess. A relay that looks by itself all the time would not need this call.
- The payment must come from a private balance. The relay does not read payments made from a public address, and those would show who pays.
- The price is fixed, 0.001 test ZEC. It is not computed from the cost in BNB.
- A payment that arrives after the trap closes is lost: the relay keeps the ZEC, and the contract refuses the report. So the site stops offering this way 15 minutes before the end.

## 2. Why the reward is a wallet and not a payment

A contract on BNB Chain cannot send ZEC, and the witness must not give an address. So the team fills a Zcash wallet in advance and encrypts its 24 words in the contract. The right report opens them, once.

With words of a public chain, everyone could follow the reward from the wallet to the witness, then every payment after it. With Zcash:

- the viewing key, public in the trap, lets a witness look at the money before reporting, without being able to spend it. The site shows it: see below;
- it also shows the first payment out of the wallet: amount and receiving address;
- after that payment, to a new address, the key shows nothing more.

So the witness is not invisible: the one address it moves the reward to can be read by all. It must be new, and used for nothing else.

### How a team fills the reward

The [team page](https://moletrap.vercel.app/team) does it in this order:

1. The browser draws 24 new words, and computes their viewing key and address as Noir Wallet does (ZIP 32 and ZIP 316, in [`scripts/zcash/orchard.ts`](../scripts/zcash/orchard.ts)). The words never leave the page, except encrypted for the contract. The team saves them, to take its ZEC back if nobody reports.
2. Noir Wallet pays that address. Without Noir Wallet, the page shows the address, and the team gives the number of its transaction.
3. The relay finds the payment in a block and opens it with the viewing key.
4. The team opens the trap with its own BNB Chain wallet. The public text of the trap holds the viewing key, the payment, and the name of the trap: `<uviewtest1…> <transaction> <name>`.

So this page never writes a payment in a trap before the money is there.

**A real one: trap 24**, on 28 December 2026, from the public site with Noir Wallet. The payment of 0.01 test ZEC is [`f4075829…460220`](https://testnet.zecblock.com/tx/f4075829878391efdfac5666478723f4b4e070960051bbf72f3c5e0fec460220), block 4,796,608. Then came [the trap](https://testnet.bscscan.com/tx/0x7a0df29a8aba3a351b09c4a026b5f04c2479018b5c6c5215ac06b853fdc319bd) and [the bond of partner 1](https://testnet.bscscan.com/tx/0x8c7c5e8586e76b10a210ea36c2d72313533ef9459b8d2dc1cc2f8661c3e5fffc). One person played the team and partner 1, with the same account.

This trap shows the money, not a good bond. On 29 December 2026, 1 ZEC was worth about 1.77 BNB (CoinGecko): with real money, its reward would be worth 0.0177 BNB, for a bond of 0.0001 BNB, and a mole would gain by reporting itself. A trap cannot be changed. The team page now starts with 0.0025 ZEC for a bond of 0.01 BNB, and warns when the reward is worth more than half of the bond.

It is open until 31 January 2027: look inside with `npm run check-zec -- 24`. Hashes in [`evidence/team-page.json`](../evidence/team-page.json).

### How the site reads the reward

A browser cannot talk to a Zcash server, so the relay does it, with public data only: [`scripts/zcash/reward.ts`](../scripts/zcash/reward.ts).

1. It reads the public text of the trap: a viewing key, and the payment that filled the wallet.
2. It opens this payment with the key, and checks the amount against the commitment written on chain.
3. It computes the *nullifier* of this money: the number that the network publishes when it is spent, and that only the viewing key can predict. It then looks for it in every block since the payment. Nothing tells the Zcash server which one we look for.

Naming the payment matters: finding the money of a wallet without it means trying the key on every private payment, about 20 minutes of computing for a month of blocks. With it, a day of blocks takes about a second.

What it does not do: money added later by another payment is not counted, and the site relies on our relay to read the chain. `npm run check-zec -- 7` reads the same thing without the relay, for trap 7 or any other. Trap 7 is older than this: its payment is written in [`shared/moletrap.ts`](../shared/moletrap.ts), not in the contract.

## 3. The reward is a funded wallet

One run from the trap to the ZEC, on 28 December 2026, with the [current contract](../README.md#check-it). Hashes in [`evidence/funded-run.json`](../evidence/funded-run.json).

1. **The team hides the wallet.** The 24 words of a wallet that held 0.0089 test ZEC were encrypted in trap 7 ([`0xa6a2…fcd2`](https://testnet.bscscan.com/tx/0xa6a2b579952058c19776cb4b304367644e025b5d3af5c3f9662109330e36fcd2)). Its viewing key is public in the same trap, in `rewardWallet`.
2. **The witness reports.** The right report ([`0x49f7…32be`](https://testnet.bscscan.com/tx/0x49f793ae20c3e6e2f18693b2f39b55957296b1b93959306c3d3b0864649732be)) gave back 24 words. The bond of partner 2 was burned ([`0xa9bd…934e`](https://testnet.bscscan.com/tx/0xa9bdb64e5eb0bf9d21862093fd79669ba614057ccdf355dfed8eb7b7d7ea934e)).
3. **The witness opens the wallet.** It had been deleted from Noir Wallet. The 24 words shown by the script, and nothing else, restored it with its balance.
4. **The witness takes the reward.** The restored wallet sent everything it held, 0.008904 ZEC, to another wallet: [`b8d14b78…8376e7`](https://testnet.zecblock.com/tx/b8d14b785264825a58f0b7020a3993e36dec55c22602d9e72280105f3b8376e7), block 4,795,361.

Steps 3 and 4 were done by hand, and one person played the team and the witness. Anyone can check, with the command below, that the wallet of the trap made this payment.

What rests on our word: that the contract gave these 24 words, and that they restored the wallet. The team knows the words from the start, so it could make up a mask that "opens" any answer. We first published such a mask as a proof, which was wrong.

**Never use this wallet.** It is empty, and because of that mask its 24 words are public.

Both payments of that day went to the same address of ours. A real witness must use a new one.

Traps 4 to 6 of the current contract are tries of the script with a made-up, empty wallet. A first run the same day, on our [previous contract](https://testnet.bscscan.com/address/0x4792943c761AB5aC2aB242B5487ab3FC2987e3eB), ended with a payment of 0.005 ZEC (`9d12b342…afcf91`) from the same wallet, without restoring it.

## 4. Check the payments

An explorer shows that a private payment exists, not what it holds. This command does, with public data only. It starts with the report of section 1, then opens the payments of the reward:

```sh
npm ci --ignore-scripts
npm run check-zec
```

For the reward, it reads the viewing key in the trap on BSC testnet, downloads the payments of [`evidence/zcash.json`](../evidence/zcash.json) from a public Zcash server, and opens them. A payment opens only if this wallet sent it. It ends with what is left in the wallet. The code is in [`scripts/zcash/`](../scripts/zcash), and [`test/zcash.test.ts`](../test/zcash.test.ts) checks its keys with the official [Zcash test vectors](https://github.com/zcash/zcash-test-vectors).

## 5. Run it yourself

You need Node 22.23 or later, [Noir Wallet](https://zknoir.com) in testnet mode, [test ZEC](https://faucet.testnet.valargroup.dev) and [test BNB](https://faucet.zalalena.com/bsc).

1. In Noir Wallet, create a **throwaway** wallet and send it some test ZEC. Copy its 24 words and its viewing key.
2. `npm run accounts`, then send about 0.001 test BNB to the RELAY address it prints.
3. `npm run funded-run`. It asks for the 24 words, hidden while you type, then for the viewing key, and refuses a key of another wallet. The words are not written to any file.
4. It plays the whole flow, then shows the 24 words that the contract gave back to the witness.
5. Import these words in an empty Noir Wallet, and pay a new address.

The viewing key of this wallet becomes public for ever: never use a wallet that holds real money.

To receive reports in ZEC, create another wallet, put its viewing key in `.env` as `ZEC_RELAY_VIEWING_KEY`, and its shielded address in [`shared/moletrap.ts`](../shared/moletrap.ts). Then `npm start` shows the second button. This key stays secret: it opens every report payment.
