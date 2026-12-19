// Single-service entry for Railway: facilitator (internal :4022) + seller
// (public $PORT) in one deploy, plus daily DefiLlama refresh in-process.
import { spawn } from "node:child_process";

const kids = [];
function run(name, file) {
  const k = spawn(process.execPath, [new URL(file, import.meta.url).pathname], { stdio: "inherit", env: process.env });
  k.on("exit", (code) => { console.error(name, "exited", code); process.exit(code ?? 1); });
  kids.push(k);
}
run("facilitator", "./facilitator.mjs");
run("seller", "./seller.mjs");

// Refresh signals daily (and once at boot if snapshot is >24h old handled
// by refresh.mjs itself writing only on success; failure keeps old data).
function refresh() {
  const k = spawn(process.execPath, [new URL("./refresh.mjs", import.meta.url).pathname], { stdio: "inherit", env: process.env });
  k.on("exit", (code) => console.log("refresh exited", code));
}
refresh(); // once at boot: deploys must not serve a stale snapshot
setInterval(refresh, 24 * 3600 * 1000);
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => { kids.forEach(k => k.kill(sig)); process.exit(0); });
