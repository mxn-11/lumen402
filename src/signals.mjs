import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
// Reload on every call: the daily refresh rewrites signals.json and the
// seller must serve the new snapshot without a restart. DATA_DIR (Railway
// volume) wins when a refreshed copy exists there; repo copy is fallback.
function snap() {
  const vol = process.env.DATA_DIR && join(process.env.DATA_DIR, "signals.json");
  const path = vol && existsSync(vol) ? vol : new URL("../data/signals.json", import.meta.url);
  return JSON.parse(readFileSync(path, "utf8"));
}
const STALE_MS = 48 * 3600 * 1000;
export function meta() {
  const s = snap();
  const asOf = new Date(s.as_of + "T00:00:00Z");
  return { as_of: s.as_of, source: s.source, freshness: Date.now() - asOf.getTime() > STALE_MS ? "stale" : "fresh", count: s.count };
}
export function launches(limit = 20) {
  return snap().signals.slice(0, limit).map(s => ({
    rank: s.rank, slug: s.slug, name: s.name, category: s.category,
    chains: s.chains, tvl_usd: s.tvl_usd, change_7d: s.change_7d,
    token_status: s.token_status, implied_value_usd: s.implied_value_usd,
  }));
}
export function token(slug) {
  return snap().signals.find(s => s.slug === slug) || null;
}
