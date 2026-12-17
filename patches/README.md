# Patch: @x402/stellar facilitator rejects smart-account payers

`validateSimulationEvents` returns `event_not_transfer` on the first
non-transfer contract event. A smart account's `__check_auth` emits such
events (verifier/policy), so every smart-account payment fails verify —
including on OpenZeppelin Channels (observed 17 Dec 2026).

Fix: `continue` instead of returning invalid. The transfer event itself is
still fully validated (from/to/amount/asset, exactly one).

Applied to both esm and cjs builds in node_modules. Reapply after npm install:
`node scripts/apply-patch.mjs`
