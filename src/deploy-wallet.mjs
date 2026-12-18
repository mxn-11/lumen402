// Deploy agent smart account: owner rule + agent rule capped by spending-limit
// policy on the testnet USDC contract. Limit 0.10 USDC/day for the demo:
// launches 0.01 + detail 0.05 passes, a second detail is rejected on-chain.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import * as StellarSdk from "@stellar/stellar-sdk";
const { rpc, TransactionBuilder, Operation, Address, xdr, Keypair, Networks, nativeToScVal } = StellarSdk;
const server = new rpc.Server("https://soroban-testnet.stellar.org");
const fee = Keypair.fromSecret(readFileSync(process.env.HOME + "/.lumen402/feepayer.secret", "utf8").trim());
const contracts = JSON.parse(readFileSync(new URL("../data/contracts.json", import.meta.url), "utf8"));
const USDC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";

async function submit(tx) {
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error("sim: " + sim.error);
  const prepared = rpc.assembleTransaction(tx, sim).build();
  prepared.sign(fee);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") throw new Error("send failed");
  const got = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (got.status !== "SUCCESS") throw new Error("tx " + got.status + " " + sent.hash);
  return { hash: sent.hash, returnValue: got.returnValue };
}
const build = async (op) => new TransactionBuilder(await server.getAccount(fee.publicKey()),
  { fee: "1000000", networkPassphrase: Networks.TESTNET }).addOperation(op).setTimeout(120).build();

const wasm = readFileSync(process.env.HOME + "/workspace/oz-stellar/target/wasm32v1-none/release/agent_account_example.wasm");
const wasmHash = createHash("sha256").update(wasm).digest();
console.log("upload", (await submit(await build(Operation.uploadContractWasm({ wasm })))).hash);

const signer = (pub) => xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("External"),
  new Address(contracts.ed25519_verifier.contractId).toScVal(),
  xdr.ScVal.scvBytes(Keypair.fromPublicKey(pub).rawPublicKey())]);
const args = [
  signer(process.env.OWNER_PUB),
  signer(process.env.AGENT_PUB),
  new Address(USDC).toScVal(),
  new Address(contracts.spending_limit_policy.contractId).toScVal(),
  nativeToScVal(1000000n, { type: "i128" }),       // 0.10 USDC (7 decimals)
  nativeToScVal(17280, { type: "u32" }),           // ~1 day
  nativeToScVal(518400, { type: "u32" }),          // ~30 days validity, covers judging
];
const created = await submit(await build(Operation.createCustomContract({
  address: Address.fromString(fee.publicKey()), wasmHash, salt: randomBytes(32),
  constructorArgs: args,
})));
const wallet = Address.fromScVal(created.returnValue).toString();
console.log("agent_wallet", wallet, created.hash);
if (contracts.agent_wallet) contracts.agent_wallet_v1 = contracts.agent_wallet;
contracts.agent_wallet = { contractId: wallet, deployTx: created.hash, token: USDC, limit: "0.10 USDC/day" };
writeFileSync(new URL("../data/contracts.json", import.meta.url), JSON.stringify(contracts, null, 2));
