// What the site, the relay and the scripts need to know about the contract.
import { parseAbi, parseEther, type Address } from 'viem';

import deployment from '../deployments/bsc-testnet.json' with { type: 'json' };

export const MOLETRAP = deployment.address as Address;
export const EXPLORER = 'https://testnet.bscscan.com';

export const moletrapAbi = parseAbi([
  'function createTrap(address[] accounts, uint128 bond, uint128 rewardValue, uint64 deadline, string rewardWallet, bytes32 secret, bytes32 reward, bytes inputProof) returns (uint256 trapId)',
  'function postBond(uint256 trapId, uint256 partner) payable',
  'function reportLeak(uint256 trapId, bytes32 leakInput, bytes32 maskInput, bytes inputProof) payable returns (uint256 reportId)',
  'function settle(uint256 reportId, uint8 leaker, bytes decryptionProof)',
  'function refundBond(uint256 trapId, uint256 partner)',
  'function withdraw()',
  'function credits(address account) view returns (uint256)',
  'function trapCount() view returns (uint256)',
  'function reportOf(bytes32 maskHandle) view returns (uint256 reportId)',
  'function getTrap(uint256 trapId) view returns (address team, uint256 deadline, uint256 bond, uint256 stake, uint256 openReports, uint256 partners, string rewardWallet)',
  'function getPartner(uint256 trapId, uint256 partner) view returns (address account, address payer, uint8 status, bytes32 version)',
  'function getReport(uint256 reportId) view returns (uint256 trapId, address relay, bool settled, bytes32 leaker, bytes32 maskedAnswer)',
  'event TrapCreated(uint256 indexed trapId, address indexed team, uint256 bond, uint256 stake, uint256 deadline)',
  'event LeakReported(uint256 indexed trapId, uint256 indexed reportId, address indexed relay)',
  'event ReportSettled(uint256 indexed trapId, uint256 indexed reportId, uint256 leaker)',
  'event BondSeized(uint256 indexed trapId, uint256 indexed partner, uint256 amount)',
]);

/** Same order as `BondStatus` in the contract. */
export const BOND_STATUS = ['missing', 'posted', 'seized', 'refunded'] as const;

/** Where a report can arrive in the message of a Zcash payment, on testnet. The relay holds the viewing key of this address. */
export const ZCASH = {
  address: 'utest1xy4q0c7d02qtajctmdj2g0vse7uk9skp8s255aczyyg4fj6z3ys7mhp4whalcy60jh4wenxannpvlrsd8ylj0qv80apw7670xy00ypa9',
  /** In hundred-millionths of a ZEC. */
  price: 100_000n,
};

/**
 * The practice wallet of the demo, on testnet. Eight accounts pay, so that several visitors can pay in the same minute.
 * It got its money after this block: the server reads the chain from there. `npm run practice-wallet` shows what is left.
 */
export const PRACTICE = { accounts: 8, since: 4_803_690 };

/** Filled with test ZEC, with a bond worth three times its reward, until 31 January 2027. The home page shows its reward. */
export const OPEN_TRAP = 61;

/** Trap 7 was opened before the site wrote the payment next to the viewing key. This payment left 0.008928 ZEC in its wallet. */
export const FUNDED_BY_HAND = { trapId: 7, payment: '9d12b3425c4ee7508d8b6d3a515cff495c2a64646e18c6ec89c816a1b4afcf91' };

/** The traps of the public demo: test money only. */
export const DEMO = {
  partners: 3,
  /** No round number, and an opening long after the judging. */
  plan: { price: 42_371, opening: Date.UTC(2027, 2, 18, 14, 37) / 60_000, supply: 1_037_512 },
  bond: parseEther('0.00002'),
  rewardValue: parseEther('0.00001'),
  secondsOpen: 60 * 60,
  rewardWallet: 'Demo wallet, made in the browser of the visitor and never funded',
};
