// Buyer agent: discover -> decide -> pay within on-chain budget -> act.
// Deterministic decision rules for now (an LLM brain can slot into decide()
// later; the smart-account spending-limit policy is the hard guardrail
// either way — the agent never holds keys beyond its capped signer).
// Every decision is appended to data/decisions.jsonl for the dashboard.
// runAgent() is exported so the dashboard demo button can trigger the same
// agent server-side; running this file directly does the same from CLI.
import { payFetch, AGENT_WALLET } from "./smart-buyer.mjs";
import { logDecision, spentToday, spentLast24h, readDecisions } from "./decisions.mjs";
import { readFileSync } from "node:fs";
const contracts = JSON.parse(readFileSync(new URL("../data/contracts.json", import.meta.url), "utf8"));
const POOL = contracts.demo_pool?.length ? contracts.demo_pool : [AGENT_WALLET];
// Pick the demo wallet with the least settled spend in the last 24h, so a
// judge arriving after other visitors still gets a fresh budget and sees
// the full arc: launches settled, detail settled, overspend rejected.
function pickWallet() {
  const since = Date.now() - 24 * 3600 * 1000;
  const spent = Object.fromEntries(POOL.map(w => [w, 0]));
  for (const d of readDecisions(1000))
    if (d.outcome === "settled" && d.payer in spent && Date.parse(d.ts) > since)
      spent[d.payer] += d.price_usdc || 0;
  return POOL.reduce((a, b) => spent[a] <= spent[b] ? a : b);
}

const DAILY_LIMIT = 0.10; // USDC/day, mirrors the on-chain policy (contracts.json)

function decide(catalog, spent) {
  const launches = catalog.endpoints.find(e => e.path === "/signals/launches");
  if (catalog.freshness !== "fresh")
    return { action: "skip", reason: `data is ${catalog.freshness} (as_of ${catalog.as_of}), not worth ${launches.price_usdc} USDC` };
  if (spent + launches.price_usdc > DAILY_LIMIT)
    return { action: "skip", reason: `price ${launches.price_usdc} exceeds remaining budget ${(DAILY_LIMIT - spent).toFixed(2)} USDC` };
  return { action: "buy", endpoint: launches, reason: `fresh data (as_of ${catalog.as_of}), ${catalog.count} signals, price ${launches.price_usdc} within budget` };
}

export async function runAgent(sellerUrl, visitor = null, mode = "full") {
  const pool = POOL;
  const wallet = visitor
    ? pool[[...visitor].reduce((a, c) => a + c.charCodeAt(0), 0) % pool.length]
    : pickWallet();
  const steps = [];
  async function buy(endpoint, reason, extra = {}) {
    try {
      const r = await payFetch(sellerUrl + endpoint.path, wallet);
      const row = logDecision({ action: "buy", endpoint: endpoint.path, price_usdc: endpoint.price_usdc,
        reason, outcome: r.status === 200 ? "settled" : `http_${r.status}`, tx: r.tx, payer: r.payer, ...extra });
      steps.push(row);
      console.log(`[buy] ${endpoint.path} -> ${row.outcome} tx=${r.tx || "-"}`);
      return r;
    } catch (e) {
      const row = logDecision({ action: "buy", endpoint: endpoint.path, price_usdc: endpoint.price_usdc,
        reason, outcome: /SpendingLimit|InvalidAction|policy/i.test(e.message||"") ? "rejected" : "error", error: e.message?.slice(0, 300), ...extra });
      steps.push(row);
      console.log(`[buy] ${endpoint.path} -> rejected: ${row.error}`);
      return null;
    }
  }

  const catalog = await (await fetch(sellerUrl + "/catalog")).json();
  console.log(`catalog: ${catalog.count} signals, ${catalog.freshness} as_of ${catalog.as_of}, wallet ${wallet}`);
  let spent = spentLast24h(wallet);
  console.log(`budget: spent today ${spent.toFixed(2)} / ${DAILY_LIMIT} USDC`);

  const teaser = (sig) => ({ rank: sig.rank, name: sig.name, category: sig.category, slug: sig.slug });
  if (mode === "detail") {
    if (spent + 0.05 > DAILY_LIMIT) {
      const row = logDecision({ action: "skip", endpoint: "/signals/token", reason: `detail price 0.05 exceeds remaining budget ${(DAILY_LIMIT - spent).toFixed(2)} USDC`, outcome: "skipped" });
      steps.push(row);
      return { steps, spent_today_usdc: spent, limit_usdc: DAILY_LIMIT };
    }
    const detail = catalog.endpoints.find(e => e.path.startsWith("/signals/token"));
    const slug = catalog.top?.[0] || "sentora-curator";
    const r = await buy({ ...detail, path: `/signals/token/${slug}` }, "detail only, visitor chose", { slug });
    return { steps, purchased: { launches: [], detail: r?.body?.signal ? teaser(r.body.signal) : null, total_signals: catalog.count },
      spent_today_usdc: spentLast24h(wallet), limit_usdc: DAILY_LIMIT };
  }
  if (mode === "full" && spent > 0 && DAILY_LIMIT - spent < 0.06) {
    const row = logDecision({ action: "skip", endpoint: "/signals/launches",
      reason: `remaining budget ${(DAILY_LIMIT - spent).toFixed(2)} USDC cannot cover launches + detail (0.06); use Buy token detail instead`,
      outcome: "skipped" });
    steps.push(row);
    return { steps, spent_today_usdc: spent, limit_usdc: DAILY_LIMIT };
  }
  const d = decide(catalog, spent);
  if (d.action === "skip") {
    const row = logDecision({ action: "skip", endpoint: "/signals/launches", reason: d.reason, outcome: "skipped" });
    steps.push(row);
    console.log(`[skip] ${d.reason}`);
    return { steps, spent_today_usdc: spentLast24h(wallet), limit_usdc: DAILY_LIMIT };
  }
  const list = await buy(d.endpoint, d.reason);
  if (!list?.body?.signals?.length)
    return { steps, spent_today_usdc: spentLast24h(wallet), limit_usdc: DAILY_LIMIT };
  // The purchased data itself, so the dashboard can show judges exactly
  // what the agent received for its money — not just that it settled.
  // Demo teaser only: names and categories, no numbers. The full data is
  // what paying agents receive; showing it free here would let anyone
  // scrape the product without paying.
  const purchased = { launches: list.body.signals.slice(0, 5).map(teaser), detail: null, total_signals: list.body.signals.length };
  spent = spentLast24h(wallet);
  if (mode === "launches")
    return { steps, purchased, spent_today_usdc: spent, limit_usdc: DAILY_LIMIT };

  // Act on the data: take the top signal and decide on the detail call.
  // The detail price may exceed the remaining daily budget — the agent still
  // attempts it when the signal looks strong, and the on-chain policy is
  // what says no. That rejection is logged, not hidden.
  const top = list.body.signals[0];
  const detail = catalog.endpoints.find(e => e.path.startsWith("/signals/token"));
  const detailPath = `/signals/token/${top.slug}`;
  console.log(`top signal: #${top.rank} ${top.name} (${top.category}) implied $${Math.round(top.implied_value_usd / 1e6)}M`);
  const detailRes = await buy({ ...detail, path: detailPath },
    `top-ranked signal ${top.slug}, detail worth checking; remaining budget ${(DAILY_LIMIT - spent).toFixed(2)} USDC`,
    { slug: top.slug });
  if (detailRes?.body?.signal) purchased.detail = teaser(detailRes.body.signal);
  // Overspend attempt: a second detail would exceed the 0.10/day policy.
  // The on-chain policy says no; that rejection is part of the demo arc.
  if (purchased.detail) {
    spent = spentLast24h(wallet);
    await buy({ ...detail, path: detailPath },
      `agent wants a second detail; total would exceed the 0.10 USDC/day on-chain budget`,
      { slug: top.slug });
  }
  console.log(`budget after: spent today ${spentToday().toFixed(2)} / ${DAILY_LIMIT} USDC`);
  return { steps, purchased, spent_today_usdc: spentLast24h(wallet), limit_usdc: DAILY_LIMIT };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await runAgent(process.env.SELLER_URL || "http://localhost:4021");
}
