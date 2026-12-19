# Held

Private company shares, on BNB Smart Chain, with the Zama Protocol.

Anyone can check the shares add up. No stranger can see who owns what.

A company gives out shares and pays dividends on chain. Each investor reads their own number. The public reads a yes: it all adds up, and the dividend is fully paid for. An auditor can be let in for a set number of days.

## See it in ten seconds

Open the first page. At the top is a real share certificate from 1900 with the number of shares covered up. Press "What the owner sees" and the covers slide off. Below it is the list of owners of a made-up company. Look at it as anyone, an investor, the founder or the auditor, and see which numbers open.

The pattern next to a hidden amount is not decoration. It is drawn from the encrypted value itself, so a different value draws a different pattern. When you are allowed to read the number, the same lines bend into its digits.

When a chain is running on your computer, that list is read from the real contract and each number is opened with that person's own key. Otherwise it is a drawing made from values the contract really produced, and the page says so. Marigold Looms, its people and its numbers are made up.

Below it is a list of companies on BSC testnet, read from the registry contract. You need no wallet to look.

## Run it

You need Node 22.18 or newer (built and tested on 25.7).

```
npm run setup
npm start
```

Then open http://127.0.0.1:4176. `npm start` runs a local chain, puts the example company on it and serves the page. Ctrl C stops all of it. There you can be any person in the company, and every action is a real transaction with values encrypted in your browser.

The local chain remembers. `scripts/journal.ts` writes down each change and plays it back on the next start, so a company you made is still there at the same address. `npm start -- --fresh` begins again with only the example.

To run every check: `npm run check`.

## What you can do

- Set up a company: a name, a number of shares, the first holders. One form.
- Give shares. Ten people fit in one transaction.
- Pass shares on. The founder has to agree, as in most private companies.
- Pay a dividend. The contract works out the exact cost from the sealed holdings and takes exactly that.
- Collect. You can do it yourself, or the founder can send it to everyone. The money only ever goes to the holder.
- Prove a fact. "I own at least 10 percent", shown to one bank. They get the question and a yes or a no, never the number.
- Let an auditor in for a set time, and end it early.

## How a company runs

```mermaid
flowchart LR
  F[Founder] -->|sealed amounts| G[Give shares]
  G --> C[(Held contract)]
  F -->|sealed dollars per share| D[Pay a dividend]
  D --> C
  I[Investor] -->|ask to pass on shares| C
  C -->|only their own number| I
  C -->|yes or no| B[A bank they chose]
  C -->|the register, until a date| A[Auditor]
  C -->|it adds up, it is paid for| P[The public]
```

## How it is built

```mermaid
flowchart TB
  W[Web page: React and the Zama SDK] -->|encrypted inputs| H[Held, one per company]
  R[HeldRegistry] -->|makes a light copy| H
  H -->|ERC-7984 shares| O[OpenZeppelin confidential contracts]
  H -->|dividends| M[cUSDCMock on BSC testnet]
  H -->|adds, compares, pays while sealed| Z[Zama Protocol]
  W -->|signed request to read my number| Z
```

- `contracts/Held.sol`: the shares, dividends, transfers and proofs of one company.
- `contracts/HeldRegistry.sol`: sets up companies.
- `contracts/PracticeMoney.sol`: test dollars for the local chain only.
- `web/src/chain.ts`: the real version. `web/src/company.ts`: the practice version.
- `web/src/engrave.ts`: turns an encrypted value into line work.

## Choices worth a look

- The number of shares is fixed and public from the first minute. There is no way to make more, so nobody can be quietly diluted.
- "It adds up" is worked out again after every gift and every agreed transfer, over the sealed numbers. Only the one bit is opened.
- A transfer that is too large does not fail. A failure would tell everyone the holding is smaller than the amount. It moves zero, and from outside it looks the same.
- Buying after a dividend earns nothing from it. Selling after it loses nothing. The contract keeps an encrypted history for this.
- If the founder cannot cover a dividend, nothing moves, every payout is zero, and the public sees a no.
- The founder can show how many shares are out, but only after giving shares to at least three different people since the last time. Otherwise two totals could be subtracted to find one person.
- The auditor's access is a time limited permission in Zama's own access list. Our contract does not hand anything over for good.
- The question in a proof is encrypted too. Asking "at least 25 percent?" in public would already be a hint.

## Who can decrypt what

- A holder: their own shares, payouts and transfers.
- The founder: every holding, transfer and payout, because a company has to keep a register. Not the proofs.
- The reader of a proof: the question and the answer.
- An auditor: what the founder can read, until the day the founder picked.
- Everyone: the fixed total, "it adds up", "this dividend is fully paid for", and the number of shares out if the founder chose to show it.

## What still leaks

We would rather say it than have you find it.

- Wallet addresses, and that a wallet has a certificate. Names are typed into the page and never go on chain, except the company name.
- When things happen, and who did them.
- Who asked to pass shares to whom, and whether the founder agreed. Not how many.
- Who proved something to whom. Not what.
- Who the auditor is and until when.
- Turning ordinary test dollars into sealed ones, or back, shows that amount.
- People. Anyone who can read a number can repeat it, or open it for everyone.
- An auditor or a bank cannot unread what they read. Ending access stops new reading only.
- When the number of shares out is shown, holders who share notes can work out more about the others.

## Tests

37 contract tests and 10 web tests. The contract tests include:

- An attacker who tries every encrypted value the contract has ever exposed, as a stranger and as another investor, after a full year of company life.
- Copied and replayed encrypted inputs.
- Proofs at the exact edge.
- Auditor access running out and being ended early.
- Random company life compared with a plain notebook.
- A full company of 50 holders, with the compute of each large action measured. The heaviest, paying ten people at once, used 13.4 million of the 20 million units allowed in one transaction.

## On BSC testnet

- Registry: https://testnet.bscscan.com/address/0xde97ddbd40f7e634cc30dc503955382a780674fe
- Saltmarsh Cider, a made up company on the real network: https://testnet.bscscan.com/address/0x3D9f7A25Ab280e584cf87852348Aff212612Eaf7
- Its first dividend, declared with an encrypted rate: https://testnet.bscscan.com/tx/0xbd922cb69f81fff415583228c08076341d3e14a93d478639b5799482f253f9a8
- The payout to its one holder: https://testnet.bscscan.com/tx/0x0915cc28b639daec5ff4fb8ec048eae4645183edda8964453592f95b4dd73feb

In that run the founder opened a certificate in 16 seconds, and the whole dividend, from the free test dollars to the payout, took about 3 minutes.

## What is not done yet

- On BSC testnet, setting up a company, opening a certificate and paying a dividend have been done. Passing shares on, proofs and the auditor have only run on the local chain, which uses Zama's test version of the encryption.
- The testnet runs used a test wallet driven by a script through the real page. A wallet extension such as MetaMask has not been tried.
- No security audit. Do not use it for real shares.
- Nothing here is legal advice or makes a share legally valid.
- One company holds at most 50 people and 1,000,000,000 shares.
- A founder cannot hand the company to a new founder. If the founder loses their wallet, the company is stuck. This is the first thing to add.
- There is no way to recover a holder's lost wallet.

## Where it could go

- Founder handover and wallet recovery, with a waiting period.
- Vesting, and different kinds of shares.
- Who would pay: small companies that now pay a yearly fee for a share register, and the accountants who look after them.

## Versions

Solidity 0.8.28, `@fhevm/solidity` 0.14.9, OpenZeppelin confidential contracts 0.5.3, `@zama-fhe/sdk` 3.9.2, Hardhat 3, React and Vite. The full list is in the two `package.json` files.

## Pictures

The certificate on the front page (Argonaut Oil and Mining Company, 1900) and the dividend slip (City of Birmingham, 1927) are public domain scans from Wikimedia Commons. Neither has anything to do with Held.

MIT licence.
