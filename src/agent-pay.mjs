// Agent spends from smart account under spending-limit policy (SDK 17.5,
// ADDRESS_V2 credentials). Usage: node src/agent-pay.mjs <amount> <pay_to>
import { readFileSync } from "node:fs";
import * as StellarSdk from "@stellar/stellar-sdk";
const { rpc, TransactionBuilder, Operation, Address, xdr, Keypair, hash, Networks, nativeToScVal } = StellarSdk;
const server = new rpc.Server("https://soroban-testnet.stellar.org");
const fee = Keypair.fromSecret(readFileSync(process.env.HOME + "/.lumen402/feepayer.secret", "utf8").trim());
const agent = Keypair.fromSecret(readFileSync(process.env.HOME + "/.lumen402/agent.secret", "utf8").trim());
const contracts = JSON.parse(readFileSync(new URL("../data/contracts.json", import.meta.url), "utf8"));
const WALLET = contracts.agent_wallet.contractId, TOKEN = contracts.agent_wallet.token;
const VERIFIER = contracts.ed25519_verifier.contractId;
const [amount, payTo] = process.argv.slice(2);

const op = (auth) => Operation.invokeContractFunction({
  contract: TOKEN, function: "transfer",
  args: [new Address(WALLET).toScVal(), new Address(payTo).toScVal(), nativeToScVal(BigInt(amount), { type: "i128" })],
  ...(auth ? { auth } : {}),
});
const build = async (o) => new TransactionBuilder(await server.getAccount(fee.publicKey()),
  { fee: "1000000", networkPassphrase: Networks.TESTNET }).addOperation(o).setTimeout(120).build();

const sim1 = await server.simulateTransaction(await build(op()));
if (rpc.Api.isSimulationError(sim1)) { console.log("SIM1 REJECTED:", sim1.error.split("\n")[0]); process.exit(2); }
const entry = sim1.result.auth.find((a) => a.credentials.type === "sorobanCredentialsAddressV2"
  && Address.fromScAddress(a.credentials.addressV2.address).toString() === WALLET);
const creds = entry.credentials.addressV2;
const validUntil = (await server.getLatestLedger()).sequence + 60;
creds.signatureExpirationLedger = validUntil;

const signaturePayload = hash(xdr.HashIdPreimage.envelopeTypeSorobanAuthorizationWithAddress(
  new xdr.HashIdPreimageSorobanAuthorizationWithAddress({
    networkId: hash(Buffer.from(Networks.TESTNET)), nonce: creds.nonce,
    signatureExpirationLedger: validUntil, invocation: entry.rootInvocation,
    address: creds.address,
  })).toXdr());
const ruleIds = xdr.ScVal.scvVec([xdr.ScVal.scvU32(1)]);
const preimage = xdr.ScVal.scvMap([
  new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("account"), val: new Address(WALLET).toScVal() }),
  new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("context_rule_ids"), val: ruleIds }),
  new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("signature_payload"), val: xdr.ScVal.scvBytes(signaturePayload) }),
]);
const digest = hash(preimage.toXdr());
const signer = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("External"), new Address(VERIFIER).toScVal(), xdr.ScVal.scvBytes(agent.rawPublicKey())]);
creds.signature = xdr.ScVal.scvMap([
  new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("context_rule_ids"), val: ruleIds }),
  new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("signers"), val: xdr.ScVal.scvMap([new xdr.ScMapEntry({ key: signer, val: xdr.ScVal.scvBytes(agent.sign(digest)) })]) }),
]);

const tx = await build(op([entry]));
const sim2 = await server.simulateTransaction(tx);
if (rpc.Api.isSimulationError(sim2)) {
  console.log("REJECTED:", sim2.error.match(/Error\(Contract, #\d+\)/g)?.pop() ?? sim2.error.split("\n")[0]);
  if (process.env.DEBUG) { console.log(sim2.error.slice(0,800)); for (const e of sim2.events ?? []) console.log(JSON.stringify(e).slice(0,300)); }
  process.exit(2);
}
const ready = rpc.assembleTransaction(tx, sim2).build();
ready.sign(fee);
const sent = await server.sendTransaction(ready);
const res = await server.pollTransaction(sent.hash, { attempts: 30 });
console.log(res.status, sent.hash);
