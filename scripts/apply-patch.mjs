import { readFileSync, writeFileSync } from "node:fs";
const old = `        if (topics.length < 3 || topic.type !== "scvSymbol" || topic.sym.toString() !== "transfer") {
          return invalidVerifyResponse(
            "invalid_exact_stellar_payload_event_not_transfer",
            fromAddress
          );
        }`;
const neu = `        if (topics.length < 3 || topic.type !== "scvSymbol" || topic.sym.toString() !== "transfer") {
          continue;
        }`;
for (const f of ["node_modules/@x402/stellar/dist/esm/exact/facilitator/index.mjs",
                 "node_modules/@x402/stellar/dist/cjs/exact/facilitator/index.js"]) {
  const s = readFileSync(f, "utf8");
  if (s.includes(old)) { writeFileSync(f, s.replace(old, neu)); console.log("patched", f); }
  else console.log("already patched or changed:", f);
}
