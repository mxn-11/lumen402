# Contracts

`agent-account/` is the modified OpenZeppelin stellar-contracts (v0.8.0)
multisig smart account used for the demo buyer wallets: an owner rule plus
an agent rule capped by the spending-limit policy (0.10 USDC/day) on the
testnet USDC contract. Deployed contract IDs and tx hashes are in
`data/contracts.json`. Verifier and spending-limit policy contracts are
unmodified upstream deployments.
