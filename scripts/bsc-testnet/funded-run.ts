// The whole story with the 24 words of a Zcash testnet wallet that already holds test ZEC.
// The words are typed here, never shown and never written to a file.
import { stdin, stdout } from 'node:process';
import { createInterface } from 'node:readline';

import { wordlist } from '@scure/bip39/wordlists/english';

import { wordsToReward } from '../../shared/secret.ts';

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

const words = await askWords();
console.log('\nThe 24 words are valid.');
const viewingKey = await ask('Viewing key of this wallet (paste it, or press Enter to skip): ', false);

const { tellStory } = await import('./story.ts');
await tellStory('funded-run', words, viewingKey || 'Funded test wallet, viewing key not published');
