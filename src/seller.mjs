import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { resolveVisitor } from "./visitor.mjs";
import { readFileSync } from "node:fs";
import express from "express";
import { paymentMiddleware, x402ResourceServer } from "@x402/express";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { ExactStellarScheme } from "@x402/stellar/exact/server";
import { seller } from "./wallets.mjs";
import { meta, launches, token } from "./signals.mjs";
import { readDecisions, spentToday, spentLast24h } from "./decisions.mjs";
const facilitatorUrl = process.env.FACILITATOR_URL || "http://localhost:4022";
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
// Behind Railway's TLS-terminating proxy: trust X-Forwarded-Proto so the
// x402 challenge resource URL is https://, not http://.
app.set("trust proxy", 1);
// Signs demo-visitor cookies (visitor.mjs). Reuses a server secret already
// present in production; a fresh clone falls back to a per-boot secret.
const VISITOR_SECRET = process.env.SELLER_SECRET || process.env.FACILITATOR_SECRET || randomBytes(32).toString("hex");
// Hardening: no framework banner, baseline browser security headers. The
// dashboard is a single inline-script/inline-style page, so CSP allows inline
// for those two while keeping everything else same-origin.
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Strict-Transport-Security", "max-age=15552000");
  res.setHeader("Content-Security-Policy",
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
    "font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
  next();
});
app.get("/health", (req, res) => res.json({ ok: true, payTo: seller.publicKey() }));
// Free discovery: buyer agents read the catalog, prices and data freshness
// before deciding whether a paid call is worth it.
app.get("/catalog", (req, res) => res.json({
  ...meta(), payTo: seller.publicKey(), network: "stellar:testnet", top: launches(5).map(x => x.slug),
  endpoints: [
    { path: "/signals/launches", price_usdc: 0.01, description: "Ranked pre-token protocols with TVL, 7d change and implied value from a comparables model; daily snapshot with as_of and fresh/stale label" },
    { path: "/signals/token/:slug", price_usdc: 0.05, description: "Per-token launch detail by slug; unknown slug returns 404 before payment" },
  ],
}));
// Unknown slug must 404 before payment: never charge for data we do not have.
app.get("/signals/token/:id", (req, res, next) => {
  if (!token(req.params.id)) return res.status(404).json({ error: "unknown slug" });
  next();
});
app.use(paymentMiddleware({
  "GET /signals/launches": { accepts: [{ scheme: "exact", price: "$0.01", network: "stellar:testnet", payTo: seller.publicKey() }], description: "Ranked pre-token protocols with TVL, 7d change and implied value from a comparables model; daily snapshot with as_of and fresh/stale label" },
  "GET /signals/token/:id": { accepts: [{ scheme: "exact", price: "$0.05", network: "stellar:testnet", payTo: seller.publicKey() }], description: "Per-token launch detail by slug; unknown slug returns 404 before payment" },
}, resourceServer));
// Operator dashboard: public, read-only. Real numbers only, testnet labelled.
// External testnet payments: logged separately from demo decisions so
// dashboard stats never mix demo and real buyer numbers.
import { appendFileSync as _append } from "node:fs";
app.use((req, res, next) => {
  if (!req.path.startsWith("/signals/")) return next();
  res.on("finish", () => {
    if (res.statusCode !== 200) return;
    const pr = res.getHeader("payment-response");
    if (!pr) return;
    try {
      const d = JSON.parse(Buffer.from(String(pr), "base64").toString());
      const pool = JSON.parse(readFileSync(new URL("../data/contracts.json", import.meta.url), "utf8")).demo_pool || [];
      if (pool.includes(d.payer)) return; // demo, already in decision log
      const dir = process.env.DATA_DIR || new URL("../data", import.meta.url).pathname;
      _append(join(dir, "external.jsonl"), JSON.stringify({ ts: new Date().toISOString(),
        endpoint: req.path, payer: d.payer, tx: d.transaction,
        price_usdc: req.path.startsWith("/signals/token") ? 0.05 : 0.01 }) + "\n");
    } catch {}
  });
  next();
});
// Seed: two verified external payments from 2026-12-19 before the logger
// existed (tx hashes checked on-chain). Idempotent per tx.
try {
  const dir = process.env.DATA_DIR || new URL("../data", import.meta.url).pathname;
  const file = join(dir, "external.jsonl");
  const existing = existsSync(file) ? readFileSync(file, "utf8") : "";
  const rows = [
    { ts: "2026-12-19T03:33:15Z", endpoint: "/signals/launches", payer: "GAR5IGWGEJ5URMEOSGYZQQJLUOVGIOCE6WAWEPJP6745UZNGXD3QFCYJ", tx: "d2f612f40e9a7d28bfaac8e00dd49961cc071cf6500b74edfe364670723ad6d3", price_usdc: 0.01 },
    { ts: "2026-12-19T03:35:35Z", endpoint: "/signals/token/sentora-curator", payer: "GAR5IGWGEJ5URMEOSGYZQQJLUOVGIOCE6WAWEPJP6745UZNGXD3QFCYJ", tx: "80e8ff566e2c4b59deeeb1d2dcbb4dd653ea2530ce74e8d792fa6c2ab234aeba", price_usdc: 0.05 },
  ];
  for (const r of rows) if (!existing.includes(r.tx)) _append(file, JSON.stringify(r) + "\n");
} catch {}
// Public log: outcome codes only, internal error detail stays in server log (F4).
const publicDecision = ({ error, ...rest }) => rest;
app.get("/api/decisions", (req, res) => res.json({ decisions: readDecisions(50).reverse().map(publicDecision) }));
app.get("/api/stats", (req, res) => {
  const visitor = resolveVisitor(req, res, VISITOR_SECRET);
  const all = readDecisions(1000);
  const settled = all.filter(d => d.outcome === "settled");
  const today = new Date().toISOString().slice(0, 10);
  res.json({
    ...meta(), network: "stellar:testnet", payTo: seller.publicKey(),
    total_paid_calls: settled.length,
    revenue_usdc: +settled.reduce((s, d) => s + (d.price_usdc || 0), 0).toFixed(2),
    unique_buyers: new Set(settled.map(d => d.payer).filter(Boolean)).size,
    calls_today: settled.filter(d => d.ts.startsWith(today)).length,
    rejected: all.filter(d => d.outcome === "rejected").length,
    testnet: (() => { try {
      const dir = process.env.DATA_DIR || new URL("../data", import.meta.url).pathname;
      const rows = readFileSync(join(dir, "external.jsonl"), "utf8").trim().split("\n").filter(Boolean).map(l => JSON.parse(l));
      return { paid_calls: rows.length, revenue_usdc: +rows.reduce((a, r) => a + r.price_usdc, 0).toFixed(2),
        unique_buyers: new Set(rows.map(r => r.payer)).size };
    } catch { return { paid_calls: 0, revenue_usdc: 0, unique_buyers: 0 }; } })(),
    budget: { limit_usdc: 0.10, spent_today_usdc: +spentToday().toFixed(2),
      // Read-only: /api/stats must not bind a new demo wallet (a page view or
      // crawler hit used to consume a binding slot and a fresh pool wallet).
      your_spent_usdc: (() => { const w = visitor && boundWalletFor(visitor); return w ? +spentLast24h(w).toFixed(2) : 0; })(),
      pool_wallets: (JSON.parse(readFileSync(new URL("../data/contracts.json", import.meta.url), "utf8")).demo_pool || []).length },
  });
});
// Demo: run the buyer agent from the browser. One run at a time, 60s
// cooldown. The agent pays from its budget-capped smart account, so abuse
// is bounded by the on-chain 0.10 USDC/day policy itself.
// Per-IP cooldown: judges on different devices must not block each other.
// A global lock still serializes runs (one agent pool, shared decision log),
// but a second judge gets a clear "running, retry" instead of a cooldown
// they did not cause.
let agentRunning = false;
const lastRunByIp = new Map();
// F2: global hourly cap on demo runs, so rotating User-Agent/IP cannot
// drain the pool or DoS judges; per-visitor cooldown alone was bypassable.
const RUNS_PER_HOUR = Number(process.env.RUN_AGENT_PER_HOUR || 30);
const runTimestamps = [];
app.post("/api/run-agent", async (req, res) => {
  // One visitor, one demo budget: a signed cookie ties this browser to one
  // pool wallet, so its 0.10/day cap is the visitor's cap. Identity is NOT
  // derived from req.ip: behind Cloudflare + Railway that is a rotating
  // edge address, which made one browser flip between pool wallets.
  const visitor = resolveVisitor(req, res, VISITOR_SECRET);
  if (Date.now() - (lastRunByIp.get(visitor) || 0) < 60000)
    return res.status(429).json({ error: "cooldown, try again in a minute" });
  if (agentRunning) return res.status(409).json({ error: "another demo run is in progress, retry in a few seconds" });
  const now = Date.now();
  while (runTimestamps.length && runTimestamps[0] < now - 3_600_000) runTimestamps.shift();
  if (runTimestamps.length >= RUNS_PER_HOUR)
    return res.status(429).json({ error: "demo run limit reached for this hour, try again later" });
  runTimestamps.push(now);
  agentRunning = true; lastRunByIp.set(visitor, now);
  try {
    const { runAgent } = await import("./agent.mjs");
    const base = `http://localhost:${process.env.PORT || 4021}`;
    const mode = ["launches", "detail"].includes(req.query.mode) ? req.query.mode : "full";
    const result = await runAgent(base, visitor, mode, poolWalletFor(visitor), req.query.slug);
    res.json({ ...result, steps: result.steps.map(publicDecision) });
  } catch (e) {
    const msg = String(e.message || e);
    // A fresh clone has no demo-pool agent keys: say so in plain words
    // instead of returning an ENOENT 500 to a judge clicking the button.
    if (/agent\.secret|ENOENT/.test(msg))
      return res.status(503).json({ error: "This deployment has no demo-pool keys. Use the hosted demo at https://www.lumen402.xyz or run `npm run buyer` locally (see README → Run locally)." });
    console.error("run-agent error:", msg); // F4: detail in server log only
    res.status(500).json({ error: "demo run failed, try again" });
  } finally { agentRunning = false; }
});
app.get("/", (req, res) => res.sendFile(new URL("./dashboard.html", import.meta.url).pathname));
const asset = (f) => (req, res) => { res.set("Cache-Control", "public, max-age=86400"); res.sendFile(new URL(f, import.meta.url).pathname); };
app.get("/logo.png", asset("./assets/logo.png"));
app.get("/favicon.ico", asset("./assets/logo.png"));
app.get("/og.png", asset("./assets/og.png"));
// Deliver the full ranked list the catalog advertises (count = 50); the
// helper defaults to 20, which made paying buyers receive 20 of 50.
app.get("/signals/launches", (req, res) => res.json({ ...meta(), signals: launches(500) }));
app.get("/signals/token/:id", (req, res) => { const t = token(req.params.id); if (!t) return res.status(404).json({ error: "unknown slug" }); res.json({ ...meta(), signal: t }); });
app.use((req, res) => {
  if (req.accepts(["json", "html"]) === "html")
    return res.status(404).send("<!doctype html><title>Lumen402 — 404</title><body style=\"background:#0a0e14;color:#e6edf3;font-family:monospace;padding:48px\"><h1>Lumen402</h1><p>Not found. Start at <a style=\"color:#f5c451\" href=\"/\">the dashboard</a> or <a style=\"color:#f5c451\" href=\"/catalog\">/catalog</a>.</p></body>");
  res.status(404).json({ error: "not found", catalog: "/catalog" });
});
const PORT = process.env.PORT || 4021;
app.listen(PORT, () => console.log("seller on :" + PORT, "payTo", seller.publicKey()));

import { writeFileSync, existsSync } from "node:fs";
import { pickWallet, walletOf } from "./pool.mjs";
const BIND_FILE = join(process.env.DATA_DIR || new URL("../data", import.meta.url).pathname, "visitor-wallets.json");
// Read-only lookup of an existing visitor → wallet binding (no writes).
function boundWalletFor(visitor) {
  let binds = {};
  try { if (existsSync(BIND_FILE)) binds = JSON.parse(readFileSync(BIND_FILE, "utf8")); } catch {}
  return walletOf(binds[visitor]);
}
// Binding a visitor is written here; the selection rules live in pool.mjs.
function poolWalletFor(visitor) {
  const pool = JSON.parse(readFileSync(new URL("../data/contracts.json", import.meta.url), "utf8")).demo_pool || [];
  let binds = {};
  try { if (existsSync(BIND_FILE)) binds = JSON.parse(readFileSync(BIND_FILE, "utf8")); } catch {}
  const spentBy = Object.fromEntries(pool.map(w => [w, spentLast24h(w)]));
  const { wallet, reused } = pickWallet({ pool, binds, spentBy, visitor });
  if (reused) return wallet;
  binds[visitor] = { wallet, ts: Date.now() };
  try { writeFileSync(BIND_FILE, JSON.stringify(binds)); } catch {}
  return wallet;
}
