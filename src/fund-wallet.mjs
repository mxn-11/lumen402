// Fund agent smart account with 1 testnet USDC from buyer classic account
// (demo wallet: 0.10/day limit, revenue can be recycled back later).
import { readFileSync } from "node:fs";
import * as StellarSdk from "@stellar/stellar-sdk";
const { rpc, TransactionBuilder, Operation, Address, Keypair, Networks, nativeToScVal } = StellarSdk;
const server = new rpc.Server("https://soroban-testnet.stellar.org");
const w = JSON.parse(readFileSync(new URL("../.wallets.json", import.meta.url), "utf8"));
const buyer = Keypair.fromSecret(w.buyer);
const contracts = JSON.parse(readFileSync(new URL("../data/contracts.json", import.meta.url), "utf8"));
const tx = new TransactionBuilder(await server.getAccount(buyer.publicKey()),
  { fee: "1000000", networkPassphrase: Networks.TESTNET })
  .addOperation(Operation.invokeContractFunction({
    contract: contracts.agent_wallet.token, function: "transfer",
    args: [new Address(buyer.publicKey()).toScVal(),
           new Address(contracts.agent_wallet.contractId).toScVal(),
           nativeToScVal(10000000n, { type: "i128" })],
  })).setTimeout(120).build();
const sim = await server.simulateTransaction(tx);
if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
const prepared = rpc.assembleTransaction(tx, sim).build();
prepared.sign(buyer);
const sent = await server.sendTransaction(prepared);
const got = await server.pollTransaction(sent.hash, { attempts: 30 });
console.log(got.status, sent.hash);
