const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { openStore } = require("../lib/store");
const admin = require("../lib/admin");
const novaplus = require("../lib/novaplus");

const DAY = 24 * 60 * 60 * 1000;
const owner = { user: { id: "owner0" }, role: "owner", perms: [] };

function tempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "novachat-plus-"));
  const store = openStore(path.join(dir, "test.db"));
  admin.migrate(store);
  novaplus.migrate(store);
  return { store: store, dir: dir };
}

function cleanup(ctx) {
  ctx.store.close();
  fs.rmSync(ctx.dir, { recursive: true, force: true });
}

function addUser(store, id) {
  store.insertUser({
    id: id,
    name: "Имя " + id,
    contact: { type: "email", value: id + "@example.com" },
    salt: "00",
    hash: "00",
    createdAt: Date.now(),
    username: null,
    privacy: {},
    avatarIds: [],
    music: [],
  });
}

test("a timed grant is active and then expires", () => {
  const ctx = tempStore();
  try {
    const { store } = ctx;
    addUser(store, "aaa111");
    novaplus.act(store, owner, "aaa111", { action: "grant", days: 3 });
    assert.equal(novaplus.current(store, "aaa111").active, true);
    store.run(
      "UPDATE user_plus SET until = ? WHERE user_id = ?",
      Date.now() - 1000,
      "aaa111",
    );
    assert.equal(novaplus.current(store, "aaa111").active, false);
    assert.equal(novaplus.detail(store, "aaa111").active, false);
  } finally {
    cleanup(ctx);
  }
});

test("a timed grant does not shorten a forever subscription", () => {
  const ctx = tempStore();
  try {
    const { store } = ctx;
    addUser(store, "bbb222");
    novaplus.act(store, owner, "bbb222", { action: "grant", days: 0 });
    novaplus.act(store, owner, "bbb222", { action: "grant", days: 3 });
    assert.deepEqual(novaplus.current(store, "bbb222"), {
      active: true,
      until: null,
    });
  } finally {
    cleanup(ctx);
  }
});

test("a grant extends an active timed subscription", () => {
  const ctx = tempStore();
  try {
    const { store } = ctx;
    addUser(store, "ccc333");
    novaplus.act(store, owner, "ccc333", { action: "grant", days: 7 });
    const first = novaplus.current(store, "ccc333").until;
    novaplus.act(store, owner, "ccc333", { action: "grant", days: 30 });
    const second = novaplus.current(store, "ccc333").until;
    assert.ok(second - first >= 29 * DAY);
  } finally {
    cleanup(ctx);
  }
});

test("only 3, 7, 30 days or forever are accepted", () => {
  const ctx = tempStore();
  try {
    const { store } = ctx;
    addUser(store, "ddd444");
    assert.throws(
      () => novaplus.act(store, owner, "ddd444", { action: "grant", days: 5 }),
      /Выберите срок/,
    );
    assert.equal(novaplus.current(store, "ddd444").active, false);
  } finally {
    cleanup(ctx);
  }
});

test("revoke removes the subscription", () => {
  const ctx = tempStore();
  try {
    const { store } = ctx;
    addUser(store, "eee555");
    novaplus.act(store, owner, "eee555", { action: "grant", days: 30 });
    novaplus.act(store, owner, "eee555", { action: "revoke" });
    assert.equal(novaplus.current(store, "eee555").active, false);
    assert.throws(
      () => novaplus.act(store, owner, "eee555", { action: "revoke" }),
      /Подписки у пользователя нет/,
    );
  } finally {
    cleanup(ctx);
  }
});
