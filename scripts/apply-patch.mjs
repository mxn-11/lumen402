// Re-applies the local @x402/stellar workaround (see patches/README.md) after
// `npm install`. Fails loudly if the upstream source no longer matches either
// form: a silent no-op here would break smart-account payments on deploy.
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const old = `        if (topics.length < 3 || topic.type !== "scvSymbol" || topic.sym.toString() !== "transfer") {
          return invalidVerifyResponse(
            "invalid_exact_stellar_payload_event_not_transfer",
            fromAddress
          );
        }`;
const neu = `        if (topics.length < 3 || topic.type !== "scvSymbol" || topic.sym.toString() !== "transfer") {
          continue;
        }`;
const targets = [
  "node_modules/@x402/stellar/dist/esm/exact/facilitator/index.mjs",
  "node_modules/@x402/stellar/dist/cjs/exact/facilitator/index.js",
];

let patched = 0, already = 0, unexpected = 0;
for (const f of targets) {
  if (!existsSync(f)) { console.error("apply-patch: missing file", f); unexpected++; continue; }
  const s = readFileSync(f, "utf8");
  if (s.includes(old)) { writeFileSync(f, s.replace(old, neu)); patched++; console.log("patched", f); }
  else if (s.includes(neu)) { already++; console.log("already patched:", f); }
  else { console.error("apply-patch: unexpected @x402/stellar source in", f); unexpected++; }
}
if (unexpected || patched + already !== targets.length) {
  console.error("apply-patch: FAILED — @x402/stellar changed shape; re-check the workaround in patches/README.md before deploying.");
  process.exit(1);
}
console.log(`apply-patch: ok (${patched} patched, ${already} already patched)`);
