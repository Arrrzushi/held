import fhevmPlugin from '@fhevm/hardhat-plugin-v3';
import hardhatNodeTestRunner from '@nomicfoundation/hardhat-node-test-runner';
import hardhatNetworkHelpers from '@nomicfoundation/hardhat-network-helpers';
import hardhatKeystore from '@nomicfoundation/hardhat-keystore';
import hardhatViem from '@nomicfoundation/hardhat-viem';
import { configVariable, defineConfig } from 'hardhat/config';

export default defineConfig({
  plugins: [hardhatKeystore, hardhatViem, hardhatNetworkHelpers, hardhatNodeTestRunner, fhevmPlugin],
  solidity: { version: '0.8.28', settings: { evmVersion: 'cancun', viaIR: true, optimizer: { enabled: true, runs: 400 } } },
  networks: {
    // The chain on this computer. When it plays its journal back it has to begin before the first thing in it.
    node: { type: 'edr-simulated', chainType: 'l1', chainId: 31337, accounts: { count: 200 }, ...(process.env.HELD_SINCE ? { initialDate: new Date(Number(process.env.HELD_SINCE) * 1000) } : {}) },
    // Keys are read from Hardhat's keystore when needed, never from a file in this folder.
    bscTestnet: { type: 'http', chainType: 'l1', chainId: 97, url: process.env.BSC_TESTNET_RPC || 'https://data-seed-prebsc-1-s1.bnbchain.org:8545', accounts: [configVariable('BSC_TESTNET_KEY')] },
  },
});
