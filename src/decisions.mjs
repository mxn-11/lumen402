// Append-only buyer-agent decision log (JSONL). The operator dashboard
// reads this; every buy/skip/rejection the agent makes lands here with
// its reasoning and, when settled, the on-chain tx hash.
import { appendFileSync, existsSync, readFileSync } from "node:fs";

const LOG = new URL("../data/decisions.jsonl", import.meta.url);

export function logDecision(entry) {
  const row = { ts: new Date().toISOString(), ...entry };
  appendFileSync(LOG, JSON.stringify(row) + "\n");
  return row;
}

export function readDecisions(limit = 100) {
  if (!existsSync(LOG)) return [];
  return readFileSync(LOG, "utf8").trim().split("\n").filter(Boolean)
    .slice(-limit).map(l => JSON.parse(l));
}

export function spentToday() {
  const today = new Date().toISOString().slice(0, 10);
  return readDecisions(1000)
    .filter(d => d.ts.startsWith(today) && d.outcome === "settled")
    .reduce((sum, d) => sum + (d.price_usdc || 0), 0);
}
