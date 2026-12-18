// Daily refresh: pull DefiLlama protocols, score pre-token protocols with the
// comparables model, write data/signals.json. Run by scheduler once a day;
// on failure the old file stays and the API labels it stale.
import { mkdirSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";

const FLOOR_USD = 50_000_000;
const res = await fetch("https://api.llama.fi/protocols");
if (!res.ok) { console.error("defillama", res.status); process.exit(1); }
const protocols = await res.json();

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const isPreToken = (p) => !p.symbol || p.symbol === "-";

// comparables: median mcap/tvl of live-token protocols, per category + global
const byCat = new Map(), all = [];
for (const p of protocols) {
  if (isPreToken(p) || !p.mcap || !p.tvl) continue;
  const m = p.mcap / p.tvl;
  all.push(m);
  if (p.category) { if (!byCat.has(p.category)) byCat.set(p.category, []); byCat.get(p.category).push(m); }
}
const globalMultiple = clamp(median(all), 0.05, 3.0);
const today = new Date();

const signals = protocols
  .filter((p) => isPreToken(p) && p.tvl >= FLOOR_USD && !["CEX","Bridge","Canonical Bridge","Liquid Staking","Staking Pool"].includes(p.category))
  .map((p) => {
    const comps = byCat.get(p.category) || [];
    const multiple = comps.length >= 3 ? clamp(median(comps), 0.05, 3.0) : globalMultiple;
    const growth = clamp(p.change_7d ?? 0, -60, 120);
    const growthMult = 1 + (growth / 100) * 0.5;
    const ageDays = p.listedAt ? Math.floor((today - p.listedAt * 1000) / 86400000) : 365;
    const maturity = 0.6 + Math.min(ageDays, 1095) / 1095 * 0.4;
    return {
      slug: p.slug, name: p.name, category: p.category, chains: p.chains,
      tvl_usd: Math.round(p.tvl), change_7d: p.change_7d, token_status: "pre-token",
      age_days: ageDays,
      implied_value_usd: Math.max(1, Math.round(p.tvl * multiple * growthMult * maturity)),
      model: { multiple: +multiple.toFixed(4), multiple_source: comps.length >= 3 ? "category median" : "global median", growth_pct: p.change_7d, growth_multiplier: +growthMult.toFixed(4), maturity_multiplier: +maturity.toFixed(4) },
    };
  })
  .sort((a, b) => b.implied_value_usd - a.implied_value_usd)
  .map((s, i) => ({ rank: i + 1, ...s }));

const snap = { as_of: today.toISOString().slice(0, 10), source: "DefiLlama protocols API + comparables model", count: signals.length, signals };
const dir = process.env.DATA_DIR || new URL("../data", import.meta.url).pathname;
mkdirSync(dir, { recursive: true });
const tmp = join(dir, "signals.json.tmp");
writeFileSync(tmp, JSON.stringify(snap));
renameSync(tmp, join(dir, "signals.json"));
console.log("refreshed", snap.as_of, signals.length, "signals, top:", signals[0].name, signals[0].implied_value_usd);
