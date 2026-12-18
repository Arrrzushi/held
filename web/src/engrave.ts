/**
 * Draws an encrypted value the way a banknote is engraved: one family of fine lines.
 * Sealed, the lines follow a guilloche worked out from the encrypted value itself, so no two are the same and
 * the number is not in there, because this code was never given it. Open, the very same lines straighten into
 * rows and swell where the digits are.
 */
export type Ink = readonly [string, string, string];

/** The first 21 bytes of an encrypted value are its fingerprint. The rest say the chain and the type. */
export function bytesOf(handle: string): number[] {
  const hex = handle.replace(/^0x/, '').padEnd(42, '7'), out: number[] = [];
  for (let i = 0; i < 21; i++) out.push(parseInt(hex.slice(i * 2, i * 2 + 2), 16) || 0);
  return out;
}

export type Plate = { weave: number; turns: [number, number]; loop: [number, number]; lobes: number; pinch: number; phase: number[]; second: number; drift: number; spread: [number, number] };
export function plateFrom(handle: string): Plate {
  const b = bytesOf(handle), u = (i: number) => b[i] / 255, pick = (i: number, n: number) => b[i] % n;
  return {
    weave: pick(19, 3),
    turns: [2 + pick(0, 4), 3 + pick(1, 5)],
    loop: [0.02 + 0.07 * u(2), 0.015 + 0.06 * u(3)],
    lobes: 1 + pick(4, 4),
    pinch: 0.25 + 0.55 * u(5),
    phase: [6, 7, 8, 9, 10, 11].map((i) => u(i) * Math.PI * 2),
    second: 0.1 + 0.3 * u(12),
    drift: 0.02 + 0.07 * u(13),
    spread: [0.3 + 0.7 * u(14), 0.3 + 0.7 * u(15)],
  };
}

const TAU = Math.PI * 2;
/** Where one sealed line is, at t from 0 to 1 along the panel. Returned in a 1 by 1 box. */
export function tangle(p: Plate, k: number, n: number, t: number, out: [number, number]) {
  const f = k & 1, s = (k >> 1) / (n >> 1 || 1), a = (f ? -1 : 1) * TAU * p.turns[f] * t + TAU * s + p.phase[f];
  const beat = TAU * p.lobes * t + p.phase[2];
  // Three ways to weave the two families: one ribbon, a string of beads, or a braid.
  let half: number, mid = p.drift * Math.sin(TAU * t + p.phase[4]);
  if (p.weave === 0) half = 0.48 * (1 - p.pinch * (0.5 + 0.5 * Math.cos(beat + f * p.phase[3]))) * (f ? 0.86 : 1);
  else if (p.weave === 1) half = 0.47 * (0.16 + 0.84 * Math.abs(Math.cos(beat / 2)) ** 0.75) * (f ? 0.8 : 1);
  else { half = 0.27 + 0.07 * Math.cos(beat * 2); mid += (f ? -0.19 : 0.19) * Math.sin(beat); }
  out[0] = t + p.loop[f] * Math.cos(a) * Math.sin(Math.PI * t) ** 0.5;
  out[1] = 0.5 + mid * (1 - 0.6 * half) + half * (Math.sin(a) + p.second * Math.sin(2 * a + p.phase[5])) / (1 + p.second);
}

/** The digits, as a soft grid of how much ink belongs where. */
export function glyphs(text: string, w: number, h: number, family: string): { data: Uint8ClampedArray; w: number; h: number } {
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * 2)); c.height = Math.max(1, Math.round(h * 2));
  const g = c.getContext('2d', { willReadFrequently: true })!; g.scale(2, 2);
  const set = (px: number, wide: string) => { g.font = `850 ${px}px ${family}`; (g as unknown as { fontStretch: string }).fontStretch = wide; };
  // Try the face from wide to narrow and keep the width that gives the tallest digits.
  let best = { px: 0, wide: 'normal' };
  for (const wide of ['extra-expanded', 'expanded', 'semi-expanded', 'normal', 'semi-condensed', 'condensed']) {
    set(100, wide); const m = g.measureText(text), digits = g.measureText(text.replace(/[,.$]/g, '') || text), tall = digits.actualBoundingBoxAscent + digits.actualBoundingBoxDescent;
    const px = 100 * Math.min((w * 0.95) / m.width, (h * 0.76) / tall); if (px > best.px * 1.04) best = { px, wide };
  }
  set(best.px, best.wide);
  const m2 = g.measureText(text.replace(/[,.$]/g, '') || text);
  g.textAlign = 'center'; g.fillStyle = '#000';
  g.fillText(text, w / 2, h / 2 + (m2.actualBoundingBoxAscent - m2.actualBoundingBoxDescent) / 2);
  const img = g.getImageData(0, 0, c.width, c.height).data, data = new Uint8ClampedArray(c.width * c.height);
  for (let i = 0; i < data.length; i++) data[i] = img[i * 4 + 3];
  return { data, w: c.width, h: c.height };
}

export const rowsFor = (h: number) => Math.max(14, Math.round(h / (h > 170 ? 3.9 : h < 45 ? 1.9 : 2.75)) & ~1);
const smooth = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

/** One frame. `open` goes from 0, sealed, to 1, readable. */
export function engrave(g: CanvasRenderingContext2D, o: { plate: Plate; mask: ReturnType<typeof glyphs> | null; open: number; w: number; h: number; ink: Ink; fine?: number; draft?: boolean }) {
  const { plate, mask, open, w, h, ink } = o, p1 = plate.lobes, n = rowsFor(h), gap = h / n, steps = Math.round(Math.min(520, Math.max(60, w / (o.draft ? 3.4 : 1.5))));
  const fine = o.fine ?? 1, pt: [number, number] = [0, 0], X = new Float32Array(steps + 1), Y = new Float32Array(steps + 1), L = new Float32Array(steps + 1);
  const grad = g.createLinearGradient(0, 0, w, h * 0.35); grad.addColorStop(0, ink[0]); grad.addColorStop(0.5, ink[1]); grad.addColorStop(1, ink[2]);
  g.fillStyle = grad; g.beginPath();
  for (let k = 0; k < n; k++) {
    const off = Math.abs(k + 0.5 - n / 2) / (n / 2), q = smooth(open * 1.3 - off * 0.3), heavy = smooth(open * 2 - 0.75), calm = 1 - smooth((off - 0.55) / 0.45);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps; tangle(plate, k, n, t, pt);
      const ry = (k + 0.5) * gap + Math.sin(TAU * p1 * t + plate.phase[0]) * Math.min(3, h * 0.022), rx = t * w;
      // Lines straighten from the middle outwards, so the number seems to be pulled out of the knot.
      const local = smooth(q * 1.7 - Math.abs(t - 0.5) * 1.5 * (1 - q));
      const x = pt[0] * w * (1 - local) + rx * local; let y = pt[1] * h * (1 - local) + ry * local;
      let line = 0.42 + 0.34 * (0.5 + 0.5 * Math.sin(TAU * plate.turns[k & 1] * t + plate.phase[k & 1]));
      if (mask && heavy > 0) {
        // How much of this row is inside a digit, and where in the row. That keeps curves smooth with few lines.
        const mx = Math.min(mask.w - 1, Math.max(0, Math.round((x / w) * mask.w))), looks = o.draft ? 1 : 5; let ink_ = 0, lean = 0;
        for (let j = 0; j < looks; j++) { const dy = looks === 1 ? 0 : (j / (looks - 1) - 0.5) * gap * 0.8, v = mask.data[Math.min(mask.h - 1, Math.max(0, Math.round(((y + dy) / h) * mask.h))) * mask.w + mx]; ink_ += v; lean += v * dy; }
        const inside = ink_ / (255 * looks); if (ink_) y += (lean / ink_) * heavy;
        line = line * (1 - heavy) + heavy * ((0.12 + 0.3 * calm) * Math.min(1, 12 * Math.min(t, 1 - t)) + inside * gap * 0.84);
      }
      X[i] = x; Y[i] = y; L[i] = (line * fine) / 2;
    }
    const side = (i: number, s: number) => {
      const a = Math.max(0, i - 1), b = Math.min(steps, i + 1), dx = X[b] - X[a], dy = Y[b] - Y[a], d = Math.hypot(dx, dy) || 1;
      return [X[i] - (dy / d) * L[i] * s, Y[i] + (dx / d) * L[i] * s] as const;
    };
    const a = side(0, 1); g.moveTo(a[0], a[1]);
    for (let i = 1; i <= steps; i++) { const p = side(i, 1); g.lineTo(p[0], p[1]); }
    for (let i = steps; i >= 0; i--) { const p = side(i, -1); g.lineTo(p[0], p[1]); }
    g.closePath();
  }
  g.fill();
}

/** The quiet part of the certificate: a tinted ground of waves, and a border woven from two lines that never stop. */
export function paperwork(g: CanvasRenderingContext2D, w: number, h: number, handle: string, ink: Ink, micro: string) {
  const b = bytesOf(handle), grad = g.createLinearGradient(0, 0, w, h); grad.addColorStop(0, ink[0]); grad.addColorStop(0.5, ink[1]); grad.addColorStop(1, ink[2]);
  g.strokeStyle = grad; g.lineWidth = 0.6;
  const inset = Math.max(9, Math.min(w, h) * 0.045), big = w > 420 && h > 300, amp = big ? 8 : 5, step = 2;
  g.globalAlpha = 0.2; g.beginPath();
  const f1 = 2 + (b[16] % 4), f2 = 3 + (b[17] % 5), ph = (b[18] / 255) * TAU;
  for (let y = -20; y < h + 20; y += big ? 6 : 5) for (let x = inset; x <= w - inset; x += 8) {
    const yy = Math.min(h - inset, Math.max(inset, y + 9 * Math.sin((x / w) * TAU * f1 + ph + y * 0.011) + 4 * Math.sin((x / w) * TAU * f2 - y * 0.03)));
    if (x === inset) g.moveTo(x, yy); else g.lineTo(x, yy);
  }
  g.stroke();
  // The border. Walk once around the sheet, so the weave meets itself.
  const iw = w - inset * 2, ih = h - inset * 2, round = 2 * (iw + ih), waves = Math.round(round / (big ? 26 : 17));
  const at = (d: number): [number, number, number, number] => { d = ((d % round) + round) % round; if (d < iw) return [inset + d, inset, 0, -1]; d -= iw; if (d < ih) return [inset + iw, inset + d, 1, 0]; d -= ih; if (d < iw) return [inset + iw - d, inset + ih, 0, 1]; d -= iw; return [inset, inset + ih - d, -1, 0]; };
  g.globalAlpha = 0.95; g.lineWidth = big ? 0.8 : 0.65;
  for (let k = 0; k < 4; k++) {
    g.beginPath();
    for (let d = 0; d <= round; d += step) { const [x, y, nx, ny] = at(d), s = amp * Math.sin((d / round) * TAU * waves + (k * Math.PI) / 2) * (k % 2 ? 0.62 : 1); if (d === 0) g.moveTo(x + nx * s, y + ny * s); else g.lineTo(x + nx * s, y + ny * s); }
    g.closePath(); g.stroke();
  }
  if (big) {
    // Microprint. It is the encrypted value itself, over and over.
    g.globalAlpha = 0.75; g.fillStyle = ink[0]; g.font = '6px "Familjen Grotesk Variable", sans-serif'; g.textBaseline = 'middle';
    const word = `${micro}  `, len = g.measureText(word).width, y0 = inset + amp + 7, y1 = h - inset - amp - 7, x0 = inset + amp + 8, room = w - 2 * x0;
    g.save(); g.beginPath(); g.rect(x0, 0, room, h); g.clip(); for (let x = x0; x < w; x += len) { g.fillText(word, x, y0); g.fillText(word, x, y1); } g.restore();
  }
  g.globalAlpha = 1;
}

/** Each certificate number has its own pair of inks, like each note in a series. */
const SERIES: Ink[] = [
  ['#1b2b9c', '#0b6f9e', '#1b2b9c'], ['#b0123c', '#cf3d12', '#b0123c'], ['#0a6b4a', '#0d7f86', '#0a6b4a'],
  ['#8a2a0d', '#b5560b', '#8a2a0d'], ['#0d5c8c', '#0a7a63', '#0d5c8c'], ['#9c1464', '#c22a3c', '#9c1464'],
];
export const inkFor = (serial: number): Ink => (serial <= 0 ? ['#55606e', '#6b7484', '#55606e'] : SERIES[(serial - 1) % SERIES.length]);
