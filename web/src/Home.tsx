import { useEffect, useMemo, useState } from 'react';
import { count, day, PracticeCompany, type Company, type View } from './company';
import { Those } from './Companies';
import { Engraving } from './Engraving';
import { inkFor } from './engrave';
import example from './example.json';
import { here, netOf } from './nets';

const LOOKS = [{ id: 'public', label: 'Anyone' }, { id: 'investor', label: 'Meera, an investor' }, { id: 'founder', label: 'The founder' }, { id: 'auditor', label: 'The auditor' }] as const;
type Look = (typeof LOOKS)[number]['id'];

/** A real certificate. The total on it is public, and the two places that say how many are this owner's can be covered. */
function Paper() {
  const [open, setOpen] = useState(false);
  return (
    <figure className="paper">
      <div className={`cover${open ? ' is-open' : ''}`}>
        <img src="/img/certificate.webp" width="987" height="785" alt={`A share certificate of the Argonaut Oil and Mining Company from 1900, made out to Peter Stone. ${open ? 'It is for four thousand shares.' : 'The number of shares is covered.'}`} fetchPriority="high" />
        <i className="bar bar-a" aria-hidden="true" /><i className="bar bar-b" aria-hidden="true">Hidden</i>
      </div>
      <figcaption>
        <div className="switch" role="group" aria-label="Who is looking">
          <button type="button" aria-pressed={!open} onClick={() => setOpen(false)}>What everyone sees</button>
          <button type="button" aria-pressed={open} onClick={() => setOpen(true)}>What the owner sees</button>
        </div>
        <p aria-live="polite">{open ? 'Peter Stone can read it: four thousand shares.' : 'Everyone can see there are 600,000 shares. Nobody can see how many are Peter Stone\'s.'}</p>
      </figcaption>
    </figure>
  );
}

export function Home({ go }: { go: (to: string) => void }) {
  // The example is there at once. The moment the chain answers, the same list is the real company.
  const drawn = useMemo(() => PracticeCompany.example(), []), [company, setCompany] = useState<Company>(drawn), [look, setLook] = useState<Look>('public'), [view, setView] = useState<View | null>(null), [local, setLocal] = useState<boolean | null>(null);
  useEffect(() => { let on = true; void here.then(async (w) => {
    if (w !== 'local') { if (on) setLocal(false); return; }
    try { const { code, net } = await netOf('local'), real = new code.ChainCompany(net, code.readAddress(net.place.company!), net.session(null, null)); await real.view(); if (on) { setCompany(real); setLocal(true); } } catch { if (on) setLocal(false); }
  }); return () => { on = false; }; }, []);
  const meera = company.seats().find((s) => s.name === 'Meera Nair')!;
  useEffect(() => {
    let on = true; const load = () => company.view().then((v) => { if (on) setView(v); }, () => {});
    const seats = company.seats(); company.sit(look === 'public' ? 'public' : (look === 'investor' ? seats.find((s) => s.name === 'Meera Nair') : seats.find((s) => s.role === look))!.id);
    void load(); const off = company.onChange(() => void load()); return () => { on = false; off(); };
  }, [look, company]);
  if (!view) return null;
  const until = view.passes[0]?.until, start = () => go(`#/new/${local ? 'local' : 'testnet'}`), investor = () => go(local ? `#/local/${view.address}/${meera.id}` : `#/practice/${meera.id}`), said: Record<Look, string> = {
    public: 'Anyone can see who the owners are and that the shares add up to the total. The amounts stay hidden.',
    investor: 'Meera can read Meera\'s own number and nobody else\'s.',
    founder: 'The founder can read every number. A company has to know its owners.',
    auditor: `The founder let an auditor in${until ? ` until ${day(until)}` : ''}. Until then, the auditor can read every number.`,
  }, rows = [...view.holders.map((h) => ({ ...h, key: h.address as string, mine: h.address === view.me })), { ...view.unissued, key: 'rest', name: 'Not given out yet', serial: 0, mine: false }];
  return (
    <main className="front">
      <section className="hero">
        <div className="offer">
          <h1>Give people shares in your company without showing the world how many</h1>
          <p>On a blockchain, anyone can look up what everybody owns. Held hides the amounts, and anyone can still check that the shares add up.</p>
          <div className="row"><button type="button" className="btn btn-main" onClick={start}>Set up a company</button><button type="button" className="textbtn" onClick={investor}>See what an investor gets</button></div>
          <p className="trial">This is a trial on a test network. The money is not real, and these are not legal shares.</p>
        </div>
        <Paper />
      </section>

      <section className="register">
        <h2>The list of owners, seen by different people</h2>
        <fieldset className="looks"><legend>Show it as</legend>
          {LOOKS.map((l) => <label key={l.id}><input type="radio" name="look" checked={look === l.id} onChange={() => setLook(l.id)} /><span>{l.label}</span></label>)}
        </fieldset>
        <p className="lead" aria-live="polite">{said[look]}</p>
        <table>
          <thead><tr><th scope="col">Owner</th><th scope="col">Shares</th></tr></thead>
          <tbody>{rows.map((r, i) => <tr key={r.key} className={r.mine ? 'mine' : ''}><th scope="row">{r.name}</th><td><span className="chip"><Engraving handle={r.handle} text={r.shares === null ? null : count(r.shares)} ink={inkFor(r.serial)} delay={i * 60} fine={0.9} /></span><span className="amount">{r.shares === null ? 'Hidden' : count(r.shares)}</span></td></tr>)}</tbody>
          <tfoot><tr><th scope="row">Total</th><td><b>{count(view.total)}</b><span>{view.addsUp === false ? 'Does not add up' : 'Adds up. Anyone can check this.'}</span></td></tr></tfoot>
        </table>
        <p className="small">Marigold Looms is a made-up company. {local ? 'Its list is read live from the Held contract running on this computer.' : 'The patterns are drawn from amounts the Held contract really encrypted.'}</p>
      </section>

      <section className="pay">
        <img src="/img/dividend.webp" width="1415" height="628" alt="A dividend slip from the City of Birmingham, stamped Account credited, 1 October 1927" loading="lazy" />
        <div><h2>Pay everyone their part of the profit</h2><p>The founder sets the money aside once. Each owner collects their own part, and only the founder, or an auditor they let in, can also see how much it was. Anyone can check that the money was really there.</p></div>
      </section>

      <section className="ask-bank">
        <div><h2>Prove it to a bank without giving the number</h2><p>Your bank wants to know if you own at least 10 percent of the shares given out. Held checks, and shows the bank a yes or a no. The bank never learns how many shares you have.</p><button type="button" className="btn" onClick={investor}>Try it as Meera</button></div>
        <div className="answer"><p>Does Meera Nair own at least 10% of the shares given out by Marigold Looms?</p><Engraving handle={example.proof.answerHandle} text="Yes" ink={inkFor(3)} fine={1.2} /></div>
      </section>

      <section className="real">
        <h2>It runs on a public test network</h2>
        <p className="lead">Anyone can set up a company on BSC testnet, a public blockchain for trying things out. We set up Saltmarsh Cider there to test it. The money is not real, but the encryption is. Amounts are locked with the Zama Protocol before they leave your browser, and the contract adds, compares and pays without unlocking them.</p>
        <Those where="testnet" most={4} titled={false} />
        <div className="row"><button type="button" className="btn" onClick={start}>Set up yours</button><button type="button" className="btn btn-quiet" onClick={() => go('#/companies')}>See every company</button><button type="button" className="textbtn" onClick={() => go('#/testnet')}>Find mine with a wallet</button></div>
        {!local && <p>No wallet? <a href="#/new">Set one up as practice</a>.</p>}
      </section>
      <footer><p>The <a href="https://commons.wikimedia.org/wiki/File:Argonaut_Oil_%26_Mining_Co_stock_1900_and_rev_stamps.jpg">1900 certificate</a> and the <a href="https://commons.wikimedia.org/wiki/File:Birmingham_Corporation_5.5_Per_Cent_Redeemable_Stock_1941-1961_-_redeemed_certificate.jpg">1927 dividend slip</a> are real, in the public domain, and from Wikimedia Commons. Neither has anything to do with Held.</p></footer>
    </main>
  );
}
