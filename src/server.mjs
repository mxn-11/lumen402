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

// Refresh signals daily (and once at boot). refresh.mjs writes only on
// success, so a failure keeps the old snapshot — but it must not stay stale
// for a full day after one transient DefiLlama error: retry 3× at 10 min.
let refreshRetries = 0;
function refresh() {
  const k = spawn(process.execPath, [new URL("./refresh.mjs", import.meta.url).pathname], { stdio: "inherit", env: process.env });
  k.on("exit", (code) => {
    console.log("refresh exited", code);
    if (code === 0) { refreshRetries = 0; return; }
    if (refreshRetries < 3) {
      refreshRetries++;
      console.log(`refresh failed (${code}); retry ${refreshRetries}/3 in 10 min`);
      setTimeout(refresh, 10 * 60 * 1000);
    }
  });
}
refresh(); // once at boot: deploys must not serve a stale snapshot
setInterval(refresh, 24 * 3600 * 1000);
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => { kids.forEach(k => k.kill(sig)); process.exit(0); });
