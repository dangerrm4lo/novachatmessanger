// ============================================================
//  NovaChat+: подписка, которую выдаёт администрация (lib/novaplus.js).
//  Оплаты пока нет, поэтому подписку выдаёт сотрудник с правом nova.manage
//  на 3, 7 или 30 дней либо навсегда. Снять можно в любой момент.
//  Продление прибавляет срок к текущей подписке. Подписка «навсегда»
//  не сокращается. Истёкшая подписка считается неактивной, строка остаётся,
//  чтобы в карточке было видно, когда она закончилась.
//  Таблица user_plus создаётся через CREATE TABLE IF NOT EXISTS.
//  Каждое действие пишется в журнал.
// ============================================================

const admin = require("./admin");

const DAY_MS = 24 * 60 * 60 * 1000;
const DAY_CHOICES = [3, 7, 30, 0]; // 0 означает «навсегда»

function migrate(store) {
  store.db.exec(
    "CREATE TABLE IF NOT EXISTS user_plus (" +
      "user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE, " +
      "until INTEGER, " +
      "granted_by TEXT, " +
      "granted_at INTEGER NOT NULL" +
      ");",
  );
}

// Состояние для клиента: активна ли подписка и до какого срока (null значит навсегда)
function current(store, userId) {
  const row = store.get(
    "SELECT until FROM user_plus WHERE user_id = ?",
    userId,
  );
  if (!row) return { active: false, until: null };
  if (row.until !== null && row.until < Date.now())
    return { active: false, until: null };
  return { active: true, until: row.until };
}

// Карточка для NovaControl: статус и срок, даже если подписка уже истекла
function detail(store, userId) {
  const target = store.userById(userId);
  if (!target) throw new admin.AdminError(404, "Пользователь не найден");
  const row = store.get(
    "SELECT until, granted_at FROM user_plus WHERE user_id = ?",
    userId,
  );
  if (!row) return { active: false, until: null, grantedAt: null };
  const expired = row.until !== null && row.until < Date.now();
  return { active: !expired, until: row.until, grantedAt: row.granted_at };
}

// Выдать или продлить подписку. days: 3, 7, 30 или 0 (навсегда)
function grant(store, actor, userId, days) {
  const target = store.userById(userId);
  if (!target) throw new admin.AdminError(404, "Пользователь не найден");
  if (DAY_CHOICES.indexOf(days) === -1) {
    throw new admin.AdminError(
      400,
      "Выберите срок: 3, 7, 30 дней или навсегда",
    );
  }

  const now = Date.now();
  const old = store.get(
    "SELECT until FROM user_plus WHERE user_id = ?",
    userId,
  );
  let until;
  if (days === 0) {
    until = null;
  } else if (old && old.until === null) {
    until = null; // уже навсегда: срок не сокращаем
  } else {
    const base = old && old.until > now ? old.until : now;
    until = base + days * DAY_MS;
  }

  store.run(
    "INSERT INTO user_plus (user_id, until, granted_by, granted_at) VALUES (?, ?, ?, ?) " +
      "ON CONFLICT (user_id) DO UPDATE SET until = excluded.until, granted_by = excluded.granted_by, granted_at = excluded.granted_at",
    userId,
    until,
    actor.user.id,
    now,
  );
  store.audit(actor.user.id, "nova.grant", userId, {
    days: days,
    until: until,
  });
  return { ok: true, until: until };
}

// Снять подписку
function revoke(store, actor, userId) {
  const row = store.get(
    "SELECT user_id FROM user_plus WHERE user_id = ?",
    userId,
  );
  if (!row) throw new admin.AdminError(400, "Подписки у пользователя нет");
  store.run("DELETE FROM user_plus WHERE user_id = ?", userId);
  store.audit(actor.user.id, "nova.revoke", userId, {});
  return { ok: true };
}

// Единая точка для действий из NovaControl: action = grant или revoke
function act(store, actor, userId, body) {
  if (body.action === "grant")
    return grant(store, actor, userId, Number(body.days));
  if (body.action === "revoke") return revoke(store, actor, userId);
  throw new admin.AdminError(404, "Нет такого действия");
}

module.exports = {
  migrate: migrate,
  current: current,
  detail: detail,
  act: act,
};
