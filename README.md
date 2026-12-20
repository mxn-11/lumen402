# Lumen402

Token-launch signals, sold per call. Buyer agents pay with x402 on Stellar
testnet — no API keys, no subscriptions, no accounts. A vending machine
for data, where the customers are agents.

**Live demo:** https://www.lumen402.xyz — run the buyer agent in your
browser, watch it discover, decide, pay, and get blocked by its on-chain
budget policy when it tries to overspend.

Built for Stellar Hacks: Full Orbit (Dec 2026).

## How it works

- `GET /catalog` — free discovery: endpoints, prices, data freshness.
- `GET /signals/launches` — **0.01 USDC** via x402. Ranked pre-token
  protocols (TVL, 7d change, implied value from a comparables model).
- `GET /signals/token/:slug` — **0.05 USDC** via x402. Per-token detail.
- Data is a daily snapshot from the free DefiLlama protocols API, labeled
  with `as_of` and fresh/stale. Testnet data is sample-grade; mainnet is
  the Q1 2027 target with fuller, more verified sources.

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
faucet); create the USDC trustline before claiming the faucet.

## Run locally

```bash
npm install
npm run setup    # fund seller/buyer with testnet XLM (Friendbot) + USDC trustlines
# then claim testnet USDC for the buyer address printed by setup (Circle faucet)
npm start        # seller API + facilitator
npm run buyer    # buyer agent pays and fetches signals
```

## On-chain references (Stellar testnet)

- Spending-limit policy: `CD274FJ5FSHWWNRLPRXNTJNAUM53DOXBMWO4FFUQUEINGI2SYSKKFXIU`
- Ed25519 verifier: `CDGWBMI2M6KMWMAEXIZ3E2CC3YO3VPJDZ43HREXABLT5K6J6L3NBSKSW`
- Demo agent smart account: `CA55A4RQUVB23TSB4IHMNYDLM2GGK3EL2EZ3M7DEZECPZPTVIKPRIDDO`
- Full IDs and deploy tx hashes: `data/contracts.json`

## Upstream bug found and fixed

Smart-account x402 payments were rejected by `@x402/stellar` event
validation (`__check_auth` events precede the transfer event). We patched
it locally (`patches/README.md`, reapplied on `postinstall`), run a
self-hosted facilitator, and reported upstream:
[x402#4788](https://github.com/x402-foundation/x402/issues/4788) with fix
PR [x402#4796](https://github.com/x402-foundation/x402/pull/4796).
`FACILITATOR_URL` is env-configured, so the demo can switch back to OZ
Channels once upstream ships the fix.

## Prior work declaration

Built during the hackathon window (kickoff 17 Dec 2026). Data source is
the public DefiLlama API; smart-account contracts derive from
OpenZeppelin stellar-contracts v0.8.0 examples, modified and vendored in
`contracts/`. No prior Lumen402 codebase existed before the window.
