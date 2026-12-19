import { useEffect, useState } from 'react';
import { count, plural } from './company';
import { Engraving } from './Engraving';
import { inkFor } from './engrave';
import { here, netOf, type Where } from './nets';

type Row = Awaited<ReturnType<Awaited<ReturnType<typeof netOf>>['net']['all']>>[number];
const TITLE: Record<Where, string> = { testnet: 'On BSC testnet', local: 'On the chain on this computer' };

/** Every company there is, read from the registry contract each time. Nobody keeps this list. */
export function Companies() {
  const [near, setNear] = useState<Where | null>(null); useEffect(() => { void here.then(setNear); }, []);
  return <main className="companies"><h1>Companies</h1><p className="lead">Read from the contract just now. You can open any of them and check that the shares add up.</p>{near === 'local' && <Those where="local" />}<Those where="testnet" /></main>;
}

export function Those({ where, most, titled = true }: { where: Where; most?: number; titled?: boolean }) {
  const [rows, setRows] = useState<Row[] | null>(null), [bad, setBad] = useState(''), [tries, setTries] = useState(0);
  useEffect(() => { let on = true; setBad(''); const load = () => netOf(where).then(({ net }) => net.all(most)).then((r) => { if (on) setRows(r); }, () => { if (on) setBad('The chain did not answer.'); }); void load(); const t = setInterval(load, where === 'local' ? 5_000 : 30_000); return () => { on = false; clearInterval(t); }; }, [where, tries, most]);
  return <section className="who those">{titled && <h2>{TITLE[where]}</h2>}
    {!rows ? (bad ? <p className="error">{bad} <button type="button" className="textbtn" onClick={() => setTries(tries + 1)}>Try again</button></p> : <p role="status">Reading the registry…</p>)
      : !rows.length ? <p>No companies yet. <a href={`#/new/${where}`}>Set up the first one</a>.</p>
        : <dl>{rows.map((r, i) => <div key={r.address}><dd className="chip"><Engraving handle={r.handle} text={null} ink={inkFor(i + 1)} /></dd><dt><a href={`#/${where}/${r.address}`}>{r.name}</a></dt><dd>{count(r.total)} shares, {plural(r.holders, 'holder')}, {r.dividends ? plural(r.dividends, 'dividend') : 'no dividends yet'}. Every amount hidden.{where === 'testnet' && <> <a href={`https://testnet.bscscan.com/address/${r.address}`} target="_blank" rel="noreferrer">See it on BscScan</a></>}</dd></div>)}</dl>}
  </section>;
}
