// ============================================================
//  NovaChat: модерация аккаунтов (lib/moderation.js).
//  Два вида ограничений, которые видят все пользователи:
//  - бан (banned): вход закрыт, сеансы завершаются. Для остальных аккаунт
//    выглядит как «Удалённый аккаунт» с логотипом-запретом;
//  - заморозка (frozen): вход открыт, писать и менять профиль нельзя.
//    Для остальных возле имени стоит снежинка, аватар меняется на лёд.
//  Срок: 1, 7 или 30 дней, либо навсегда. Истёкшее ограничение снимается само.
//  Основателя и аккаунты с ролью не ниже своей трогать нельзя.
//  Таблица user_status создаётся через CREATE TABLE IF NOT EXISTS.
//  Каждое действие пишется в журнал, пользователь получает уведомление
//  от службы безопасности.
// ============================================================

const crypto = require("node:crypto");
const admin = require("./admin");
const security = require("./security");
const rules = require("./rules");

const DELETED_NAME = "Удалённый аккаунт";
const DAY_MS = 24 * 60 * 60 * 1000;
const DAY_CHOICES = [1, 7, 30, 0]; // 0 означает «навсегда»
const FOUNDER = process.env.FOUNDER_USERNAME
  ? process.env.FOUNDER_USERNAME.trim().toLowerCase()
  : "";

function migrate(store) {
  store.db.exec(
    "CREATE TABLE IF NOT EXISTS user_status (" +
      "user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE, " +
      "state TEXT NOT NULL, " +
      "reason TEXT NOT NULL, " +
      "until INTEGER, " +
      "set_by TEXT, " +
      "set_at INTEGER NOT NULL" +
      ");",
  );
}

// Убираем истёкшие ограничения
function purge(store) {
  store.run(
    "DELETE FROM user_status WHERE until IS NOT NULL AND until < ?",
    Date.now(),
  );
}

// Текущее состояние одного аккаунта: active, banned или frozen
function current(store, userId) {
  const row = store.get(
    "SELECT state, reason, until FROM user_status WHERE user_id = ?",
    userId,
  );
  if (row === null) return { state: "active", reason: "", until: null };
  if (row.until !== null && row.until < Date.now()) {
    store.run("DELETE FROM user_status WHERE user_id = ?", userId);
    return { state: "active", reason: "", until: null };
  }
  return { state: row.state, reason: row.reason, until: row.until };
}

// Все активные ограничения одной картой: для списка пользователей
function statusMap(store) {
  purge(store);
  const map = new Map();
  store
    .all("SELECT user_id, state, reason, until FROM user_status")
    .forEach((r) => {
      map.set(r.user_id, { state: r.state, reason: r.reason, until: r.until });
    });
  return map;
}

// Роли всех пользователей одной картой
function roleMap(store) {
  const map = new Map();
  store
    .all("SELECT user_id, role FROM admin_roles")
    .forEach((r) => map.set(r.user_id, r.role));
  return map;
}

function textOf(value, max) {
  const text = value === undefined || value === null ? "" : String(value);
  return text
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, max);
}

// Строка для NovaControl: публичные поля и состояние
function rowFor(u, roles, status) {
  return {
    id: u.id,
    name: u.name,
    username: u.username,
    createdAt: u.createdAt,
    lastSeen: u.lastSeen,
    role: roles.has(u.id) ? roles.get(u.id) : null,
    state: status ? status.state : "active",
    reason: status ? status.reason : "",
    until: status ? status.until : null,
  };
}

// Совпадение: точный ID, @username (начало строки) или любая часть имени
function matches(u, q) {
  if (u.id === q) return true;
  if (u.username !== null && u.username.indexOf(q) !== -1) return true;
  return u.name.toLowerCase().indexOf(q) !== -1;
}

// Поиск для NovaControl: по ID, @username или имени
function search(store, rawQuery) {
  const q = textOf(rawQuery, 64).replace(/^@/, "").toLowerCase();
  if (q.length === 0) return [];
  const roles = roleMap(store);
  const statuses = statusMap(store);
  return store
    .allUsers()
    .filter((u) => matches(u, q))
    .slice(0, 30)
    .map((u) => rowFor(u, roles, statuses.get(u.id)));
}

// Карточка пользователя: строка NovaControl плюс число сеансов и дата ограничения
function detail(store, id) {
  const u = store.userById(id);
  if (u === null) throw new admin.AdminError(404, "Пользователь не найден");
  const roles = roleMap(store);
  const status = current(store, id);
  const count = store.get(
    "SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND expires_at > ?",
    id,
    Date.now(),
  );
  const since = store.get(
    "SELECT set_at FROM user_status WHERE user_id = ?",
    id,
  );
  return Object.assign(rowFor(u, roles, status), {
    sessions: count.n,
    setAt: since === null ? null : since.set_at,
  });
}

// Список активных ограничений для раздела «Модерация»
function restricted(store) {
  purge(store);
  return store
    .all(
      "SELECT s.user_id, s.state, s.reason, s.until, s.set_at, u.name, u.username " +
        "FROM user_status s JOIN users u ON u.id = s.user_id ORDER BY s.set_at DESC",
    )
    .map((r) => ({
      userId: r.user_id,
      name: r.name,
      username: r.username,
      state: r.state,
      reason: r.reason,
      until: r.until,
      setAt: r.set_at,
    }));
}

// Кого нельзя трогать: себя, основателя и аккаунты с ролью не ниже своей
function checkTarget(store, actor, targetId) {
  if (targetId === actor.user.id)
    throw new admin.AdminError(403, "Нельзя применить это к себе");
  const target = store.userById(targetId);
  if (target === null)
    throw new admin.AdminError(404, "Пользователь не найден");
  const row = store.get(
    "SELECT role FROM admin_roles WHERE user_id = ?",
    targetId,
  );
  const roleName = row === null ? null : row.role;
  if (FOUNDER !== "" && target.username === FOUNDER) {
    throw new admin.AdminError(
      403,
      "Основателя нельзя заблокировать или заморозить",
    );
  }
  if (roleName === "founder") {
    throw new admin.AdminError(
      403,
      "Основателя нельзя заблокировать или заморозить",
    );
  }
  if (roleName !== null) {
    const known = Object.prototype.hasOwnProperty.call(admin.ROLES, roleName);
    const theirs = known ? admin.ROLES[roleName].rank : 0;
    if (theirs >= admin.ROLES[actor.role].rank) {
      throw new admin.AdminError(
        403,
        "Нельзя применить к аккаунту с ролью не ниже вашей",
      );
    }
  }
  return target;
}

// Пишет уведомление в чат службы безопасности пользователя
function notifyUser(store, userId, text) {
  const convId = security.ensureConv(store, userId);
  store.insertMessage({
    id: crypto.randomBytes(8).toString("hex"),
    convId: convId,
    from: security.SECURITY_ID,
    text: text,
    time: Date.now(),
    edited: false,
    replyId: null,
    replyFrom: null,
    replyText: null,
    fwdFrom: null,
  });
}

function untilText(until) {
  if (until === null) return "Срок: навсегда.";
  const when = new Date(until).toLocaleString("ru-RU", {
    timeZone: "Europe/Moscow",
  });
  return "Срок до " + when + " МСК.";
}

// Текст уведомления: что случилось, почему и на какой срок
function noticeFor(state, reason, until) {
  const head =
    state === "banned" ? "Ваш аккаунт заблокирован." : "Ваш аккаунт заморожен.";
  const tail =
    state === "banned"
      ? " Если считаете решение ошибочным, напишите в поддержку."
      : " Пока заморозка действует, писать сообщения и менять профиль нельзя.";
  return head + " Причина: " + reason + ". " + untilText(until) + tail;
}

// Ставит бан или заморозку. Бан завершает все сеансы аккаунта
function setState(store, actor, targetId, state, reason, days) {
  checkTarget(store, actor, targetId);
  const now = Date.now();
  const until = days > 0 ? now + days * DAY_MS : null;
  store.run(
    "INSERT INTO user_status (user_id, state, reason, until, set_by, set_at) VALUES (?, ?, ?, ?, ?, ?) " +
      "ON CONFLICT (user_id) DO UPDATE SET state = excluded.state, reason = excluded.reason, " +
      "until = excluded.until, set_by = excluded.set_by, set_at = excluded.set_at",
    targetId,
    state,
    reason,
    until,
    actor.user.id,
    now,
  );
  if (state === "banned") {
    store.run("DELETE FROM sessions WHERE user_id = ?", targetId);
    store.run("DELETE FROM admin_sessions WHERE user_id = ?", targetId);
  }
  store.audit(
    actor.user.id,
    state === "banned" ? "user.ban" : "user.freeze",
    targetId,
    {
      reason: reason,
      days: days,
    },
  );
  notifyUser(store, targetId, noticeFor(state, reason, until));
  return { ok: true, state: state, until: until };
}

// Снимает ограничение, если оно именно такое, какое ожидаем
function lift(store, actor, targetId, expected) {
  checkTarget(store, actor, targetId);
  const row = store.get(
    "SELECT state FROM user_status WHERE user_id = ?",
    targetId,
  );
  const found = row !== null && row.state === expected;
  if (!found) {
    throw new admin.AdminError(
      400,
      expected === "banned"
        ? "Аккаунт не заблокирован"
        : "Аккаунт не заморожен",
    );
  }
  store.run("DELETE FROM user_status WHERE user_id = ?", targetId);
  store.audit(
    actor.user.id,
    expected === "banned" ? "user.unban" : "user.unfreeze",
    targetId,
    {},
  );
  const text =
    expected === "banned"
      ? "Блокировка аккаунта снята. Можно снова пользоваться NovaChat."
      : "Заморозка снята. Теперь можно писать сообщения и менять профиль.";
  notifyUser(store, targetId, text);
  return { ok: true };
}

// Проверка причины и срока для бана и заморозки
// Проверка правила, срока и комментария для бана и заморозки.
// Правило обязательно: в уведомлении и в журнале оно идёт первым
function setFromBody(store, actor, targetId, state, body) {
  const rule = rules.find(textOf(body.rule, 20));
  if (rule === null)
    throw new admin.AdminError(400, "Выберите правило из списка");
  const days = Number(body.days);
  if (DAY_CHOICES.indexOf(days) === -1) {
    throw new admin.AdminError(
      400,
      "Выберите срок: 1, 7 или 30 дней, либо навсегда",
    );
  }
  if (rule.urgent && (state !== "banned" || days !== 0)) {
    throw new admin.AdminError(
      400,
      "По срочному правилу доступна только блокировка навсегда",
    );
  }
  const comment = textOf(body.reason, 300);
  const reason = rules.label(rule.code) + (comment ? ". " + comment : "");
  return setState(store, actor, targetId, state, reason, days);
}

// Единая точка для действий из NovaControl
function act(store, actor, targetId, action, body) {
  if (action === "ban")
    return setFromBody(store, actor, targetId, "banned", body);
  if (action === "freeze")
    return setFromBody(store, actor, targetId, "frozen", body);
  if (action === "unban") return lift(store, actor, targetId, "banned");
  if (action === "unfreeze") return lift(store, actor, targetId, "frozen");
  throw new admin.AdminError(404, "Нет такого действия");
}

module.exports = {
  DELETED_NAME: DELETED_NAME,
  migrate: migrate,
  current: current,
  statusMap: statusMap,
  search: search,
  detail: detail,
  restricted: restricted,
  act: act,
};
