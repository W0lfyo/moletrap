// Zama for the pages. The work happens in a worker, beside the page, which stays smooth meanwhile.
import type { Address, Hex } from 'viem';

type Core = typeof import('./zama-core.ts');
export type Signer = Parameters<Core['readVersion']>[0];

export type Question =
  | { id: number; name: 'load' }
  | { id: number; name: 'encryptPair'; with: Parameters<Core['encryptPair']> }
  | { id: number; name: 'readReport'; with: Parameters<Core['readReport']> }
  | { id: number; name: 'readVersion'; with: [Address, Hex] }
  | { id: number; signature: Hex }
  | { id: number; refused: string };
export type Answer = { ready: true } | { id: number; sign: never } | { id: number; result: unknown } | { id: number; error: string };

type Call = { resolve: (result: never) => void; reject: (error: Error) => void; signer?: Signer['signer'] };
const calls = new Map<number, Call>();
let last = 0;

/** Undefined when this browser refuses the worker: Zama then runs in the page, which freezes for a few seconds. */
let started: Promise<Worker | undefined> | undefined;
const worker = () =>
  (started ??= new Promise<Worker | undefined>((resolve) => {
    const made = new Worker('/zama-worker.js', { type: 'module' });
    made.addEventListener('error', () => {
      resolve(undefined);
      // It stopped in the middle of its work: the page can try again, without it.
      started = Promise.resolve(undefined);
      for (const { reject } of calls.values()) reject(new Error('Zama stopped in this browser. Please try again.'));
      calls.clear();
    });
    made.addEventListener('message', ({ data }: MessageEvent<Answer>) => {
      if ('ready' in data) return resolve(made);
      const call = calls.get(data.id);
      if (call === undefined) return;
      if ('sign' in data) {
        call.signer!.signTypedData(data.sign).then(
          (signature) => made.postMessage({ id: data.id, signature } satisfies Question),
          (error: unknown) => made.postMessage({ id: data.id, refused: error instanceof Error ? error.message : String(error) } satisfies Question),
        );
        return;
      }
      calls.delete(data.id);
      if ('error' in data) call.reject(new Error(data.error));
      else call.resolve(data.result as never);
    });
  }).catch(() => undefined));

function ask<T>(there: Worker, question: Question, signer?: Signer['signer']) {
  return new Promise<T>((resolve, reject) => {
    calls.set(question.id, { resolve, reject, signer });
    there.postMessage(question);
  });
}
const core = () => import('./zama-core.ts');

/** Loads Zama once. After a failure, the next call tries again. */
export async function zama(): Promise<void> {
  const there = await worker();
  if (there) return ask(there, { id: ++last, name: 'load' });
  await (await core()).zama();
}

/** Encrypts both values in one proof, which only `sender` can use, and only in the Moletrap contract. */
export async function encryptPair(...values: Parameters<Core['encryptPair']>): ReturnType<Core['encryptPair']> {
  const there = await worker();
  return there ? ask(there, { id: ++last, name: 'encryptPair', with: values }) : (await core()).encryptPair(...values);
}

/** Reads a version as its partner, with one signature and no transaction. The key stays in the page. */
export async function readVersion(reader: Signer, handle: Hex): Promise<bigint> {
  const there = await worker();
  if (!there) return (await core()).readVersion(reader, handle);
  return ask(there, { id: ++last, name: 'readVersion', with: [reader.address, handle] }, reader.signer);
}

/** What anyone can read about a report: the number of the leaker, signed by Zama, and the masked answer. */
export async function readReport(reportId: number): ReturnType<Core['readReport']> {
  const there = await worker();
  return there ? ask(there, { id: ++last, name: 'readReport', with: [reportId] }) : (await core()).readReport(reportId);
}
