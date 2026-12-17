import { readFileSync } from "node:fs";
const snap = JSON.parse(readFileSync(new URL("../data/signals.json", import.meta.url), "utf8"));
const STALE_MS = 48 * 3600 * 1000;
export function meta() {
  const asOf = new Date(snap.as_of + "T00:00:00Z");
  return { as_of: snap.as_of, source: snap.source, freshness: Date.now() - asOf.getTime() > STALE_MS ? "stale" : "fresh", count: snap.count };
}
export function launches(limit = 20) {
  return snap.signals.slice(0, limit).map(s => ({
    rank: s.rank, slug: s.slug, name: s.name, category: s.category,
    chains: s.chains, tvl_usd: s.tvl_usd, change_7d: s.change_7d,
    token_status: s.token_status, implied_value_usd: s.implied_value_usd,
  }));
}
export function token(slug) {
  return snap.signals.find(s => s.slug === slug) || null;
}
