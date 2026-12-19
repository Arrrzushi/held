import { useId, useState, type ReactNode } from 'react';

/** One labelled box. Problems are said under it, in words. */
export function Field({ label, hint, value, onChange, ...rest }: { label: string; hint?: string; value: string; onChange: (v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const id = useId();
  return <div className="field"><label htmlFor={id}>{label}</label><input id={id} value={value} onChange={(e) => onChange(e.target.value)} autoComplete="off" spellCheck={false} aria-describedby={hint ? `${id}h` : undefined} {...rest} />{hint && <small id={`${id}h`}>{hint}</small>}</div>;
}

export type Act = (what: string, run: () => Promise<string | null>) => Promise<boolean>;
/** A paper slip with one job. Keeps its own error, so a problem shows next to the button that caused it. */
export function Slip({ title, children, button, busyWord, run, act, done, disabled }: { title: string; children: ReactNode; button: string; busyWord: string; run: () => Promise<string | null>; act: Act; done: string; disabled?: boolean }) {
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  return (
    <form className="slip" onSubmit={(e) => { e.preventDefault(); if (busy) return; setError(''); setBusy(true); void act(done, run).catch((x: Error) => setError(x.message)).finally(() => setBusy(false)); }}>
      <h2>{title}</h2>{children}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn" disabled={busy || disabled}>{busy ? busyWord : button}</button>
    </form>
  );
}
