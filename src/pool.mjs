// Demo-pool wallet selection. Pure functions (no I/O) so they can be unit
// tested; seller.mjs supplies the pool, the current bindings and per-wallet
// spend, and persists the result.
//
// Rules: a fresh visitor gets an untouched wallet so the whole demo arc
// (launches settle, detail settle, overspend rejected) is visible. New
// bindings are capped per rolling hour and the last `reserve` untouched
// wallets are held back, so one script rotating User-Agents cannot drain the
// pool before judges arrive. Beyond that a new visitor shares the least-spent
// used wallet, and the dashboard shows that wallet's real remaining budget.
export const POOL_RESERVE = 6;
export const NEW_BINDINGS_PER_HOUR = 3; // F2: lowered from 6

/** Bind-file entries are { wallet, ts }; older files stored a bare string. */
export function walletOf(entry) {
  return typeof entry === "string" ? entry : (entry?.wallet || null);
}

export function pickWallet({
  pool, binds = {}, spentBy = {}, visitor, now = Date.now(),
  reserve = POOL_RESERVE, perHour = NEW_BINDINGS_PER_HOUR,
}) {
  const bound = walletOf(binds[visitor]);
  if (bound && pool.includes(bound)) return { wallet: bound, reused: true };

  const spent = (w) => spentBy[w] || 0;
  const untouched = pool.filter((w) => spent(w) <= 0);
  const used = pool.filter((w) => spent(w) > 0);
  // Never hand the same untouched wallet to two new visitors: a wallet already
  // bound to someone else counts as taken.
  const taken = new Set(Object.values(binds).map(walletOf).filter(Boolean));
  const fresh = untouched.find((w) => !taken.has(w)) || untouched[0] || pool[0];
  const share = used.length
    ? used.reduce((a, c) => (spent(a) <= spent(c) ? a : c))
    : (taken.size ? pool.find((w) => taken.has(w)) : fresh);
  const recent = Object.values(binds).filter(
    (v) => v && typeof v === "object" && v.ts > now - 3_600_000,
  ).length;
  const wallet = untouched.length > reserve && recent < perHour ? fresh : share;
  return { wallet, reused: false };
}
