const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { openStore } = require("../lib/store");
const admin = require("../lib/admin");
const notices = require("../lib/notices");

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const BOT = "novachat-bot";
const owner = { user: { id: "owner0" }, role: "owner", perms: [] };

function tempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "novachat-notice-"));
  const store = openStore(path.join(dir, "test.db"));
  admin.migrate(store);
  notices.migrate(store);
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

// Московское время в формате поля ввода: «2026-12-25T02:00»
function moscowInput(ms) {
  return new Date(ms + 3 * HOUR).toISOString().slice(0, 16);
}

// Чат бота создаётся по требованию, как в server.js
function optsFor(store) {
  return {
    botId: BOT,
    botConvFor: (userId) => {
      const id = "bot-" + userId;
      if (!store.convExists(id)) store.insertConv({ id: id, kind: "bot", createdAt: Date.now() });
      return id;
    },
  };
}

function botMessages(store) {
  return store.get("SELECT COUNT(*) AS n FROM messages WHERE from_id = ?", BOT).n;
}

test("the notice kind and text are checked", () => {
  const ctx = tempStore();
  try {
    const { store } = ctx;
    const opts = optsFor(store);
    assert.throws(() => notices.create(store, owner, { kind: "nope", text: "Текст уведомления" }, opts), /Выберите тип/);
    assert.throws(() => notices.create(store, owner, { kind: "update", text: "коротко" }, opts), /от 10 символов/);
    assert.throws(
      () => notices.create(store, owner, { kind: "maintenance", text: "Плановые работы сервиса" }, opts),
      /укажите время/,
    );
  } finally {
    cleanup(ctx);
  }
});

test("an immediate notice reaches every account in the bot chat", () => {
  const ctx = tempStore();
  try {
    const { store } = ctx;
    addUser(store, "aaa1");
    addUser(store, "bbb2");
    const res = notices.create(store, owner, { kind: "fix", text: "Исправили вход по коду" }, optsFor(store));
    assert.equal(res.sent, true);
    assert.equal(botMessages(store), 2);
    assert.equal(store.get("SELECT status FROM bot_notices WHERE id = ?", res.id).status, "sent");
  } finally {
    cleanup(ctx);
  }
});

test("a scheduled notice waits and can be cancelled before it is sent", () => {
  const ctx = tempStore();
  try {
    const { store } = ctx;
    addUser(store, "ccc3");
    const now = Date.now();
    const res = notices.create(
      store,
      owner,
      {
        kind: "maintenance",
        text: "Обновим сервер, сервис будет недоступен",
        windowStart: moscowInput(now + 11 * DAY),
        windowEnd: moscowInput(now + 11 * DAY + 2 * HOUR),
        sendAt: moscowInput(now + 10 * DAY),
      },
      optsFor(store),
    );
    assert.equal(res.sent, false);
    assert.equal(botMessages(store), 0);
    assert.equal(notices.runDue(store, optsFor(store)), 0);

    notices.cancel(store, owner, res.id);
    assert.equal(store.get("SELECT status FROM bot_notices WHERE id = ?", res.id).status, "cancelled");
    assert.throws(() => notices.cancel(store, owner, res.id), /Уже отправлено или отменено/);
  } finally {
    cleanup(ctx);
  }
});