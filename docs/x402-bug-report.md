# Title
[stellar] Facilitator verify rejects smart-account payers: validateSimulationEvents returns event_not_transfer on first non-transfer event

# Body
## Summary

`ExactStellarScheme` facilitator verification fails for any payment where the
payer is a Soroban smart account (contract account with `__check_auth`), with:

```
invalid_exact_stellar_payload_event_not_transfer
```

Classic (G) account payers verify and settle fine. The same payload settles
successfully once the one-line fix below is applied.

## Root cause

In `validateSimulationEvents`
(`typescript/packages/mechanisms/stellar/src/exact/facilitator/scheme.ts`,
published in `@x402/stellar@2.34.0`), the loop over simulation diagnostic
events returns an invalid response on the **first** contract event whose first
topic is not `transfer`:

```ts
if (topics.length < 3 || topic.type !== "scvSymbol" || topic.sym.toString() !== "transfer") {
  return invalidVerifyResponse(
    "invalid_exact_stellar_payload_event_not_transfer",
    fromAddress
  );
}
```

A smart account's `__check_auth` legitimately emits non-transfer contract
events before the token transfer (e.g. OpenZeppelin `stellar-accounts`
verifier/policy contracts emit `fn_call`/`verify`/`enforce` diagnostic
events). Verification therefore always fails for smart-account payers, even
though the transfer event itself is present and correct.

This also affects hosted facilitators built on this package: we observed the
same rejection from OpenZeppelin Channels testnet
(`https://channels.openzeppelin.com/x402/testnet`).

## Reproduction (Stellar testnet)

- Payer: OpenZeppelin smart account
  `CAACMMXWN5ENF7PBCM2SMHXZBGYW7ESLK4SMFS5HBL3OFTCRSEPBHCRF`
  (ed25519 verifier + spending-limit policy, agent context rule)
- Client: `@x402/fetch` + `@x402/stellar@2.34.0` `ExactStellarScheme` with a
  custom `authorizeEntry` signer for the contract account
- Seller endpoint returns 402 for 0.01 USDC (`stellar:testnet`); client signs
  and retries; facilitator `/verify` responds
  `invalid_exact_stellar_payload_event_not_transfer`.

## Fix

Skip non-transfer events instead of failing; the transfer event is still
fully validated afterwards (exactly one, from/to/amount/asset):

```diff
         if (topics.length < 3 || topic.type !== "scvSymbol" || topic.sym.toString() !== "transfer") {
-          return invalidVerifyResponse(
-            "invalid_exact_stellar_payload_event_not_transfer",
-            fromAddress
-          );
+          continue;
         }
```

With this change, the smart-account payment verifies and settles:
tx `57e4bc77516af89b0e7c32435ad93bd37cb0046e424dfb214655fd2fbb052cdd`
(testnet, payer = smart account above).

Happy to open a PR with this change plus a test if that helps.
