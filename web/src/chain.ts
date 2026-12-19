/** The real thing: the Held contract, with values encrypted in this browser and opened only by the right wallet. */
import { cleartext, createConfig as createReader, MemoryStorage, ZamaSDK } from '@zama-fhe/sdk';
import { bscTestnet as bscFhe, hardhat as localFhe, type FheChain } from '@zama-fhe/sdk/chains';
import { createConfig, ViemProvider } from '@zama-fhe/sdk/viem';
import { web } from '@zama-fhe/sdk/web';
import { createPublicClient, createWalletClient, custom, getAddress, http, isAddress, parseAbi, type Address, type Chain, type EIP1193Provider, type Hex, type PublicClient, type WalletClient } from 'viem';
import { mnemonicToAccount } from 'viem/accounts';
import { bscTestnet, hardhat } from 'viem/chains';
import { heldAbi, moneyAbi, registryAbi } from './abi';
import { dollars, MAX_HOLDERS, plural, USD, ZERO, type Company, type Pass, type Role, type Seat, type Share, type Status, type View } from './company';

export type Where = 'local' | 'testnet';
type Place = { registry: Address; money: Address; company?: Address; names?: Record<string, string> };
const RPC = 'http://127.0.0.1:8545';
/** The test phrase every Hardhat chain starts with. It is published, and only ever holds practice money on this computer. */
const TEST_PHRASE = 'test test test test test test test test test test test junk';
const STATUS: Status[] = ['waiting', 'done', 'refused', 'cancelled'];
/** Real sums cost real compute. Ten at a time stays well inside the limit for one transaction. */
const BATCH = 10;
const USDC_MOCK: Address = '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC';
const usdcAbi = parseAbi(['function mint(address to, uint256 amount)', 'function approve(address spender, uint256 amount) returns (bool)', 'function wrap(address to, uint256 amount) returns (bytes32)']);
const domainAbi = parseAbi(['function eip712Domain() view returns (bytes1 fields, string name, string version, uint256 chainId, address verifyingContract, bytes32 salt, uint256[] extensions)']);
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const txLink = (hash: string) => `https://testnet.bscscan.com/tx/${hash}`;
export const addressLink = (a: string) => `https://testnet.bscscan.com/address/${a}`;

const json = async <T,>(path: string): Promise<T | null> => { try { const r = await fetch(path); return r.ok ? ((await r.json()) as T) : null; } catch { return null; } };
export async function placeOf(where: Where): Promise<Place> {
  const p = where === 'local' ? await json<Place>('/local.json') : (await json<Record<string, Place>>('/deployments.json'))?.['97'];
  if (!p?.registry) throw new Error(where === 'local' ? 'The chain on this computer is not set up. Run "npm start" in the project folder first.' : 'Held is not on BSC testnet yet. The owner of this site has to put it there once. The practice version works now.');
  return p;
}

/** The SDK's local preset and the Hardhat plugin disagree on the signing domain, so ask the chain itself. */
async function localChain(pub: PublicClient): Promise<FheChain> {
  const ask = (address: string) => pub.readContract({ address: address as Address, abi: domainAbi, functionName: 'eip712Domain' });
  const [kms, input] = await Promise.all([ask(localFhe.kmsContractAddress), ask(localFhe.inputVerifierContractAddress)]);
  return { ...localFhe, gatewayChainId: Number(kms[3]), verifyingContractAddressDecryption: kms[4], verifyingContractAddressInputVerification: input[4] } as FheChain;
}

const own = <T,>(key: string, fallback: T): T => { try { return JSON.parse(localStorage.getItem(key) ?? '') as T; } catch { return fallback; } };
const keep = (key: string, v: unknown) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private window */ } };
const rememberName = (address: string, name: string) => { if (name.trim()) keep('held.names', { ...own<Record<string, string>>('held.names', {}), [address.toLowerCase()]: name.trim() }); };
export const readAddress = (text: string): Address => { const t = text.trim(); if (!isAddress(t, { strict: false })) throw new Error(`${t ? short(t) : 'That'} is not a wallet address. It starts with 0x and has 42 characters.`); return getAddress(t.toLowerCase()); };

type Session = { me: Address | null; wallet: WalletClient | null; sdk: ZamaSDK };

export class Net {
  /** On this computer: the chain's own test accounts, in order, and who they are. */
  private accounts: Address[] = []; names: Record<string, string> = {};
  private constructor(readonly where: Where, readonly place: Place, readonly chain: Chain, readonly fhe: FheChain, readonly pub: PublicClient) {}
  static async open(where: Where): Promise<Net> {
    const place = await placeOf(where), chain = where === 'local' ? hardhat : bscTestnet;
    const pub = createPublicClient({ chain, transport: http(where === 'local' ? RPC : undefined, { retryCount: where === 'local' ? 0 : 3 }) }) as PublicClient;
    const fhe = where === 'local' ? await localChain(pub).catch(() => { throw new Error('The chain on this computer is not running. Run "npm start" in the project folder first.'); }) : (bscFhe as FheChain);
    const net = new Net(where, place, chain, fhe, pub);
    if (where === 'local') { net.accounts = ((await net.ask('eth_accounts')) as string[]).map((a) => getAddress(a)); await net.readNames(); }
    return net;
  }
  private ask(method: string, params: unknown[] = []): Promise<unknown> { return this.pub.request({ method, params } as never); }
  private async readNames() { this.names = { ...this.place.names, ...((await this.ask('held_names').catch(() => ({}))) as Record<string, string>) }; }
  /** Finds or makes a person on this computer, so nobody has to type an address. */
  async person(name: string): Promise<Address> { const a = getAddress((await this.ask('held_person', [name])) as string); if (!this.names[a.toLowerCase()]) await this.readNames(); return a; }
  as(address: string): Session { const i = this.accounts.indexOf(getAddress(address)); if (i < 0) throw new Error('That person is not on this computer.'); return this.localPerson(i); }
  /** Companies in the registry, newest first. */
  async all(most = 24): Promise<{ address: Address; name: string; total: number; holders: number; dividends: number; handle: Hex; founder: Address }[]> {
    const n = Number(await this.pub.readContract({ address: this.place.registry, abi: registryAbi, functionName: 'count' })), from = Math.max(0, n - most);
    return (await Promise.all(Array.from({ length: n - from }, async (_, i) => {
      const address = getAddress(await this.pub.readContract({ address: this.place.registry, abi: registryAbi, functionName: 'companies', args: [BigInt(from + i)] })), read = <T,>(functionName: string) => this.pub.readContract({ address, abi: heldAbi, functionName: functionName as never }) as Promise<T>;
      const [name, total, founder, reg, divs] = await Promise.all([read<string>('name'), read<bigint>('totalShares'), read<Address>('founder'), read<[Address[], Hex[], Hex]>('register'), read<unknown[]>('dividends')]);
      return { address, name, total: Number(total), holders: reg[0].length, dividends: divs.length, handle: reg[2], founder: getAddress(founder) };
    }))).reverse();
  }
  session(wallet: WalletClient | null, me: Address | null): Session {
    const base = { chains: [this.fhe], relayers: { [this.fhe.id]: this.where === 'local' ? cleartext() : web() }, ...(this.where === 'local' ? { storage: new MemoryStorage(), permitStorage: new MemoryStorage() } : {}) };
    // Local permits live in memory, because the local chain forgets everything when it stops. Without a wallet the SDK only reads.
    const sdk = new ZamaSDK(wallet ? createConfig({ ...base, publicClient: this.pub, walletClient: wallet } as never) : createReader({ ...base, provider: new ViemProvider({ publicClient: this.pub }) } as never));
    return { me, wallet, sdk };
  }
  /** One of the people who exist on every Hardhat chain. */
  localPerson(i: number): Session { const account = mnemonicToAccount(TEST_PHRASE, { addressIndex: i }); return this.session(createWalletClient({ account, chain: this.chain, transport: http(RPC) }), account.address); }
  async connect(): Promise<Session> {
    const eth = (window as unknown as { ethereum?: EIP1193Provider }).ethereum; if (!eth) throw new Error('This needs a browser wallet, such as MetaMask. The practice version works without one.');
    const ask = createWalletClient({ chain: this.chain, transport: custom(eth) }), [me] = await ask.requestAddresses();
    if ((await ask.getChainId()) !== this.chain.id) await ask.switchChain({ id: this.chain.id }).catch(() => ask.addChain({ chain: this.chain }));
    return this.session(createWalletClient({ account: me, chain: this.chain, transport: custom(eth) }), getAddress(me));
  }
  async write(s: Session, address: Address, abi: readonly unknown[], functionName: string, args: unknown[]): Promise<Hex> {
    if (!s.wallet) throw new Error('Connect a wallet first.');
    const { request } = await this.pub.simulateContract({ account: s.wallet.account!, address, abi: abi as never, functionName: functionName as never, args: args as never });
    const hash = await s.wallet.writeContract({ ...(request as object), chain: this.chain } as never), r = await this.pub.waitForTransactionReceipt({ hash });
    if (r.status !== 'success') throw new Error('The chain refused that. Nothing changed.'); return hash;
  }
  /** Sets up a company and gives out the first certificates. Two transactions. */
  async found(s: Session, name: string, total: number, rows: Share[]): Promise<Address> {
    const before = await this.pub.readContract({ address: this.place.registry, abi: registryAbi, functionName: 'count' });
    await this.write(s, this.place.registry, registryAbi, 'found', [name, BigInt(total)]);
    // Someone else may have set one up in the same moment, so look for ours.
    let address: Address | null = null; const after = await this.pub.readContract({ address: this.place.registry, abi: registryAbi, functionName: 'count' });
    for (let k = after - 1n; k >= before && !address; k--) { const a = await this.pub.readContract({ address: this.place.registry, abi: registryAbi, functionName: 'companies', args: [k] }); if (getAddress(await this.pub.readContract({ address: a, abi: heldAbi, functionName: 'founder' })) === s.me) address = a; }
    if (!address) throw new Error('The company was set up, but this page could not find it. Look at your last transaction on BscScan.');
    if (rows.length) await new ChainCompany(this, address, s).give(rows); return getAddress(address);
  }
  /** Companies this wallet founded or holds shares in, newest first. Looks at the last hundred. */
  async mine(me: Address): Promise<{ address: Address; name: string; founder: boolean }[]> {
    const n = Number(await this.pub.readContract({ address: this.place.registry, abi: registryAbi, functionName: 'count' })), from = Math.max(0, n - 100), read = (c: Address, f: 'name' | 'founder') => this.pub.readContract({ address: c, abi: heldAbi, functionName: f }) as Promise<string>;
    const all = await Promise.all(Array.from({ length: n - from }, (_, i) => this.pub.readContract({ address: this.place.registry, abi: registryAbi, functionName: 'companies', args: [BigInt(from + i)] })));
    const rows = await Promise.all(all.map(async (address) => { const [name, founder, serial] = await Promise.all([read(address, 'name'), read(address, 'founder'), this.pub.readContract({ address, abi: heldAbi, functionName: 'serial', args: [me] })]); return { address, name, founder: getAddress(founder) === me, in: serial > 0n || getAddress(founder) === me }; }));
    return rows.filter((r) => r.in).reverse();
  }
}

export class ChainCompany implements Company {
  readonly kind: Where;
  private crew: Seat[] = []; private who: string; private seen = new Map<string, bigint | boolean>(); private bits = new Map<string, bigint | boolean>(); private listeners = new Set<() => void>(); private signed: Session;
  constructor(private net: Net, readonly address: Address, private s: Session) {
    this.kind = net.where; this.who = s.me ?? 'public'; this.signed = s;
  }
  nameOf = (a: string) => (this.net.where === 'local' ? undefined : own<Record<string, string>>('held.names', {})[a.toLowerCase()]) ?? this.net.names[a.toLowerCase()] ?? short(a);
  people = () => (this.net.where === 'local' ? Object.entries(this.net.names).map(([a, name]) => ({ id: getAddress(a) as string, name })) : this.seats().filter((s) => s.id !== 'public' && s.name !== 'You'));
  // On the chain of this computer one person can play everyone, so the whole story can be walked through alone.
  seats = (): Seat[] => (this.net.where === 'local' ? this.crew : [{ id: 'public', name: 'The public', role: 'public' }, ...(this.signed.me ? [{ id: this.signed.me as string, name: 'You', role: 'investor' as const }] : [])]);
  seat = () => this.who;
  sit(id: string) {
    if (id === this.who) return; this.who = id; this.seen.clear();
    if (id === 'public') this.s = this.net.session(null, null);
    else if (this.net.where === 'local') this.s = this.net.as(id);
    else this.s = this.signed;
    this.tell();
  }
  onChange(fn: () => void) { this.listeners.add(fn); const t = setInterval(fn, this.net.where === 'local' ? 4_000 : 12_000); return () => { clearInterval(t); this.listeners.delete(fn); }; }
  private tell() { for (const f of this.listeners) f(); }

  private read<T>(functionName: string, args: unknown[] = []): Promise<T> { return this.net.pub.readContract({ address: this.address, abi: heldAbi, functionName: functionName as never, args: args as never }) as Promise<T>; }
  private async write(functionName: string, args: unknown[]) { const h = await this.net.write(this.s, this.address, heldAbi, functionName, args); this.tell(); return h; }
  private async seal(values: bigint[]): Promise<[Hex[], Hex]> { if (!this.s.me) throw new Error('Connect a wallet first.'); const e = await this.s.sdk.encrypt({ values: values.map((value) => ({ type: 'euint64' as const, value })), contractAddress: this.address, userAddress: this.s.me }); return [e.encryptedValues as Hex[], e.inputProof as Hex]; }
  private async seal1(v: bigint): Promise<[Hex, Hex]> { const [[h], p] = await this.seal([v]); return [h, p]; }

  private async openMine(handles: Hex[], from: Address = this.address, boss?: Address, s = this.s) {
    const todo = [...new Set(handles.filter((h) => h && h !== ZERO && !this.seen.has(h)))]; if (!todo.length) return;
    const ask = todo.map((encryptedValue) => ({ encryptedValue, contractAddress: from })), d = s.sdk.decryption;
    const got = (await (boss ? d.delegatedDecryptValues(ask as never, boss) : d.decryptValues(ask as never))) as Record<string, bigint | boolean>;
    if (s === this.s) for (const h of todo) this.seen.set(h, got[h]); // somebody else may be sitting here by now
  }
  /** Public yes or no answers. Nobody needs a wallet for these, and a failed check is shown as unknown, never as a yes. */
  private async openBits(handles: Hex[]) {
    const todo = [...new Set(handles.filter((h) => h !== ZERO && !this.bits.has(h)))]; if (!todo.length) return;
    try { const r = (await this.s.sdk.decryption.decryptPublicValues(todo as never)).clearValues as Record<string, bigint | boolean>; for (const h of todo) this.bits.set(h, r[h]); } catch { /* shown as not checked */ }
  }
  private num = (h: Hex) => { const v = this.seen.get(h); return v === undefined ? null : BigInt(v); };

  async view(): Promise<View> {
    const me = this.s.me, s = this.s, zero = ZERO as Hex;
    const [name, total, founder_, reg, divs, asks, proofs, addsUp, issued, crowd, block] = await Promise.all([
      this.read<string>('name'), this.read<bigint>('totalShares'), this.read<Address>('founder'), this.read<[Address[], Hex[], Hex]>('register'),
      this.read<{ at: number; paid: number; rate: Hex; cost: Hex; funded: Hex }[]>('dividends'), this.read<{ from: Address; to: Address; at: number; status: number; amount: Hex; moved: Hex }[]>('requests'),
      this.read<{ holder: Address; reader: Address; at: number; atLeast: Hex; answer: Hex }[]>('proofs'), this.read<Hex>('addsUp'), this.read<Hex>('issued'), this.read<bigint>('crowd'), this.net.pub.getBlockNumber({ cacheTime: 0 }),
    ]).catch(() => { throw new Error('There is no Held company at that address, or the network did not answer.'); });
    const founder = getAddress(founder_), [who, holdings, unissued] = reg, boss = me === founder;
    if (this.net.where === 'local') {
      const isMain = this.address === getAddress(this.net.place.company ?? this.address), seen = new Set<string>(['public']), crew: Seat[] = [{ id: 'public', name: 'The public', role: 'public' }];
      const add = (a: string | undefined, role: Role) => { if (!a || !this.net.names[a.toLowerCase()] || seen.has(getAddress(a))) return; seen.add(getAddress(a)); crew.push({ id: getAddress(a), name: this.nameOf(a), role }); };
      add(founder, 'founder'); who.forEach((a) => add(a, 'investor')); own<string[]>(`held.passes.${this.address.toLowerCase()}`, []).forEach((a) => add(a, 'auditor')); if (isMain) add(Object.keys(this.net.place.names ?? {})[5], 'auditor');
      proofs.forEach((p) => add(p.reader, 'reader')); asks.forEach((r) => add(r.to, 'investor')); if (me) add(me, 'investor'); this.crew = crew;
    }
    const [was, paid, payouts, cashH, passes] = await Promise.all([
      Promise.all(divs.map((_, i) => Promise.all(who.map((a) => this.read<Hex>('sharesAt', [BigInt(i + 1), a]))))), Promise.all(divs.map((_, i) => Promise.all(who.map((a) => this.read<boolean>('isPaid', [BigInt(i + 1), a]))))),
      Promise.all(divs.map((_, i) => Promise.all(who.map((a) => this.read<Hex>('payoutOf', [BigInt(i + 1), a]))))), me ? (this.net.pub.readContract({ address: this.net.place.money, abi: moneyAbi, functionName: 'confidentialBalanceOf', args: [me] }) as Promise<Hex>) : zero, this.passes(founder, me),
    ]);
    const now = Date.now() / 1000, pass = !boss && !!me && (passes.find((p) => getAddress(p.address) === me)?.until ?? 0) > now, all = boss || pass, i = me ? who.findIndex((a) => getAddress(a) === me) : -1;
    if (!all && passes.length) this.seen.clear(); // access ended, so stop showing it here too
    await this.openBits([addsUp, issued, ...divs.map((d) => d.funded)]);
    const ready = !me ? false : this.net.where === 'local' || (pass ? await s.sdk.permits.hasDelegationPermit(founder, [this.address]) : await s.sdk.permits.hasPermit([this.address, this.net.place.money]));
    const read = proofs.filter((p) => me && [p.holder, p.reader].some((a) => getAddress(a) === me));
    if (ready) {
      const mine: Hex[] = all ? [...holdings, unissued, ...divs.flatMap((d) => [d.rate, d.cost]), ...payouts.flat(), ...asks.flatMap((r) => [r.amount, r.moved])]
        : [...(i >= 0 ? [holdings[i], ...payouts.map((p) => p[i])] : []), ...asks.flatMap((r) => (getAddress(r.from) === me ? [r.amount, r.moved] : getAddress(r.to) === me ? [r.moved] : []))];
      await this.openMine(mine, this.address, pass ? founder : undefined, s);
      if (this.net.where === 'local' || !pass) await Promise.all([this.openMine(read.flatMap((p) => [p.atLeast, p.answer]), this.address, undefined, s), this.openMine([cashH], this.net.place.money, undefined, s)]);
    }
    const n = (h: Hex) => { const v = this.num(h); return v === null ? null : Number(v); };
    return {
      name, address: this.address, block: Number(block), total: Number(total), founder, me, role: boss ? 'founder' : i >= 0 ? 'investor' : passes.length ? 'auditor' : read.length ? 'reader' : me ? 'investor' : 'public',
      holders: who.map((a, k) => ({ address: getAddress(a), name: this.nameOf(a), serial: k + 1, handle: holdings[k], shares: n(holdings[k]) })), unissued: { handle: unissued, shares: n(unissued) },
      issued: this.bits.has(issued) ? Number(this.bits.get(issued)) : null, canShowIssued: boss && crowd >= 3n, addsUp: this.bits.has(addsUp) ? Boolean(this.bits.get(addsUp)) : null, sealed: !!me && !ready, cash: cashH === zero ? (me ? 0n : null) : this.num(cashH),
      dividends: divs.map((d, k) => ({ id: k + 1, at: Number(d.at), rate: this.num(d.rate), cost: this.num(d.cost), rateHandle: d.rate, funded: this.bits.has(d.funded) ? Boolean(this.bits.get(d.funded)) : null, lines: who.flatMap((a, j) => (was[k][j] === zero ? [] : [{ address: getAddress(a), paid: paid[k][j], handle: payouts[k][j], amount: this.num(payouts[k][j]) }])) })),
      requests: asks.map((r, k) => ({ id: k + 1, at: Number(r.at), from: getAddress(r.from), to: getAddress(r.to), status: STATUS[r.status], handle: r.amount, amount: n(r.amount), moved: n(r.moved) })),
      proofs: proofs.map((p, k) => ({ id: k + 1, at: Number(p.at), holder: getAddress(p.holder), reader: getAddress(p.reader), handle: p.answer, atLeast: n(p.atLeast), answer: this.seen.has(p.answer) ? Boolean(this.seen.get(p.answer)) : null })),
      passes,
    };
  }
  /** The chain can say whether one person has access, but has no list. The founder's list is kept in this browser. */
  private async passes(founder: Address, me: Address | null): Promise<Pass[]> {
    if (!me) return []; const key = `held.passes.${this.address.toLowerCase()}`;
    const ask = me === founder ? [...new Set([...own<string[]>(key, []), ...this.crew.filter((p) => p.role === 'auditor').map((p) => p.id)])] : [me];
    const until = await Promise.all(ask.map((a) => this.s.sdk.delegations.getExpiry({ contractAddress: this.address, delegatorAddress: founder, delegateAddress: a as Address })));
    const now = BigInt(Math.floor(Date.now() / 1000)), listed = own<string[]>(key, []), all = ask.map((address, k) => ({ address, name: this.nameOf(address), until: Number(until[k]) }));
    if (me === founder) return all.filter((p, k) => until[k] > now || listed.includes(p.address));
    // Once access is taken away the chain says nothing about it, so this browser remembers that there was some.
    const was = `held.letin.${this.address.toLowerCase()}.${me}`; if (until[0] > now) keep(was, true);
    return until[0] > 0n || own(was, false) || this.crew.find((p) => p.id === me)?.role === 'auditor' ? all : [];
  }

  async open() {
    const v = await this.read<Address>('founder').then(getAddress), [pass] = await this.passes(v, this.s.me);
    if (this.s.me !== v && pass && pass.until > Date.now() / 1000) await this.s.sdk.permits.grantDelegationPermit(v, [this.address]); else await this.s.sdk.permits.grantPermit([this.address, this.net.place.money]); this.tell();
  }
  private async to(p: { name: string; address: string }) { if (this.net.where === 'local' && !p.address) return this.net.person(p.name); const a = readAddress(p.address); rememberName(a, p.name); return a; }

  async give(rows: Share[]) {
    if (!rows.length) throw new Error('Add at least one person.'); if (rows.length > MAX_HOLDERS) throw new Error(`A company can have at most ${MAX_HOLDERS} holders.`);
    const [, , unissued] = await this.read<[Address[], Hex[], Hex]>('register'); await this.openMine([unissued]).catch(() => {}); const left = this.num(unissued), want = rows.reduce((s, r) => s + r.shares, 0);
    if (left !== null && BigInt(want) > left) throw new Error(`Only ${plural(Number(left), 'share')} left to give.`);
    const to = await Promise.all(rows.map((r) => this.to(r))); let h: Hex = '0x';
    for (let i = 0; i < rows.length; i += BATCH) { const part = rows.slice(i, i + BATCH); h = await this.write('give', [to.slice(i, i + BATCH), ...(await this.seal(part.map((r) => BigInt(r.shares))))]); } return h;
  }
  async declare(rate: bigint) {
    const { pub, place } = this.net, me = this.s.me!, v = await this.view(), held = v.unissued.shares === null ? null : v.total - v.unissued.shares;
    if (held !== null && v.cash !== null && rate * BigInt(held) > v.cash) throw new Error(`That costs ${dollars(rate * BigInt(held))} and you have ${dollars(v.cash)}.`);
    if (!(await pub.readContract({ address: place.money, abi: moneyAbi, functionName: 'isOperator', args: [me, this.address] }))) await this.net.write(this.s, place.money, moneyAbi, 'setOperator', [this.address, Math.floor(Date.now() / 1000) + 3600]);
    return this.write('declareDividend', await this.seal1(rate));
  }
  async collect(id: number, who: string[]) { let h: Hex | null = null; for (let i = 0; i < who.length; i += BATCH) h = await this.write('collect', [BigInt(id), who.slice(i, i + BATCH)]); return h; }
  async ask(to: Share) { const a = await this.to(to); if (a === this.s.me) throw new Error('That is you. Pick someone else.'); const bal = this.num(await this.read<Hex>('confidentialBalanceOf', [this.s.me!])); if (bal !== null && BigInt(to.shares) > bal) throw new Error(`You have ${plural(Number(bal), 'share')}.`); return this.write('askTransfer', [a, ...(await this.seal1(BigInt(to.shares)))]); }
  settle(id: number, yes: boolean) { return this.write('settle', [BigInt(id), yes]); }
  cancel(id: number) { return this.write('cancelTransfer', [BigInt(id)]); }
  async prove(reader: { name: string; address: string }, atLeast: number) { const a = await this.to(reader); if (a === this.s.me) throw new Error('That is you. Pick who should see the answer.'); return this.write('prove', [a, ...(await this.seal1(BigInt(atLeast)))]); }
  async letIn(who: { name: string; address: string }, days: number) {
    const a = await this.to(who), key = `held.passes.${this.address.toLowerCase()}`; if (a === this.s.me) throw new Error('That is you. You can already read everything.');
    const r = await this.s.sdk.delegations.delegateDecryption({ contractAddress: this.address, delegateAddress: a, expirationDate: new Date(Date.now() + days * 86_400_000) }); keep(key, [...new Set([...own<string[]>(key, []), a])]); this.tell(); return r.txHash;
  }
  async shutOut(address: string) { const r = await this.s.sdk.delegations.revokeDelegation({ contractAddress: this.address, delegateAddress: address as Address }); this.tell(); return r.txHash; }
  showIssued() { return this.write('showIssued', []); }
  /** Free test dollars. On BSC testnet these are Zama's mock USDC, wrapped into its official private form. */
  async testMoney() {
    const me = this.s.me!, { money } = this.net.place, n = 25_000n * USD;
    if (this.net.where === 'local') { const h = await this.net.write(this.s, money, moneyAbi, 'take', [me, n]); this.tell(); return h; }
    await this.net.write(this.s, USDC_MOCK, usdcAbi, 'mint', [me, n]); await this.net.write(this.s, USDC_MOCK, usdcAbi, 'approve', [money, n]); const h = await this.net.write(this.s, money, usdcAbi, 'wrap', [me, n]); this.tell(); return h;
  }
}

/** Turns a wallet or contract error into one plain sentence. */
export function plain(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e), known: [RegExp, string][] = [
    [/user rejected|denied/i, 'You said no in your wallet. Nothing happened.'], [/insufficient funds/i, 'This wallet has no test BNB to pay the network fee.'], [/OnlyFounder/, 'Only the founder can do that.'], [/OnlyHolder/, 'Only someone with a certificate can do that.'],
    [/CrowdTooSmall/, 'Too few people have been given shares since last time. Showing the number now would give someone away.'], [/TooManyHolders/, `A company can have at most ${MAX_HOLDERS} holders.`], [/AlreadySettled/, 'That request was already answered.'], [/BadAddress/, 'That address cannot be used here.'], [/BadSetup/, 'The company needs a name and between 1 and one billion shares.'], [/fetch failed|Failed to fetch|HTTP request failed/i, 'The network did not answer. Try again in a moment.'],
  ];
  for (const [r, s] of known) if (r.test(m)) return s; return m.split('\n')[0].slice(0, 220);
}
