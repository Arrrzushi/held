<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/hero-still.webp">
    <img src="docs/hero.webp" alt="A wooden drawer marked 1900 opens. Inside is an old share certificate. Its gold seal turns, and two black strips slide over the number of shares" width="830">
  </picture>
</p>

# Held

Shares in a private company, kept on a blockchain. Anyone can check they add up. Strangers can't see who owns how many.

**[Run it on your computer](#run-it)** or **[see the contract on the BNB test network](https://testnet.bscscan.com/address/0xde97ddbd40f7e634cc30dc503955382a780674fe)**

<sub>This is the story of an old share certificate. The paper is real, from 1900, and has nothing to do with Held. Meera and her company are made up. The screens are the real app.</sub>

## There used to be a drawer

The paper says Peter Stone owns 4,000 shares. In a drawer, that was nobody else's business. On an ordinary blockchain there is no drawer. Everybody can read everything, all the time.

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/eyes-still.webp">
    <img src="docs/eyes.webp" alt="Fourteen eyes drawn in fine banknote lines open and stare at a card that says Peter Stone owns 4,000. A black strip covers the number and the eyes lose it" width="830">
  </picture>
</p>

## So it learned to cover its number

The owner can look. Everybody else sees that there is a number, and not what it is.

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/cover-still.webp">
    <img src="docs/cover.webp" alt="The Held home page. Pressing What the owner sees slides the black strips off the certificate. Pressing What everyone sees slides them back" width="830">
  </picture>
</p>

## Its grandchildren hide in plain sight

In Held, each hidden amount becomes a pattern, drawn from the locked number itself. If you are allowed to read it, the same lines bend into digits.

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/list-still.webp">
    <img src="docs/list.webp" alt="The list of owners of Marigold Looms. Anyone sees patterns. Meera sees only her own 1,250. The founder and the auditor see every number. The total, 10,000, is always public" width="830">
  </picture>
</p>

## Payday, and nobody peeks

Meera opens her own shares and collects her part of the profit. Anyone can check that the money was really there. Only the founder, and an auditor they let in, can also see how much she got.

<p align="center">
  <img src="docs/phone-2.webp" alt="On a phone, Meera sees 1,250 next to her own name and patterns next to everybody else" width="270">
  <img src="docs/phone-3.webp" alt="On a phone, Meera’s certificate says 1,250 shares, with a dividend waiting below it" width="270">
</p>

## A bank knocks

Does Meera own at least 10 percent? The bank gets one word, and never the number.

<p align="center">
  <img src="docs/bank.webp" alt="Does Meera Nair own at least 10 percent of the shares given out by Marigold Looms? Yes" width="470">
</p>

## How it works

<p align="center">
  <picture>
    <source media="(max-width: 600px)" srcset="docs/works-tall.svg">
    <img src="docs/works.svg" alt="A number is typed, sealed in the browser, added to other sealed numbers by the contract, and opened only by the person it belongs to" width="830">
  </picture>
</p>

The locks are made by the [Zama Protocol](https://www.zama.org), which can add and compare numbers without opening them. [The longer version](docs/how-it-works.md) says who can read what, and what still leaks.

## Run it

You need Node 22.18 or newer. No wallet and no money.

```
npm run setup
npm start
```

Open http://127.0.0.1:4176 and be anyone in the company. Run every check with `npm run check`.

Built with Solidity, Hardhat, OpenZeppelin confidential contracts, the Zama Protocol and React.

## What it can't promise

- This is a trial. There has been no security audit, the money is not real, and these are not legal shares.
- Wallet addresses, dates and who dealt with whom can still be seen. Only the amounts are hidden.
- Setting up a company, giving shares and paying a dividend have run on the BNB test network. Passing shares on, the bank's question and the auditor have only run on a local chain.
- A browser wallet such as MetaMask has not been tried.

## Licence

MIT, see [LICENSE](LICENSE). The certificate is a public domain scan from Wikimedia Commons.
