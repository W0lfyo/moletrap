// Runs the Zama code beside the page: encrypting takes a few seconds of processor time, and would freeze it.
import type { Hex } from 'viem';

import { encryptPair, readReport, readVersion, zama } from './zama-core.ts';
import type { Answer, Question } from './zama.ts';

const say = (answer: Answer) => postMessage(answer);

/** The keys stay in the page: the worker asks it for each signature. */
const waiting = new Map<number, { resolve: (signature: Hex) => void; reject: (error: Error) => void }>();
const signerOf = (id: number) => ({
  signTypedData: (typedData: never) =>
    new Promise<Hex>((resolve, reject) => {
      waiting.set(id, { resolve, reject });
      say({ id, sign: typedData });
    }),
});

function run(question: Exclude<Question, { signature: unknown } | { refused: unknown }>): Promise<unknown> {
  switch (question.name) {
    case 'load':
      return zama().then(() => undefined);
    case 'encryptPair':
      return encryptPair(...question.with);
    case 'readReport':
      return readReport(...question.with);
    case 'readVersion': {
      const [address, handle] = question.with;
      return readVersion({ address, signer: signerOf(question.id) }, handle);
    }
  }
}

addEventListener('message', ({ data }: MessageEvent<Question>) => {
  if ('signature' in data) return waiting.get(data.id)?.resolve(data.signature);
  if ('refused' in data) return waiting.get(data.id)?.reject(new Error(data.refused));
  run(data)
    .then((result) => say({ id: data.id, result }))
    .catch((error: unknown) => say({ id: data.id, error: error instanceof Error ? error.message : String(error) }))
    .finally(() => waiting.delete(data.id));
});
say({ ready: true });
