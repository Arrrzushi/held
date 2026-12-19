/**
 * The chain on this computer lives in memory, so on its own it would forget every company when it stops.
 * This sits in front of it and writes down each thing that changes the chain, in order. The next start plays them
 * back on an empty chain, at the times they first happened, and arrives at the same companies at the same addresses.
 */
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';

type Call = { method: string; params: unknown[] };
type Entry = Call & { at?: number };
const CHANGES = /^(eth_send(Raw)?Transaction|hardhat_(set|impersonate|stopImpersonating)\w*|evm_(setNextBlockTimestamp|increaseTime))$/;
export const fingerprint = (files: string[]) => createHash('sha256').update(files.map((f) => readFileSync(f)).reduce((a, b) => Buffer.concat([a, b]))).digest('hex').slice(0, 16);

export function rpcAt(url: string) {
  let id = 0;
  return async (method: string, params: unknown[] = []): Promise<any> => {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) }).then((x) => x.json());
    if (r.error) throw new Error(r.error.message); return r.result;
  };
}

/** Plays an earlier run back. Returns how many steps it took, or null when there is nothing to play. */
export async function replay(path: string, print: string, chain: string): Promise<number | null> {
  if (!existsSync(path)) return null;
  const [head, ...lines] = readFileSync(path, 'utf8').split('\n').filter(Boolean);
  if (JSON.parse(head).contracts !== print) { renameSync(path, `${path}.${Date.now()}.old`); return null; } // the contracts changed, so the old steps no longer fit
  const rpc = rpcAt(chain); let last = 0, n = 0;
  for (const line of lines) {
    let e: Entry; try { e = JSON.parse(line); } catch { break; } // the computer stopped halfway through writing this line
    if (e.at && e.at > last) { await rpc('evm_setNextBlockTimestamp', [e.at]); last = e.at; }
    const r = await rpc(e.method, e.params); n++;
    if (/^eth_send/.test(e.method) && (await rpc('eth_getTransactionReceipt', [r]))?.status !== '0x1') throw new Error(`Step ${n} of the journal did not work this time.`);
  }
  return n;
}

/** Passes everything through to the chain and writes down what changed it. */
export function keepJournal(path: string, print: string, chain: string, port: number, book: string): Promise<Server> {
  // The chain only knows addresses. Names of the people on this computer are kept beside it, and are never written on the chain.
  const names = (): Record<string, string> => { try { return JSON.parse(readFileSync(book, 'utf8')) as Record<string, string>; } catch { return {}; } };
  /** Gives a name one of the chain's own funded test accounts, the same one every time. */
  const person = async (name: unknown) => {
    const n = typeof name === 'string' ? name.trim().slice(0, 60) : ''; if (!n) throw new Error('Write a name.');
    const all = names(), has = Object.keys(all).find((a) => all[a].toLowerCase() === n.toLowerCase()); if (has) return has;
    const free = ((await rpc('eth_accounts')) as string[]).map((a) => a.toLowerCase()).find((a) => !all[a]); if (!free) throw new Error('Every test person on this computer is taken. Start again with npm start -- --fresh');
    writeFileSync(`${book}.new`, JSON.stringify({ ...all, [free]: n }, null, 2), { mode: 0o600 }); renameSync(`${book}.new`, book); return free;
  };
  let asking: Promise<unknown> = Promise.resolve();
  if (!existsSync(path)) writeFileSync(path, `${JSON.stringify({ contracts: print })}\n`, { mode: 0o600 });
  const rpc = rpcAt(chain); let line: Promise<unknown> = Promise.resolve();
  const pass = async (text: string, method = '') => { if (/^eth_(call|estimateGas)$/.test(method)) await onTime(); return (await fetch(chain, { method: 'POST', headers: { 'content-type': 'application/json' }, body: text })).text(); };
  // Time only moves on this chain when a block is made. A permit signed now would look like it came from the future,
  // so the clock is brought up to date, at most once a second, before the chain is asked anything that could check one.
  let clock = 0, ticking: Promise<unknown> = Promise.resolve();
  const onTime = () => { const now = Math.floor(Date.now() / 1000); if (now > clock) { clock = now; ticking = rpc('evm_mine').catch(() => { clock = 0; }); } return ticking; };
  /** One change at a time, so the journal has the order the chain saw. */
  const change = (text: string, call: Call) => {
    const turn = line.then(async () => {
      const out = await pass(text), res = JSON.parse(out); if (res.error) return out;
      let at: number | undefined;
      if (/^eth_send/.test(call.method)) { const r = await rpc('eth_getTransactionReceipt', [res.result]); if (r?.status !== '0x1') return out; at = Number((await rpc('eth_getBlockByNumber', [r.blockNumber, false])).timestamp); }
      appendFileSync(path, `${JSON.stringify({ method: call.method, params: call.params, at } satisfies Entry)}\n`); return out;
    });
    line = turn.catch(() => {}); return turn;
  };
  const server = createServer(async (req, res) => {
    // Only pages on this computer may talk to it.
    const from = req.headers.origin, mine = !from || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(from), head = { 'content-type': 'application/json', ...(from && mine ? { 'access-control-allow-origin': from, 'access-control-allow-headers': 'content-type', vary: 'origin' } : {}) };
    if (!mine) { res.writeHead(403).end(); return; } if (req.method === 'OPTIONS') { res.writeHead(204, head).end(); return; }
    try {
      let text = ''; for await (const part of req) text += part;
      const body = JSON.parse(text);
      if (/^held_/.test(body.method)) {
        const turn = asking.then((): unknown => (body.method === 'held_person' ? person(body.params?.[0]) : body.method === 'held_names' ? names() : Promise.reject(new Error('There is no such question.')))); asking = turn.catch(() => {});
        const say = await turn.then((result) => ({ result }), (e: Error) => ({ error: { code: -32000, message: e.message } })); res.writeHead(200, head).end(JSON.stringify({ jsonrpc: '2.0', id: body.id ?? null, ...say })); return;
      }
      if (Array.isArray(body)) { const all: unknown[] = []; for (const c of body) all.push(JSON.parse(await (CHANGES.test(c.method) ? change(JSON.stringify(c), c) : pass(JSON.stringify(c), c.method)))); res.writeHead(200, head).end(JSON.stringify(all)); return; }
      res.writeHead(200, head).end(await (CHANGES.test(body.method) ? change(text, body) : pass(text, body.method)));
    } catch { res.writeHead(502, head).end('{"jsonrpc":"2.0","id":null,"error":{"code":-32000,"message":"The chain did not answer."}}'); }
  });
  return new Promise((ok, no) => server.once('error', no).listen(port, '127.0.0.1', () => ok(server)));
}
