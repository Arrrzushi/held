/**
 * Puts Held on the chain running on this computer, with one example company already in business.
 * With HELD_RECORD=1 it also saves the encrypted values it made, so the front page can draw real ones without a chain.
 */
import { writeFileSync } from 'node:fs';
import { network } from 'hardhat';
import { parseAbi, type Address, type Hex } from 'viem';

const { viem, fhevm } = (await network.create('localhost')) as any;
const names = ['Devika Rao', 'Meera Nair', 'Kabir Anand', 'Lucia Fernandes', 'Old Mill Partners', 'Iqbal and Co, auditors', 'Harbour Bank'];
const shares = [4_000n, 1_250n, 800n, 450n, 1_500n], USD = 1_000_000n;
const all = (await viem.getWalletClients()).slice(0, names.length), holders = all.slice(0, 5), [founder, meera, kabir, , , auditor, bank] = all;
const at = (w: any): Address => w.account.address, as = (w: any) => ({ account: w.account });

const money = await viem.deployContract('PracticeMoney'), registry = await viem.deployContract('HeldRegistry', [money.address]);
await registry.write.found(['Marigold Looms', 10_000n], as(founder));
const held = await viem.getContractAt('Held', await registry.read.companies([0n]));
const seal = async (w: any, values: bigint[]): Promise<[Hex[], Hex]> => {
  const r = await fhevm.client.encryptValues({ values: values.map((value) => ({ type: 'uint64', value })), contractAddress: held.address, userAddress: at(w) });
  return [r.encryptedValues.map((e: any) => (typeof e === 'string' ? e : e.bytes32Hex ?? e.handle)), r.inputProof];
};
const one = async (w: any, v: bigint): Promise<[Hex, Hex]> => { const [[h], p] = await seal(w, [v]); return [h, p]; };

await money.write.take([at(founder), 250_000n * USD]);
await money.write.setOperator([held.address, 2 ** 47], as(founder));
await held.write.give([holders.map(at), ...(await seal(founder, shares))], as(founder));
await held.write.showIssued([], as(founder));
await held.write.declareDividend(await one(founder, 1_200_000n), as(founder));
await held.write.collect([1n, holders.filter((h: any) => h !== meera).map(at)], as(founder));
await held.write.askTransfer([at(meera), ...(await one(kabir, 100n))], as(kabir));
await held.write.prove([at(bank), ...(await one(meera, 1_000n))], as(meera));
const acl = (await fhevm.getCoprocessorConfig(held.address)).ACLAddress as Address;
await founder.writeContract({ address: acl, abi: parseAbi(['function delegateForUserDecryption(address,address,uint64)']), functionName: 'delegateForUserDecryption', args: [at(auditor), held.address, BigInt(Math.floor(Date.now() / 1000) + 30 * 86_400)] });

const label = Object.fromEntries(all.map((w: any, i: number) => [at(w).toLowerCase(), names[i]]));
writeFileSync(new URL('../web/public/local.json', import.meta.url), JSON.stringify({ registry: registry.address, money: money.address, company: held.address, names: label }, null, 2));
console.log(`Marigold Looms is open for business at ${held.address}.`);

if (process.env.HELD_RECORD) {
  const truth = (h: Hex) => fhevm.cleartextDb.readUint64({ euint64: h }).then(Number);
  const [who, holdings, unissued] = await held.read.register(), [d] = await held.read.dividends(), [r] = await held.read.requests(), [p] = await held.read.proofs();
  const example = {
    note: 'Encrypted values made by the real contract on a test chain, for a made-up company.',
    name: 'Marigold Looms', total: 10_000, addsUp: await held.read.addsUp(), issued: 8_000,
    holders: await Promise.all(who.map(async (a: Address, i: number) => ({ name: label[a.toLowerCase()], address: a, handle: holdings[i], shares: await truth(holdings[i]) }))),
    unissued: { handle: unissued, shares: await truth(unissued) },
    dividend: { rate: 1_200_000, rateHandle: d.rate, costHandle: d.cost, funded: d.funded, payouts: await Promise.all(who.map((a: Address) => held.read.payoutOf([1n, a]))) },
    request: { amount: 100, handle: r.amount }, proof: { atLeast: 1_000, askHandle: p.atLeast, answerHandle: p.answer },
    auditor: { name: names[5], address: at(auditor) }, bank: { name: names[6], address: at(bank) },
  };
  writeFileSync(new URL('../web/src/example.json', import.meta.url), JSON.stringify(example, null, 2));
  console.log('Saved the example for the front page.');
}
