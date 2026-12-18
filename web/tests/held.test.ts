import { describe, expect, it } from 'vitest';
import { dollars, PracticeCompany, readDollars, readPercent, readShares, USD, type View } from '../src/company';
import { plateFrom, tangle } from '../src/engrave';
import example from '../src/example.json';

const as = async (c: PracticeCompany, name: string): Promise<View> => { c.sit(c.seats().find((s) => s.name === name)!.id); return c.view(); };
const id = (c: PracticeCompany, name: string) => c.seats().find((s) => s.name === name)!.id;

describe('who sees what in practice', () => {
  it('the example adds up to what the front page says', () => { expect(example.holders.reduce((s, h) => s + h.shares, example.unissued.shares)).toBe(example.total); expect(example.total - example.unissued.shares).toBe(example.issued); });
  it('the public view holds no amount anywhere', async () => {
    const v = await as(PracticeCompany.example(), 'The public'); expect(v.addsUp).toBe(true); expect(v.cash).toBeNull(); expect(v.unissued.shares).toBeNull();
    expect(v.holders.every((h) => h.shares === null)).toBe(true); expect(v.requests.every((r) => r.amount === null)).toBe(true); expect(v.proofs.every((p) => p.answer === null && p.atLeast === null)).toBe(true);
    expect(v.dividends.every((d) => d.rate === null && d.cost === null && d.lines.every((l) => l.amount === null))).toBe(true);
  });
  it('an investor sees one number, the auditor sees them all, the bank sees one answer', async () => {
    const c = PracticeCompany.example(); expect((await as(c, 'Meera Nair')).holders.filter((h) => h.shares !== null).map((h) => h.shares)).toEqual([1250]);
    expect((await as(c, 'Iqbal and Co, auditors')).holders.every((h) => h.shares !== null)).toBe(true);
    const bank = await as(c, 'Harbour Bank'); expect(bank.holders.every((h) => h.shares === null)).toBe(true); expect(bank.proofs[0]).toMatchObject({ answer: true, atLeast: 1000 });
    expect((await as(c, 'Devika Rao')).proofs[0].answer).toBeNull();
  });
  it('the auditor loses sight when the founder ends it', async () => { const c = PracticeCompany.example(), a = id(c, 'Iqbal and Co, auditors'); await as(c, 'Devika Rao'); await c.shutOut(a); const v = await as(c, 'Iqbal and Co, auditors'); expect(v.role).toBe('auditor'); expect(v.holders.every((h) => h.shares === null)).toBe(true); });
});

describe('practice follows the contract', () => {
  it('buying after a dividend earns nothing from it, and nobody collects twice', async () => {
    const c = PracticeCompany.example(), kabir = id(c, 'Kabir Anand'); await as(c, 'Devika Rao'); await c.declare(USD); await c.settle(1, true); await c.collect(2, [kabir]); await c.collect(2, [kabir]);
    expect((await as(c, 'Kabir Anand')).cash).toBe(960n * USD + 800n * USD); expect((await c.view()).holders.find((h) => h.address === kabir)!.shares).toBe(700);
  });
  it('refuses what the contract would turn into nothing, in words', async () => {
    const c = PracticeCompany.found('Tiny', 10, 'Jo', [{ name: 'Bo', address: '', shares: 4 }]); await expect(c.give([{ name: 'Al', address: '', shares: 7 }])).rejects.toThrow('Only 6 shares left'); await expect(c.showIssued()).rejects.toThrow('give someone away'); await expect(c.declare(100_000n * USD)).rejects.toThrow('That costs');
  });
  it('only the founder can do founder things', async () => { const c = PracticeCompany.example(); await as(c, 'Meera Nair'); await expect(c.declare(USD)).rejects.toThrow('Only the founder'); await expect(c.settle(1, true)).rejects.toThrow('Only the founder'); });
});

it('reads numbers the way people write them', () => {
  expect(readShares('10,000')).toBe(10_000); expect(readDollars('$1.20')).toBe(1_200_000n); expect(readDollars('.5')).toBe(500_000n); expect(readPercent('12.5%')).toBe(1250);
  for (const bad of ['', '-5', '1.5', 'lots', '0']) expect(() => readShares(bad)).toThrow(); for (const bad of ['', '0', '-1', '1.2.3', '1.1234567']) expect(() => readDollars(bad)).toThrow(); for (const bad of ['0', '101', 'x']) expect(() => readPercent(bad)).toThrow();
  expect(dollars(1_500_000_000n)).toBe('$1,500.00'); expect(dollars(1_234_567n)).toBe('$1.234567');
});

describe('the engraving', () => {
  const draw = (h: string) => { const p = plateFrom(h), o: [number, number] = [0, 0], all: number[] = []; for (let k = 0; k < 8; k++) for (let t = 0; t <= 1; t += 0.1) { tangle(p, k, 8, t, o); all.push(...o); } return all; };
  it('is the same for the same encrypted value and different for every other one', () => { const hs = example.holders.map((h) => h.handle), all = hs.map((h) => draw(h).join()); expect(new Set(all).size).toBe(hs.length); expect(draw(hs[0]).join()).toBe(all[0]); });
  it('stays inside its panel', () => { for (const h of example.holders) for (const x of draw(h.handle)) { expect(x).toBeGreaterThan(-0.12); expect(x).toBeLessThan(1.12); } });
});
