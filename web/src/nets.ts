import type { Net } from './chain';

export type ChainCode = typeof import('./chain');
export type Where = 'local' | 'testnet';
const nets: Partial<Record<Where, Promise<{ code: ChainCode; net: Net }>>> = {};
/** The encryption code is large, so it only loads when a page needs a real chain. */
export const netOf = (where: Where) => (nets[where] ??= import('./chain').then(async (code) => ({ code, net: await code.Net.open(where) })).catch((e) => { delete nets[where]; throw e; }));

/** Which chain to use first: the one on this computer if it is running, or else BSC testnet. */
export const here: Promise<Where> = !['127.0.0.1', 'localhost'].includes(location.hostname) ? Promise.resolve('testnet')
  : fetch('http://127.0.0.1:8545', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}', signal: AbortSignal.timeout(2500) }).then((r) => (r.ok ? 'local' : 'testnet'), () => 'testnet');
