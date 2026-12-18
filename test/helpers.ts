import assert from 'node:assert/strict';
import { network } from 'hardhat';
import { getAddress, zeroHash, type Address, type Hex } from 'viem';

export const { viem, fhevm, networkHelpers } = (await network.create()) as any;
export type Wallet = { account: { address: Address } };
export const addr = (w: Wallet) => getAddress(w.account.address);
export const as = (w: Wallet) => ({ account: w.account });
export const USD = 1_000_000n; // the money has 6 decimals
export const DAY = 86_400;
export const pub = await viem.getPublicClient();
export const ACL = (await import('viem')).parseAbi([
  'function isAllowed(bytes32 handle, address account) view returns (bool)',
  'function isAllowedForDecryption(bytes32 handle) view returns (bool)',
  'function delegateForUserDecryption(address delegate, address contractAddress, uint64 expirationDate)',
  'function revokeDelegationForUserDecryption(address delegate, address contractAddress)',
]);

/** A company with its own money token and a founder who holds a million dollars. */
export async function company(total = 10_000n, name = 'Marigold Looms') {
  const people = (await viem.getWalletClients()) as Wallet[];
  const [founder, ana, ben, chi, auditor, bank, outsider] = people;
  const money = await viem.deployContract('PracticeMoney');
  const registry = await viem.deployContract('HeldRegistry', [money.address]);
  await registry.write.found([name, total], as(founder));
  const held = await viem.getContractAt('Held', await registry.read.companies([0n]));
  const acl = (await fhevm.getCoprocessorConfig(held.address)).ACLAddress as Address;
  await money.write.take([addr(founder), 1_000_000n * USD]);
  await money.write.setOperator([held.address, 2 ** 47], as(founder));

  const seal = async (w: Wallet, values: bigint[], to: Address = held.address) => {
    const r = await fhevm.client.encryptValues({ values: values.map((value) => ({ type: 'uint64', value })), contractAddress: to, userAddress: addr(w) });
    return [r.encryptedValues.map((e: any) => (typeof e === 'string' ? e : e.bytes32Hex ?? e.handle)), r.inputProof] as [Hex[], Hex];
  };
  const seal1 = async (w: Wallet, value: bigint) => { const [[h], p] = await seal(w, [value]); return [h, p] as [Hex, Hex]; };
  const give = async (rows: [Wallet, bigint][]) => held.write.give([rows.map(([w]) => addr(w)), ...(await seal(founder, rows.map(([, n]) => n)))], as(founder));
  const ask = async (from: Wallet, to: Wallet, n: bigint) => { await held.write.askTransfer([addr(to), ...(await seal1(from, n))], as(from)); return BigInt((await held.read.requests()).length); };
  const move = async (from: Wallet, to: Wallet, n: bigint) => { const id = await ask(from, to, n); await held.write.settle([id, true], as(founder)); return id; };
  const declare = async (rate: bigint) => { await held.write.declareDividend(await seal1(founder, rate), as(founder)); return BigInt((await held.read.dividends()).length); };
  const collect = (id: bigint, who: Wallet[], by: Wallet = who[0]) => held.write.collect([id, who.map(addr)], as(by));

  /** The truth, read from the local chain's own notebook. Nobody has this on a real chain. */
  const truth = (h: Hex): Promise<bigint> => (h === zeroHash ? Promise.resolve(0n) : fhevm.cleartextDb.readUint64({ euint64: h }));
  const shares = async (w: Wallet) => truth(await held.read.confidentialBalanceOf([addr(w)]));
  const cash = async (a: Address) => truth(await money.read.confidentialBalanceOf([a]));
  const openBit = (ebool: Hex): Promise<boolean> => fhevm.helpers.decryptPublicBool({ ebool });
  /** What a person gets when they really ask to read a number. Rejects when they are not allowed. */
  const read = (h: Hex, w: Wallet, delegatorAddress?: Address): Promise<bigint> => fhevm.helpers.decryptUint64({ euint64: h, contractAddress: held.address, userAddress: addr(w), ...(delegatorAddress ? { options: { delegatorAddress } } : {}) });
  const readBool = (h: Hex, w: Wallet): Promise<boolean> => fhevm.helpers.decryptBool({ ebool: h, contractAddress: held.address, userAddress: addr(w) });
  const cannot = async (h: Hex, w: Wallet, d?: Address) => { await assert.rejects(read(h, w, d)); };
  const isOpen = (h: Hex) => pub.readContract({ address: acl, abi: ACL, functionName: 'isAllowedForDecryption', args: [h] }) as Promise<boolean>;
  const allow = async (until: bigint, who: Wallet = auditor) => (founder as any).writeContract({ address: acl, abi: ACL, functionName: 'delegateForUserDecryption', args: [addr(who), held.address, until] });
  const revoke = async (who: Wallet = auditor) => (founder as any).writeContract({ address: acl, abi: ACL, functionName: 'revokeDelegationForUserDecryption', args: [addr(who), held.address] });
  return { people, founder, ana, ben, chi, auditor, bank, outsider, money, registry, held, acl, seal, seal1, give, ask, move, declare, collect, truth, shares, cash, openBit, read, readBool, cannot, isOpen, allow, revoke };
}
export type World = Awaited<ReturnType<typeof company>>;

/** Every 32 byte word that ever appeared in an event or a stored record of the company, as a stranger would gather them. */
export async function everyHandle(w: World): Promise<Set<Hex>> {
  const found = new Set<Hex>();
  const logs = [...(await pub.getLogs({ address: w.held.address, fromBlock: 0n })), ...(await pub.getLogs({ address: w.money.address, fromBlock: 0n }))];
  for (const l of logs) for (const x of [...l.topics.slice(1), ...(l.data.slice(2).match(/.{64}/g) ?? []).map((h: string) => `0x${h}`)]) found.add(x as Hex);
  const [, holdings, unissued] = await w.held.read.register();
  for (const h of [...holdings, unissued]) found.add(h);
  for (const d of await w.held.read.dividends()) { found.add(d.rate); found.add(d.cost); found.add(d.funded); }
  for (const r of await w.held.read.requests()) { found.add(r.amount); found.add(r.moved); }
  for (const p of await w.held.read.proofs()) { found.add(p.atLeast); found.add(p.answer); }
  found.add(await w.held.read.addsUp()); found.add(await w.held.read.confidentialTotalSupply()); found.delete(zeroHash);
  return found;
}
