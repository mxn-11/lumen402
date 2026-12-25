// Demo visitor identity: a server-issued, HMAC-signed cookie.
//
// The previous identity was hash(req.ip + user-agent). Behind Cloudflare +
// Railway, req.ip (trust proxy 1) is a Cloudflare edge address that rotates
// between requests, so one browser flipped between several visitor ids and
// the dashboard's "Your demo wallet" bar jumped between pool wallets.
// A signed cookie is stable per browser and cannot be forged to claim
// another visitor's bound wallet. Deleting the cookie mints a new visitor,
// which is bounded by the binding cap, pool reserve, and global hourly
// run cap in seller.mjs/pool.mjs.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const ID_RE = /^[a-f0-9]{16}$/;

function sign(id, secret) {
  return createHmac("sha256", secret).update(id).digest("hex").slice(0, 16);
}

export function issueVisitor(secret) {
  const id = randomBytes(8).toString("hex");
  return { id, cookie: `${id}.${sign(id, secret)}` };
}

/** Return the verified visitor id from a Cookie header, or null. */
export function visitorFromCookie(cookieHeader, secret) {
  const raw = /(?:^|; )lumen_visitor=([a-f0-9]{16})\.([a-f0-9]{16})/.exec(cookieHeader || "");
  if (!raw) return null;
  const [, id, sig] = raw;
  if (!ID_RE.test(id)) return null;
  const expected = Buffer.from(sign(id, secret));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given) ? id : null;
}

/**
 * Resolve the visitor for a request, issuing (and setting) a signed cookie
 * when the browser has none or presents an invalid one. Issuing a cookie
 * does not bind a pool wallet; binding still happens only on a demo run.
 */
export function resolveVisitor(req, res, secret) {
  const existing = visitorFromCookie(req.headers.cookie, secret);
  if (existing) return existing;
  const { id, cookie } = issueVisitor(secret);
  const secure = req.secure || req.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
  res.setHeader("Set-Cookie", `lumen_visitor=${cookie}; Path=/; Max-Age=86400; SameSite=Lax; HttpOnly${secure}`);
  return id;
}
