// The whole story with the 24 words of a Zcash testnet wallet that already holds test ZEC.
// The words are typed here in secret. At the end, the witness sees the words that the contract gave back.
import { writeFileSync } from 'node:fs';
import { stdin, stdout } from 'node:process';
import { createInterface } from 'node:readline';

import { wordlist } from '@scure/bip39/wordlists/english';
import { toHex } from 'viem';

import { wordsToReward } from '../../shared/secret.ts';
import { parseViewingKey, sameKey, viewingKeyOfWords } from '../zcash/orchard.ts';
import { keyOfLastRun } from '../zcash/evidence.ts';

if (!stdin.isTTY) {
  console.error('Run this in a terminal: it asks for the words.');
  process.exit(1);
}

/** Keys received and not used yet, when several words are pasted at once. */
let pending = '';

/** Reads a line. With `hidden`, each letter shows as a star. */
function ask(question: string, hidden: boolean): Promise<string> {
  if (!hidden) {
    const lines = createInterface({ input: stdin, output: stdout });
    return new Promise((resolve) => lines.question(question, (line) => (lines.close(), resolve(line.trim()))));
  }
  return new Promise((resolve) => {
    let typed = '';
    stdout.write(question);
    stdin.setRawMode(true).resume().setEncoding('utf8');
    const read = (keys: string) => {
      pending += keys;
      while (pending !== '') {
        const key = pending[0];
        pending = pending.slice(1);
        if (key === '\u0003') process.exit(1);
        if (key === '\r' || key === '\n' || key === ' ') {
          if (typed === '') continue;
          stdin.setRawMode(false).pause().off('data', read);
          stdout.write('\n');
          return resolve(typed);
        }
        if (key === '\b' || key === '\u007f') {
          if (typed !== '') stdout.write('\b \b');
          typed = typed.slice(0, -1);
        } else if (/[a-z]/i.test(key)) {
          typed += key.toLowerCase();
          stdout.write('*');
        }
      }
    };
    stdin.on('data', read);
    read('');
  });
}

async function askWords(): Promise<string> {
  console.log('\nTEST WALLET ONLY. Never type the words of a wallet that holds real money.');
  console.log('The first 4 letters of each word are enough. Press Enter after each word.\n');
  for (;;) {
    const words: string[] = [];
    while (words.length < 24) {
      const typed = await ask(`Word ${words.length + 1} of 24: `, true);
      const word = wordlist.find((entry) => entry === typed || (typed.length >= 4 && entry.startsWith(typed)));
      if (word === undefined) console.log('  This word is not in the list. Type it again.');
      else words.push(word);
    }
    try {
      wordsToReward(words.join(' '));
      return words.join(' ');
    } catch {
      console.log('\nThese 24 words do not go together: one of them is wrong. Please start again.\n');
    }
  }
}

async function askViewingKey(words: string): Promise<string> {
  for (;;) {
    const typed = await ask('Viewing key of this wallet (paste it, or press Enter to use the one of the last run): ', false);
    try {
      const key = typed || (await keyOfLastRun());
      if (sameKey(parseViewingKey(key), viewingKeyOfWords(words))) return key;
      console.log('  This viewing key belongs to another wallet.');
    } catch (error) {
      console.log(`  This viewing key cannot be read: ${(error as Error).message}`);
    }
  }
}

const words = await askWords();
console.log('\nThe 24 words are valid.');
const viewingKey = await askViewingKey(words);
console.log('The viewing key belongs to these words. The run takes about 3 minutes.\n');

const { tellStory } = await import('./story.ts');
await tellStory('funded-run', words, viewingKey, (reward) => {
  // Whoever has this mask can read the 24 words on chain: it stays out of git until the wallet is empty.
  writeFileSync('witness-mask.txt', `${toHex(reward.mask, { size: 32 })}\n`);
  console.log('\nThe witness opens the answer of the contract. The 24 words of the reward:\n');
  const list = reward.words.split(' ').map((word, i) => `${String(i + 1).padStart(2)}. ${word}`.padEnd(14));
  for (let i = 0; i < 24; i += 4) console.log(`  ${list.slice(i, i + 4).join('')}`);
  console.log('');
});
