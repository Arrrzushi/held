import { useMemo, useState } from 'react';
import { blankRow, readRows, Rows } from './Desk';
import { count, readShares, type Share } from './company';
import { Field } from './forms';
import { Certificate } from './Sheet';

/** Setting up a company: one form, and the certificates appear beside it as you type. */
export function New({ chain, words, make, known = [] }: { known?: { id: string; name: string }[]; chain: boolean; words: string; make: (name: string, total: number, founder: string, rows: Share[], step: (s: string) => void) => Promise<void> }) {
  const [name, setName] = useState(''), [founder, setFounder] = useState(''), [total, setTotal] = useState('10,000'), [rows, setRows] = useState([blankRow(), blankRow()]), [error, setError] = useState(''), [busy, setBusy] = useState('');
  const seeds = useMemo(() => Array.from({ length: 60 }, () => `0x${[...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('')}`), []);
  const shares = (t: string) => { try { return readShares(t); } catch { return null; } }, all = shares(total), used = rows.reduce((s, r) => s + (shares(r.text) ?? 0), 0), left = all === null ? null : all - used;
  const go = async () => {
    setError('');
    try {
      const n = name.trim(); if (!n) throw new Error('Give the company a name.'); if (new TextEncoder().encode(n).length > 60) throw new Error('That name is too long. Keep it under 60 letters.'); if (!chain && !founder.trim()) throw new Error('Write your own name, so the register knows who keeps it.');
      const t = readShares(total), people = readRows(rows); if (people.reduce((s, r) => s + r.shares, 0) > t) throw new Error(`You gave out more than the ${count(t)} shares there are.`);
      setBusy('Printing the certificates…'); await make(n, t, founder.trim(), people, setBusy);
    } catch (e) { setError((e as Error).message); } finally { setBusy(''); }
  };
  return <main className="new"><h1>Set up a company</h1><p className="lead">{words}</p>
    <div className="newgrid">
      <form className="slip slip-new" onSubmit={(e) => { e.preventDefault(); if (!busy) void go(); }}>
        <Field label="Company name" value={name} onChange={setName} maxLength={60} autoFocus />
        {!chain && <Field label="Your name" value={founder} onChange={setFounder} maxLength={60} hint="You are the founder. You keep the register." />}
        <Field label="How many shares exist" value={total} onChange={setTotal} inputMode="numeric" hint="Everyone can see this number, and it can never change." />
        <h2>Who gets the first ones?</h2><Rows rows={rows} set={setRows} chain={chain} known={known} />
        {left !== null && <p className="sumline">{left < 0 ? `That is ${count(-left)} more than there are.` : `${count(left)} stay with the company for later.`}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn btn-main" disabled={!!busy}>{busy || 'Set up the company'}</button>
      </form>
      <div className="preview" aria-hidden="true"><div className="sheet"><div className="sheet-in"><div className="sheet-grid">{rows.slice(0, 5).map((r, i) => <Certificate key={i} name={r.name || 'Name'} serial={i + 1} handle={seeds[i]} shares={shares(r.text)} total={all ?? 0} company={name || 'your company'} instant />)}</div></div></div></div>
    </div></main>;
}
