import { memo, useEffect, useRef, useState } from 'react';
import { engrave, glyphs, paperwork, plateFrom, type Ink } from './engrave';

const FACE = '"Anybody Variable", "Arial Black", sans-serif';
let faceReady: Promise<unknown> | null = null;
const face = () => (faceReady ??= document.fonts.load(`850 60px "Anybody Variable"`, '0123456789,$.%YesNo').catch(() => null));
export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null), [size, set] = useState({ w: 0, h: 0 });
  useEffect(() => { const el = ref.current!; const ro = new ResizeObserver(() => set((s) => { const w = Math.round(el.clientWidth), h = Math.round(el.clientHeight); return s.w === w && s.h === h ? s : { w, h }; })); ro.observe(el); return () => ro.disconnect(); }, []);
  return [ref, size] as const;
}
const fit = (c: HTMLCanvasElement, w: number, h: number) => { const r = Math.min(2, Math.max(1.5, devicePixelRatio || 1)); if (c.width !== Math.round(w * r)) c.width = Math.round(w * r); if (c.height !== Math.round(h * r)) c.height = Math.round(h * r); const g = c.getContext('2d')!; g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h); return g; };

/** A value as engraved lines. `text` is null when this viewer may not read it, and then the number is nowhere on the page. */
export const Engraving = memo(function Engraving({ handle, text, ink, delay = 0, fine, instant }: { instant?: boolean; handle: string; text: string | null; ink: Ink; delay?: number; fine?: number }) {
  const [box, { w, h }] = useSize<HTMLDivElement>(), canvas = useRef<HTMLCanvasElement>(null);
  const state = useRef<{ open: number; text: string | null; raf: number }>({ open: 0, text: null, raf: 0 });
  useEffect(() => {
    if (!w || !h) return;
    let live = true, timer = 0; const s = state.current;
    void face().then(() => {
      if (!live) return;
      const plate = plateFrom(handle), shown = text ?? s.text, mask = shown ? glyphs(shown, w, h, FACE) : null, goal = text ? 1 : 0;
      const say = (v: string) => { if (box.current) box.current.dataset.state = v; };
      const paint = (draft = false) => { if (canvas.current) engrave(fit(canvas.current, w, h), { plate, mask, open: s.open, w, h, ink, fine, draft }); };
      // A different number starts again from the knot, so it never looks like one amount turning into another.
      if (text && s.text && text !== s.text) s.open = 0;
      if (text) s.text = text;
      const spot = box.current?.getBoundingClientRect(), away = !spot || spot.bottom < 0 || spot.top > innerHeight;
      if (still() || instant || away || s.open === goal) { s.open = goal; paint(); say(goal ? 'open' : 'sealed'); return; }
      paint(); say('moving');
      timer = window.setTimeout(() => {
        const from = s.open, t0 = performance.now(), ms = (goal ? 1350 : 650) * Math.abs(goal - from);
        const tick = (now: number) => { const p = Math.min(1, (now - t0) / ms), e = p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2; s.open = from + (goal - from) * e; paint(p < 1); if (p < 1) { if (live) s.raf = requestAnimationFrame(tick); } else { if (!goal) s.text = null; say(goal ? 'open' : 'sealed'); } };
        s.raf = requestAnimationFrame(tick);
      }, delay);
    });
    return () => { live = false; clearTimeout(timer); cancelAnimationFrame(s.raf); };
  }, [handle, text, w, h, ink, delay, fine]);
  return <div className="engraving" ref={box}><canvas ref={canvas} aria-hidden="true" /></div>;
});

export const Paperwork = memo(function Paperwork({ handle, ink }: { handle: string; ink: Ink }) {
  const [box, { w, h }] = useSize<HTMLDivElement>(), canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (w && h && canvas.current) paperwork(fit(canvas.current, w, h), w, h, handle, ink, handle); }, [handle, ink, w, h]);
  return <div className="paperwork" ref={box}><canvas ref={canvas} aria-hidden="true" /></div>;
});
