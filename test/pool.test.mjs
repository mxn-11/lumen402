import test from "node:test";
import assert from "node:assert/strict";
import { pickWallet, walletOf, POOL_RESERVE, NEW_BINDINGS_PER_HOUR } from "../src/pool.mjs";

const pool = Array.from({ length: 30 }, (_, i) => `W${i}`);
const NOW = 1_800_000_000_000;

test("fresh visitors get distinct untouched wallets until the hourly cap", () => {
  const binds = {};
  const picked = [];
  for (let i = 0; i < NEW_BINDINGS_PER_HOUR; i++) {
    const { wallet, reused } = pickWallet({ pool, binds, spentBy: {}, visitor: `v${i}`, now: NOW });
    assert.equal(reused, false);
    binds[`v${i}`] = { wallet, ts: NOW };
    picked.push(wallet);
  }
  assert.equal(new Set(picked).size, NEW_BINDINGS_PER_HOUR);
  assert.deepEqual(picked, pool.slice(0, NEW_BINDINGS_PER_HOUR));
});

test("beyond the hourly cap a new visitor shares an existing wallet", () => {
  const binds = {};
  for (let i = 0; i < NEW_BINDINGS_PER_HOUR; i++) {
    binds[`v${i}`] = { wallet: pool[i], ts: NOW };
  }
  const { wallet, reused } = pickWallet({ pool, binds, spentBy: {}, visitor: "late", now: NOW });
  assert.equal(reused, false);
  assert.ok(pool.slice(0, NEW_BINDINGS_PER_HOUR).includes(wallet), "shares a bound wallet");
});

test("an existing visitor keeps its wallet (no re-binding)", () => {
  const binds = { v: { wallet: "W7", ts: NOW - 1000 } };
  const { wallet, reused } = pickWallet({ pool, binds, spentBy: {}, visitor: "v", now: NOW });
  assert.deepEqual({ wallet, reused }, { wallet: "W7", reused: true });
});

test("legacy string bindings are honoured and selectable", () => {
  assert.equal(walletOf("W3"), "W3");
  assert.equal(walletOf({ wallet: "W4", ts: 1 }), "W4");
  assert.equal(walletOf(undefined), null);
  const binds = { old: "W5" };
  const { wallet, reused } = pickWallet({ pool, binds, spentBy: {}, visitor: "old", now: NOW });
  assert.equal(wallet, "W5");
  assert.equal(reused, true);
});

test("the last POOL_RESERVE untouched wallets are held back once spend exists", () => {
  const spentBy = {};
  for (let i = 0; i < pool.length - POOL_RESERVE; i++) spentBy[pool[i]] = 0.06; // 24 used, 6 untouched
  const binds = {};
  const { wallet } = pickWallet({ pool, binds, spentBy, visitor: "late", now: NOW });
  assert.ok(spentBy[wallet] > 0, "gets a used wallet, not one of the reserved untouched ones");
  assert.equal(spentBy[wallet], 0.06, "the least-spent used wallet is shared");
});

test("with no used wallet yet, overflow visitors share an already-bound wallet", () => {
  const binds = {};
  for (let i = 0; i < NEW_BINDINGS_PER_HOUR; i++) binds[`v${i}`] = { wallet: pool[i], ts: NOW };
  const { wallet } = pickWallet({ pool, binds, spentBy: {}, visitor: "late", now: NOW });
  assert.equal(wallet, pool[0]);
});

test("bindings older than an hour no longer count toward the hourly cap", () => {
  const binds = {};
  for (let i = 0; i < NEW_BINDINGS_PER_HOUR; i++) binds[`v${i}`] = { wallet: pool[i], ts: NOW - 3_700_000 };
  const { wallet } = pickWallet({ pool, binds, spentBy: {}, visitor: "new", now: NOW });
  assert.equal(wallet, pool[NEW_BINDINGS_PER_HOUR], "gets the next untouched wallet");
});
