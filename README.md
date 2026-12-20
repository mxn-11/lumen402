# Lumen402

Token-launch signals, sold per call. Buyer agents pay with x402 on Stellar
testnet — no API keys, no subscriptions, no accounts. A vending machine
for data, where the customers are agents.

**Live demo:** https://www.lumen402.xyz — run the buyer agent in your
browser, watch it discover, decide, pay, and get blocked by its on-chain
budget policy when it tries to overspend.

Built for Stellar Hacks: Full Orbit (Dec 2026).

![Lumen402 dashboard](https://www.lumen402.xyz/og.png) Licence: MIT (see `LICENSE`).

## How it works

- `GET /catalog` — free discovery: endpoints, prices, data freshness.
- `GET /signals/launches` — **0.01 USDC** via x402. Ranked pre-token
  protocols (TVL, 7d change, implied value from a comparables model).
- `GET /signals/token/:slug` — **0.05 USDC** via x402. Per-token detail.
- Data is a daily snapshot from the free DefiLlama protocols API, labeled
  with `as_of` and fresh/stale. Testnet data is sample-grade; mainnet is
  the Q1 2027 target with fuller, more verified sources.

Architecture, paid-call sequence, contract roles and abuse controls:
[`docs/architecture.md`](docs/architecture.md).

## The budget policy is the point

The demo buyer pays from a Soroban smart account (modified OpenZeppelin
stellar-contracts agent account, source in `contracts/agent-account/`)
with a spending-limit policy: **0.10 USDC/day**, enforced on-chain.
Launches (0.01) + detail (0.05) settle; a second detail (0.11 total) is
rejected by the policy contract, not by our server. The operator sets the
budget; the agent cannot exceed it, and the LLM never holds keys.

Demo stats and live-testnet stats are shown separately on the dashboard.
Demo calls are labeled demo and are not traction.

## Buy it yourself

Any x402 buyer agent can pay from its own wallet:

```bash
npm i @x402/fetch @x402/stellar
```

```js
// buyer.mjs
import { wrapFetchWithPayment, x402Client } from "@x402/fetch";
import { ExactStellarScheme } from "@x402/stellar/exact/client";
import { createEd25519Signer } from "@x402/stellar";
const signer = createEd25519Signer(process.env.BUYER_SECRET, "stellar:testnet");
const client = new x402Client().register("stellar:testnet", new ExactStellarScheme(signer));
const res = await wrapFetchWithPayment(fetch, client)("https://www.lumen402.xyz/signals/launches");
console.log(res.status, await res.text());
```

```bash
BUYER_SECRET=S... node buyer.mjs
```

Fund the buyer with testnet XLM (Friendbot) and testnet USDC (Circle
faucet: https://faucet.circle.com — pick Stellar testnet). USDC needs a
trustline first; `npm run setup` creates it for you.

## Run locally (fresh clone)

Requires Node >= 20. No secrets are committed; everything is testnet only.

```bash
npm install      # also reapplies the local @x402/stellar patch (postinstall)
npm run setup    # Friendbot XLM for seller/buyer + USDC trustlines
npm test         # unit tests: demo-pool guard + dashboard static checks
npm start        # the one command: facilitator (:4022) + seller (:4021) + daily refresh
```

On first boot `npm start` generates a facilitator fee-payer key at
`~/.lumen402/feepayer.secret` and prints its address. It sponsors transaction
fees, so fund it with testnet XLM before the first payment:

```bash
curl "https://friendbot.stellar.org/?addr=<feepayer address>"
```

Then claim testnet USDC (Circle faucet: https://faucet.circle.com, choose
Stellar testnet) for the buyer address printed by `npm run setup`; the
trustline already exists from setup. Pay a real 402 call from that classic
wallet:

```bash
npm run buyer    # 0.01 USDC to your local seller, settles on testnet
```

Environment variables (all optional for the local demo):

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4021` | seller (public) port |
| `FACILITATOR_PORT` | `4022` | internal facilitator port |
| `FACILITATOR_URL` | `http://localhost:4022` | point at another facilitator (e.g. OZ Channels) |
| `SELLER_SECRET` | generated `.wallets.json` | seller keypair in a hosted deploy |
| `BUYER_SECRET` | from `.wallets.json` | classic buyer keypair |
| `DATA_DIR` | `./data` | where `signals.json`, `decisions.jsonl`, `external.jsonl` live |
| `OZ_API_KEY` | — | bearer token if `FACILITATOR_URL` requires one |

### What runs where

| | hosted (`www.lumen402.xyz`) | fresh clone |
| --- | --- | --- |
| Dashboard **Run buyer agent** button | works: pays from the server-side demo pool of 30 smart accounts | returns 503: demo-pool agent keys are server-side and not in the repo |
| `npm run buyer` (classic wallet) | works against the live seller | works against `localhost:4021` |
| Smart-account agent | what the demo button runs | needs `~/.lumen402/agent.secret` and a deployed smart account (`src/deploy-wallet.mjs`; `contracts/agent-account/` holds the Rust source, no prebuilt `.wasm` is committed) |

Demo pool guard: the demo button runs from 30 smart accounts (0.10 USDC/day
each, enforced on-chain). New visitors get an untouched wallet, but new
bindings are capped at 6 per rolling hour and the last 6 untouched wallets
are held back, so one script rotating User-Agents cannot empty the pool
before judges arrive. Beyond the cap a new visitor shares the least-spent
used wallet and the dashboard shows that wallet's real remaining budget.

## On-chain references (Stellar testnet)

- Spending-limit policy: [`CD274FJ5FSHWWNRLPRXNTJNAUM53DOXBMWO4FFUQUEINGI2SYSKKFXIU`](https://stellar.expert/explorer/testnet/contract/CD274FJ5FSHWWNRLPRXNTJNAUM53DOXBMWO4FFUQUEINGI2SYSKKFXIU)
- Ed25519 verifier: [`CDGWBMI2M6KMWMAEXIZ3E2CC3YO3VPJDZ43HREXABLT5K6J6L3NBSKSW`](https://stellar.expert/explorer/testnet/contract/CDGWBMI2M6KMWMAEXIZ3E2CC3YO3VPJDZ43HREXABLT5K6J6L3NBSKSW)
- Demo agent smart account: [`CA55A4RQUVB23TSB4IHMNYDLM2GGK3EL2EZ3M7DEZECPZPTVIKPRIDDO`](https://stellar.expert/explorer/testnet/contract/CA55A4RQUVB23TSB4IHMNYDLM2GGK3EL2EZ3M7DEZECPZPTVIKPRIDDO)
- Full IDs and deploy tx hashes: `data/contracts.json`

## What is real, what is not (honest status)

- **Real:** the x402 402 challenge and settlement on Stellar testnet; the
  smart-account spending-limit policy enforced on-chain (a second 0.05 USDC
  detail call is rejected with `HostError: Error(Auth, InvalidAction)` by the
  policy contract, not by the server); the decision log with tx hashes;
  `/catalog` prices and freshness.
- **Sample-grade:** the implied-value model is a simple comparables heuristic
  over DefiLlama TVL; data is a daily snapshot, not live; USDC here is testnet
  USDC. The browser demo shows a teaser (names and categories) of what the
  paying agent received; the full payload goes only to the payer.
- **Not built yet (roadmap):** mainnet, buyer SDK, paid alerts, further data
  sources.

## Upstream bug found and reported

Smart-account x402 payments were rejected by `@x402/stellar@2.34.0` event
validation (`__check_auth` emits non-transfer events before the transfer
event). We patched it locally (`patches/README.md`, reapplied on
`postinstall`), run a self-hosted facilitator, and reported upstream:
[x402#4788](https://github.com/x402-foundation/x402/issues/4788) with fix PR
[x402#4796](https://github.com/x402-foundation/x402/pull/4796). As of 20 Dec
2026 the issue is confirmed by a maintainer and the PR is **closed without
merge**; the one-line change lives in `scripts/apply-patch.mjs` and is what
makes smart-account payers verify today. `FACILITATOR_URL` is env-configured,
so the demo can switch back to OZ Channels once upstream ships a fix.

## Prior work declaration

Built during the hackathon window (kickoff 17 Dec 2026). Data source is
the public DefiLlama API; smart-account contracts derive from
OpenZeppelin stellar-contracts v0.8.0 examples, modified and vendored in
`contracts/`. No prior Lumen402 codebase existed before the window.
