# The Zcash side

Everything here is on the Zcash testnet, with test ZEC. ZEC has two jobs: it carries the report to the relay, and it is the reward.

## 1. The report travels in a ZEC payment

A witness has no BNB, so a relay pays the gas and the stake for it. If this was free without limit, anyone could guess the version of a partner for nothing. So ours sends 60 free reports in an hour, and 100 for a trap in its whole life: a mole could use them up. A report paid in ZEC has no limit for its trap, and goes on up to 120 in an hour, all counted together. The payment itself is the envelope:

1. The browser encrypts the leak and the mask with Zama, for the contract and this relay only.
2. The result fits in the private message of a shielded payment: 363 characters, of 512 allowed. Format: `moletrap1.<trap>.<proof>`, in [`shared/memo.ts`](../shared/memo.ts).
3. The site hands the payment to Noir Wallet, address, amount and message filled in. It asks the witness to share one account only, and warns if the wallet shares more: a site could link them. Without Noir Wallet, it shows the three to copy.
4. The relay opens every private payment of the last 600 blocks, about four hours, with its viewing key. It sends the reports it finds to the contract, then writes their results on chain: [`relay/zcash.ts`](../relay/zcash.ts). The contract did not change.

**The witness can close the page once it has paid, and read its answer later.** The page of every visitor asks the relay to look for payments, without a word about any of them. When nobody opens the site, [a GitHub task](../.github/workflows/wake-relay.yml) asks about every ten minutes, and Vercel once a day. So the page of a witness asks the relay for nothing more than the page of any visitor, and the relay can only guess: it sees who opened the page of this trap, and when. With few visitors, a guess is easy. The free way tells it: the page hands the report to the relay itself. A witness who keeps the page open gets its answer sooner, but after a minute its page asks every ten seconds, and points at itself.

| Who | What they learn |
|---|---|
| The Zcash chain | That a private payment exists. Not who paid, how much, to whom, or the message |
| The relay | The amount, the number of the trap, and encrypted values it cannot open. Not the Zcash address that paid. Also the internet address of everyone who opens the page of this trap, reporting or not |
| The Zcash server that the relay asks | Nothing about our payments: the relay downloads all the private ones |

The relay checks the amount against the commitment written on chain, so a payment that announces more than it holds is ignored. It needs no database: the contract takes a mask once, so a report cannot be sent twice.

Three real runs on 28 December 2026, 0.001 test ZEC each. A fourth, the next day, is part of the [full loop](#3-the-full-loop-in-one-trap):

- **From the public site, with its button and Noir Wallet**: [`3f86a772…d9618c`](https://testnet.zecblock.com/tx/3f86a772ad3176af072a39a53cfb6de51a3038489ba579a4b731f96262d9618c), block 4,796,457. The relay found the payment alone, and its report was on BSC testnet 32 seconds after the time of the Zcash block. The contract named partner 1 and burned its bond: [`evidence/zec-site.json`](../evidence/zec-site.json).
- The same with the site on our computer: [`17a072df…7e7e0e`](https://testnet.zecblock.com/tx/17a072df3b50928a55977e683abbfde304492ebba48d0190a294d1d4b47e7e0e).
- Before them, with the message pasted by hand and a script in place of the site: [`b5d94b01…f7509b`](https://testnet.zecblock.com/tx/b5d94b016c2dbeb53fbf2625ffb869bf7c548eac946c2766604f360146f7509b), [`evidence/zec-report.json`](../evidence/zec-report.json).

**Anyone can check the first one**, and those of section 3. We published the key of that single payment, not the viewing key of the relay. `npm run check-zec` uses it to open the message, checks the amount against the commitment, and finds the same encrypted report on BSC testnet.

### The practice wallet of the demo

A visitor who tries the demo rarely has test ZEC. So its second button makes a real payment with a wallet of ours: [`relay/practice.ts`](../relay/practice.ts).

1. The browser encrypts the report as before, and gives it to our server.
2. The server checks for free that the contract would take this report, then rebuilds the wallet from the Zcash chain and pays 0.001 test ZEC to the address of the relay, with the report in the private message. The library is [`@zcashlabs/zcash.js`](https://github.com/zcashlabs/zcashjs), which its authors call experimental. The public Zcash server speaks a newer version of its language than the library knows, and only plain gRPC: [`bridge.ts`](../scripts/zcash/bridge.ts) translates.
3. From there, nothing is different: the relay must find the payment on the Zcash chain, and open it with its viewing key. The server that pays never sends the report itself.

This is practice, not privacy: the same server pays and relays, so it knows which payment belongs to which visitor. It only pays for the traps of the demo, three times an hour for a visitor, and stops with the free reports, so that nobody can fill the places of the witnesses who pay. It holds about a hundred payments, in eight accounts, so that several visitors can pay in the same minute. When it is empty, the page proposes the free way.

**A full run from the public site**, on 30 December 2026: [the payment](https://testnet.zecblock.com/tx/d600c85d1a7dabe34741aeb4c6225da3cef738c8b49f3181be8becc37a43bafb), block 4,803,738, brought [the report](https://testnet.bscscan.com/tx/0x72b05f4d0fde47d12ce0de1395c5981ba563eab847b3d593f271ea3878b5d9d3) to trap 56, and [the bond of partner 2 burned](https://testnet.bscscan.com/tx/0xaceb1a9dff73b32cd7c57a71251f93d37479ad79bf2b4c49852e5bc162864223). A script pressed the buttons in a browser. The payment left 26 seconds after the click, and the page named the mole after 73 seconds. The same day, with the site on our computer, [another one](https://testnet.zecblock.com/tx/8e52f0811c69b799cdcd6448c03498cb8238245d6afc47a8f7c5f69ce921fef6) took 2 min 24 s: most of the time is the wait for a Zcash block. In these runs, the page still asked the relay to write the result: since then, the relay does it alone.

What it does not do:

- The relay could keep the ZEC and send nothing. The witness would see that its report is not on chain, but would not be paid back.
- It does not hide the internet address of the witness from everybody. Zama sees it when the browser encrypts, and again with the public BSC server when it reads the answer: both can tell which report comes from which address, not what it says.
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

This trap shows the money, not a good bond. On 29 December 2026, 1 ZEC was worth about 1.77 BNB (CoinGecko): with real money, its reward would be worth 0.0177 BNB, for a bond of 0.0001 BNB, and a mole would gain by reporting itself. A trap cannot be changed. The team page now starts with 0.0015 ZEC for a bond of 0.01 BNB, and warns when the reward is worth more than half of the bond. The page keeps the price of one day, 2.08 BNB on 30 December 2026: a team must leave a margin, because the price moves while its trap is open.

It is open until 31 January 2027: look inside with `npm run check-zec -- 24`. Hashes in [`evidence/team-page.json`](../evidence/team-page.json).

**A better one: trap 61**, on the home page, open until the same day. 0.0015 test ZEC ([`92ec23e2…c66d40`](https://testnet.zecblock.com/tx/92ec23e2da516ae2d7447cd000d18fefd322871749c47c461dfc865671c66d40)), worth about 0.0031 BNB on 30 December 2026, for two bonds of 0.01 BNB: [`0xfcae…467d`](https://testnet.bscscan.com/tx/0xfcae08e8d806455d4fd31b1a7959af76f55a185ce5ac616b8fda1e87092b467d) and [`0x4787…2202`](https://testnet.bscscan.com/tx/0x4787b2569e537e77438a033fb01994bb20abf9d9b46a6cee38f1bc94baa22202). A script opened it ([`zec-loop.ts`](../scripts/bsc-testnet/zec-loop.ts), with `leave-open`), our practice wallet paid the reward, and the script did not keep the 24 words. Hashes in [`evidence/open-trap.json`](../evidence/open-trap.json).

### How the site reads the reward

A browser cannot talk to a Zcash server, so the relay does it, with public data only: [`scripts/zcash/reward.ts`](../scripts/zcash/reward.ts).

1. It reads the public text of the trap: a viewing key, and the payment that filled the wallet.
2. It opens this payment with the key, and checks the amount against the commitment written on chain.
3. It computes the *nullifier* of this money: the number that the network publishes when it is spent, and that only the viewing key can predict. It then looks for it in every block since the payment. Nothing tells the Zcash server which one we look for.

Naming the payment matters: finding the money of a wallet without it means trying the key on every private payment, about 20 minutes of computing for a month of blocks. With it, a day of blocks takes about a second.

What it does not do: money added later by another payment is not counted, and the site relies on our relay to read the chain. `npm run check-zec -- 7` reads the same thing without the relay, for trap 7 or any other. Trap 7 is older than this: its payment is written in [`shared/moletrap.ts`](../shared/moletrap.ts), not in the contract.

## 3. The full loop, in one trap

On 30 December 2026, trap 59 went from the ZEC of the team to the ZEC of the witness, with **three versions to compare**. Hashes in [`evidence/zec-three.json`](../evidence/zec-three.json).

| Who | Step | Transaction |
|---|---|---|
| Team | Fills a new wallet with 0.0015 test ZEC | [`cfa327ea…7ca4b0`](https://testnet.zecblock.com/tx/cfa327eafbca497f36684691f52ecd344d64cfe0f45282567f829f893f7ca4b0), block 4,803,890 |
| Team | Encrypts its 24 words in trap 59, for three partners | [`0x5145…0d4c`](https://testnet.bscscan.com/tx/0x5145dcad78159b2e0f5c3a01fbcc318ce53081259f15dc609b2bde5a2a360d4c) |
| Partners 1, 2 and 3 | Three bonds of 0.01 test BNB are locked, and the contract draws three versions | [`0xb4ec…9710`](https://testnet.bscscan.com/tx/0xb4ecd8f4e4d7d27d49de96fe476af5fcfb1a7067108c0d6fac93a1bc77419710), [`0xf409…4eb7`](https://testnet.bscscan.com/tx/0xf4094f933e12f541a8fe4658421a19f7d54d91c426b339d04423a754d6e44eb7), [`0x8424…6b30`](https://testnet.bscscan.com/tx/0x8424f71a9568ef7e13f93d3bcf0f0eda3c981ef0409b511c6f702610931b6b30) |
| Witness | Reports the version of partner 2 inside a payment of 0.001 test ZEC | [`2d46ade3…8d4bf0`](https://testnet.zecblock.com/tx/2d46ade351c8116584964f647e4cd3b8ce08aa21a6074b7912c8a6ba448d4bf0), block 4,803,893 |
| Relay | Finds the payment, and sends the report | [`0x4c3e…9cc5`](https://testnet.bscscan.com/tx/0x4c3e17dc6d22b91372a7def216bc19e31809f98894d118c6ce1c83b278bf9cc5) |
| Contract | Names partner 2, and burns its bond | [`0x946a…adb2`](https://testnet.bscscan.com/tx/0x946a576352706c939f3fb1f059fbf51a5ef11923f3f86c8269e51cbc5da3adb2) |
| Witness | Opens the wallet with the 24 words of the contract, and sends everything to another wallet of ours: 0.0014 ZEC | [`fcfb48f1…f03760`](https://testnet.zecblock.com/tx/fcfb48f1821458d74a05d71b0ca5c87b143674031f7fef0c81daf9f5a3f03760), block 4,803,894 |

A script played every role in 2 min 33 s: [`zec-loop.ts`](../scripts/bsc-testnet/zec-loop.ts). The witness had the 24 words 44 seconds after paying. Our practice wallet paid the ZEC, one account of ours paid the three bonds, and the relay ran on our computer, with the code of the site. The part of the witness starts from the leak and its mask: it opens the wallet with what the contract answers, and with nothing from the team. That the script did what its code says rests on our word, but anyone can run it again: see [section 5](#5-run-it-yourself).

### The same by hand, with Noir Wallet

On 29 December 2026, trap 29 went from the ZEC of the team to the ZEC of the witness, on the public site, with Noir Wallet. Hashes in [`evidence/zec-loop.json`](../evidence/zec-loop.json).

| Who | Step | Transaction |
|---|---|---|
| Team | Fills a new wallet with 0.0025 test ZEC | [`b290e19b…2336a8`](https://testnet.zecblock.com/tx/b290e19b87c63a792f4ed2367f0d593ebdda014ea2f2865d7cfaed2ea32336a8), block 4,800,206 |
| Team | Encrypts its 24 words in trap 29, with a bond of 0.01 test BNB | [`0x5938…9874`](https://testnet.bscscan.com/tx/0x593884a089cd19bc9a490802f0ec602bdf755ea43d07648607e134c3f0229874) |
| Partner 1, from another account | Locks its bond, then reads its version | [`0x7721…e1b3`](https://testnet.bscscan.com/tx/0x772132d118d72c737178d92f867b992bf6bcc07158fbd69275e92dbb1d66e1b3) |
| Witness | Reports this version inside a payment of 0.001 test ZEC | [`bdea9b59…b201f3`](https://testnet.zecblock.com/tx/bdea9b590fc55b0432d6b83889d38bf5b589484d86993398951fe6a7b5b201f3), block 4,800,223 |
| Relay | Finds the payment, and sends the report | [`0x91b2…6597`](https://testnet.bscscan.com/tx/0x91b2c328ecd25787ae3cd6e37d4417b8fd910a6ccb29a97c7e32d117329f6597) |
| Contract | Names partner 1, and burns its bond | [`0x6659…48e4`](https://testnet.bscscan.com/tx/0x665903468e11adf314be18f52a63df379dc93c8d745f533d8f8ae7f2cb4248e4) |
| Witness | Reads the 24 words, imports them in Noir Wallet, and sends everything to a new address: 0.002476 ZEC | [`834b5d8a…cf8cb4`](https://testnet.zecblock.com/tx/834b5d8aa4d96c726d29cf64c911c8a5212d9936bb4731c84d7fdb5695cf8cb4), block 4,800,234 |

The witness had the 24 words less than a minute after paying. Unlike in trap 24, the bond was worth more than twice the reward.

**What anyone can check:** `npm run check-zec` starts with these two traps. It opens the three payments of each, finds the paid report on BSC testnet, reads the verdict, and follows the reward out of the wallet.

**What rests on our word:** that the contract gave these 24 words, and that they were enough to open the wallet. No public data can prove it: the team knows the words from the start. We filmed the screen, 8 min 47 s with the clock in view and three pauses, none of them between the start of the report and the last payment. The film is not online yet.

One person played everybody, with separate accounts, and the account of the team gave the partner [its test BNB](https://testnet.bscscan.com/tx/0xb73bfc5fd1eb6976500fd211897040fc77645205128539b2e998b73278ffaa35). Partner 2 is a test account of ours that locked no bond, so the contract had one version to compare. Trap 59, above, had three.

**Never use this wallet.** It is empty, and its 24 words are in the film.

### An earlier run, by script

On 28 December 2026, trap 7 held the words of a wallet made by Noir Wallet, with 0.0089 test ZEC: [`evidence/funded-run.json`](../evidence/funded-run.json). A script played the team, the partners and the witness. The report was not paid in ZEC. The right report ([`0x49f7…32be`](https://testnet.bscscan.com/tx/0x49f793ae20c3e6e2f18693b2f39b55957296b1b93959306c3d3b0864649732be)) gave back the 24 words, and the bond of partner 2 was burned ([`0xa9bd…934e`](https://testnet.bscscan.com/tx/0xa9bdb64e5eb0bf9d21862093fd79669ba614057ccdf355dfed8eb7b7d7ea934e)). The wallet, deleted from Noir Wallet, came back with these words, and sent everything it held, 0.008904 ZEC, to another wallet: [`b8d14b78…8376e7`](https://testnet.zecblock.com/tx/b8d14b785264825a58f0b7020a3993e36dec55c22602d9e72280105f3b8376e7), block 4,795,361.

We first published the mask of this run as a proof that the contract gave the words. That was wrong: a team can make up a mask that "opens" any answer. Because of it, these 24 words are public too: never use this wallet either. Two payments of that day went to the same address of ours. A real witness must use a new one.

Traps 4 to 6 are tries of the script with a made-up, empty wallet. A first run, on our [previous contract](https://testnet.bscscan.com/address/0x4792943c761AB5aC2aB242B5487ab3FC2987e3eB), ended with a payment of 0.005 ZEC (`9d12b342…afcf91`) from the same wallet, without restoring it.

## 4. Check the payments

An explorer shows that a private payment exists, not what it holds. This command does, with public data only. It starts with the two full loops, then opens the report of section 1 and the payments of trap 7:

```sh
npm ci --ignore-scripts
npm run check-zec
```

For a reward, it reads the viewing key in the trap on BSC testnet, downloads the payments from a public Zcash server, and opens them. A payment opens only if this wallet sent it. It ends with what is left in the wallet. The code is in [`scripts/zcash/`](../scripts/zcash), and [`test/zcash.test.ts`](../test/zcash.test.ts) checks its keys with the official [Zcash test vectors](https://github.com/zcash/zcash-test-vectors).

## 5. Run it yourself

You need Node 22.23.4 or later, [Noir Wallet](https://zknoir.com) in testnet mode, [test ZEC](https://faucet.testnet.valargroup.dev) and [test BNB](https://faucet.zalalena.com/bsc).

1. In Noir Wallet, create a **throwaway** wallet and send it some test ZEC. Copy its 24 words and its viewing key.
2. `npm run accounts`, then send about 0.001 test BNB to the RELAY address it prints.
3. `npm run funded-run`. It asks for the 24 words, hidden while you type, then for the viewing key, and refuses a key of another wallet. The words are not written to any file.
4. It plays the whole flow, then shows the 24 words that the contract gave back to the witness.
5. Import these words in an empty Noir Wallet, and pay a new address.

The viewing key of this wallet becomes public for ever: never use a wallet that holds real money.

To receive reports in ZEC, create another wallet, put its viewing key in `.env` as `ZEC_RELAY_VIEWING_KEY`, and its shielded address in [`shared/moletrap.ts`](../shared/moletrap.ts). Then `npm start` shows the second button. This key stays secret: it opens every report payment.

For the practice wallet, `npm run practice-wallet` creates its 24 words in `.env` and prints the address to fill from the faucet. Then `npm run practice-wallet -- share` divides the money between its accounts. Write the number of a block just before that in `PRACTICE`, in the same file: the server reads the chain from there.

With both wallets, and 0.031 test BNB on RELAY, `npm run zec-loop` plays the whole of section 3 without Noir Wallet. It writes the hashes in `evidence/zec-three.json`. `npm run refund-demo` takes the two other bonds back, 45 minutes later.
