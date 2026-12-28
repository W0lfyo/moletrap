// Poseidon, the hash behind the nullifier of a private Zcash payment. Protocol specification, 5.4.1.10: three numbers,
// 8 full rounds and 56 partial ones. The constants come out of the standard generator, none is copied here.
import { grainGenConstants, poseidon as permutation } from '@noble/curves/abstract/poseidon.js';

import { Pallas } from './sinsemilla.ts';

const shape = { Fp: Pallas.Fp, t: 3, roundsFull: 8, roundsPartial: 56, sboxPower: 5 };
let mix: ReturnType<typeof permutation> | undefined;

export function poseidon(a: bigint, b: bigint): bigint {
  mix ??= permutation({ ...shape, ...grainGenConstants(shape) });
  // The third number says that the message has two parts.
  return mix([a, b, 2n << 64n])[0];
}
