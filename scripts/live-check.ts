/** Drives the real website against BSC testnet: founds a company and gives one person encrypted shares. The wallet signs here, so its key never reaches the page.
 *  npx hardhat run scripts/live-check.ts   (the site must be running; set OUT for pictures, COMPANY to reopen one for free, DIVIDEND=0.50 to also pay one and send it out) */
import { network } from 'hardhat';
import { formatEther, parseGwei, type Hex } from 'viem';
const { chromium } = await import(new URL('../../tools/node_modules/playwright-core/index.mjs', import.meta.url).href);
const base = process.env.SITE ?? 'http://127.0.0.1:4176/', out = process.env.OUT, gasPrice = parseGwei(process.env.GAS_GWEI ?? '0.1');
const { viem, provider } = (await network.create('bscTestnet')) as any;
const pub = await viem.getPublicClient(), [wallet] = await viem.getWalletClients(), me = wallet.account.address as Hex;
if ((await pub.getChainId()) !== 97) throw new Error('This is not BSC testnet. Stopping.');
const start = await pub.getBalance({ address: me }); console.log(`wallet ${me} has ${formatEther(start)} test BNB`);
const rpc = async (method: string, params: any[] = []) => {
  if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [me];
  if (method === 'eth_chainId') return '0x61';
  if (method === 'eth_sendTransaction') {
    const { to, data } = params[0], gas = await pub.estimateGas({ account: me, to, data });
    const hash: Hex = await wallet.sendTransaction({ to, data, gas: (gas * 11n) / 10n, gasPrice }); const r = await pub.waitForTransactionReceipt({ hash });
    console.log(`  ${r.status} https://testnet.bscscan.com/tx/${hash} gas ${r.gasUsed}, cost ${formatEther(BigInt(r.gasUsed) * BigInt(r.effectiveGasPrice))}`); return hash;
  }
  console.log('  wallet asked for', method, method.includes('TypedData') ? JSON.parse(params[1]).primaryType : ''); return provider.request({ method, params });
};
const b = await chromium.launch({ channel: 'chrome', headless: true }), p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errs: string[] = []; p.on('pageerror', (e: Error) => errs.push('PAGE ' + e.message)); p.on('console', (m: any) => m.type() === 'error' && errs.push(m.text().slice(0, 300)));
p.on('response', (r: any) => { if (r.status() >= 400) errs.push(`${r.status()} ${r.url().slice(0, 160)}`); });
await p.exposeFunction('walletRpc', async (method: string, params: any[]) => { try { return { ok: await rpc(method, params) }; } catch (e: any) { console.log('  wallet refused:', method, e.details ?? e.shortMessage ?? String(e.message).slice(0, 200)); return { no: e.details ?? e.shortMessage ?? 'refused' }; } });
await p.addInitScript({ content: "window.ethereum = { on() {}, removeListener() {}, async request({ method, params }) { const r = await window.walletRpc(method, params ?? []); if ('no' in r) throw new Error(r.no); return r.ok; } };" });
const T = { timeout: 150_000 }, t0 = Date.now(), since = () => `${((Date.now() - t0) / 1000).toFixed(0)} s`;
try {
  if (process.env.COMPANY) {
    await p.goto(`${base}#/testnet/${process.env.COMPANY}`); await p.getByRole('heading', { name: 'Saltmarsh Cider' }).waitFor(T);
    if (await p.getByLabel(/holds [\d,]+ of/).count()) throw new Error('A stranger can see numbers.'); console.log('a stranger sees the company and no numbers');
    if (out) await p.screenshot({ path: `${out}/stranger.png`, fullPage: true }); await p.getByRole('button', { name: 'Connect my wallet' }).click();
  } else {
    await p.goto(`${base}#/new/testnet`); await p.getByLabel('Company name').fill('Saltmarsh Cider');
    const r = p.locator('.row-person').first(); await r.getByLabel('Name').fill('Meera Nair'); await r.getByLabel('Wallet address').fill('0x70997970C51812dc3A010C7d01b50e0d17dc79C8'); await r.getByLabel('Shares').fill('1,200');
    await p.getByRole('button', { name: 'Print the certificates' }).click();
    await Promise.race([p.getByRole('heading', { name: 'Saltmarsh Cider' }).waitFor(T), p.locator('.error').first().waitFor(T).then(async () => { throw new Error(await p.locator('.error').first().innerText()); })]);
  }
  console.log(`company page opened after ${since()}: ${p.url()}`);
  await p.getByRole('button', { name: 'Open my numbers' }).click(T);
  await p.getByLabel(/holds 1,200 of/).first().waitFor(T); console.log(`the founder decrypted Meera's 1,200 shares after ${since()}`);
  if (process.env.DIVIDEND) {
    const toast = (text: string) => Promise.race([p.locator('.toast', { hasText: text }).waitFor(T), p.locator('.error').first().waitFor(T).then(async () => { throw new Error(await p.locator('.error').first().innerText()); })]);
    const free = p.getByRole('button', { name: 'Get free test dollars' }); if (await free.count()) { await free.click(); await toast('Test dollars added'); console.log(`test dollars arrived after ${since()}`); }
    await p.getByLabel('Dollars for each share').fill(process.env.DIVIDEND); await p.getByRole('button', { name: 'Pay the dividend' }).click(); await toast('Dividend declared'); console.log(`dividend declared after ${since()}`);
    if (out) await p.screenshot({ path: `${out}/declared.png`, fullPage: true });
    await p.getByRole('button', { name: 'Send it to the rest' }).first().click(T); await toast('Everyone has their money'); console.log(`everyone was paid after ${since()}`);
  }
} catch (e: any) { console.log('STOPPED', String(e.message).split('\n')[0]); console.log('on page:', await p.locator('.error').allInnerTexts()); process.exitCode = 1; }
if (out) await p.screenshot({ path: `${out}/live.png`, fullPage: true });
console.log([...new Set(errs)].slice(0, 8).join('\n') || 'no page errors'); console.log(`left: ${formatEther(await pub.getBalance({ address: me }))} test BNB`); await b.close();
