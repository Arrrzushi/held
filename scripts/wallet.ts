/** Prints the address and test BNB balance of the wallet in Hardhat's key store. Never prints the key. */
import { network } from 'hardhat';
import { formatEther } from 'viem';

const { viem } = (await network.create('bscTestnet')) as any;
const [me] = await viem.getWalletClients();
const has = await (await viem.getPublicClient()).getBalance({ address: me.account.address });
console.log(`${me.account.address} has ${formatEther(has)} test BNB`);
