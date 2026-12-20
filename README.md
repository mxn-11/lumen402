# Lumen402

Token-launch signals, sold per call. Agents pay with x402 on Stellar — no API keys, no subscriptions.

Built for Stellar Hacks: Full Orbit (Dec 2026). Work in progress.

## Run

```bash
npm install
npm run setup    # fund seller/buyer with testnet XLM (Friendbot) + USDC trustlines
# then claim testnet USDC for the buyer address printed by setup (Circle faucet)
npm start        # seller API + facilitator
npm run buyer    # buyer agent pays and fetches signals
```
