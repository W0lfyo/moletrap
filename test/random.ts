import { randomBytes } from 'node:crypto';

import { bytesToBigInt } from 'viem';

/** Random test value of 256 bits, the size of a 24-word recovery phrase. Never a real phrase. */
export const randomUint256 = () => bytesToBigInt(randomBytes(32));

/** Random encrypted-mark value for the tests. */
export const randomUint32 = () => randomBytes(4).readUInt32BE();
