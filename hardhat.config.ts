import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';

import fhevmPlugin from '@fhevm/hardhat-plugin-v3';
import hardhatToolboxViemPlugin from '@nomicfoundation/hardhat-toolbox-viem';
import { configVariable, defineConfig } from 'hardhat/config';

if (existsSync('.env')) loadEnvFile('.env');

export default defineConfig({
  plugins: [hardhatToolboxViemPlugin, fhevmPlugin],
  solidity: {
    version: '0.8.27',
    settings: { optimizer: { enabled: true, runs: 200 } },
  },
  networks: {
    bscTestnet: {
      type: 'http',
      chainType: 'l1',
      chainId: 97,
      url: configVariable('BSC_TESTNET_RPC_URL'),
      // Price cap: one automatic price was ten times the usual one.
      gasPrice: 100_000_000n,
      accounts: [
        configVariable('TEAM_PRIVATE_KEY'),
        configVariable('WITNESS_PRIVATE_KEY'),
        configVariable('STRANGER_PRIVATE_KEY'),
        configVariable('RELAY_PRIVATE_KEY'),
      ],
    },
  },
});
