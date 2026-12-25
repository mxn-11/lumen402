// Append-only buyer-agent decision log (JSONL). The operator dashboard
// reads this; every buy/skip/rejection the agent makes lands here with
// its reasoning and, when settled, the on-chain tx hash.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const DATA_DIR = process.env.DATA_DIR || new URL("../data", import.meta.url).pathname;
mkdirSync(DATA_DIR, { recursive: true });
const LOG = join(DATA_DIR, "decisions.jsonl");

export function logDecision(entry) {
  const row = { ts: new Date().toISOString(), ...entry };
  appendFileSync(LOG, JSON.stringify(row) + "\n");
  return row;
}

export function readDecisions(limit = 100) {
  if (!existsSync(LOG)) return [];
  // A torn final line (crash mid-append) must not take stats/demo down.
  return readFileSync(LOG, "utf8").trim().split("\n").filter(Boolean)
    .slice(-limit).flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } });
}

export function spentToday() {
  const today = new Date().toISOString().slice(0, 10);
  return readDecisions(1000)
    .filter(d => d.ts.startsWith(today) && d.outcome === "settled")
    .reduce((sum, d) => sum + (d.price_usdc || 0), 0);
}

// Settled spend by one payer in the last 24h — matches the on-chain
// spending-limit window, unlike the calendar-day total above.
export function spentLast24h(payer) {
  const since = Date.now() - 24 * 3600 * 1000;
  return readDecisions(1000)
    .filter(d => d.outcome === "settled" && d.payer === payer && Date.parse(d.ts) > since)
    .reduce((sum, d) => sum + (d.price_usdc || 0), 0);
}
