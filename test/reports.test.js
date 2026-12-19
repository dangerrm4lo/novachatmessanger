const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { openStore } = require("../lib/store");
const reports = require("../lib/reports");

function tempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "novachat-rep-"));
  const store = openStore(path.join(dir, "test.db"));
  reports.migrate(store);
  return { store: store, dir: dir };
}

function cleanup(ctx) {
  ctx.store.close();
  fs.rmSync(ctx.dir, { recursive: true, force: true });
}

function base(overrides) {
  return Object.assign(
    {
      id: "r1",
      source: "app",
      reporterId: "u1",
      reporterContact: null,
      targetType: "user",
      targetId: "u2",
      targetLabel: "@bob",
      accusedId: "u2",
      reason: "spam",
      details: "",
      snapshot: null,
      priority: 0,
    },
    overrides,
  );
}

test("reason rules: known reasons only, details required for other", () => {
  assert.equal(reports.checkReason("spam", ""), null);
  assert.ok(reports.checkReason("nope", ""));
  assert.ok(reports.checkReason("other", "коротко"));
  assert.equal(reports.checkReason("other", "достаточно длинный текст"), null);
});

test("duplicates are found per reporter and target, daily count works", () => {
  const ctx = tempStore();
  try {
    const { store } = ctx;
    reports.create(store, base());
    assert.equal(reports.hasOpen(store, "u1", "user", "u2"), true);
    assert.equal(reports.hasOpen(store, "u1", "user", "u3"), false);
    assert.equal(reports.countSince(store, "u1", 0), 1);
  } finally {
    cleanup(ctx);
  }
});

test("message text is kept only for reports from the app", () => {
  const ctx = tempStore();
  try {
    const { store } = ctx;
    reports.create(
      store,
      base({
        id: "m1",
        targetType: "message",
        targetId: "msg1",
        snapshot: "Текст сообщения",
      }),
    );
    reports.create(
      store,
      base({
        id: "w1",
        source: "web",
        reporterId: null,
        reporterContact: "a@b.ru",
        targetType: "label",
        targetId: null,
        accusedId: null,
      }),
    );
    assert.equal(reports.snapshot(store, "m1"), "Текст сообщения");
    assert.equal(reports.snapshot(store, "w1"), null);
  } finally {
    cleanup(ctx);
  }
});

test("a report can be decided only once", () => {
  const ctx = tempStore();
  try {
    const { store } = ctx;
    reports.create(store, base());
    const first = reports.decide(
      store,
      "r1",
      "resolved",
      "Проверено",
      "admin1",
    );
    const second = reports.decide(
      store,
      "r1",
      "dismissed",
      "Ещё раз",
      "admin1",
    );
    assert.equal(first.changes, 1);
    assert.equal(second.changes, 0);
    assert.equal(reports.detail(store, "r1").status, "resolved");
  } finally {
    cleanup(ctx);
  }
});

test("urgent reports come first in the queue", () => {
  const ctx = tempStore();
  try {
    const { store } = ctx;
    reports.create(store, base({ id: "a", priority: 0 }));
    reports.create(
      store,
      base({ id: "b", reason: "child", priority: reports.priorityOf("child") }),
    );
    const rows = reports.list(store, "open", 10);
    assert.equal(rows[0].id, "b");
  } finally {
    cleanup(ctx);
  }
});
