/** What one person can see of one company. A null number means: this viewer may not read it. */
import example from './example.json';

export type Role = 'public' | 'founder' | 'investor' | 'auditor' | 'reader';
export type Seat = { id: string; name: string; role: Role };
export type Holder = { address: string; name: string; serial: number; handle: string; shares: number | null };
export type Line = { address: string; paid: boolean; handle: string; amount: bigint | null };
export type Dividend = { id: number; at: number; rate: bigint | null; cost: bigint | null; rateHandle: string; funded: boolean | null; lines: Line[] };
export type Status = 'waiting' | 'done' | 'refused' | 'cancelled';
export type Request = { id: number; at: number; from: string; to: string; status: Status; handle: string; amount: number | null; moved: number | null };
export type Proof = { id: number; at: number; holder: string; reader: string; handle: string; atLeast: number | null; answer: boolean | null };
export type Pass = { address: string; name: string; until: number };
export type View = {
  name: string; address: string; total: number; founder: string; me: string | null; role: Role;
  holders: Holder[]; unissued: { handle: string; shares: number | null }; issued: number | null; canShowIssued: boolean;
  addsUp: boolean | null; dividends: Dividend[]; requests: Request[]; proofs: Proof[]; passes: Pass[]; cash: bigint | null;
  /** True when a signature is needed before this person's numbers can open. */
  sealed: boolean;
  /** The newest block this was read from. Nothing in practice. */
  block?: number;
};
export type Share = { name: string; address: string; shares: number };
export interface Company {
  readonly kind: 'practice' | 'local' | 'testnet';
  seats(): Seat[];
  sit(seat: string): void;
  seat(): string;
  nameOf(address: string): string;
  /** Everyone who can be picked by name, in this company or not. */
  people?(): { id: string; name: string }[];
  view(): Promise<View>;
  onChange(fn: () => void): () => void;
  /** Every action gives back a transaction number, or null in practice. */
  give(rows: Share[]): Promise<string | null>;
  declare(rate: bigint): Promise<string | null>;
  collect(id: number, who: string[]): Promise<string | null>;
  ask(to: Share): Promise<string | null>;
  settle(id: number, yes: boolean): Promise<string | null>;
  cancel(id: number): Promise<string | null>;
  prove(reader: { name: string; address: string }, atLeast: number): Promise<string | null>;
  letIn(who: { name: string; address: string }, days: number): Promise<string | null>;
  shutOut(address: string): Promise<string | null>;
  showIssued(): Promise<string | null>;
  /** Signs once, so this person's own numbers can open. */
  open(): Promise<void>;
  testMoney(): Promise<string | null>;
}

export const USD = 1_000_000n;
export const MAX_SHARES = 1_000_000_000, MAX_HOLDERS = 50;
export const dollars = (n: bigint) => `$${(Number(n) / 1e6).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: n % 10_000n ? 6 : 2 })}`;
export const count = (n: number) => n.toLocaleString('en-US');
export const day = (s: number) => new Date(s * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
export const plural = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;
export const percent = (bps: number) => `${(bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })} percent`;

export function readShares(text: string): number {
  const t = text.replace(/[,\s]/g, ''); if (!/^\d+$/.test(t) || Number(t) < 1) throw new Error('Write a whole number of shares, like 250.');
  if (Number(t) > MAX_SHARES) throw new Error('A company can have at most one billion shares.'); return Number(t);
}
export function readDollars(text: string): bigint {
  const t = text.replace(/[$,\s]/g, ''); if (!/^(\d+\.?\d{0,6}|\.\d{1,6})$/.test(t)) throw new Error('Write an amount like 1.20.');
  const [a, b = ''] = t.split('.'), n = BigInt(a || 0) * USD + BigInt(b.padEnd(6, '0')); if (!n) throw new Error('The amount has to be more than zero.'); return n;
}
export function readPercent(text: string): number {
  const t = text.replace(/[%\s]/g, ''); if (!/^\d+(\.\d{1,2})?$/.test(t)) throw new Error('Write a percentage like 5 or 12.5.');
  const n = Math.round(Number(t) * 100); if (n < 1 || n > 10_000) throw new Error('Pick something between 0.01 and 100 percent.'); return n;
}

const rnd = (type: number) => `0x${[...crypto.getRandomValues(new Uint8Array(21))].map((b) => b.toString(16).padStart(2, '0')).join('')}ff0000000000007a69${type.toString(16).padStart(2, '0')}00`;
const newAddress = () => `0x${[...crypto.getRandomValues(new Uint8Array(20))].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
export const ZERO = `0x${'0'.repeat(64)}`;

type Book = {
  name: string; total: number; founder: string; names: Map<string, string>; holders: { address: string; shares: number; handle: string }[]; unissued: { shares: number; handle: string }; issued: number | null; crowd: Set<string>;
  dividends: { at: number; rate: bigint; cost: bigint; funded: boolean; handle: string; was: Map<string, number>; paid: Map<string, string> }[];
  requests: { at: number; from: string; to: string; amount: number; moved: number | null; status: Status; handle: string }[];
  proofs: { at: number; holder: string; reader: string; atLeast: number; answer: boolean; handle: string }[];
  passes: Map<string, number>; cash: Map<string, bigint>;
};

/**
 * The same rules as the contract, kept in this browser tab and nowhere else. No chain and no encryption, so the
 * screen says so. It exists so that anyone can walk through the whole story with nothing installed.
 */
export class PracticeCompany implements Company {
  readonly kind = 'practice' as const;
  private who = 'public'; private listeners = new Set<() => void>();
  private constructor(private b: Book) {}

  static example(): PracticeCompany {
    const now = Math.floor(Date.now() / 1000), e = example, names = new Map(e.holders.map((h) => [h.address, h.name] as [string, string]));
    names.set(e.auditor.address, e.auditor.name); names.set(e.bank.address, e.bank.name);
    const was = new Map(e.holders.map((h) => [h.address, h.shares] as [string, number])), [devika, meera, kabir] = e.holders.map((h) => h.address), rate = BigInt(e.dividend.rate);
    const paid = new Map(e.holders.flatMap((h, i) => (e.dividend.payouts[i] === ZERO ? [] : [[h.address, e.dividend.payouts[i]] as [string, string]])));
    return new PracticeCompany({
      name: e.name, total: e.total, founder: devika, names, holders: e.holders.map((h) => ({ address: h.address, shares: h.shares, handle: h.handle })), unissued: { ...e.unissued }, issued: e.issued, crowd: new Set(),
      dividends: [{ at: now - 2 * 86_400, rate, cost: rate * BigInt(e.issued), funded: true, handle: e.dividend.rateHandle, was, paid }],
      requests: [{ at: now - 86_400, from: kabir, to: meera, amount: e.request.amount, moved: null, status: 'waiting', handle: e.request.handle }],
      proofs: [{ at: now - 86_400, holder: meera, reader: e.bank.address, atLeast: e.proof.atLeast, answer: true, handle: e.proof.answerHandle }],
      passes: new Map([[e.auditor.address, now + 30 * 86_400]]), cash: new Map([[devika, 240_400n * USD], ...[...paid.keys()].map((a) => [a, rate * BigInt(was.get(a)!)] as [string, bigint])].reduce((m, [a, n]) => m.set(a as string, (m.get(a as string) ?? 0n) + (n as bigint)), new Map<string, bigint>())),
    });
  }
  /** A new company with you as its founder, and the first certificates already given out. */
  static found(name: string, total: number, founder: string, rows: Share[]): PracticeCompany {
    const me = newAddress(), c = new PracticeCompany({ name, total, founder: me, names: new Map([[me, founder]]), holders: [], unissued: { shares: total, handle: rnd(5) }, issued: null, crowd: new Set(), dividends: [], requests: [], proofs: [], passes: new Map(), cash: new Map([[me, 250_000n * USD]]) });
    c.who = me; if (rows.length) void c.give(rows); return c;
  }

  nameOf = (a: string) => this.b.names.get(a) ?? 'Someone';
  seat = () => this.who;
  sit(id: string) { this.who = id; this.tell(); }
  seats(): Seat[] {
    const b = this.b, rest = [...b.names.keys()].filter((a) => a !== b.founder && !b.holders.some((h) => h.address === a));
    return [{ id: 'public', name: 'The public', role: 'public' }, { id: b.founder, name: this.nameOf(b.founder), role: 'founder' }, ...b.holders.filter((h) => h.address !== b.founder).map((h) => ({ id: h.address, name: this.nameOf(h.address), role: 'investor' as const })), ...rest.map((a) => ({ id: a, name: this.nameOf(a), role: b.passes.has(a) ? ('auditor' as const) : b.proofs.some((p) => p.reader === a) ? ('reader' as const) : ('investor' as const) }))];
  }
  onChange(fn: () => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private tell() { for (const f of this.listeners) f(); }
  private async done(): Promise<null> { this.tell(); await new Promise((r) => setTimeout(r, 350)); return null; }
  private find(name: string) { const t = name.trim(); if (!t) throw new Error('Write a name.'); for (const [a, n] of this.b.names) if (n.toLowerCase() === t.toLowerCase()) return a; const a = newAddress(); this.b.names.set(a, t); return a; }
  private open_(a: string) { let h = this.b.holders.find((x) => x.address === a); if (!h) { if (this.b.holders.length >= MAX_HOLDERS) throw new Error(`A company can have at most ${MAX_HOLDERS} holders.`); h = { address: a, shares: 0, handle: rnd(5) }; this.b.holders.push(h); } return h; }
  private only(founder = true) { if (founder && this.who !== this.b.founder) throw new Error('Only the founder can do that.'); }

  async give(rows: Share[]) {
    this.only(); const b = this.b; if (!rows.length) throw new Error('Add at least one person.');
    if (rows.reduce((s, r) => s + r.shares, 0) > b.unissued.shares) throw new Error(`Only ${plural(b.unissued.shares, 'share')} left to give.`);
    for (const r of rows) { const h = this.open_(r.address || this.find(r.name)); h.shares += r.shares; b.unissued.shares -= r.shares; h.handle = rnd(5); b.crowd.add(h.address); }
    b.unissued.handle = rnd(5); return this.done();
  }
  async declare(rate: bigint) {
    this.only(); const b = this.b, held = b.total - b.unissued.shares, cost = rate * BigInt(held), have = b.cash.get(b.founder) ?? 0n; if (!b.holders.length) throw new Error('Give out some shares first.');
    if (cost > have) throw new Error(`That costs ${dollars(cost)} and the company has ${dollars(have)}.`);
    b.cash.set(b.founder, have - cost); b.dividends.push({ at: Math.floor(Date.now() / 1000), rate, cost, funded: true, handle: rnd(5), was: new Map(b.holders.map((h) => [h.address, h.shares])), paid: new Map() }); return this.done();
  }
  async collect(id: number, who: string[]) {
    const d = this.b.dividends[id - 1]; for (const a of who) { if (d.paid.has(a) || !d.was.has(a)) continue; d.paid.set(a, rnd(5)); this.b.cash.set(a, (this.b.cash.get(a) ?? 0n) + d.rate * BigInt(d.was.get(a)!)); } return this.done();
  }
  async ask(to: Share) {
    const b = this.b, me = b.holders.find((h) => h.address === this.who); if (!me) throw new Error('Only someone with a certificate can do that.');
    const a = to.address || this.find(to.name); if (a === this.who) throw new Error('That is you. Pick someone else.'); if (to.shares > me.shares) throw new Error(`You have ${plural(me.shares, 'share')}.`);
    b.requests.push({ at: Math.floor(Date.now() / 1000), from: this.who, to: a, amount: to.shares, moved: null, status: 'waiting', handle: rnd(5) }); return this.done();
  }
  async settle(id: number, yes: boolean) {
    this.only(); const r = this.b.requests[id - 1]; if (r.status !== 'waiting') return null; r.status = yes ? 'done' : 'refused';
    if (yes) { const f = this.open_(r.from), t = this.open_(r.to); r.moved = f.shares >= r.amount ? r.amount : 0; f.shares -= r.moved; t.shares += r.moved; f.handle = rnd(5); t.handle = rnd(5); } return this.done();
  }
  async cancel(id: number) { const r = this.b.requests[id - 1]; if (r.from === this.who && r.status === 'waiting') r.status = 'cancelled'; return this.done(); }
  async prove(reader: { name: string; address: string }, atLeast: number) {
    const b = this.b, me = b.holders.find((h) => h.address === this.who)!, a = reader.address || this.find(reader.name); if (a === this.who) throw new Error('That is you. Pick who should see the answer.');
    b.proofs.push({ at: Math.floor(Date.now() / 1000), holder: this.who, reader: a, atLeast, answer: me.shares > 0 && me.shares * 10_000 >= (b.total - b.unissued.shares) * atLeast, handle: rnd(0) }); return this.done();
  }
  async letIn(who: { name: string; address: string }, days: number) { this.only(); const a = who.address || this.find(who.name); if (a === this.b.founder) throw new Error('That is you. You can already read everything.'); this.b.passes.set(a, Math.floor(Date.now() / 1000) + days * 86_400); return this.done(); }
  async shutOut(a: string) { this.only(); this.b.passes.set(a, 0); return this.done(); }
  async showIssued() { this.only(); if (this.b.crowd.size < 3) throw new Error('Too few people. It would give someone away.'); this.b.issued = this.b.total - this.b.unissued.shares; this.b.crowd.clear(); return this.done(); }
  async testMoney() { this.b.cash.set(this.who, (this.b.cash.get(this.who) ?? 0n) + 250_000n * USD); return this.done(); }
  async open() {}

  async view(): Promise<View> {
    const b = this.b, me = this.who === 'public' ? null : this.who, boss = me === b.founder, pass = !!me && (b.passes.get(me) ?? 0) > Date.now() / 1000, all = boss || pass, see = (...a: string[]) => all || (!!me && a.includes(me));
    const role: Role = boss ? 'founder' : b.holders.some((h) => h.address === me) ? 'investor' : pass || (me && b.passes.has(me)) ? 'auditor' : b.proofs.some((p) => p.reader === me) ? 'reader' : me ? 'investor' : 'public';
    return {
      name: b.name, address: 'practice', total: b.total, founder: b.founder, me, role, issued: b.issued, canShowIssued: boss && b.crowd.size >= 3, addsUp: b.holders.reduce((s, h) => s + h.shares, b.unissued.shares) === b.total, sealed: false, cash: me ? b.cash.get(me) ?? 0n : null,
      holders: b.holders.map((h, i) => ({ address: h.address, name: this.nameOf(h.address), serial: i + 1, handle: h.handle, shares: see(h.address) ? h.shares : null })), unissued: { handle: b.unissued.handle, shares: all ? b.unissued.shares : null },
      dividends: b.dividends.map((d, i) => ({ id: i + 1, at: d.at, rate: all ? d.rate : null, cost: all ? d.cost : null, rateHandle: d.handle, funded: d.funded, lines: [...d.was].map(([a, n]) => ({ address: a, paid: d.paid.has(a), handle: d.paid.get(a) ?? ZERO, amount: d.paid.has(a) && see(a) ? d.rate * BigInt(n) : null })) })),
      requests: b.requests.map((r, i) => ({ id: i + 1, at: r.at, from: r.from, to: r.to, status: r.status, handle: r.handle, amount: see(r.from) || (r.to === me && r.status === 'done') ? r.amount : null, moved: see(r.from, r.to) ? r.moved : null })),
      proofs: b.proofs.map((p, i) => { const mine = !!me && [p.holder, p.reader].includes(me); return { id: i + 1, at: p.at, holder: p.holder, reader: p.reader, handle: p.handle, atLeast: mine ? p.atLeast : null, answer: mine ? p.answer : null }; }),
      passes: boss ? [...b.passes].map(([address, until]) => ({ address, name: this.nameOf(address), until })) : pass ? [{ address: me!, name: this.nameOf(me!), until: b.passes.get(me!)! }] : [],
    };
  }
}
