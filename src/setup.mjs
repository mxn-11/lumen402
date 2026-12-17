import { Horizon, TransactionBuilder, Networks, Operation, Asset, BASE_FEE } from "@stellar/stellar-sdk";
import { seller, buyer } from "./wallets.mjs";
const server = new Horizon.Server("https://horizon-testnet.stellar.org");
const USDC = new Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");
for (const [name, kp] of [["seller", seller], ["buyer", buyer]]) {
  const r = await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`);
  console.log(name, kp.publicKey(), "friendbot", r.status);
  const acct = await server.loadAccount(kp.publicKey());
  const has = acct.balances.some(b => b.asset_code === "USDC");
  if (!has) {
    const tx = new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.changeTrust({ asset: USDC })).setTimeout(60).build();
    tx.sign(kp);
    const res = await server.submitTransaction(tx);
    console.log(name, "trustline", res.hash);
  } else console.log(name, "trustline exists");
}
