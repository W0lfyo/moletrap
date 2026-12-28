// The hash functions that private Zcash payments use on their curve: hash to a point, and Sinsemilla.
// Written from the Zcash protocol specification, 5.4.1.9 and 5.4.9.8. Constants from the pasta_curves library (MIT / Apache 2.0).
import { mapToCurveSimpleSWU, weierstrass } from '@noble/curves/abstract/weierstrass.js';
import { bytesToNumberBE, bytesToNumberLE, concatBytes, numberToBytesLE } from '@noble/curves/utils.js';
import { blake2b } from '@noble/hashes/blake2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';

/** The curve of private Zcash payments: y² = x³ + 5. */
const P = 0x40000000000000000000000000000000224698fc094cf91b992d30ed00000001n;
export const Pallas = weierstrass({
  p: P,
  n: 0x40000000000000000000000000000000224698fc0994a8dd8c46eb2100000001n,
  h: 1n,
  a: 0n,
  b: 5n,
  Gx: P - 1n,
  Gy: 2n,
});
export type Point = InstanceType<typeof Pallas>;
const { Fp } = Pallas;

/** From the curve where the map lands to Pallas: top and bottom of x, then top and bottom of y. */
const toNearbyCurve = mapToCurveSimpleSWU(Fp, {
  A: 0x18354a2eb0ea8c9c49be2d7258370742b74134581a27a59f92bb4b0b657a014bn,
  B: 1265n,
  Z: P - 13n,
});
const ISOGENY = [
  [
    0x0e38e38e38e38e38e38e38e38e38e38e4081775473d8375b775f6034aaaaaaabn,
    0x3509afd51872d88e267c7ffa51cf412a0f93b82ee4b994958cf863b02814fb76n,
    0x17329b9ec525375398c7d7ac3d98fd13380af066cfeb6d690eb64faef37ea4f7n,
    0x1c71c71c71c71c71c71c71c71c71c71c8102eea8e7b06eb6eebec06955555580n,
  ],
  [
    1n,
    0x1d572e7ddc099cff5a607fcce0494a799c434ac1c96b6980c47f2ab668bcd71fn,
    0x325669becaecd5d11d13bf2a7f22b105b4abf9fb9a1fc81c2aa3af1eae5b6604n,
  ],
  [
    0x1a12f684bda12f684bda12f684bda12f7642b01ad461bad25ad985b5e38e38e4n,
    0x1a84d7ea8c396c47133e3ffd28e7a09507c9dc17725cca4ac67c31d8140a7dbbn,
    0x3fb98ff0d2ddcadd303216cce1db9ff11765e924f745937802e2be87d225b234n,
    0x025ed097b425ed097b425ed097b425ed0ac03e8e134eb3e493e53ab371c71c4fn,
  ],
  [
    1n,
    0x0c02c5bcca0e6b7f0790bfb3506defb65941a3a4a97aa1b35a28279b1d1b42aen,
    0x17033d3c60c68173573b3d7f7d681310d976bbfabbc5661d4d90ab820b12320an,
    0x40000000000000000000000000000000224698fc094cf91b992d30ecfffffde5n,
  ],
];

function mapToPallas(u: bigint): Point {
  const { x, y } = toNearbyCurve(u);
  const [xTop, xBottom, yTop, yBottom] = ISOGENY.map((terms) => terms.reduce((sum, term) => Fp.add(Fp.mul(sum, x), term), 0n));
  return Pallas.fromAffine({ x: Fp.div(xTop, xBottom), y: Fp.mul(y, Fp.div(yTop, yBottom)) });
}

/** GroupHash of the specification: a point that nobody can choose. */
export function hashToPoint(domain: string, message: Uint8Array): Point {
  const name = utf8ToBytes(`${domain}-pallas_XMD:BLAKE2b_SSWU_RO_`);
  const end = concatBytes(name, Uint8Array.of(name.length));
  const h = (...parts: Uint8Array[]) => blake2b(concatBytes(...parts, end), { dkLen: 64 });
  const first = h(new Uint8Array(128), message, Uint8Array.of(0, 128, 0));
  const a = h(first, Uint8Array.of(1));
  const b = h(first.map((value, i) => value ^ a[i]), Uint8Array.of(2));
  return [a, b].map((bytes) => mapToPallas(Fp.create(bytesToNumberBE(bytes)))).reduce((sum, point) => sum.add(point));
}

/** The bits of a number, smallest first: the order in which Sinsemilla reads. */
export const bitsOf = (value: bigint, count: number) => Array.from({ length: count }, (_, i) => Number((value >> BigInt(i)) & 1n));
export const bitsOfBytes = (bytes: Uint8Array) => bitsOf(bytesToNumberLE(bytes), bytes.length * 8);

const generators = new Map<number, Point>();
function generator(index: number): Point {
  let point = generators.get(index);
  if (point === undefined) generators.set(index, (point = hashToPoint('z.cash:SinsemillaS', numberToBytesLE(index, 4))));
  return point;
}

export function sinsemilla(domain: string, bits: number[]): Point {
  let sum = hashToPoint('z.cash:SinsemillaQ', utf8ToBytes(domain));
  for (let i = 0; i < bits.length; i += 10) {
    const chunk = bits.slice(i, i + 10).reduce((value, bit, position) => value + bit * 2 ** position, 0);
    sum = sum.add(generator(chunk)).add(sum);
  }
  return sum;
}

/** A Sinsemilla hash hidden by a random number. */
export const commit = (domain: string, bits: number[], random: bigint): Point =>
  sinsemilla(`${domain}-M`, bits).add(hashToPoint(`${domain}-r`, new Uint8Array()).multiply(random));
