// Self-hosted x402 facilitator (testnet). OZ Channels rejects smart-account
// payers (event_not_transfer); our own facilitator sponsors fees and accepts
// the budget-capped agent wallet. Fee cap raised for smart-account auth.
import express from "express";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { Keypair } from "@stellar/stellar-sdk";
import { x402Facilitator } from "@x402/core/facilitator";
import { ExactStellarScheme } from "@x402/stellar/exact/facilitator";
import { createEd25519Signer } from "@x402/stellar";

let secret = process.env.FACILITATOR_SECRET;
if (!secret) {
  const path = process.env.HOME + "/.lumen402/feepayer.secret";
  if (existsSync(path)) secret = readFileSync(path, "utf8").trim();
  else {
    secret = Keypair.random().secret();
    mkdirSync(process.env.HOME + "/.lumen402", { recursive: true });
    writeFileSync(path, secret, { mode: 0o600 });
    console.log("generated facilitator feepayer", Keypair.fromSecret(secret).publicKey(), "- fund it with testnet XLM (Friendbot)");
  }
}
const facilitator = new x402Facilitator().register(
  "stellar:testnet",
  new ExactStellarScheme([createEd25519Signer(secret, "stellar:testnet")], {
    // Testnet protocol 30 raised Soroban resource fees: a smart-account
    // transfer simulated at ~30.5M stroops on 2026-12-25 (was ~0.5M on
    // 2026-12-24), so the old 5M ceiling rejected every demo payment with
    // fee_exceeds_maximum. Testnet XLM is free; keep a ceiling, just above
    // the observed simulation fee.
    maxTransactionFeeStroops: 50_000_000,
  }),
);

const app = express();
app.use(express.json({ limit: "1mb" }));
app.get("/supported", (req, res) => res.json(facilitator.getSupported()));
app.post("/verify", async (req, res) => {
  try { const r = await facilitator.verify(req.body.paymentPayload, req.body.paymentRequirements);
    if (!r.isValid) console.error("verify invalid:", r.invalidReason, r.invalidMessage || "");
    res.json(r); }
  catch (e) { console.error("verify error:", e.message); res.status(400).json({ isValid: false, invalidReason: "verification failed" }); } // F4
});
app.post("/settle", async (req, res) => {
  try { const r = await facilitator.settle(req.body.paymentPayload, req.body.paymentRequirements);
    if (!r.success) console.error("settle failed:", r.errorReason || "", r.errorMessage || "");
    res.json(r); }
  catch (e) { console.error("settle error:", e.message); res.status(400).json({ success: false, errorReason: "settlement failed" }); } // F4
});
const FPORT = process.env.FACILITATOR_PORT || 4022;
app.listen(FPORT, "127.0.0.1", () => console.log("facilitator on 127.0.0.1:" + FPORT)); // F3: internal only
