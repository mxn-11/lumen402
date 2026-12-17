import { Keypair } from "@stellar/stellar-sdk";
import fs from "node:fs";
const path = new URL("../.wallets.json", import.meta.url);
let w;
if (fs.existsSync(path)) w = JSON.parse(fs.readFileSync(path, "utf8"));
else {
  w = { seller: Keypair.random().secret(), buyer: Keypair.random().secret() };
  fs.writeFileSync(path, JSON.stringify(w, null, 2), { mode: 0o600 });
}
export const seller = Keypair.fromSecret(w.seller);
export const buyer = Keypair.fromSecret(w.buyer);
