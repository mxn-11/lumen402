# Lumen402 — Architecture

Lumen402 sells token-launch signals per call over **x402** on **Stellar testnet**.
The buyer is an AI agent that pays from a **Soroban smart account** whose daily
spend is capped by an **on-chain policy**. No accounts, no API keys.

This document describes what runs where, how a paid call settles, and which
parts are enforced on-chain versus by the server.

## Components

```
                    +---------------------------------------------+
  buyer agent  ---> |  seller (Express, public $PORT)             |
  (own wallet or    |  /catalog                free               |
   demo pool)       |  /signals/launches       0.01 USDC (x402)   |
                    |  /signals/token/:slug    0.05 USDC (x402)   |
                    |  POST /api/run-agent     demo runner        |
                    |  /api/stats /api/decisions /health          |
                    |  /  /logo.png  /og.png                       |
                    +---------------------+-----------------------+
                                          | verify / settle
                                          v
                    +---------------------------------------------+
                    |  facilitator (Express, internal :4022)      |
                    |  @x402/core x402Facilitator                 |
                    |  ExactStellarScheme (testnet)               |
                    |  fee-payer sponsors transaction fees        |
                    +---------------------+-----------------------+
                                          |
                                          v
                    +---------------------------------------------+
                    |  Stellar testnet (Soroban)                  |
                    |  USDC SAC  CBIELTK6...                      |
                    |  spending-limit policy   CD274FJ5...         |
                    |  ed25519 verifier        CDGWBMI2...         |
                    |  smart accounts (30 demo wallets)           |
                    +---------------------------------------------+
```

Source map:

| Path | Role |
| --- | --- |
| `src/server.mjs` | single entry for Railway: spawns facilitator + seller, runs the daily refresh |
| `src/seller.mjs` | HTTP API, x402 paid routes, stats, decision log, demo agent runner, pool binding |
| `src/facilitator.mjs` | self-hosted x402 facilitator (`/verify`, `/settle`, `/supported`) |
| `src/agent.mjs` | demo buyer logic: discover → decide → pay → log |
| `src/smart-buyer.mjs` | x402 client wired to the smart account (`authorizeEntry` override) |
| `src/pool.mjs` | pure demo-pool wallet selection (unit-tested) |
| `src/signals.mjs` | reads the daily snapshot (`data/signals.json` or `DATA_DIR`) |
| `src/refresh.mjs` | pulls the DefiLlama protocols API, ranks pre-token protocols, writes the snapshot atomically |
| `src/decisions.mjs` | append-only JSONL decision log + spend helpers |
| `src/dashboard.html` | single-file dashboard (no build step) |
| `contracts/agent-account/` | Soroban contract source: OpenZeppelin stellar-contracts v0.8.0 agent account (modified, vendored) |
| `scripts/apply-patch.mjs` | re-applies the local `@x402/stellar` workaround after `npm install` (fails loudly if upstream shape changes) |
| `test/` | `node:test` suites: pool guard + dashboard static checks |
| `data/contracts.json` | deployed contract IDs, deploy/upload tx hashes, the 30 wallet demo pool |

## Paid call flow (x402 exact, Stellar)

1. Buyers call `GET /catalog` (free) — endpoints, prices, data freshness,
   `payTo`, top slugs.
2. A paid route is wrapped by `@x402/express` `paymentMiddleware`. With no
   payment the seller answers **402** with a `payment-required` header:
   `x402Version: 2`, `scheme: exact`, `network: stellar:testnet`,
   `amount: 100000` (0.01 USDC, 7 decimals), `asset` (USDC SAC), `payTo`,
   `maxTimeoutSeconds: 300`, `extra.areFeesSponsored: true`, and
   `resource.url` derived from the request (`trust proxy` is on so it is
   `https://`).
3. The buyer's x402 client builds an exact USDC transfer (Soroban
   `invoke_host_function`) and signs the Soroban authorization entry.
4. The buyer retries with `X-PAYMENT`. The seller asks the facilitator to
   **verify**, serves the payload, then **settles** the transaction on-chain
   (fee sponsored by the facilitator fee-payer).
5. The response carries `payment-response` (base64 JSON with `transaction`,
   `payer`). The seller logs settled external payments (payer not in
   `demo_pool`) to `external.jsonl`; demo payments are in the decision log.

Unknown slugs return **404 before payment**, so no one is charged for missing
data.

## Smart account and spending limit

The demo buyer pays from a Soroban smart account (`contracts/agent-account/`):

- Rule 0 ("owner"): default context, owner signer.
- Rule 1 ("agent"): `ContextRuleType::CallContract(USDC)`, signer = agent key
  via the **ed25519 verifier** contract, with the **spending-limit policy**
  installed (`spending_limit = 1_000_000` = 0.10 USDC, `period_ledgers = 17_280`
  ≈ 1 day) and `valid_until_ledger` set.
- `__check_auth` delegates to `smart_account::do_check_auth`, which checks
  signatures then runs installed policies for the matching context.

Consequences:

- The agent key can only call the USDC token contract inside rule 1.
- A call that would push spend past 0.10 USDC/day is rejected **by the policy
  contract** with `HostError: Error(Auth, InvalidAction)`. The server never
  enforces the cap; it only logs the rejection.
- The signing flow lives in `src/smart-buyer.mjs`: the authorization digest is
  built over `HashIdPreimageSorobanAuthorizationWithAddress` (SDK 17.5,
  ADDRESS_V2 credentials), then the OZ rule digest binds `account`,
  `context_rule_ids = [1]`, and `signature_payload`; the agent signs with its
  ed25519 key and names the verifier as external signer.

Deployed on Stellar testnet — full list in `data/contracts.json`:

| Role | Contract |
| --- | --- |
| Spending-limit policy | `CD274FJ5FSHWWNRLPRXNTJNAUM53DOXBMWO4FFUQUEINGI2SYSKKFXIU` |
| Ed25519 verifier | `CDGWBMI2M6KMWMAEXIZ3E2CC3YO3VPJDZ43HREXABLT5K6J6L3NBSKSW` |
| Smart account (agent) | `CA55A4RQUVB23TSB4IHMNYDLM2GGK3EL2EZ3M7DEZECPZPTVIKPRIDDO` |

## Upstream x402 bug

`@x402/stellar@2.34.0` facilitator verification rejected any smart-account
payer: `validateSimulationEvents` returned `event_not_transfer` on the first
contract event that is not `transfer`, but `__check_auth` legitimately emits
verifier/policy events before the transfer. We reported it
([x402-foundation/x402#4788](https://github.com/x402-foundation/x402/issues/4788),
fix PR [#4796](https://github.com/x402-foundation/x402/pull/4796), closed
without merge at the time of writing), patched it locally
(`scripts/apply-patch.mjs`), and run our own facilitator. `FACILITATOR_URL` is
env-configured, so the deployment can switch back to a hosted facilitator once
upstream ships a fix.

## Data pipeline

`src/refresh.mjs` runs once at boot and every 24h (`src/server.mjs`; a failed
run is retried 3× at 10-minute intervals):

1. Fetch `https://api.llama.fi/protocols`.
2. Keep protocols without a token (`isPreToken`), rank by TVL.
3. Estimate `implied_value_usd` from a transparent comparables model:
   category median multiple × maturity/growth adjustments over TVL. The inputs
   (`multiple`, `multiple_source`, `growth_pct`, `growth_multiplier`,
   `maturity_multiplier`) are stored per signal.
4. Write `signals.json` atomically (`tmp` + rename) with `as_of` (UTC date),
   `source`, `count` and `signals[]`.

`seller.mjs` marks the snapshot `stale` after 48h; the agent refuses to pay for
stale data and logs the skip.

## Demo pool and abuse controls

- 30 smart accounts (`demo_pool`), each independent with a 0.10 USDC/day
  on-chain cap. Total exposure is therefore bounded by the policy, not by the
  server.
- A visitor is hashed from `ip + user-agent` (cookie mirrors the hash;
  `trust proxy` is set so the IP is the client). First run binds a wallet.
- `src/pool.mjs` `pickWallet()` rules (unit-tested in `test/pool.test.mjs`):
  untouched wallet for a new visitor; never hand the same untouched wallet to
  two visitors; at most **6 new bindings per rolling hour**; the last **6
  untouched wallets are held back**; beyond that a visitor shares the
  least-spent used wallet (the dashboard shows that wallet's real budget).
- `GET /api/stats` is strictly read-only (never binds a wallet).
- A global in-process lock allows one demo run at a time (409 otherwise);
  per-visitor cooldown is 60s (429).
- `POST /api/run-agent` has no auth by design (public demo). It can only spend
  from the bound pool wallet, through the seller's own endpoints, and only for
  a slug from `catalog.top`.

## Demo agent decisions (`src/agent.mjs`)

- `full`: buy `/signals/launches` (0.01), buy detail for top signal (0.05),
  then attempt a second detail call that would exceed the cap → rejected.
- `launches`: only the list. `detail`: only the detail (chosen or top slug).
- Skips (logged, no payment) when the snapshot is stale, when the remaining
  budget cannot cover the mode, or when the wallet is already at the cap.
- Every decision is appended to `decisions.jsonl`:
  `{ ts, action, endpoint, price_usdc, reason, outcome, tx?, payer?, error? }`.

## State and files

| File (under `DATA_DIR`, default `./data`) | Content |
| --- | --- |
| `signals.json` | daily snapshot (also committed as a fallback) |
| `decisions.jsonl` | demo agent decisions + settled demo payments |
| `external.jsonl` | settled payments from payers outside `demo_pool` |
| `visitor-wallets.json` | visitor → `{ wallet, ts }` bindings |

Counters on the dashboard are always split: **demo** activity (labelled demo,
not traction) versus **external testnet** payments.

## Deployment (Railway)

One service, one process tree: `npm start` → `src/server.mjs` spawns the
facilitator (internal `:4022`) and the seller (public `$PORT`), runs refresh at
boot, and exits the whole tree if a child exits. `railway.json` sets the start
command and `/health` check. Push access and secrets (`SELLER_SECRET`,
`FACILITATOR_SECRET` or `~/.lumen402/feepayer.secret`) live only in the
environment; nothing secret is committed.

## Tests

```bash
npm test   # node --test test/*.test.mjs
```

- `test/pool.test.mjs` — 7 cases for the pool guard (fresh wallets, hourly cap,
  reserve, legacy string bindings, least-spent sharing, cap expiry).
- `test/dashboard.test.mjs` — static checks on `src/dashboard.html`: no
  duplicate element ids, every `$("id")` lookup exists, every in-page anchor
  points at an existing id.

The contract crate (`contracts/agent-account/`) carries its own Rust tests
(`src/test.rs`) built on OpenZeppelin stellar-contracts.

## Non-goals and known limits

- Testnet only; USDC is testnet USDC. Data is a daily snapshot, sample-grade.
- The browser demo shows a teaser (names/categories) of what the paying agent
  received; the full payload goes only to the payer.
- The demo button needs server-side demo-pool keys; a fresh clone gets a clear
  503 and uses `npm run buyer` (classic wallet) instead.
- No prebuilt contract `.wasm` is committed; `src/deploy-wallet.mjs` builds and
  deploys from an OZ stellar-contracts checkout.
