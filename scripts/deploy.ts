/** Puts Held on BSC testnet, paying dividends in Zama's cUSDCMock, and tells the web app where it is. */
import { writeFileSync } from 'node:fs';
import { network } from 'hardhat';
import { parseGwei } from 'viem';

const CUSDC_MOCK = '0xbD875FBC6048461f703691793049Da082CeF9e78';
const { viem } = (await network.create('bscTestnet')) as any;
const pub = await viem.getPublicClient();
if ((await pub.getChainId()) !== 97) throw new Error('This is not BSC testnet. Stopping.');
if (!(await pub.getCode({ address: CUSDC_MOCK }))) throw new Error('cUSDCMock is not at the expected address. Check the Zama docs.');
// GAS_GWEI=0.06 pays less than the suggested fee when the wallet is nearly empty. The default server wants 0.1,
// so pair it with BSC_TESTNET_RPC=https://bsc-testnet-rpc.publicnode.com
const gasPrice = process.env.GAS_GWEI ? parseGwei(process.env.GAS_GWEI) : undefined;
const registry = await viem.deployContract('HeldRegistry', [CUSDC_MOCK], gasPrice ? { gasPrice } : {});
writeFileSync(new URL('../web/public/deployments.json', import.meta.url), JSON.stringify({ 97: { registry: registry.address, money: CUSDC_MOCK } }, null, 2));
console.log(`Held is on BSC testnet at ${registry.address}\nhttps://testnet.bscscan.com/address/${registry.address}`);
