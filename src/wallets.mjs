import { Keypair } from "@stellar/stellar-sdk";
import fs from "node:fs";
// Production (Railway): SELLER_SECRET env var. Without it, a fresh deploy
// would generate a random seller wallet with no USDC trustline and the
// demo would silently break. Local dev falls back to .wallets.json.
let w;
if (process.env.SELLER_SECRET) {
  w = { seller: process.env.SELLER_SECRET, buyer: process.env.BUYER_SECRET || process.env.SELLER_SECRET };
} else {
  const path = new URL("../.wallets.json", import.meta.url);
  if (fs.existsSync(path)) w = JSON.parse(fs.readFileSync(path, "utf8"));
  else {
    w = { seller: Keypair.random().secret(), buyer: Keypair.random().secret() };
    fs.writeFileSync(path, JSON.stringify(w, null, 2), { mode: 0o600 });
  }
}
export const seller = Keypair.fromSecret(w.seller);
export const buyer = Keypair.fromSecret(w.buyer);
