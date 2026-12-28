# Risk tests

Run on 28 December 2026, before building the product. They answer three questions:

1. Can a contract on BSC testnet hold an encrypted 256-bit secret and give it only to the witness who knows the right mark?
2. Can 24 words alone bring a Zcash wallet back, with funds that can be spent?
3. Can the contract draw the marks itself, reveal only the leaker, and all this from a browser?

The three answers are yes. The contracts here are feasibility checks, not the product: they have no bond, no stake and no single-use reward.

## 1. Encrypted mark check on BSC testnet

`@fhevm/solidity` 0.14.9 and `@fhevm/sdk` 0.14.9, with the Zama testnet relayer. Version 0.13.4 has no configuration for chain 97. Every value is random test data.

| | Option A: `DirectWitnessDrop` | Option B: `RelayedWitnessDrop` |
|---|---|---|
| Who pays the gas | The witness | A relay |
| Who can read the answer | The witness, through `FHE.allow` | Whoever knows the mask sent with the mark |
| Right mark | Full 256-bit value | Full 256-bit value |
| Wrong mark | Zero | Zero |
| Gas of a claim | 381,622 | 456,288 for the first one, 439,164 for the next |
| Time to read the answer | 11 to 12 s | 11 s |
| Contract | [`0xD612…fcb2`](https://testnet.bscscan.com/address/0xD6127FA21e959e39d4C74A9D56EE03a07bECfcb2) | [`0xDa09…7D80`](https://testnet.bscscan.com/address/0xDa094543eb502e91dB447f51eD32B5af52067D80) |

Transaction hashes, gas and timings are in [`evidence/`](../evidence). Option A ran twice on the testnet with the same result, option B once.

What we learned:

- **A guess must never be accepted without its mask.** We tried a contract that offered both options. The relay replayed the encrypted guess of the witness in the direct function and got the reward.
- One input proof covers the guess and the mask, so a relay cannot swap the mask. The proof also names the contract and the sender, so a copied claim is rejected.
- The Hardhat plugin of Zama only covers the local mock. On BSC testnet the scripts call `@fhevm/sdk` directly, and it checks the public key of Zama on Ethereum Sepolia.
- One claim paid 1 gwei instead of the usual 0.1. A relay needs a price cap.

## 2. A Zcash wallet restored from 24 words

Noir Wallet in testnet mode, with a throwaway wallet.

1. The wallet was created, received 0.02 test ZEC and sent 0.005 ([`c9259e4c…107e79`](#transactions)).
2. It was deleted from the browser, then imported again from its 24 words. The balance came back: 0.01497 ZEC shown, 0.014976 expected.
3. The restored wallet sent 0.001 ZEC ([`98797973…5c5a84`](#transactions)).

The viewing key exported before the deletion also opens the payment made after the import, so both payments come from the same wallet.

**The viewing key shows where the money goes.** With that key alone we decrypted the recipient and the exact amount of both payments. A team that keeps the viewing key sees the address the witness pays to, so the witness needs a fresh address.

### Transactions

| Step | Amount | Block (Zcash testnet) | Transaction |
|---|---|---|---|
| Before the deletion | 0.005 ZEC | 4,791,777 | `c9259e4cbc5bc3ca146a121496bbe348557a206537973f9fb6de6f20ce107e79` |
| After the import | 0.001 ZEC | 4,791,807 | `98797973f74326b11001ff9c473cfd97c0a28d80df449fa2217aa86ce25c5a84` |

## 3. Marks drawn by the contract, leaker revealed, SDK in a browser

Contract [`DrawnMarks`](../contracts/risk-tests/DrawnMarks.sol) at [`0x63BF…99bB`](https://testnet.bscscan.com/address/0x63BF831C11f7E87E97C679756059519B7DC299bB), hashes in [`evidence/marks.json`](../evidence/marks.json).

| Question | Result |
|---|---|
| Does each partner get a different version, close to the secret? | Yes: three marks from 0 to 127 per partner, drawn with `FHE.randEuint128` |
| Can the account that opened the trap read a version? | No, Zama refuses |
| Is the leaker written on chain, and nothing else? | Yes: public decryption in 11 s, then `FHE.checkSignatures`, about 400,000 gas |
| Does a version that belongs to nobody give 0? | Yes |
| Does `@fhevm/sdk` work in a browser? | Yes, in the Chromium of a desktop app: report encrypted in 4.9 s, public answer read |
| Without the isolation headers (`COOP` and `COEP`)? | Yes, on one core: 11.4 s |

The partners sign to read their version. They need no BNB.

## 4. A funded Zcash wallet as the reward

The whole flow on BSC testnet, with the wallet of part 2 as the reward. Hashes in [`evidence/funded-run.json`](../evidence/funded-run.json).

1. The 24 words were typed in the script, encrypted, and stored in trap 4 ([`0xd933…5bf7`](https://testnet.bscscan.com/tx/0xd93395a1a53e5c8cdaae3c8ae96a3310d5f059bd5558b6a876df5718917d5bf7)). The viewing key of the wallet is public in the same trap, in `rewardWallet`.
2. The right report ([`0x3bd2…6444`](https://testnet.bscscan.com/tx/0x3bd2716f33e90370b8e07eb24db3a73ba5342a3d0192b043944e8456c5c56444)) gave the witness the same 24 words. The bond of partner 2 was seized ([`0x43a4…d5e5`](https://testnet.bscscan.com/tx/0x43a48072f42d82845a4aa83f43d316192587e8585ba8b8c8547793fbbf11d5e5)).
3. The wallet then paid 0.005 ZEC to a new address: [`9d12b342…afcf91`](https://bonsai-testnet.zecblock.com/tx/9d12b3425c4ee7508d8b6d3a515cff495c2a64646e18c6ec89c816a1b4afcf91), block 4,792,000 of the Zcash testnet.

With the viewing key read from trap 4, we opened this payment and the two of part 2: 0.005, 0.001 and 0.005 ZEC. So the key in the contract is the key of the wallet that paid.

What this run does not show: the payment was sent by hand from Noir Wallet, where this wallet was already open. Restoring it from its 24 words was tested in part 2.

## Run it again

```sh
npm ci --ignore-scripts
npm test                # local, on the Zama mock, no key needed
npm run accounts        # creates four test accounts in .env
npx hardhat run scripts/bsc-testnet/direct.ts --network bscTestnet
npx hardhat run scripts/bsc-testnet/relayed.ts --network bscTestnet
npx hardhat run scripts/bsc-testnet/marks.ts --network bscTestnet
```

The testnet scripts need about 0.001 tBNB on each of the first three accounts.
