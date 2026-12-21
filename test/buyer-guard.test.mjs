import { test } from "node:test";
import assert from "node:assert/strict";
import * as StellarSdk from "@stellar/stellar-sdk";
import { assertAllowedInvocation, assertAllowedUrl, USDC_CONTRACT, PINNED_PAYTO } from "../src/buyer-guard.mjs";
const { Address, xdr, Networks, nativeToScVal } = StellarSdk;
const WALLET = "CA55A4RQUVB23TSB4IHMNYDLM2GGK3EL2EZ3M7DEZECPZPTVIKPRIDDO";
const EVIL = "GCO4E5FHXWJOQAUQLX5ALEZQ27LRF5OPHNFWHDFBXYVTV6GC4ZSPG4RX";

function entry({ contract = USDC_CONTRACT, fn = "transfer", from = WALLET, to = PINNED_PAYTO, amount = 100000n } = {}) {
  return { rootInvocation: new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: new Address(contract).toScAddress(),
        functionName: fn,
        args: [new Address(from).toScVal(), new Address(to).toScVal(), nativeToScVal(amount, { type: "i128" })],
      })),
    subInvocations: [],
  }) };
}
const ok = { wallet: WALLET, networkPassphrase: Networks.TESTNET };

test("F1: legitimate 0.01 transfer to pinned seller passes", () => {
  assert.doesNotThrow(() => assertAllowedInvocation(entry(), ok));
});
test("F1: wrong payTo rejected before signing", () => {
  assert.throws(() => assertAllowedInvocation(entry({ to: EVIL }), ok), /payTo/);
});
test("F1: amount above 0.05 rejected", () => {
  assert.throws(() => assertAllowedInvocation(entry({ amount: 600000n }), ok), /amount/);
});
test("F1: wrong contract / function / network rejected", () => {
  assert.throws(() => assertAllowedInvocation(entry({ contract: WALLET }), ok), /contract/);
  assert.throws(() => assertAllowedInvocation(entry({ fn: "approve" }), ok), /function/);
  assert.throws(() => assertAllowedInvocation(entry(), { ...ok, networkPassphrase: Networks.PUBLIC }), /network/);
});
test("F1: localhost seller payTo allowed only with allowAnyPayTo", () => {
  assert.doesNotThrow(() => assertAllowedInvocation(entry({ to: EVIL }), { ...ok, allowAnyPayTo: true }));
});
test("F1: origin allowlist", () => {
  assert.doesNotThrow(() => assertAllowedUrl("https://www.lumen402.xyz/signals/launches"));
  assert.doesNotThrow(() => assertAllowedUrl("http://localhost:4021/signals/launches"));
  assert.throws(() => assertAllowedUrl("https://example.com/signals/launches"), /origin/);
});
