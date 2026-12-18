import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { zeroAddress, zeroHash, type Hex } from 'viem';
import { addr, as, company, DAY, everyHandle, networkHelpers, pub, USD, viem, fhevm, type Wallet, type World } from './helpers.ts';

const DONE = 1, REFUSED = 2, CANCELLED = 3;

describe('Held', () => {
  let w: World;
  const sharesOf = (...p: Wallet[]) => Promise.all(p.map((x) => w.shares(x)));

  describe('setting up and giving shares', () => {
    beforeEach(async () => { w = await company(); });

    it('gives shares, numbers the certificates, and the public bit says it adds up', async () => {
      await w.give([[w.ana, 1250n], [w.ben, 400n]]);
      assert.deepEqual(await sharesOf(w.ana, w.ben), [1250n, 400n]);
      assert.deepEqual([await w.held.read.serial([addr(w.ana)]), await w.held.read.serial([addr(w.ben)])], [1n, 2n]);
      assert.equal(await w.openBit(await w.held.read.addsUp()), true);
    });
    it('the founder cannot give out more than the fixed total, and nothing on the outside shows the attempt', async () => {
      await w.give([[w.ana, 9_000n]]);
      const good = await pub.waitForTransactionReceipt({ hash: await w.give([[w.ben, 1_000n]]) });
      const bad = await pub.waitForTransactionReceipt({ hash: await w.give([[w.chi, 5_000n]]) });
      assert.deepEqual(await sharesOf(w.ana, w.ben, w.chi), [9_000n, 1_000n, 0n]);
      assert.equal(good.status, 'success'); assert.equal(bad.status, 'success');
      assert.deepEqual(good.logs.map((l: any) => l.topics[0]), bad.logs.map((l: any) => l.topics[0]));
      assert.equal(await w.openBit(await w.held.read.addsUp()), true);
    });
    it('the largest number that fits does not wrap around', async () => {
      await w.give([[w.ana, 2n ** 64n - 1n]]); await w.give([[w.ana, 10n]]); await w.give([[w.ana, 2n ** 64n - 5n]]);
      assert.equal(await w.shares(w.ana), 10n); assert.equal(await w.openBit(await w.held.read.addsUp()), true);
    });
    it('only the founder gives shares, and only once can a company be set up', async () => {
      await assert.rejects(w.held.write.give([[addr(w.outsider)], ...(await w.seal(w.outsider, [5n]))], as(w.outsider)), /OnlyFounder/);
      await assert.rejects(w.held.write.setUp([addr(w.outsider), 'Mine now', 5n, w.money.address], as(w.outsider)), /AlreadySetUp/);
      const template = await viem.getContractAt('Held', await w.registry.read.template());
      await assert.rejects(template.write.setUp([addr(w.outsider), 'Mine now', 5n, w.money.address], as(w.outsider)), /AlreadySetUp/);
    });
    it('refuses setups that could not work', async () => {
      for (const [n, t] of [['', 10n], ['x'.repeat(61), 10n], ['Fine', 0n], ['Fine', 10n ** 9n + 1n]] as const) await assert.rejects(w.registry.write.found([n, t]), /BadSetup/);
      await assert.rejects(w.held.write.give([[zeroAddress], ...(await w.seal(w.founder, [5n]))], as(w.founder)), /BadAddress/);
    });
    it('two companies do not share anything', async () => {
      await w.give([[w.ana, 100n]]); await w.registry.write.found(['Other', 50n], as(w.ben));
      const other = await viem.getContractAt('Held', await w.registry.read.companies([1n]));
      assert.equal(await other.read.name(), 'Other'); assert.equal((await other.read.register())[0].length, 0);
      await assert.rejects(other.write.give([[addr(w.ana)], ...(await w.seal(w.founder, [5n]))], as(w.founder)), /OnlyFounder/);
    });
  });

  describe('transfers', () => {
    beforeEach(async () => { w = await company(); await w.give([[w.ana, 1_000n], [w.ben, 500n]]); });

    it('move only after the founder agrees', async () => {
      const id = await w.ask(w.ana, w.chi, 300n); assert.equal(await w.shares(w.ana), 1_000n);
      await assert.rejects(w.held.write.settle([id, true], as(w.ana)), /OnlyFounder/);
      await w.held.write.settle([id, true], as(w.founder));
      assert.deepEqual(await sharesOf(w.ana, w.chi), [700n, 300n]);
      assert.equal((await w.held.read.requests())[0].status, DONE);
      await assert.rejects(w.held.write.settle([id, true], as(w.founder)), /AlreadySettled/);
    });
    it('can be refused or cancelled, and then never happen', async () => {
      const a = await w.ask(w.ana, w.chi, 300n), b = await w.ask(w.ana, w.chi, 300n);
      await w.held.write.settle([a, false], as(w.founder));
      await assert.rejects(w.held.write.cancelTransfer([b], as(w.ben)), /OnlyHolder/); await w.held.write.cancelTransfer([b], as(w.ana));
      assert.deepEqual((await w.held.read.requests()).map((r: any) => r.status), [REFUSED, CANCELLED]);
      await assert.rejects(w.held.write.settle([b, true], as(w.founder)), /AlreadySettled/); assert.equal(await w.shares(w.ana), 1_000n);
    });
    it('asking for more than you have moves nothing, and looks exactly like a normal transfer', async () => {
      await w.move(w.ana, w.chi, 1n); // the first one also opens a certificate, so compare the next two
      const a = await w.ask(w.ana, w.chi, 300n), ok = await pub.waitForTransactionReceipt({ hash: await w.held.write.settle([a, true], as(w.founder)) });
      const b = await w.ask(w.ana, w.chi, 99_999n), no = await pub.waitForTransactionReceipt({ hash: await w.held.write.settle([b, true], as(w.founder)) });
      assert.deepEqual(await sharesOf(w.ana, w.chi), [699n, 301n]);
      assert.deepEqual(ok.logs.map((l: any) => [l.address, l.topics[0], l.data.length]), no.logs.map((l: any) => [l.address, l.topics[0], l.data.length]));
      assert.equal(await w.read((await w.held.read.requests())[2].moved, w.ana), 0n);
    });
    it('the token\'s own transfer calls cannot sidestep the founder', async () => {
      const [h, p] = await w.seal1(w.ana, 100n), bal = await w.held.read.confidentialBalanceOf([addr(w.ana)]);
      await assert.rejects(w.held.write.confidentialTransfer([addr(w.chi), h, p], as(w.ana)), /NeedsApproval/);
      await assert.rejects(w.held.write.confidentialTransfer([addr(w.chi), bal], as(w.ana)), /NeedsApproval/);
      await w.held.write.setOperator([addr(w.outsider), 2 ** 47], as(w.ana));
      const [h2, p2] = await w.seal1(w.outsider, 100n);
      await assert.rejects(w.held.write.confidentialTransferFrom([addr(w.ana), addr(w.outsider), h2, p2], as(w.outsider)), /NeedsApproval/);
      await assert.rejects(w.held.write.confidentialTransferAndCall([addr(w.chi), h, p, '0x'], as(w.ana)), /NeedsApproval/);
    });
    it('selling everything keeps you on the list, so leaving is not visible', async () => {
      await w.move(w.ana, w.ben, 1_000n); const [holders] = await w.held.read.register();
      assert.equal(holders.length, 2); assert.equal(await w.shares(w.ana), 0n);
    });
  });

  describe('dividends', () => {
    beforeEach(async () => { w = await company(); await w.give([[w.ana, 1_250n], [w.ben, 333n], [w.chi, 1n]]); });

    it('cost exactly rate times shares held, pay to the cent, and leave nothing behind', async () => {
      const rate = 1_234_567n, before = await w.cash(addr(w.founder)), id = await w.declare(rate);
      assert.equal(before - (await w.cash(addr(w.founder))), rate * 1_584n);
      await w.collect(id, [w.ana, w.ben, w.chi], w.founder);
      assert.deepEqual(await Promise.all([w.ana, w.ben, w.chi].map((p) => w.cash(addr(p)))), [rate * 1250n, rate * 333n, rate]);
      assert.equal(await w.cash(w.held.address), 0n); assert.equal(await w.openBit((await w.held.read.dividends())[0].funded), true);
    });
    it('buying after the dividend earns nothing, selling after it loses nothing', async () => {
      const id = await w.declare(USD); await w.move(w.ana, w.ben, 1_250n); await w.move(w.ana, w.outsider, 0n);
      await w.collect(id, [w.ana, w.ben], w.founder);
      assert.equal(await w.cash(addr(w.ana)), 1_250n * USD); assert.equal(await w.cash(addr(w.ben)), 333n * USD);
      await assert.rejects(w.collect(id, [w.outsider]), /NotOnTheList/);
    });
    it('shares given after the dividend do not count, and the next dividend sees them', async () => {
      const a = await w.declare(USD); await w.give([[w.ana, 750n]]); const b = await w.declare(2n * USD);
      await w.collect(a, [w.ana]); assert.equal(await w.cash(addr(w.ana)), 1_250n * USD);
      await w.collect(b, [w.ana]); assert.equal(await w.cash(addr(w.ana)), (1_250n + 4_000n) * USD);
    });
    it('a transfer asked before and settled after belongs to the seller', async () => {
      const t = await w.ask(w.ana, w.ben, 1_250n), id = await w.declare(USD); await w.held.write.settle([t, true], as(w.founder));
      await w.collect(id, [w.ana, w.ben], w.founder); assert.equal(await w.cash(addr(w.ana)), 1_250n * USD); assert.equal(await w.cash(addr(w.ben)), 333n * USD);
    });
    it('cannot be collected twice, alone, in a batch, or by naming yourself many times', async () => {
      const id = await w.declare(USD); await w.collect(id, [w.ana, w.ana, w.ana]); await w.collect(id, [w.ana]); await w.collect(id, [w.ana, w.ben], w.outsider);
      assert.equal(await w.cash(addr(w.ana)), 1_250n * USD); assert.equal(await w.cash(addr(w.ben)), 333n * USD);
      assert.equal((await w.held.read.dividends())[0].paid, 2);
    });
    it('a stranger who sends the payment does not get or see the money', async () => {
      const id = await w.declare(USD); await w.collect(id, [w.ana], w.outsider);
      assert.equal(await w.cash(addr(w.outsider)), 0n); assert.equal(await w.cash(addr(w.ana)), 1_250n * USD);
      await w.cannot(await w.held.read.payoutOf([id, addr(w.ana)]), w.outsider);
    });
    it('if the founder cannot cover it, no one is paid, nothing is taken, and the public bit says no', async () => {
      const before = await w.cash(addr(w.founder)), id = await w.declare(1_000_000n * USD);
      assert.equal(await w.openBit((await w.held.read.dividends())[0].funded), false);
      await w.collect(id, [w.ana, w.ben, w.chi], w.founder);
      assert.equal(await w.cash(addr(w.ana)), 0n); assert.equal(await w.cash(addr(w.founder)), before);
      const next = await w.declare(USD); await w.collect(next, [w.ana]); assert.equal(await w.cash(addr(w.ana)), 1_250n * USD);
    });
    it('a huge rate is capped instead of wrapping into a cheap promise', async () => {
      await w.declare(2n ** 64n - 1n); const [d] = await w.held.read.dividends();
      assert.equal(await w.truth(d.cost), ((2n ** 64n - 1n) / 10_000n) * 1_584n); assert.equal(await w.openBit(d.funded), false);
    });
    it('two unpaid dividends cannot eat into each other, and extra money goes back to the founder', async () => {
      const a = await w.declare(USD), b = await w.declare(3n * USD), start = await w.cash(addr(w.founder));
      await w.money.write.take([w.held.address, 500n * USD]); await w.collect(a, [w.ana]);
      await assert.rejects(w.held.write.returnExtra([], as(w.ana)), /OnlyFounder/);
      await w.held.write.returnExtra([], as(w.founder)); assert.equal(await w.cash(addr(w.founder)), start + 500n * USD);
      await w.held.write.returnExtra([], as(w.founder)); assert.equal(await w.cash(addr(w.founder)), start + 500n * USD);
      await w.collect(a, [w.ben, w.chi]); await w.collect(b, [w.ana, w.ben, w.chi]); assert.equal(await w.cash(w.held.address), 0n);
      assert.equal(await w.cash(addr(w.ana)), 5_000n * USD);
    });
    it('needs holders, and a dividend that does not exist cannot be collected', async () => {
      const empty = await company(); await assert.rejects(empty.declare(USD), /BadList/);
      await assert.rejects(w.collect(1n, [w.ana]), /NoSuchThing/); await assert.rejects(w.collect(0n, [w.ana]), /NoSuchThing/);
    });
  });

  describe('proving a fact without the number', () => {
    beforeEach(async () => { w = await company(); await w.give([[w.ana, 100n], [w.ben, 1_900n]]); });
    const prove = async (who: Wallet, reader: Wallet, atLeast: bigint) => { await w.held.write.prove([addr(reader), ...(await w.seal1(who, atLeast))], as(who)); return (await w.held.read.proofs()).at(-1); };

    it('is exact at the edge, counting only shares in investors\' hands', async () => {
      assert.equal(await w.readBool((await prove(w.ana, w.bank, 500n)).answer, w.bank), true); // 100 of 2,000 is exactly 5%
      assert.equal(await w.readBool((await prove(w.ana, w.bank, 501n)).answer, w.bank), false);
    });
    it('shows the question and answer to the chosen reader only, not even to the founder', async () => {
      const p = await prove(w.ana, w.bank, 500n); assert.equal(await w.read(p.atLeast, w.bank), 500n); assert.equal(await w.readBool(p.answer, w.ana), true);
      for (const x of [w.founder, w.ben, w.outsider]) { await assert.rejects(w.readBool(p.answer, x)); await w.cannot(p.atLeast, x); }
      await w.allow(BigInt(await networkHelpers.time.latest()) + BigInt(DAY)); await w.cannot(p.atLeast, w.auditor, addr(w.founder));
    });
    it('does not give the reader the holding itself', async () => { await prove(w.ana, w.bank, 500n); await w.cannot(await w.held.read.confidentialBalanceOf([addr(w.ana)]), w.bank); });
    it('someone with nothing owns at least nothing of nothing, and that is a no', async () => {
      const e = await company(); await e.give([[e.ana, 0n]]);
      await e.held.write.prove([addr(e.bank), ...(await e.seal1(e.ana, 0n))], as(e.ana)); assert.equal(await e.readBool((await e.held.read.proofs())[0].answer, e.bank), false);
    });
    it('only holders can make one, and not to themselves', async () => {
      await assert.rejects(prove(w.outsider, w.bank, 1n), /OnlyHolder/); await assert.rejects(prove(w.ana, w.ana, 1n), /BadAddress/);
    });
  });

  describe('the auditor', () => {
    beforeEach(async () => { w = await company(); await w.give([[w.ana, 100n], [w.ben, 1_900n]]); });
    const soon = async (s: number) => BigInt(await networkHelpers.time.latest()) + BigInt(s);

    it('sees the register only while the founder allows it, and not after it runs out', async () => {
      const h = await w.held.read.confidentialBalanceOf([addr(w.ana)]);
      await w.cannot(h, w.auditor); await w.cannot(h, w.auditor, addr(w.founder));
      await w.allow(await soon(DAY)); assert.equal(await w.read(h, w.auditor, addr(w.founder)), 100n);
      await networkHelpers.time.increase(DAY + 1); await w.cannot(h, w.auditor, addr(w.founder));
    });
    it('can be removed early', async () => {
      const h = await w.held.read.confidentialBalanceOf([addr(w.ben)]);
      await w.allow(await soon(DAY)); assert.equal(await w.read(h, w.auditor, addr(w.founder)), 1_900n);
      await w.revoke(); await w.cannot(h, w.auditor, addr(w.founder));
    });
    it('sees dividends and transfers too, and only of this company', async () => {
      await w.allow(await soon(DAY)); const id = await w.declare(USD); await w.collect(id, [w.ana]); await w.ask(w.ana, w.ben, 7n); const f = addr(w.founder);
      assert.equal(await w.read((await w.held.read.dividends())[0].rate, w.auditor, f), USD); assert.equal(await w.read(await w.held.read.payoutOf([id, addr(w.ana)]), w.auditor, f), 100n * USD);
      assert.equal(await w.read((await w.held.read.requests())[0].amount, w.auditor, f), 7n);
      const mine = await w.money.read.confidentialBalanceOf([f]);
      await assert.rejects(fhevm.helpers.decryptUint64({ euint64: mine, contractAddress: w.money.address, userAddress: addr(w.auditor), options: { delegatorAddress: f } }));
    });
    it('a holder cannot hand the register to anyone', async () => {
      await (w.ana as any).writeContract({ address: w.acl, abi: (await import('./helpers.ts')).ACL, functionName: 'delegateForUserDecryption', args: [addr(w.outsider), w.held.address, await soon(DAY)] });
      await w.cannot(await w.held.read.confidentialBalanceOf([addr(w.ben)]), w.outsider, addr(w.ana));
    });
  });

  describe('the attacker, who reads everything the chain shows', () => {
    it('finds only the public bits open after a full year of company life', async () => {
      w = await company(); await w.give([[w.ana, 1_000n], [w.ben, 500n], [w.chi, 250n]]);
      const id = await w.declare(USD); await w.collect(id, [w.ana, w.ben], w.founder); await w.move(w.ana, w.ben, 10n); await w.move(w.ana, w.ben, 99_999n);
      await w.held.write.prove([addr(w.bank), ...(await w.seal1(w.ana, 500n))], as(w.ana)); await w.declare(10n ** 9n * USD); await w.held.write.returnExtra([], as(w.founder));
      const all = await everyHandle(w), open: Hex[] = []; for (const h of all) if (await w.isOpen(h)) open.push(h);
      const bits = new Set([await w.held.read.addsUp(), ...(await w.held.read.dividends()).map((d: any) => d.funded)]);
      assert.deepEqual(new Set(open), bits); assert.ok(all.size > 30, `${all.size} handles checked`);
    });
    it('cannot read any number that belongs to someone else, as a stranger or as another investor', async () => {
      w = await company(); await w.give([[w.ana, 1_000n], [w.ben, 500n]]); const id = await w.declare(USD); await w.collect(id, [w.ana]); const t = await w.ask(w.ana, w.chi, 5n);
      const [, [ana], unissued] = await w.held.read.register(), [d] = await w.held.read.dividends(), r = (await w.held.read.requests())[Number(t) - 1];
      for (const h of [ana, unissued, d.rate, d.cost, r.amount, await w.held.read.payoutOf([id, addr(w.ana)]), await w.held.read.sharesAt([id, addr(w.ana)]), await w.held.read.confidentialTotalSupply()]) for (const x of [w.outsider, w.ben]) await w.cannot(h, x);
      assert.equal(await w.read(ana, w.ana), 1_000n); assert.equal(await w.read(ana, w.founder), 1_000n);
    });
    it('cannot feed in someone else\'s encrypted number, or replay a holder\'s sealed input', async () => {
      w = await company(); await w.give([[w.ana, 1_000n], [w.ben, 500n]]); const bens = await w.held.read.confidentialBalanceOf([addr(w.ben)]);
      await assert.rejects(w.held.write.askTransfer([addr(w.chi), bens, '0x'], as(w.ana)));
      const [h, p] = await w.seal1(w.ben, 5n); await assert.rejects(w.held.write.askTransfer([addr(w.chi), h, p], as(w.ana)));
      await assert.rejects(w.held.write.requestDiscloseEncryptedAmount([bens], as(w.ana)), /Unauthorized/);
    });
    it('learns nothing from a company with one investor, and the founder cannot show a total that would tell', async () => {
      w = await company(); await w.give([[w.ana, 4_321n]]); assert.equal(await w.held.read.issued(), zeroHash);
      await assert.rejects(w.held.write.showIssued([], as(w.founder)), /CrowdTooSmall/);
      const id = await w.declare(USD); await w.collect(id, [w.ana]); const all = await everyHandle(w);
      const numbers: Hex[] = []; for (const h of all) if (await w.isOpen(h)) numbers.push(h);
      assert.deepEqual(numbers.map((h) => Number(BigInt(h) >> 8n & 0xffn)), numbers.map(() => 0), 'only yes or no values are open'); // handle byte 30 is the type, 0 is a bool
    });
    it('cannot subtract two public totals to find one person', async () => {
      w = await company(); await w.give([[w.ana, 100n], [w.ben, 200n], [w.chi, 300n]]); await w.held.write.showIssued([], as(w.founder));
      assert.equal(await fhevm.helpers.decryptPublicUint64({ euint64: await w.held.read.issued() }), 600n);
      await w.give([[w.ana, 50n]]); await w.give([[w.ana, 50n]]); await w.give([[w.ana, 50n], [w.ben, 5n]]); await assert.rejects(w.held.write.showIssued([], as(w.founder)), /CrowdTooSmall/);
      await w.give([[w.bank, 1n]]); await w.held.write.showIssued([], as(w.founder)); assert.equal(await fhevm.helpers.decryptPublicUint64({ euint64: await w.held.read.issued() }), 756n);
      await assert.rejects(w.held.write.showIssued([], as(w.ana)), /OnlyFounder/);
    });
  });

  it('random company life matches a plain notebook', async () => {
    w = await company(5_000n); const P = [w.ana, w.ben, w.chi, w.bank], book = new Map(P.map((p) => [p, 0n])), due = new Map(P.map((p) => [p, 0n])); let left = 5_000n, seed = 11;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n; const divs: bigint[] = [];
    await w.give(P.map((p) => [p, 100n])); for (const p of P) { book.set(p, 100n); left -= 100n; }
    for (let k = 0; k < 24; k++) {
      const a = P[rnd(4)], b = P[(P.indexOf(a) + 1 + rnd(3)) % 4], n = BigInt(rnd(900));
      if (k % 3 === 0) { await w.give([[a, n]]); if (n <= left) { left -= n; book.set(a, book.get(a)! + n); } }
      else if (k % 3 === 1) { await w.move(a, b, n); if (n <= book.get(a)!) { book.set(a, book.get(a)! - n); book.set(b, book.get(b)! + n); } }
      else { const rate = BigInt(1 + rnd(5_000_000)); divs.push(await w.declare(rate)); for (const p of P) due.set(p, due.get(p)! + rate * book.get(p)!); if (rnd(2)) await w.collect(divs.at(-1)!, [a], w.outsider); }
    }
    for (const id of divs) await w.collect(id, P, w.outsider);
    for (const p of P) { assert.equal(await w.shares(p), book.get(p)); assert.equal(await w.cash(addr(p)), due.get(p)); }
    assert.equal(await w.cash(w.held.address), 0n); assert.equal(await w.openBit(await w.held.read.addsUp()), true);
  });

  it('a full company of 50 holders fits the BSC testnet limits', async () => {
    w = await company(1_000_000n); const many = Array.from({ length: 50 }, (_, i) => ({ account: { address: `0x${(i + 4096).toString(16).padStart(40, '0')}` } }) as Wallet);
    const cost: Record<string, [number, number, bigint]> = {};
    const note = async (what: string, hash: Hex) => { const c = await fhevm.computeTransactionHCU(hash), r = await pub.waitForTransactionReceipt({ hash }); cost[what] = [c.globalHCU, c.maxHCUDepth, r.gasUsed]; assert.ok(c.globalHCU <= 20_000_000 && c.maxHCUDepth <= 5_000_000, `${what} uses ${c.globalHCU} and ${c.maxHCUDepth}`); };
    for (let i = 0; i < 50; i += 10) await note('give to 10', await w.give(many.slice(i, i + 10).map((m) => [m, 100n])));
    await assert.rejects(w.give([[w.ana, 1n]]), /TooManyHolders/);
    await note('declare', await w.held.write.declareDividend(await w.seal1(w.founder, USD), as(w.founder)));
    for (let i = 0; i < 50; i += 10) await note('pay 10', await w.collect(1n, many.slice(i, i + 10), w.founder));
    assert.equal(await w.cash(w.held.address), 0n); console.log('      compute used (total, depth, gas):', cost);
  });
});
