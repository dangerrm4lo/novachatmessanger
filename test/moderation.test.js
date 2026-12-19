const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { openStore } = require("../lib/store");
const admin = require("../lib/admin");
const security = require("../lib/security");
const moderation = require("../lib/moderation");

// Обычное правило без срочности: оскорбления
const RULE = "NC3.2[1]";
// Срочное правило: разрешена только блокировка навсегда
const URGENT_RULE = "NC1.3[5]";

function tempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "novachat-mod-"));
  const store = openStore(path.join(dir, "test.db"));
  admin.migrate(store);
  security.migrate(store);
  moderation.migrate(store);
  return { store: store, dir: dir };
}

function cleanup(ctx) {
  ctx.store.close();
  fs.rmSync(ctx.dir, { recursive: true, force: true });
}

function addUser(store, id, email, username) {
  store.insertUser({
    id: id,
    name: "Имя " + id,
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

const owner = { user: { id: "owner0" }, role: "owner", perms: [] };
const moderator = { user: { id: "mod000" }, role: "moderator", perms: [] };

test("a ban hides the account and a lift restores it", () => {
  const ctx = tempStore();
  try {
    const { store } = ctx;
    addUser(store, "aaa111", "a@example.com", "anna_ban");
    assert.equal(moderation.current(store, "aaa111").state, "active");
    moderation.act(store, owner, "aaa111", "ban", {
      rule: RULE,
      reason: "Спам в группах",
      days: 0,
    });
    assert.equal(moderation.current(store, "aaa111").state, "banned");
    assert.ok(moderation.statusMap(store).has("aaa111"));
    moderation.act(store, owner, "aaa111", "unban", {});
    assert.equal(moderation.current(store, "aaa111").state, "active");
  } finally {
    cleanup(ctx);
  }
});

test("an expired freeze lifts itself", () => {
  const ctx = tempStore();
  try {
    const { store } = ctx;
    addUser(store, "bbb222", "b@example.com", "boris_frz");
    moderation.act(store, owner, "bbb222", "freeze", {
      rule: RULE,
      reason: "Подозрительный вход",
      days: 1,
    });
    assert.equal(moderation.current(store, "bbb222").state, "frozen");
    store.run(
      "UPDATE user_status SET until = ? WHERE user_id = ?",
      Date.now() - 1000,
      "bbb222",
    );
    assert.equal(moderation.current(store, "bbb222").state, "active");
  } finally {
    cleanup(ctx);
  }
});

test("the founder cannot be banned", () => {
  const ctx = tempStore();
  try {
    const { store } = ctx;
    addUser(store, "fff666", "f@example.com", "founder_t");
    store.run(
      "INSERT INTO admin_roles (user_id, role, granted_by, granted_at) VALUES (?, ?, ?, ?)",
      "fff666",
      "founder",
      "env",
      Date.now(),
    );
    assert.throws(
      () =>
        moderation.act(store, owner, "fff666", "ban", {
          rule: RULE,
          reason: "",
          days: 7,
        }),
      /Основателя/,
    );
  } finally {
    cleanup(ctx);
  }
});

test("a moderator cannot freeze an administrator", () => {
  const ctx = tempStore();
  try {
    const { store } = ctx;
    addUser(store, "ccc333", "c@example.com", "carl_adm");
    store.run(
      "INSERT INTO admin_roles (user_id, role, granted_by, granted_at) VALUES (?, ?, ?, ?)",
      "ccc333",
      "administrator",
      "test",
      Date.now(),
    );
    assert.throws(
      () =>
        moderation.act(store, moderator, "ccc333", "freeze", {
          rule: RULE,
          reason: "",
          days: 7,
        }),
      /не ниже вашей/,
    );
  } finally {
    cleanup(ctx);
  }
});

test("search finds a user by id, @username and name", () => {
  const ctx = tempStore();
  try {
    const { store } = ctx;
    addUser(store, "ddd444", "d@example.com", "dan_search");
    assert.equal(moderation.search(store, "ddd444").length, 1);
    assert.equal(moderation.search(store, "@dan_search").length, 1);
    assert.equal(moderation.search(store, "имя ddd").length, 1);
    assert.equal(moderation.search(store, "никто").length, 0);
  } finally {
    cleanup(ctx);
  }
});

test("a sanction without a rule from the catalog is refused", () => {
  const ctx = tempStore();
  try {
    const { store } = ctx;
    addUser(store, "eee555", "e@example.com", "eva_norule");
    assert.throws(
      () => moderation.act(store, owner, "eee555", "ban", { days: 0 }),
      /Выберите правило/,
    );
    assert.throws(
      () =>
        moderation.act(store, owner, "eee555", "ban", {
          rule: "NC9.9[9]",
          days: 0,
        }),
      /Выберите правило/,
    );
    assert.equal(moderation.current(store, "eee555").state, "active");
  } finally {
    cleanup(ctx);
  }
});

test("an urgent rule allows only a permanent ban", () => {
  const ctx = tempStore();
  try {
    const { store } = ctx;
    addUser(store, "fff777", "g@example.com", "gleb_urgent");
    assert.throws(
      () =>
        moderation.act(store, owner, "fff777", "freeze", {
          rule: URGENT_RULE,
          days: 0,
        }),
      /блокировка навсегда/,
    );
    assert.throws(
      () =>
        moderation.act(store, owner, "fff777", "ban", {
          rule: URGENT_RULE,
          days: 7,
        }),
      /блокировка навсегда/,
    );
    moderation.act(store, owner, "fff777", "ban", {
      rule: URGENT_RULE,
      days: 0,
    });
    assert.equal(moderation.current(store, "fff777").state, "banned");
    assert.equal(moderation.current(store, "fff777").until, null);
  } finally {
    cleanup(ctx);
  }
});
