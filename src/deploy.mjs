// Deploy a Soroban wasm via Node SDK (stellar CLI cannot reach the network
// through this VM's proxy; Node can). Usage: node src/deploy.mjs <wasm> <name>
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import * as StellarSdk from "@stellar/stellar-sdk";

const RPC = "https://soroban-testnet.stellar.org";
const PASSPHRASE = StellarSdk.Networks.TESTNET;
const server = new StellarSdk.rpc.Server(RPC);
const secret = readFileSync(process.env.HOME + "/.lumen402/feepayer.secret", "utf8").trim();
const kp = StellarSdk.Keypair.fromSecret(secret);

async function submit(tx) {
  const sim = await server.simulateTransaction(tx);
  if (StellarSdk.rpc.Api.isSimulationError(sim)) throw new Error("sim: " + sim.error);
  const prepared = StellarSdk.rpc.assembleTransaction(tx, sim).build();
  prepared.sign(kp);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") throw new Error("send: " + JSON.stringify(sent.errorResult));
  for (let i = 0; i < 30; i++) {
    await new Promise(r => setTimeout(r, 2000));
    const got = await server.getTransaction(sent.hash);
    if (got.status === "SUCCESS") return { hash: sent.hash, returnValue: got.returnValue };
    if (got.status === "FAILED") throw new Error("tx failed " + sent.hash);
  }
  throw new Error("timeout " + sent.hash);
}

const [wasmPath, name] = process.argv.slice(2);
const wasm = readFileSync(wasmPath);
const wasmHash = createHash("sha256").update(wasm).digest();

let account = await server.getAccount(kp.publicKey());
let tx = new StellarSdk.TransactionBuilder(account, { fee: "1000000", networkPassphrase: PASSPHRASE })
  .addOperation(StellarSdk.Operation.uploadContractWasm({ wasm }))
  .setTimeout(120).build();
const up = await submit(tx);
console.log("uploaded", name, up.hash);

account = await server.getAccount(kp.publicKey());
tx = new StellarSdk.TransactionBuilder(account, { fee: "1000000", networkPassphrase: PASSPHRASE })
  .addOperation(StellarSdk.Operation.createCustomContract({
    address: StellarSdk.Address.fromString(kp.publicKey()),
    wasmHash,
    salt: randomBytes(32),
  }))
  .setTimeout(120).build();
const created = await submit(tx);
const contractId = StellarSdk.Address.fromScVal(created.returnValue).toString();
console.log("deployed", name, contractId, created.hash);

const file = new URL("../data/contracts.json", import.meta.url);
const all = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
all[name] = { contractId, deployTx: created.hash, uploadTx: up.hash };
writeFileSync(file, JSON.stringify(all, null, 2));
