const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { openStore } = require("../lib/store");
const admin = require("../lib/admin");
const account = require("../lib/account");
const media = require("../lib/media");
const security = require("../lib/security");
const reports = require("../lib/reports");
const novaplus = require("../lib/novaplus");

function tempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "novachat-test-"));
  const store = openStore(path.join(dir, "test.db"));
  admin.migrate(store);
  media.migrate(store);
  reports.migrate(store);
  novaplus.migrate(store);
  security.migrate(store);
  return { store: store, dir: dir };
}

function cleanup(ctx) {
  ctx.store.close();
  fs.rmSync(ctx.dir, { recursive: true, force: true });
}

function addUser(store, id, email, username) {
  store.insertUser({
    id: id,
    name: id.toUpperCase(),
    contact: { type: "email", value: email },
    salt: "00",
    hash: "00",
    createdAt: Date.now(),
    username: username,
    privacy: {},
    avatarIds: [],
    music: [],
  });
}

test("journal chain is intact and detects tampering", () => {
  const ctx = tempStore();
  try {
    const { store } = ctx;
    store.audit("u1", "auth.login", "u1", { ip: "1.2.3.4" });
    store.audit("u1", "roles.grant", "u2", { role: "moderator" });
    assert.equal(store.verifyAudit().ok, true);

    store.db.exec(
      'UPDATE audit SET details = \'{"role":"founder"}\' WHERE seq = 2',
    );
    const check = store.verifyAudit();
    assert.equal(check.ok, false);
    assert.equal(check.seq, 2);
  } finally {
    cleanup(ctx);
  }
});

test("deleting an account removes its private chats and messages", () => {
  const ctx = tempStore();
  try {
    const { store } = ctx;
    const now = Date.now();
    addUser(store, "aaa1", "a@example.com", "anna_test");
    addUser(store, "bbb1", "b@example.com", "bob_test");
    store.insertConv({ id: "p-aaa1-bbb1", kind: "private", createdAt: now });
    store.addMember("p-aaa1-bbb1", "aaa1", false);
    store.addMember("p-aaa1-bbb1", "bbb1", false);
    store.insertMessage({
      id: "m1",
      convId: "p-aaa1-bbb1",
      from: "aaa1",
      text: "привет",
      time: now,
      edited: false,
    });
    store.insertMessage({
      id: "m2",
      convId: "p-aaa1-bbb1",
      from: "bbb1",
      text: "ответ",
      time: now + 1,
      edited: false,
    });
    store.setBlock("aaa1", "bbb1", true);

    assert.equal(account.blocker(store, "aaa1"), null);
    account.deleteAccount(store, "aaa1");

    assert.equal(store.userById("aaa1"), null);
    assert.ok(store.userById("bbb1"));
    assert.equal(store.convExists("p-aaa1-bbb1"), false);
    assert.equal(store.count("messages"), 0);
    assert.equal(store.isBlockedEither("aaa1", "bbb1"), false);
    assert.equal(store.verifyAudit().ok, true);
    assert.equal(
      store.get("SELECT COUNT(*) AS n FROM audit WHERE action = 'user.delete'")
        .n,
      1,
    );
  } finally {
    cleanup(ctx);
  }
});

test("an owner of a group cannot delete the account yet", () => {
  const ctx = tempStore();
  try {
    const { store } = ctx;
    addUser(store, "ccc1", "c@example.com", "carl_test");
    store.insertConv({
      id: "g-1",
      kind: "group",
      ownerId: "ccc1",
      name: "Друзья",
      createdAt: Date.now(),
    });
    assert.ok(account.blocker(store, "ccc1"));
  } finally {
    cleanup(ctx);
  }
});

test("an administrator cannot delete the account until the role is removed", () => {
  const ctx = tempStore();
  try {
    const { store } = ctx;
    addUser(store, "ddd1", "d@example.com", "dan_test");
    store.run(
      "INSERT INTO admin_roles (user_id, role, granted_by, granted_at) VALUES (?, 'moderator', 'test', ?)",
      "ddd1",
      Date.now(),
    );
    assert.ok(account.blocker(store, "ddd1"));
  } finally {
    cleanup(ctx);
  }
});
