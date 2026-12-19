/** One command: a chain on this computer that remembers, the example company, and the web app. Ctrl C stops all of it. Add --fresh to begin again with only the example. */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fingerprint, keepJournal, replay, rpcAt } from './journal.ts';

const root = fileURLToPath(new URL('..', import.meta.url)), RPC = 'http://127.0.0.1:8545', CHAIN = 'http://127.0.0.1:8546';
const journal = `${root}.local/chain.jsonl`, book = `${root}.local/names.json`, place = `${root}web/public/local.json`; mkdirSync(`${root}.local`, { recursive: true, mode: 0o700 });
if (existsSync(journal) && (process.argv.includes('--fresh') || !existsSync(place))) for (const f of [journal, book]) if (existsSync(f)) renameSync(f, `${f}.${Date.now()}.old`);
const children: ChildProcess[] = [];
const run = (cmd: string, args: string[], cwd = root, quiet = false) => { const c = spawn(cmd, args, { cwd, stdio: ['ignore', quiet ? 'ignore' : 'inherit', 'inherit'] }); children.push(c); return c; };
const done = (c: ChildProcess) => new Promise<void>((ok, no) => c.once('exit', (code) => (code ? no(new Error('That step failed. See above.')) : ok())));
const rpc = rpcAt(CHAIN), busy = (url: string) => rpcAt(url)('eth_chainId').then(() => true, () => false);
/** The chain has to begin before the first thing in the journal happened. */
const since = existsSync(journal) ? Number(/"at":(\d+)/.exec(readFileSync(journal, 'utf8'))?.[1] ?? 0) : 0; if (since) process.env.HELD_SINCE = String(since - 600);
let stopping = false;
const stop = (code = 0) => { if (stopping) return; stopping = true; for (const c of children) if (c.exitCode === null) c.kill('SIGTERM'); setTimeout(() => process.exit(code), 400); };
process.on('SIGINT', () => stop()); process.on('SIGTERM', () => stop());

const hh = fileURLToPath(new URL('../node_modules/hardhat/dist/src/cli.js', import.meta.url)), vite = fileURLToPath(new URL('../web/node_modules/vite/bin/vite.js', import.meta.url));
try {
  if ((await busy(RPC)) || (await busy(CHAIN))) throw new Error('Something is already using port 8545 or 8546. Stop it first.');
  await done(run(process.execPath, [hh, 'compile'], root, true));
  await done(run(process.execPath, [fileURLToPath(new URL('export-abi.ts', import.meta.url))]));
  run(process.execPath, [hh, 'node', '--hostname', '127.0.0.1', '--port', '8546'], root, true).once('exit', () => { if (!stopping) { console.error('The chain stopped.'); stop(1); } });
  for (let i = 0; ; i++) { if (await busy(CHAIN)) break; if (i > 120) throw new Error('The chain did not start.'); await new Promise((r) => setTimeout(r, 250)); }
  const print = fingerprint(['Held', 'HeldRegistry', 'PracticeMoney'].map((c) => `${root}artifacts/contracts/${c}.sol/${c}.json`)), steps = await replay(journal, print, CHAIN);
  if (steps) { await rpc('evm_setNextBlockTimestamp', [Math.floor(Date.now() / 1000)]); await rpc('evm_mine'); console.log(`Everything from last time is back, in ${steps} steps.`); }
  await keepJournal(journal, print, CHAIN, 8545, book);
  if (!steps) await done(run(process.execPath, [hh, 'run', 'scripts/local.ts', '--network', 'localhost']));
  if (!steps || !existsSync(book)) writeFileSync(book, JSON.stringify((JSON.parse(readFileSync(place, 'utf8')) as { names: object }).names, null, 2), { mode: 0o600 });
  run(process.execPath, [vite, '--host', '127.0.0.1', '--port', '4176', '--strictPort'], `${root}web`).once('exit', () => stop());
  console.log('\nHeld is on http://127.0.0.1:4176  Stop with Ctrl C.\n');
} catch (e) { console.error((e as Error).message); stop(1); }
