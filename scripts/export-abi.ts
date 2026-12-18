/** Copies the contract interfaces into the web app. */
import { readFileSync, writeFileSync } from 'node:fs';
const read = (n: string) => JSON.parse(readFileSync(new URL(`../artifacts/contracts/${n}.sol/${n}.json`, import.meta.url), 'utf8')).abi;
const out = [['heldAbi', 'Held'], ['registryAbi', 'HeldRegistry'], ['moneyAbi', 'PracticeMoney']].map(([k, n]) => `export const ${k} = ${JSON.stringify(read(n))} as const;`);
writeFileSync(new URL('../web/src/abi.ts', import.meta.url), `// Made by scripts/export-abi.ts. Do not edit.\n${out.join('\n')}\n`);
