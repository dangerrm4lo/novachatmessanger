const { test } = require("node:test");
const assert = require("node:assert/strict");
const admin = require("../lib/admin");

// Эталонный ключ из RFC 6238
const KEY = Buffer.from("12345678901234567890");

test("base32 encodes the RFC 6238 test key", () => {
  assert.equal(admin.base32Encode(KEY), "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
});

test("base32 decoding gives the original bytes back", () => {
  assert.deepEqual(admin.base32Decode(admin.base32Encode(KEY)), KEY);
});

test("TOTP matches the RFC 6238 reference code", () => {
  assert.equal(admin.totpAt(KEY, 59000), "287082");
});

test("a valid code is accepted once and then rejected as reused", () => {
  const now = 59000;
  const code = admin.totpAt(KEY, now);
  const step = admin.verifyCode(KEY, code, now, 0);
  assert.equal(step, 1);
  assert.equal(admin.verifyCode(KEY, code, now, step), -1);
});

test("a wrong code is rejected", () => {
  assert.equal(admin.verifyCode(KEY, "000000", 59000, 0), -1);
});

test("every role uses only known permissions", () => {
  admin.ROLE_ORDER.forEach((role) => {
    const def = admin.ROLES[role];
    if (def.perms === "all") return;
    def.perms.forEach((perm) => {
      assert.ok(
        admin.PERMISSIONS.indexOf(perm) !== -1,
        role + ": неизвестное право " + perm,
      );
    });
  });
});

test("moderators cannot manage roles", () => {
  assert.equal(admin.ROLES.moderator.perms.indexOf("roles.manage"), -1);
});

test("roles are ordered from Founder down to Developer", () => {
  const ranks = admin.ROLE_ORDER.map((role) => admin.ROLES[role].rank);
  const sorted = ranks.slice().sort((a, b) => b - a);
  assert.deepEqual(ranks, sorted);
});
