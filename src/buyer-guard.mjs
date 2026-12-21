// F1 allowlist for the buyer agent: it may only sign a USDC transfer on
// Stellar testnet, to the pinned seller, for at most the highest endpoint
// price (0.05 USDC). Pure checks, no signing, so they are unit-testable.
import * as StellarSdk from "@stellar/stellar-sdk";
const { Address, Networks, scValToNative } = StellarSdk;

export const USDC_CONTRACT = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
export const MAX_AMOUNT = 500000n; // 0.05 USDC, 7 decimals
export const PINNED_PAYTO = process.env.SELLER_PAYTO ||
  "GCWAIUVNJI5MPVCVUI2SQMMUETXSW2ZSBMKWOGTVYQMAOUSQI4SURNQL";
export const ALLOWED_HOSTS = new Set([
  "www.lumen402.xyz", "lumen402.xyz", "localhost", "127.0.0.1",
]);

export function assertAllowedUrl(url) {
  const u = new URL(url);
  if (!ALLOWED_HOSTS.has(u.hostname))
    throw new Error(`buyer allowlist: origin ${u.origin} not allowed, refusing before any payment`);
  return u;
}
export const isLocalUrl = (url) => ["localhost", "127.0.0.1"].includes(new URL(url).hostname);

// Throws before any signature if the auth entry is not exactly the payment
// we intend. allowAnyPayTo is only for a localhost seller (fresh-clone demo
// has its own seller key); contract/function/amount/network always checked.
export function assertAllowedInvocation(entry, { wallet, networkPassphrase, allowAnyPayTo = false }) {
  const reject = (why) => { throw new Error(`buyer allowlist: ${why}, refusing to sign`); };
  if (networkPassphrase !== Networks.TESTNET) reject("network is not stellar:testnet");
  const inv = entry?.rootInvocation;
  if (!inv) reject("missing root invocation");
  if (inv.subInvocations?.length) reject("unexpected sub-invocations");
  const fn = inv.function?.contractFn;
  if (!fn) reject("invocation is not a contract call");
  const contract = Address.fromScAddress(fn.contractAddress).toString();
  if (contract !== USDC_CONTRACT) reject(`contract ${contract} is not the pinned USDC`);
  const name = fn.functionName.toString();
  if (name !== "transfer") reject(`function ${name} is not transfer`);
  const [from, to, amount] = fn.args.map((a) => scValToNative(a));
  if (wallet && from !== wallet) reject("transfer source is not the buyer wallet");
  if (!allowAnyPayTo && to !== PINNED_PAYTO) reject(`payTo ${to} is not the pinned seller`);
  const amt = BigInt(amount);
  if (amt <= 0n || amt > MAX_AMOUNT) reject(`amount ${amt} exceeds the 0.05 USDC endpoint cap`);
}
