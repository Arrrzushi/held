import { useEffect, useState } from 'react';
import type { ChainCompany, Net } from './chain';
import { PracticeCompany, type Company } from './company';
import { Desk } from './Desk';
import { Companies } from './Companies';
import { Home } from './Home';
import { here, netOf, type ChainCode } from './nets';
import { New } from './New';

const read = () => location.hash.replace(/^#\/?/, '').split('/').filter(Boolean), say = (e: unknown) => (e instanceof Error ? e.message : String(e));
const go = (to: string) => { location.hash = to; };
// Practice companies live as long as this tab does.
let example: PracticeCompany | null = null, mine: PracticeCompany | null = null;
const opened = new Map<string, ChainCompany>();

/** Awkward but believable data, for checking the layout. It is not in the built site. */
let worstCase: PracticeCompany | null = null;
const worst = () => (worstCase ??= PracticeCompany.found('Wiśniewski-Featherstonehaugh Brothers Cooperative Holdings', 1_000_000_000, 'Aleksandra Wiśniewska-Kowalczyk', [['Bo', 1], ['Maximilian Alexander von Hohenberg-Lichtenstein the Third', 999_000_000], ['木村 さくら', 12_345], ['bartholomew.fitzgerald@northwind-holdings.example', 7], ...Array.from({ length: 46 }, (_, i) => [`Person ${i + 5}`, 1_000 + i] as const)].map(([name, shares]) => ({ name: String(name), address: '', shares: Number(shares) }))));

export function App() {
  const [at, set] = useState(read);
  useEffect(() => { const f = () => { set(read()); scrollTo(0, 0); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  const [page, a, b] = at, [best, setBest] = useState<'local' | 'testnet'>('testnet'); useEffect(() => { void here.then(setBest); }, []);
  let body = <Home go={go} />;
  if (page === 'new' && (a === 'local' || a === 'testnet')) body = <ChainNew key={a} where={a} />;
  else if (page === 'new') body = <New chain={false} words="This is practice. It stays in this tab and disappears when you close it." make={async (name, total, founder, rows) => { mine = PracticeCompany.found(name, total, founder, rows); go('#/mine'); }} />;
  else if (page === 'companies') body = <Companies />;
  else if (page === 'practice') body = <Practice key="example" company={(example ??= PracticeCompany.example())} seat={a} />;
  else if (page === 'mine' && mine) body = <Practice key="mine" company={mine} />;
  else if (page === 'local' || page === 'testnet') body = <Chain key={page + (a ?? '')} where={page} address={a} seat={b} />;
  if (import.meta.env.DEV && page === 'worst') body = <Practice key="worst" company={worst()} />;
  return <><a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.querySelector('main')?.setAttribute('tabindex', '-1'); document.querySelector('main')?.focus(); }}>Skip to the page</a>
    <header className={at.length ? 'top' : 'top top-front'}><a className="mark" href="#/"><img src="/icon.svg" alt="" width="34" height="34" />Held</a><nav>{page !== 'companies' && <a href="#/companies">Companies</a>}{page !== 'new' && <a href={`#/new/${page === 'local' || page === 'testnet' ? page : best}`}>Set up a company</a>}</nav></header>{body}</>;
}

function Practice({ company, seat }: { company: PracticeCompany; seat?: string }) { useState(() => { if (seat && company.seats().some((s) => s.id === seat)) company.sit(seat); }); return <Desk company={company as Company} plain={say} />; }

const Stopped = ({ title, why }: { title: string; why: string }) => <main><section className="plainpage"><h1>{title}</h1><p className="error">{why}</p><p><a href="#/practice">Open the practice company instead</a></p></section></main>;

function Chain({ where, address, seat }: { where: 'local' | 'testnet'; address?: string; seat?: string }) {
  const [ready, setReady] = useState<{ code: ChainCode; net: Net } | null>(null), [company, setCompany] = useState<ChainCompany | null>(null), [error, setError] = useState('');
  useEffect(() => { let on = true; void (async () => {
    try {
      const r = await netOf(where); if (!on) return; setReady(r); const target = address === 'mine' ? undefined : address ?? r.net.place.company; if (!target) return;
      const key = `${where}${target.toLowerCase()}`; let c = opened.get(key);
      if (!c) { c = new r.code.ChainCompany(r.net, r.code.readAddress(target), r.net.session(null, null)); opened.set(key, c); }
      if (where === 'local' && seat) c.sit(r.code.readAddress(seat)); // a link made for one person
      if (on) setCompany(c);
    } catch (e) { if (on) setError(say(e)); }
  })(); return () => { on = false; }; }, [where, address, seat]);
  if (error) return <Stopped title={where === 'local' ? 'No chain on this computer' : 'Not on BSC testnet yet'} why={error} />;
  if (!ready || (!company && address !== 'mine' && (address || ready.net.place.company))) return <main><section className="plainpage"><p role="status">Opening the chain…</p></section></main>;
  if (!company) return <Lobby {...ready} />;
  return <>{where === 'testnet' && company.seats().length === 1 && <Connect {...ready} onDone={(c) => { opened.set(`testnet${company.address.toLowerCase()}`, c); setCompany(c); }} address={company.address} seat={seat} />}<Desk company={company} plain={ready.code.plain} link={where === 'testnet' ? ready.code.txLink : undefined} contract={where === 'testnet' ? ready.code.addressLink(company.address) : undefined} /></>;
}

function Connect({ code, net, address, seat, onDone }: { seat?: string; code: ChainCode; net: Net; address: ChainCompany['address']; onDone: (c: ChainCompany) => void }) {
  const [error, setError] = useState('');
  return <section className="connect"><p>{seat ? `This link was made for the wallet ${seat.slice(0, 6)}…${seat.slice(-4)}. Connect it to open your certificate.` : 'Are you the founder, an investor or the auditor?'}</p><button type="button" className="btn btn-quiet" onClick={() => void net.connect().then((s) => onDone(new code.ChainCompany(net, address, s))).catch((e) => setError(code.plain(e)))}>Connect my wallet</button><a href="#/testnet/mine">Find another company</a>{error && <p className="error" role="alert">{error}</p>}</section>;
}

/** BSC testnet without a company picked: find yours, look one up, or set one up. */
function Lobby({ code, net }: { code: ChainCode; net: Net }) {
  const [list, setList] = useState<Awaited<ReturnType<Net['mine']>> | null>(null), [look, setLook] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const find = async () => { setBusy(true); setError(''); try { const s = await net.connect(); setList(await net.mine(s.me!)); } catch (e) { setError(code.plain(e)); } finally { setBusy(false); } };
  return <main><section className="plainpage"><h1>Held on BSC testnet</h1><p className="lead">Real encryption, test money. Looking at a company needs no wallet. Acting in one does.</p>
    <form className="slip" onSubmit={(e) => { e.preventDefault(); try { go(`#/testnet/${code.readAddress(look)}`); } catch (x) { setError(say(x)); } }}><div className="field"><label htmlFor="look">Company address</label><input id="look" value={look} placeholder="0x…" onChange={(e) => setLook(e.target.value)} /></div><button className="btn">Look at this company</button></form>
    <div className="row"><button type="button" className="btn" disabled={busy} onClick={() => void find()}>{busy ? 'Looking…' : 'Find my companies'}</button><button type="button" className="btn btn-quiet" onClick={() => go('#/new/testnet')}>Set up a new one</button></div>
    {list && (list.length ? <ul className="found">{list.map((c) => <li key={c.address}><a href={`#/testnet/${c.address}`}>{c.name}</a>, {c.founder ? 'you are the founder' : 'you hold shares'}</li>)}</ul> : <p>This wallet has no company and no shares yet.</p>)}
    {error && <p className="error" role="alert">{error}</p>}</section></main>;
}

function ChainNew({ where }: { where: 'local' | 'testnet' }) {
  const [error, setError] = useState(''), [net, setNet] = useState<Net | null>(null), local = where === 'local';
  useEffect(() => { void netOf(where).then((r) => setNet(r.net)).catch((e) => setError(say(e))); }, [where]);
  if (error) return <Stopped title={local ? 'No chain on this computer' : 'Not on BSC testnet yet'} why={error} />;
  const known = Object.entries(local ? net?.names ?? {} : {}).map(([id, name]) => ({ id, name }));
  return <New key={where} chain={!local} known={known} words={local ? 'This goes on the chain on this computer. Amounts are encrypted before they leave this page, and the company is still here next time you start Held.' : 'This goes on BSC testnet. Your wallet asks three times: twice to send, once to prove it is yours. Amounts are encrypted before they leave this page.'} make={async (name, total, founder, rows, step) => {
    const { code, net } = await netOf(where);
    try {
      step(local ? 'Printing the certificates…' : 'Confirm in your wallet…'); const s = local ? net.as(await net.person(founder)) : await net.connect();
      const people = local ? await Promise.all(rows.map(async (r) => ({ ...r, address: r.address || (await net.person(r.name)) }))) : rows;
      const a = await net.found(s, name, total, people), c = new code.ChainCompany(net, a, s); opened.set(`${where}${a.toLowerCase()}`, c); go(`#/${where}/${a}${local ? `/${s.me}` : ''}`);
    } catch (e) { throw new Error(code.plain(e)); }
  }} />;
}
