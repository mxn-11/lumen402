// Buyer agent paying x402 from the budget-capped smart account.
// Custom authorizeEntry: signs the OZ v0.8.0 auth digest with the agent key,
// naming context rule 1 (the spending-limit rule).
import { readFileSync } from "node:fs";
import { wrapFetchWithPayment, x402Client } from "@x402/fetch";
import { ExactStellarScheme } from "@x402/stellar/exact/client";
import * as StellarSdk from "@stellar/stellar-sdk";
const { Address, xdr, Keypair, hash, Networks } = StellarSdk;
import { assertAllowedInvocation, assertAllowedUrl, isLocalUrl } from "./buyer-guard.mjs";

const agent = Keypair.fromSecret(process.env.AGENT_SECRET ||
  readFileSync(process.env.HOME + "/.lumen402/agent.secret", "utf8").trim());
const contracts = JSON.parse(readFileSync(new URL("../data/contracts.json", import.meta.url), "utf8"));
const WALLET = contracts.agent_wallet.contractId;
const VERIFIER = contracts.ed25519_verifier.contractId;

function makeAuthorizeEntry(wallet, allowAnyPayTo = false) { return async function authorizeEntry(entry, signer, validUntilLedgerSeq, networkPassphrase) {
  // F1: refuse to sign anything but the pinned USDC transfer (see buyer-guard).
  assertAllowedInvocation(entry, { wallet, networkPassphrase, allowAnyPayTo });
  const creds = entry.credentials.addressV2 ?? entry.credentials.address;
  creds.signatureExpirationLedger = validUntilLedgerSeq;
  const withAddress = entry.credentials.type === "sorobanCredentialsAddressV2";
  const preimage = withAddress
    ? xdr.HashIdPreimage.envelopeTypeSorobanAuthorizationWithAddress(new xdr.HashIdPreimageSorobanAuthorizationWithAddress({
        networkId: hash(Buffer.from(networkPassphrase)), nonce: creds.nonce,
        signatureExpirationLedger: validUntilLedgerSeq, invocation: entry.rootInvocation, address: creds.address }))
    : xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(new xdr.HashIdPreimageSorobanAuthorization({
        networkId: hash(Buffer.from(networkPassphrase)), nonce: creds.nonce,
        signatureExpirationLedger: validUntilLedgerSeq, invocation: entry.rootInvocation }));
  const signaturePayload = hash(preimage.toXdr());
  const ruleIds = xdr.ScVal.scvVec([xdr.ScVal.scvU32(1)]);
  const digestPreimage = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("account"), val: new Address(wallet).toScVal() }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("context_rule_ids"), val: ruleIds }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("signature_payload"), val: xdr.ScVal.scvBytes(signaturePayload) }),
  ]);
  const digest = hash(digestPreimage.toXdr());
  const signerVal = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("External"), new Address(VERIFIER).toScVal(), xdr.ScVal.scvBytes(agent.rawPublicKey())]);
  creds.signature = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("context_rule_ids"), val: ruleIds }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("signers"), val: xdr.ScVal.scvMap([new xdr.ScMapEntry({ key: signerVal, val: xdr.ScVal.scvBytes(agent.sign(digest)) })]) }),
  ]);
  return entry;
}; }

function fetchWithPayFor(wallet, url) {
  const signer = { address: wallet,
    signAuthEntry: async () => { throw new Error("unused: authorizeEntry override"); },
    authorizeEntry: makeAuthorizeEntry(wallet, isLocalUrl(url)) };
  const client = new x402Client().register("stellar:testnet", new ExactStellarScheme(signer));
  return wrapFetchWithPayment(fetch, client);
}

export const AGENT_WALLET = WALLET;

// Pay for one x402 resource from the budget-capped smart account.
// Returns { status, tx, payer, body } — tx/payer from the payment-response
// header when settlement succeeded. Throws on payment rejection (e.g. the
// on-chain spending-limit policy refusing an over-budget call).
export async function payFetch(url, wallet = WALLET) {
  assertAllowedUrl(url); // F1: never pay an origin outside the allowlist
  const res = await fetchWithPayFor(wallet, url)(url);
  const pr = res.headers.get("payment-response");
  const payment = pr ? JSON.parse(Buffer.from(pr, "base64").toString()) : null;
  const body = await res.json().catch(() => null);
  return { status: res.status, tx: payment?.transaction || null, payer: payment?.payer || null, body };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const url = process.argv[2] || "http://localhost:4021/signals/launches";
  try {
    const r = await payFetch(url);
    console.log("status", r.status, "tx", r.tx, "payer", r.payer);
    console.log(JSON.stringify(r.body).slice(0, 300));
  } catch (e) {
    console.log("FAILED:", e.message?.slice(0, 500));
  }
}
