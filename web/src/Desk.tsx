import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { count, day, dollars, percent, plural, readDollars, readPercent, readShares, type Company, type Dividend, type Proof, type Share, type View } from './company';
import { Engraving } from './Engraving';
import { inkFor } from './engrave';
import { Field, Slip, type Act } from './forms';
import { Certificate, Sheet, Sum } from './Sheet';

const PLACE = { practice: () => 'Practice. It runs in this tab. No chain, and nothing here is encrypted.', local: (b) => `Live on the chain on this computer, block ${b}. Every amount is encrypted.`, testnet: (b) => `Live on BSC testnet, block ${b}. Every amount is encrypted.` } satisfies Record<Company['kind'], (block: string) => string>;
type Say = { text: string; link?: string } | null;

export function Desk({ company, plain, link, contract }: { company: Company; plain: (e: unknown) => string; link?: (hash: string) => string; contract?: string }) {
  const [view, setView] = useState<View | null>(null), [say, setSay] = useState<Say>(null), [error, setError] = useState(''), [stuck, setStuck] = useState(''), [busy, setBusy] = useState(false), turn = useRef(0);
  const load = useCallback(async () => { const t = ++turn.current; try { const v = await company.view(); if (t === turn.current) { setView(v); setStuck(''); } } catch (e) { if (t === turn.current) setStuck(plain(e)); } }, [company]);
  useEffect(() => { void load(); return company.onChange(() => void load()); }, [company, load]);
  useEffect(() => { if (!say) return; const t = setTimeout(() => setSay(null), 7000); return () => clearTimeout(t); }, [say]);
  const act: Act = async (done, run) => { try { const hash = await run(); await load(); setSay({ text: done, link: hash && link ? link(hash) : undefined }); return true; } catch (e) { throw new Error(plain(e)); } };
  const quick = (done: string, run: () => Promise<string | null>) => { setError(''); setBusy(true); void act(done, run).catch((e: Error) => setError(e.message)).finally(() => setBusy(false)); };
  if (stuck && !view) return <main><section className="plainpage"><h1>This page could not open</h1><p className="error">{stuck}</p><p><a href="#/practice">Open the practice company</a></p></section></main>;
  if (!view) return <main><section className="plainpage"><p role="status">Fetching the register…</p></section></main>;
  const seats = company.seats(), you = view.me ? company.nameOf(view.me) : '';
  const heading = { public: view.name, founder: view.name, investor: '', auditor: `The register of ${view.name}`, reader: `Shown to ${you}` }[view.role];
  return (
    <main className="desk" aria-busy={busy}>
      <section className="seatbar">
        <p className={`place place-${company.kind}`}>{PLACE[company.kind](count(view.block ?? 0))}{contract && <> <a href={contract} target="_blank" rel="noreferrer">See the contract on BscScan</a></>}</p>
        <div className="seatpick"><label htmlFor="seat">You are</label>
          <select id="seat" value={company.seat()} onChange={(e) => { setSay(null); setError(''); setView(shut(view)); company.sit(e.target.value); }}>
            {seats.map((s) => <option key={s.id} value={s.id}>{s.role === 'public' || s.name === 'You' ? s.name : `${s.name}, ${{ founder: 'the founder', investor: 'an investor', auditor: 'the auditor', reader: 'a bank' }[s.role]}`}</option>)}
          </select></div>
      </section>
      {(error || stuck) && <p className="error" role="alert">{error || stuck}</p>}
      {view.sealed && <section className="sign"><h2>Your numbers are sealed</h2><p>Sign once to prove this wallet is yours. It costs nothing and sends nothing.</p><button type="button" className="btn" onClick={() => void company.open().catch((e) => setError(plain(e)))}>Open my numbers</button></section>}
      {heading && <h1>{heading}</h1>}
      {view.role === 'founder' && <Founder {...{ view, company, act, quick }} />}
      {view.role === 'investor' && <Investor {...{ view, company, act, quick }} />}
      {view.role === 'auditor' && <Auditor {...{ view, company }} />}
      {view.role === 'reader' && <section className="reader"><p className="lead">Someone chose to show you an answer. You get the question and a yes or a no, and never the number behind it.</p><Proofs view={view} company={company} /></section>}
      {view.role === 'public' && <Public {...{ view, company }} />}
      <div className="toast" role="status" aria-live="polite" data-on={!!say}>{say && <>{say.text}{say.link && <> <a href={say.link} target="_blank" rel="noreferrer">See the transaction</a></>}</>}</div>
    </main>
  );
}

/** Changing seats seals everything at once, before the next person's numbers are fetched. */
const shut = (v: View): View => ({ ...v, me: null, role: 'public', cash: null, sealed: false, passes: [], holders: v.holders.map((h) => ({ ...h, shares: null })), unissued: { ...v.unissued, shares: null }, requests: [], proofs: [], dividends: v.dividends.map((d) => ({ ...d, rate: null, cost: null, lines: d.lines.map((l) => ({ ...l, amount: null })) })) });

type Part = { view: View; company: Company; act: Act; quick: (done: string, run: () => Promise<string | null>) => void };
/** Only a public chain needs an address typed in. Everywhere else a name is enough. */
const onChain = (c: Company) => c.kind === 'testnet';
const knownTo = (c: Company) => (c.people?.() ?? c.seats().filter((s) => s.id !== 'public' && s.name !== 'You')).filter((s) => s.id !== c.seat());
const blank = (): Share & { text: string } => ({ name: '', address: '', shares: 0, text: '' });

/** Who, and on a real chain also their address. People already known can be picked by name. */
function Person({ company, name, address, set, label = 'Name' }: { company: Company; name: string; address: string; set: (name: string, address: string) => void; label?: string }) {
  const listId = useId(), known = knownTo(company);
  return <>
    <Field label={label} value={name} list={listId} maxLength={60} required onChange={(v) => { const k = known.find((s) => s.name.toLowerCase() === v.trim().toLowerCase()); set(v, k ? k.id : onChain(company) && known.some((s) => s.id === address) ? '' : onChain(company) ? address : ''); }} />
    <datalist id={listId}>{known.map((s) => <option key={s.id} value={s.name} />)}</datalist>
    {onChain(company) && <Field label="Wallet address" value={address} placeholder="0x…" required onChange={(v) => set(name, v)} />}
  </>;
}

export function Rows({ rows, set, chain, known = [] }: { known?: { id: string; name: string }[]; rows: (Share & { text: string })[]; set: (r: (Share & { text: string })[]) => void; chain: boolean }) {
  const put = (i: number, p: Partial<Share & { text: string }>) => set(rows.map((r, k) => (k === i ? { ...r, ...p } : r)));
  const list = useId();
  return <div className="rows"><datalist id={list}>{known.map((k) => <option key={k.id} value={k.name} />)}</datalist>{rows.map((r, i) => (
    <fieldset key={i} className={chain ? 'row-person row-chain' : 'row-person'}><legend className="hide">Person {i + 1}</legend>
      <Field label="Name" value={r.name} maxLength={60} list={known.length ? list : undefined} onChange={(name) => { const k = known.find((x) => x.name.toLowerCase() === name.trim().toLowerCase()); put(i, k ? { name, address: k.id } : known.some((x) => x.id === r.address) ? { name, address: '' } : { name }); }} />
      {chain && <Field label="Wallet address" value={r.address} placeholder="0x…" onChange={(address) => put(i, { address })} />}
      <Field label="Shares" value={r.text} inputMode="numeric" onChange={(text) => put(i, { text })} />
      {rows.length > 1 && <button type="button" className="drop" aria-label={`Remove person ${i + 1}`} onClick={() => set(rows.filter((_, k) => k !== i))}>Remove</button>}
    </fieldset>))}
    <button type="button" className="textbtn" onClick={() => set([...rows, blank()])}>Add another person</button>
  </div>;
}
export const readRows = (rows: (Share & { text: string })[]): Share[] => rows.filter((r) => r.name.trim() || r.text.trim() || r.address.trim()).map((r, i) => { if (!r.name.trim()) throw new Error(`Person ${i + 1} needs a name.`); return { name: r.name, address: r.address, shares: readShares(r.text) }; });
export const blankRow = blank;

function Founder({ view, company, act, quick }: Part) {
  const [rows, setRows] = useState([blank()]), [rate, setRate] = useState(''), [who, setWho] = useState({ name: '', address: '' }), [days, setDays] = useState('30');
  const waiting = view.requests.filter((r) => r.status === 'waiting'), out = view.unissued.shares === null ? null : view.total - view.unissued.shares, live = view.passes.filter((p) => p.until > Date.now() / 1000);
  let cost: bigint | null = null; try { cost = out === null ? null : readDollars(rate) * BigInt(out); } catch { /* still typing */ }
  return <>
    <p className="lead">You keep the register, so every certificate opens for you.{out !== null && <> {plural(out, 'share is', 'shares are')} with {plural(view.holders.length, 'person', 'people')}. {count(view.unissued.shares!)} are left to give.</>}</p>
    {waiting.map((r) => <Waiting key={r.id} {...{ r, company, act }} />)}
    <section><Sheet view={view} /><div className="under"><Sum view={view} /></div></section>
    <section className="slips">
      <Slip title="Give shares" button="Give these shares" busyWord="Giving shares…" done="Shares given. The sheet has their certificates." act={act} run={async () => { const h = await company.give(readRows(rows)); setRows([blank()]); return h; }}>
        <Rows rows={rows} set={setRows} chain={onChain(company)} known={knownTo(company)} />
      </Slip>
      <Slip title="Pay a dividend" button="Pay the dividend" busyWord="Setting the money aside…" done="Dividend declared and paid for. Holders can collect it now." act={act} disabled={!view.holders.length} run={async () => { const h = await company.declare(readDollars(rate)); setRate(''); return h; }}>
        <Field label="Dollars for each share" value={rate} inputMode="decimal" placeholder="1.20" onChange={setRate} />
        <p className="sumline">{cost !== null ? <>This costs <b>{dollars(cost)}</b>.</> : 'The exact cost shows here as you type.'}{view.cash !== null && <> You have {dollars(view.cash)}.</>}</p>
        {view.cash !== null && view.cash < 1_000_000_000n && <button type="button" className="textbtn" onClick={() => quick('Test dollars added.', () => company.testMoney())}>Get free test dollars</button>}
      </Slip>
      <Slip title="Let an auditor in" button="Let them in" busyWord="Opening the register…" done="They can read the register until the day you picked." act={act} run={async () => { const h = await company.letIn(who, Number(days)); setWho({ name: '', address: '' }); return h; }}>
        <Person company={company} name={who.name} address={who.address} set={(name, address) => setWho({ name, address })} />
        <div className="field"><label htmlFor="days">For how long</label><select id="days" value={days} onChange={(e) => setDays(e.target.value)}><option value="1">One day</option><option value="7">One week</option><option value="30">30 days</option><option value="90">90 days</option></select></div>
        {live.map((p) => <p key={p.address} className="pass">{p.name} can read until {day(p.until)}. <button type="button" className="textbtn" onClick={() => quick(`${p.name} cannot read anything new. They still know what they already read.`, () => company.shutOut(p.address))}>End it now</button></p>)}
      </Slip>
    </section>
    <Dividends {...{ view, company, act }} />
    {company.kind !== 'practice' && view.holders.length > 0 && <HandOver view={view} company={company} />}
    {view.canShowIssued && <section className="show"><p>Your investors may want the public to see how many shares are out. It shows the total and nobody's part of it.</p><button type="button" className="btn btn-quiet" onClick={() => quick('Anyone can see that number now.', () => company.showIssued())}>Show how many shares are out</button></section>}
  </>;
}

/** Certificates are no use to people who never see them. */
function HandOver({ view, company }: { view: View; company: Company }) {
  const [who, setWho] = useState(view.holders[0].address), [said, setSaid] = useState(''), name = company.nameOf(who), link = `${location.origin}${location.pathname}#/${company.kind}/${view.address}/${who}`;
  const copy = async () => { try { await navigator.clipboard.writeText(link); setSaid('Link copied.'); } catch { setSaid(link); } };
  return <section className="hand"><div><h2>Send each person their page</h2><p>{company.kind === 'testnet' ? 'The link holds no numbers. Only their own wallet can open their certificate.' : 'On this computer the link opens the page as that person.'}</p></div>
    <div className="row"><select aria-label="Who to send it to" value={who} onChange={(e) => { setWho(e.target.value as typeof who); setSaid(''); }}>{view.holders.map((h) => <option key={h.address} value={h.address}>{h.name}</option>)}</select><button type="button" className="btn" onClick={() => void copy()}>Copy the link</button>{company.kind === 'local' && <a className="btn btn-quiet" href={link} target="_blank" rel="noreferrer">Open as {name}</a>}</div><p role="status" className="small">{said}</p></section>;
}

function Waiting({ r, company, act }: { r: View['requests'][number]; company: Company; act: Act }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), go = (yes: boolean) => { setBusy(true); setError(''); void act(yes ? 'Done. Both certificates have new numbers.' : 'Refused. Nothing moved.', () => company.settle(r.id, yes)).catch((e: Error) => setError(e.message)).finally(() => setBusy(false)); };
  return <section className="ask"><p><b>{company.nameOf(r.from)}</b> wants to pass {r.amount === null ? 'some shares' : plural(r.amount, 'share')} to <b>{company.nameOf(r.to)}</b>.</p><div className="row"><button type="button" className="btn" disabled={busy} onClick={() => go(true)}>{busy ? 'Working…' : 'Agree'}</button><button type="button" className="btn btn-quiet" disabled={busy} onClick={() => go(false)}>Refuse</button></div>{error && <p className="error" role="alert">{error}</p>}</section>;
}

function Dividends({ view, company, act }: { view: View; company: Company; act?: Act }) {
  const [busy, setBusy] = useState(0), [error, setError] = useState('');
  if (!view.dividends.length) return null;
  return <section className="ledger"><h2>Dividends so far</h2><ul>{[...view.dividends].reverse().map((d) => {
    const due = d.lines.filter((l) => !l.paid).map((l) => l.address), paid = d.lines.length - due.length;
    return <li key={d.id}><div><b>{d.rate !== null ? `${dollars(d.rate)} a share` : `Dividend ${d.id}`}</b> on {day(d.at)}{d.cost !== null && `, ${dollars(d.cost)} in all`}.<br />{funded(d)} {paid === d.lines.length ? 'Everyone has their money.' : `${paid} of ${d.lines.length} have their money.`}</div>
      {act && due.length > 0 && d.funded !== false && <button type="button" className="btn btn-quiet" disabled={busy === d.id} onClick={() => { setBusy(d.id); setError(''); void act('Everyone has their money.', () => company.collect(d.id, due)).catch((e: Error) => setError(e.message)).finally(() => setBusy(0)); }}>{busy === d.id ? 'Sending…' : 'Send it to the rest'}</button>}</li>;
  })}</ul>{error && <p className="error" role="alert">{error}</p>}</section>;
}
const funded = (d: Dividend) => (d.funded === null ? 'Not checked yet.' : d.funded ? 'Fully paid for.' : 'Not paid for, so nobody gets anything.');

function Investor({ view, company, act, quick }: Part) {
  const me = view.holders.find((h) => h.address === view.me), [to, setTo] = useState({ name: '', address: '', text: '' }), [part, setPart] = useState('10'), [reader, setReader] = useState({ name: '', address: '' });
  if (!me) return <><h1>You have no certificate here yet</h1><p className="lead">When the founder of {view.name} gives you shares, your certificate appears on this page.</p><section><Sheet view={view} /></section></>;
  const coupons = view.dividends.flatMap((d) => { const l = d.lines.find((x) => x.address === view.me); return l && d.funded !== false ? [{ d, l }] : []; }).reverse(), mine = view.requests.filter((r) => r.from === view.me || (r.to === view.me && r.status === 'done')).reverse();
  return <>
    <h1>{me.shares === null ? 'Your shares are sealed' : `You own ${plural(me.shares, 'share')} of ${view.name}`}</h1>
    <p className="lead">{me.shares !== null && view.total > 0 && <>That is {percent(Math.round((me.shares / view.total) * 10_000))} of all {count(view.total)}. </>}Only you, the founder, and an auditor they let in can read this number.{view.cash !== null && <> You have {dollars(view.cash)} in your account.</>}</p>
    <section className="holding">
      <div className="sheet sheet-one"><Certificate {...me} total={view.total} company={view.name} big /></div>
      <div className={coupons.length > 3 ? 'coupons coupons-many' : 'coupons'}>{coupons.length === 0 && <p className="coupon coupon-none">No dividends yet. When the company pays one, a coupon appears here.</p>}{coupons.map(({ d, l }) => <Coupon key={d.id} {...{ d, l, serial: me.serial, company, act }} />)}</div>
    </section>
    <section className="slips slips-2">
      <Slip title="Prove a fact, keep the number" button="Make the proof" busyWord="Sealing the question…" done="Proof made. Only they can open the answer." act={act} run={async () => { const h = await company.prove(reader, readPercent(part)); setReader({ name: '', address: '' }); return h; }}>
        <div className="field"><label htmlFor="part">I own at least</label><div className="picks">{['1', '5', '10', '25'].map((n) => <button type="button" key={n} aria-pressed={part === n} onClick={() => setPart(n)}>{n}%</button>)}<input id="part" aria-label="Another percentage" value={part} inputMode="decimal" onChange={(e) => setPart(e.target.value)} /></div><small>percent of the shares people hold</small></div>
        <Person company={company} label="Name of who gets the answer" name={reader.name} address={reader.address} set={(name, address) => setReader({ name, address })} />
        <p className="small">They see the question and a yes or a no. Once shown, it cannot be unshown.</p>
      </Slip>
      <Slip title="Pass on some shares" button="Ask the founder" busyWord="Sealing the number…" done="Asked. Nothing moves until the founder agrees." act={act} run={async () => { const h = await company.ask({ name: to.name, address: to.address, shares: readShares(to.text) }); setTo({ name: '', address: '', text: '' }); return h; }}>
        <Person company={company} label="Name of the new owner" name={to.name} address={to.address} set={(name, address) => setTo({ ...to, name, address })} />
        <Field label="How many shares" value={to.text} inputMode="numeric" onChange={(text) => setTo({ ...to, text })} />
        <p className="small">A private company decides who its owners are, so the founder has to agree.</p>
      </Slip>
    </section>
    {mine.length > 0 && <section className="ledger"><h2>Shares you passed on or got</h2><ul>{mine.map((r) => <li key={r.id}><div>{r.from === view.me ? <>To <b>{company.nameOf(r.to)}</b></> : <>From <b>{company.nameOf(r.from)}</b></>}, {plural(r.status === 'done' ? r.moved ?? 0 : r.amount ?? 0, 'share')}, {day(r.at)}.<br />{{ waiting: 'Waiting for the founder.', done: r.moved === 0 ? 'Nothing moved, because there were not enough shares left.' : 'Done.', refused: 'The founder said no.', cancelled: 'You took it back.' }[r.status]}</div>{r.status === 'waiting' && <button type="button" className="btn btn-quiet" onClick={() => quick('Taken back. Nothing moved.', () => company.cancel(r.id))}>Take it back</button>}</li>)}</ul></section>}
    <Proofs view={view} company={company} title="Facts you have proved" />
  </>;
}

function Coupon({ d, l, serial, company, act }: { d: Dividend; l: Dividend['lines'][number]; serial: number; company: Company; act: Act }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), amount = l.paid && l.amount !== null ? dollars(l.amount) : null;
  return <div className={`coupon${l.paid ? ' is-paid' : ''}`}>
    <div className="coupon-top"><strong>Dividend {d.id}</strong><span>{day(d.at)}</span></div>
    <Engraving handle={l.paid ? l.handle : d.rateHandle} text={amount} ink={inkFor(serial)} />
    {l.paid ? <p>{amount ? <><span className="hide">{amount}. </span>Paid into your account.</> : 'Paid. The amount is sealed.'}</p> : <button type="button" className="btn" disabled={busy} onClick={() => { setBusy(true); setError(''); void act('Collected. The money is in your account.', () => company.collect(d.id, [l.address])).catch((e: Error) => setError(e.message)).finally(() => setBusy(false)); }}>{busy ? 'Collecting…' : 'Collect and open it'}</button>}
    {error && <p className="error" role="alert">{error}</p>}
  </div>;
}

function Proofs({ view, company, title }: { view: View; company: Company; title?: string }) {
  const mine = view.proofs.filter((p) => view.me && [p.holder, p.reader].includes(view.me)).reverse(); if (!mine.length) return null;
  return <section className="proofs">{title && <h2>{title}</h2>}<ul>{mine.map((p) => <ProofSlip key={p.id} {...{ p, view, company }} />)}</ul></section>;
}
function ProofSlip({ p, view, company }: { p: Proof; view: View; company: Company }) {
  const yes = p.answer === null ? null : p.answer ? 'Yes' : 'No', forMe = p.reader === view.me;
  return <li className="proof"><div className="proof-mark"><Engraving handle={p.handle} text={yes} ink={inkFor(p.answer === false ? 2 : 3)} /></div><div><p className="proof-q">{p.atLeast === null ? 'A sealed question' : <>Does {forMe ? company.nameOf(p.holder) : 'your holding'} reach {percent(p.atLeast)} of {view.name}?</>}</p><p><b>{yes ?? 'Sealed'}.</b> {forMe ? `Shown to you by ${company.nameOf(p.holder)}` : `Shown to ${company.nameOf(p.reader)}`} on {day(p.at)}, and true on that day.</p></div></li>;
}

function Auditor({ view, company }: { view: View; company: Company }) {
  const until = view.passes[0]?.until ?? 0, on = until > Date.now() / 1000;
  return <><p className="lead">{on ? `The founder let you in until ${day(until)}. After that the certificates seal themselves again for you. What you have already read, you have read.` : 'Your access has ended, so every number is sealed again. What you read before, you still know, and no system can change that.'}</p><section><Sheet view={view} /><div className="under"><Sum view={view} /></div></section><Dividends view={view} company={company} /></>;
}

function Public({ view, company }: { view: View; company: Company }) {
  const bad = view.dividends.filter((d) => d.funded === false).length, good = view.dividends.filter((d) => d.funded).length;
  return <><p className="lead">This is what anyone on the internet can see. Not one amount.</p><section><Sheet view={view} /><div className="under"><Sum view={view} /></div></section>
    <section className="facts"><h2>What anyone can check</h2><ul>
      <li><b>{view.addsUp === null ? 'The sum is not checked yet.' : view.addsUp ? 'It adds up.' : 'It does not add up.'}</b> Every holding was added together while sealed and compared with {count(view.total)}.</li>
      <li><b>No extra shares.</b> {count(view.total)} were made when the company was set up. There is no way to make more.</li>
      {view.issued !== null && <li><b>{count(view.issued)} shares were out</b> when the founder last showed the number. The rest were not given to anyone.</li>}
      <li><b>{view.dividends.length === 0 ? 'No dividends yet.' : bad ? `${plural(bad, 'dividend was', 'dividends were')} not paid for.` : good < view.dividends.length ? 'Some dividends are not checked yet.' : `${plural(good, 'dividend')}, fully paid for.`}</b> {view.dividends.length > 0 && 'The amounts are sealed.'}</li>
    </ul></section>
    <Dividends view={view} company={company} /></>;
}
