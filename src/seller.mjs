import express from "express";
import { paymentMiddleware, x402ResourceServer } from "@x402/express";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { ExactStellarScheme } from "@x402/stellar/exact/server";
import { seller } from "./wallets.mjs";
const facilitatorUrl = process.env.FACILITATOR_URL || "https://channels.openzeppelin.com/x402/testnet";
const facilitatorClient = new HTTPFacilitatorClient({
  url: facilitatorUrl,
  timeoutMs: 30000,
  createAuthHeaders: async () => {
    const h = process.env.OZ_API_KEY ? { Authorization: `Bearer ${process.env.OZ_API_KEY}` } : {};
    return { verify: h, settle: h, supported: h };
  },
});
const resourceServer = new x402ResourceServer(facilitatorClient)
  .register("stellar:testnet", new ExactStellarScheme());
const app = express();
app.get("/health", (req, res) => res.json({ ok: true, payTo: seller.publicKey() }));
app.use(paymentMiddleware({
  "GET /signals/launches": { accepts: [{ scheme: "exact", price: "$0.01", network: "stellar:testnet", payTo: seller.publicKey() }], description: "Token-launch signals list" },
  "GET /signals/token/:id": { accepts: [{ scheme: "exact", price: "$0.05", network: "stellar:testnet", payTo: seller.publicKey() }], description: "Per-token launch detail" },
}, resourceServer));
app.get("/signals/launches", (req, res) => res.json({ as_of: new Date().toISOString(), signals: [] }));
app.get("/signals/token/:id", (req, res) => res.json({ as_of: new Date().toISOString(), id: req.params.id }));
app.listen(4021, () => console.log("seller on :4021 payTo", seller.publicKey()));
