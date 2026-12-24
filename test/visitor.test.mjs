import test from "node:test";
import assert from "node:assert/strict";
import { issueVisitor, visitorFromCookie, resolveVisitor } from "../src/visitor.mjs";

const SECRET = "test-secret";

test("issued cookie verifies back to the same visitor id", () => {
  const { id, cookie } = issueVisitor(SECRET);
  assert.equal(visitorFromCookie(`lumen_visitor=${cookie}`, SECRET), id);
  assert.equal(visitorFromCookie(`other=1; lumen_visitor=${cookie}; x=y`, SECRET), id);
});

test("tampered or unsigned cookies are rejected", () => {
  const { id, cookie } = issueVisitor(SECRET);
  assert.equal(visitorFromCookie(`lumen_visitor=${id}`, SECRET), null);
  assert.equal(visitorFromCookie(`lumen_visitor=${cookie.slice(0,-1) + (cookie.endsWith("0") ? "1" : "0")}`, SECRET), null);
  assert.equal(visitorFromCookie(`lumen_visitor=${cookie}`, "other-secret"), null);
  assert.equal(visitorFromCookie("", SECRET), null);
  assert.equal(visitorFromCookie(undefined, SECRET), null);
});

test("resolveVisitor is stable across requests with the issued cookie", () => {
  const headers = {};
  const res = { setHeader: (k, v) => { headers[k] = v; } };
  const first = resolveVisitor({ headers: {} }, res, SECRET);
  const cookie = headers["Set-Cookie"].split(";")[0];
  const second = resolveVisitor({ headers: { cookie } }, { setHeader: () => {} }, SECRET);
  assert.equal(second, first);
});
