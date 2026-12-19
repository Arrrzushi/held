import { useState } from 'react';
import { Engraving, Paperwork } from './Engraving';
import { inkFor } from './engrave';
import { count, type Holder, type View } from './company';

export function Certificate({ name, serial, handle, shares, total, company, delay, big, mine, instant }: { instant?: boolean; name: string; serial: number; handle: string; shares: number | null; total: number; company: string; delay?: number; big?: boolean; mine?: boolean; }) {
  const ink = inkFor(serial), known = shares !== null;
  const words = known ? `${name} holds ${count(shares)} of ${count(total)} shares in ${company}` : `${name} holds shares in ${company}. The number is sealed.`;
  const body = (
    <>
      <Paperwork handle={handle} ink={ink} />
      <div className="cert-top"><strong title={name}>{name}</strong>{serial > 0 && <span className="serial">No. {String(serial).padStart(4, '0')}</span>}</div>
      <Engraving handle={handle} text={known ? count(shares) : null} ink={ink} delay={delay} fine={big ? 1.35 : 1} instant={instant} />
      <p className="cert-foot"><span>{known ? <>shares<span className="more">{serial > 0 ? ` in ${company}` : ' the company still has'}</span></> : 'Hidden'}</span></p>
    </>
  );
  const cls = `cert${big ? ' cert-big' : ''}${mine ? ' cert-mine' : ''}${known ? ' is-open' : ''}`, style = { '--ink': ink[0], '--ink2': ink[1] } as React.CSSProperties;
  return <article className={cls} style={style} aria-label={words}>{body}</article>;
}

/** Every certificate of the company on one perforated sheet, the unissued pile last. */
export function Sheet({ view }: { view: Pick<View, 'holders' | 'unissued' | 'total' | 'name' | 'me'> }) {
  const [all, setAll] = useState(false), long = view.holders.length > 14, shown: Holder[] = long && !all ? view.holders.slice(0, 11) : view.holders;
  return (
    <><div className="sheet"><div className="sheet-in"><div className="sheet-grid">
      {shown.map((h, i) => <Certificate key={h.address} {...h} total={view.total} company={view.name} delay={h.address === view.me ? 0 : i * 70} mine={h.address === view.me} />)}
      <Certificate name="Not given out" serial={0} handle={view.unissued.handle} shares={view.unissued.shares} total={view.total} company={view.name} delay={shown.length * 70} />
    </div></div></div>
    {long && <button type="button" className="textbtn" onClick={() => setAll(!all)}>{all ? 'Show fewer certificates' : `Show all ${view.holders.length} certificates`}</button>}</>
  );
}

/** The sum at the bottom of the sheet: every holding, sealed or not, and the one total that is always public. */
export function Sum({ view }: { view: Pick<View, 'holders' | 'unissued' | 'total' | 'addsUp'> }) {
  const parts = [...view.holders.map((h) => ({ k: h.address, ...h })), { k: 'rest', serial: 0, ...view.unissued }], many = parts.length > 8, shown = many ? parts.slice(0, 7) : parts;
  return (
    <div className="sum" role="img" aria-label={`All ${parts.length} holdings add up to ${count(view.total)} shares`}>
      {shown.map((p, i) => <span key={p.k} className="sum-part">{i > 0 && <i>+</i>}<span className="sum-chip"><Engraving handle={p.handle} text={p.shares === null ? null : count(p.shares)} ink={inkFor(p.serial)} delay={i * 70} fine={0.8} /></span></span>)}
      {many && <span className="sum-part"><i>+</i>{parts.length - 7} more</span>}
      <span className="sum-part sum-total"><i>=</i>{count(view.total)}</span>
    </div>
  );
}
