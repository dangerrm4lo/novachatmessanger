const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Limiter } = require("../lib/limiter");

test("limiter blocks after the maximum and resets", () => {
  const lim = new Limiter(2, 60000);
  assert.equal(lim.blockedFor("a"), 0);
  lim.hit("a");
  assert.equal(lim.blockedFor("a"), 0);
  lim.hit("a");
  assert.ok(lim.blockedFor("a") > 0);
  lim.reset("a");
  assert.equal(lim.blockedFor("a"), 0);
});

test("limiter keeps keys separate", () => {
  const lim = new Limiter(1, 60000);
  lim.hit("a");
  assert.ok(lim.blockedFor("a") > 0);
  assert.equal(lim.blockedFor("b"), 0);
});
