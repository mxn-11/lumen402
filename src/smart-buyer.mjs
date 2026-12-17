// Buyer agent paying x402 from the budget-capped smart account.
// Custom authorizeEntry: signs the OZ v0.8.0 auth digest with the agent key,
// naming context rule 1 (the spending-limit rule).
import { readFileSync } from "node:fs";
import { wrapFetchWithPayment, x402Client } from "@x402/fetch";
import { ExactStellarScheme } from "@x402/stellar/exact/client";
import * as StellarSdk from "@stellar/stellar-sdk";
const { Address, xdr, Keypair, hash, Networks } = StellarSdk;

const agent = Keypair.fromSecret(readFileSync(process.env.HOME + "/.lumen402/agent.secret", "utf8").trim());
const contracts = JSON.parse(readFileSync(new URL("../data/contracts.json", import.meta.url), "utf8"));
const WALLET = contracts.agent_wallet.contractId;
const VERIFIER = contracts.ed25519_verifier.contractId;

async function authorizeEntry(entry, signer, validUntilLedgerSeq, networkPassphrase) {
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
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("account"), val: new Address(WALLET).toScVal() }),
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
}

const signer = {
  address: WALLET,
  signAuthEntry: async () => { throw new Error("unused: authorizeEntry override"); },
  authorizeEntry,
};
const client = new x402Client().register("stellar:testnet", new ExactStellarScheme(signer));
const fetchWithPay = wrapFetchWithPayment(fetch, client);
const url = process.argv[2] || "http://localhost:4021/signals/launches";
try {
  const res = await fetchWithPay(url);
  console.log("status", res.status);
  const pr = res.headers.get("payment-response");
  if (pr) console.log("payment-response", Buffer.from(pr, "base64").toString());
  console.log((await res.text()).slice(0, 300));
} catch (e) {
  console.log("FAILED:", e.message?.slice(0, 500));
}
