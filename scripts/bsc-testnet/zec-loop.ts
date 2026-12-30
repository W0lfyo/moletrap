// A trap whose reward is really filled, on both test networks, without Noir Wallet: our practice wallet pays the ZEC.
//   npm run zec-loop               three partners, a report paid in ZEC, and the reward taken with the words of the contract
//   npm run zec-loop -- leave-open two partners, and the trap stays open for whoever finds a leak
// It needs TEAM and RELAY with test BNB, ZEC_RELAY_VIEWING_KEY and ZEC_PRACTICE_WORDS in .env.
import { existsSync, writeFileSync } from 'node:fs';
import { loadEnvFile } from 'node:process';

import { createWalletClient, formatUnits, http, parseEther, parseEventLogs, type Address, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

import { createRelay } from '../../relay/handler.ts';
import { openPractice, practiceWallet } from '../../relay/practice.ts';
import { reportToMemo } from '../../shared/memo.ts';
import { MOLETRAP, moletrapAbi } from '../../shared/moletrap.ts';
import { writeReward, type RewardState } from '../../shared/reward.ts';
import { rewardTooHigh } from '../../shared/rules.ts';
import { newMask, newWords, packPlan, rewardToWords, wordsToReward } from '../../shared/secret.ts';
import { chain, contract, findReport, findResult, getPartners, getTrap } from '../../web/src/chain.ts';
import { encryptPair, readReport, readVersion } from '../../web/src/zama-core.ts';
import { fetchTransaction, NotInBlock } from '../zcash/lightwalletd.ts';
import { disclose, incomingKey, parseViewingKey, paymentsIn, testWalletOf } from '../zcash/orchard.ts';

const PLAN = { price: 38_219, opening: Date.UTC(2027, 3, 8, 13, 41) / 60_000, supply: 2_468_137 };
/** At the prices of 30 December 2026, the bond is worth three times the reward. */
const [BOND, VALUE, REWARD] = [parseEther('0.01'), parseEther('0.005'), 150_000n];
const MOLE = 2;
/** The accounts of the practice wallet that fill the reward and receive it at the end. */
const [FILLS, RECEIVES] = [2, 0];

loadEnvFile('.env');
const secret = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is missing in .env.`);
  return value;
};
const walletOf = (name: string) =>
  createWalletClient({ account: privateKeyToAccount(secret(name) as Hex), chain: bscTestnet, transport: http(secret('BSC_TESTNET_RPC_URL')) });
const [team, payer] = [walletOf('TEAM_PRIVATE_KEY'), walletOf('RELAY_PRIVATE_KEY')];
const practiceWords = secret('ZEC_PRACTICE_WORDS');

const start = Date.now();
const say = (text: string) => console.log(`${String(Math.round((Date.now() - start) / 1000)).padStart(4)} s  ${text}`);
const zec = (amount: bigint | string) => formatUnits(BigInt(amount), 8);
const pause = (seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

async function until<T>(what: string, look: () => Promise<T | undefined>): Promise<T> {
  for (const end = Date.now() + 12 * 60_000; Date.now() < end; await pause(5)) {
    const found = await look();
    if (found !== undefined) return found;
  }
  throw new Error(`Too long: ${what}.`);
}
const inBlock = (payment: string) =>
  until('the Zcash block', () =>
    fetchTransaction(payment).catch((error: unknown) => {
      if (error instanceof NotInBlock) return undefined;
      throw error;
    }),
  );

/** Waits for a transaction, and keeps what anyone can check. */
async function mined(hash: Hex) {
  const receipt = await chain.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error(`Refused: ${hash}`);
  const { timestamp } = await chain.getBlock({ blockNumber: receipt.blockNumber });
  return { logs: receipt.logs, proof: { hash, time: new Date(Number(timestamp) * 1000).toISOString(), gasUsed: Number(receipt.gasUsed) } };
}

const relay = createRelay(process.env);
async function ask<T>(path: string, body: object): Promise<T> {
  const response = await relay(new Request(`http://localhost${path}`, { method: 'POST', body: JSON.stringify(body) }), 'script');
  const answer = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(answer.error);
  return answer;
}

/** The team: a new Zcash wallet, filled for real, then a trap that holds its 24 words. The relay account pays the bonds. */
async function openTrap(name: string, partners: Address[], deadline: number) {
  if (rewardTooHigh(REWARD, BOND)) throw new Error('This reward is worth too much for this bond.');
  if ((await chain.getBalance({ address: team.account.address })) < parseEther('0.0003')) {
    await mined(await payer.sendTransaction({ to: team.account.address, value: parseEther('0.0005') }));
  }
  const words = newWords();
  const { viewingKey, address } = testWalletOf(words);
  const payment = await openPractice(practiceWords, [FILLS], ([account]) => account.pay([{ to: address, amount: REWARD }]));
  if (payment === undefined) throw new Error('This account of the practice wallet has no money ready.');
  say(`The team fills a new wallet with ${zec(REWARD)} test ZEC: ${payment}`);
  const filled = await until('the reward', async () => (await ask<{ reward: RewardState | null }>('/api/funded', { viewingKey, payment })).reward ?? undefined);

  const input = await encryptPair(team.account.address, packPlan(PLAN), wordsToReward(words));
  const created = await mined(
    await team.writeContract({
      ...contract,
      functionName: 'createTrap',
      args: [partners, BOND, VALUE, BigInt(deadline), writeReward({ viewingKey, payment, name }), input.first, input.second, input.proof],
    }),
  );
  const [event] = parseEventLogs({ abi: moletrapAbi, eventName: 'TrapCreated', logs: created.logs });
  const trapId = Number(event.args.trapId);
  say(`Trap ${trapId} is open, with ${partners.length} partners.`);
  const bonds = [];
  for (const [i] of partners.entries()) {
    const hash = await payer.writeContract({ ...contract, functionName: 'postBond', args: [BigInt(trapId), BigInt(i + 1)], value: BOND });
    bonds.push({ partner: i + 1, ...(await mined(hash)).proof });
  }
  say(`${bonds.length} bonds of ${formatUnits(BOND, 18)} test BNB are locked.`);
  const evidence = {
    date: new Date().toISOString(),
    contract: MOLETRAP,
    trapId,
    team: team.account.address,
    bondsPaidBy: payer.account.address,
    bond: `${formatUnits(BOND, 18)} BNB`,
    reward: { zcashPayment: payment, zcashBlock: filled.block, zec: zec(filled.filled) },
    createTrap: created.proof,
    postBonds: bonds,
  };
  return { trapId, viewingKey, evidence };
}

async function fullLoop() {
  const partners = [1, 2, 3].map(() => privateKeyToAccount(generatePrivateKey()));
  const { trapId, viewingKey, evidence } = await openTrap('Three versions, one paid report', partners.map(({ address }) => address), Math.floor(Date.now() / 1000) + 45 * 60);

  // The mole reads its version, and the witness sees it.
  const mole = partners[MOLE - 1];
  const { version } = (await getPartners(await getTrap(trapId)))[MOLE - 1];
  const leak = await readVersion({ address: mole.address, signer: mole }, version);
  say(`Partner ${MOLE} reads its version, and leaks it.`);

  // The witness knows the leak and its mask, and nothing else.
  const mask = newMask();
  const sealed = await encryptPair(payer.account.address, leak, mask);
  const memo = reportToMemo({ trapId, leak: sealed.first, mask: sealed.second, proof: sealed.proof });
  const zcashPayment = await practiceWallet(practiceWords)(memo, 3);
  const paidAt = Date.now();
  say(`The witness pays its report in ZEC: ${zcashPayment}`);

  // The relay finds the payment on the Zcash chain, sends the report, and writes the result on BSC testnet.
  const reportId = await until('the report', async () => {
    await ask('/api/zcash', {});
    return findReport(sealed.second);
  });
  const result = await until('the result', () => findResult(reportId));
  const answer = await readReport(reportId);
  if (!answer.settled || answer.leaker !== MOLE || !result.burned) throw new Error(`Expected partner ${MOLE}, got ${answer.leaker}.`);
  const words = rewardToWords(answer.maskedAnswer ^ mask);
  if (words === undefined) throw new Error('The contract gave no words.');
  const secondsToWords = Math.round((Date.now() - paidAt) / 1000);
  say(`The contract names partner ${answer.leaker} and burns its bond. The witness has 24 words, ${secondsToWords} s after paying.`);

  // The witness opens the wallet with the words of the contract, and with nothing from the team.
  const target = await openPractice(practiceWords, [RECEIVES], ([account]) => account.address());
  const moved = await openPractice(words, [0], async ([account]) => {
    const { ready } = await account.balance();
    // The network sets the fee: the first amount that it accepts.
    for (const fee of [10_000n, 15_000n, 20_000n]) {
      const id = await account.pay([{ to: target, amount: ready - fee }]);
      if (id !== undefined) return id;
    }
    throw new Error('The reward cannot be moved.');
  });
  say(`These words open the wallet, and move the reward: ${moved}`);
  const [reported, taken] = [await inBlock(zcashPayment), await inBlock(moved)];
  const [{ amount, recipient }] = paymentsIn(taken.bytes, parseViewingKey(viewingKey));
  const [opening] = disclose(reported.bytes, incomingKey(parseViewingKey(secret('ZEC_RELAY_VIEWING_KEY'))));
  const [sent] = await chain.getContractEvents({
    ...contract,
    eventName: 'LeakReported',
    args: { reportId: BigInt(reportId) },
    fromBlock: (await chain.getBlockNumber()) - 5_000n,
  });
  save('zec-three', {
    ...evidence,
    reportId,
    leaker: answer.leaker,
    zcashPayment,
    zcashBlock: reported.block,
    opening,
    report: (await mined(sent.transactionHash)).proof,
    settle: (await mined(result.hash)).proof,
    secondsFromPaymentToWords: secondsToWords,
    rewardMoved: { zcashPayment: moved, zcashBlock: taken.block, zec: zec(amount), recipient },
  });
}

/** The trap of the home page. Its two partners are accounts of ours, which can read their version. */
async function leaveOpen() {
  const partners = ['WITNESS_PRIVATE_KEY', 'STRANGER_PRIVATE_KEY'].map((name) => privateKeyToAccount(secret(name) as Hex).address);
  const { evidence } = await openTrap('Launch of MOLE', partners, Date.UTC(2027, 0, 31, 20) / 1000);
  save('open-trap', evidence);
}

function save(name: string, evidence: object) {
  if (!existsSync('evidence')) throw new Error('Run this from the folder of the repository.');
  writeFileSync(`evidence/${name}.json`, `${JSON.stringify(evidence, null, 2)}\n`);
  say(`Saved evidence/${name}.json`);
}

try {
  await (process.argv[2] === 'leave-open' ? leaveOpen() : fullLoop());
} catch (error) {
  console.error(`FAILED: ${(error as Error).message.split('\n')[0]}`);
  process.exitCode = 1;
}
// The Zama workers would keep the process alive.
process.exit();
