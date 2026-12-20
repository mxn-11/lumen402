import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../src/dashboard.html", import.meta.url), "utf8");
const script = html.slice(html.lastIndexOf("<script>"));
const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);

test("dashboard has no duplicate element ids", () => {
  const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
  assert.deepEqual(dupes, [], "duplicate ids break getElementById handlers (e.g. #run)");
});

test("every $(\"id\") lookup in the dashboard script exists in the markup", () => {
  const used = new Set([...script.matchAll(/\$\("([^"]+)"\)/g)].map((m) => m[1]));
  const missing = [...used].filter((id) => !ids.includes(id));
  assert.deepEqual(missing, []);
});

test("dashboard in-page anchors point at existing ids", () => {
  const hrefs = [...html.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
  const missing = hrefs.filter((id) => !ids.includes(id));
  assert.deepEqual(missing, []);
});
