// ============================================================
//  NovaChat Security: служба безопасности (lib/security.js).
//  Официальный аккаунт, который пишет в чат пользователя, когда
//  происходит что-то, что касается безопасности аккаунта:
//  - вход с нового устройства;
//  - три неверных пароля за 15 минут;
//  - вход администратора в NovaControl;
//  - решение по жалобе, которую подал пользователь;
//  - открытие текста его сообщения модератором.
//  Каждое уведомление пишется в переписку и в журнал действий.
//  Вызывать только внутри write() из server.js: одна транзакция,
//  вкладки получают уведомление сразу.
//  Таблица security_devices создаётся здесь, версия схемы не меняется.
//  В уведомлениях никогда нет паролей, кодов и текстов жалоб.
// ============================================================

const crypto = require("node:crypto");

const SECURITY_ID = "novachat-security";
const WELCOME =
  "Здравствуйте! Я служба безопасности NovaChat. Здесь я сообщаю о входах в ваш аккаунт, неудачных попытках входа и решениях по жалобам. Если заметили вход, которого не было, откройте Настройки → Устройства.";
const FAILS_WINDOW_MS = 15 * 60 * 1000;
const FAILS_LIMIT = 3;
const THROTTLE_MS = 60 * 60 * 1000;

// Когда последний раз отправляли уведомление данного вида: «пользователь|вид» -> время
const lastSent = new Map();

function migrate(store) {
  store.db.exec(
    "CREATE TABLE IF NOT EXISTS security_devices (" +
      "user_id TEXT NOT NULL, " +
      "device_hash TEXT NOT NULL, " +
      "label TEXT NOT NULL, " +
      "first_seen INTEGER NOT NULL, " +
      "last_seen INTEGER NOT NULL, " +
      "PRIMARY KEY (user_id, device_hash)" +
      ")",
  );
}

// Не чаще одного уведомления одного вида в час на аккаунт
function allowed(userId, kind, now) {
  const key = userId + "|" + kind;
  const last = lastSent.get(key);
  if (last !== undefined && now - last < THROTTLE_MS) return false;
  lastSent.set(key, now);
  return true;
}

// Время для людей по Москве
function fmt(ts) {
  const text = new Date(ts).toLocaleString("ru-RU", {
    timeZone: "Europe/Moscow",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });
  return text + " МСК";
}

// Отпечаток устройства по строке браузера
function deviceKey(ua) {
  return crypto
    .createHash("sha256")
    .update(String(ua || "unknown"))
    .digest("hex");
}

// Название устройства для людей, например «Chrome, Windows»
function deviceLabel(ua) {
  const text = String(ua || "");
  let system = "неизвестное устройство";
  if (/iPhone|iPad/.test(text)) system = "iPhone или iPad";
  else if (/Android/.test(text)) system = "Android";
  else if (/Windows/.test(text)) system = "Windows";
  else if (/Mac OS X|Macintosh/.test(text)) system = "macOS";
  else if (/Linux/.test(text)) system = "Linux";

  let browser = "браузер";
  if (/Edg\//.test(text)) browser = "Edge";
  else if (/OPR\//.test(text)) browser = "Opera";
  else if (/Firefox\//.test(text)) browser = "Firefox";
  else if (/Chrome\//.test(text)) browser = "Chrome";
  else if (/Safari\//.test(text)) browser = "Safari";
  return browser + ", " + system;
}

function message(convId, text, now) {
  return {
    id: crypto.randomBytes(8).toString("hex"),
    convId: convId,
    from: SECURITY_ID,
    text: text,
    time: now,
    edited: false,
    replyId: null,
    replyFrom: null,
    replyText: null,
    fwdFrom: null,
  };
}

// Чат службы безопасности для аккаунта. Создаётся один раз
function ensureConv(store, userId) {
  const id = "sec-" + userId;
  if (store.convExists(id)) return id;
  const now = Date.now();
  store.insertConv({ id: id, kind: "bot", createdAt: now });
  store.addMember(id, userId, false);
  store.addMember(id, SECURITY_ID, false);
  store.insertMessage(message(id, WELCOME, now));
  return id;
}

// Пишет уведомление в переписку и в журнал
function notify(store, userId, kind, text, details) {
  const convId = ensureConv(store, userId);
  store.insertMessage(message(convId, text, Date.now()));
  store.audit(
    SECURITY_ID,
    "security.notify",
    userId,
    Object.assign({ kind: kind }, details ? details : {}),
  );
}

// Запоминает устройство без уведомления (при регистрации и при каждом входе)
function remember(store, userId, ua, now) {
  store.run(
    "INSERT INTO security_devices (user_id, device_hash, label, first_seen, last_seen) VALUES (?, ?, ?, ?, ?) " +
      "ON CONFLICT (user_id, device_hash) DO UPDATE SET last_seen = excluded.last_seen",
    userId,
    deviceKey(ua),
    deviceLabel(ua),
    now,
    now,
  );
}

// Успешный вход. Если устройство новое, уведомляем.
// У аккаунта без записей об устройствах первый вход не считаем новым
function loginSeen(store, user, ua, ip, now) {
  const hash = deviceKey(ua);
  const known = store.get(
    "SELECT 1 AS found FROM security_devices WHERE user_id = ? AND device_hash = ?",
    user.id,
    hash,
  );
  const hasAny = store.get(
    "SELECT 1 AS found FROM security_devices WHERE user_id = ? LIMIT 1",
    user.id,
  );
  remember(store, user.id, ua, now);
  if (known || !hasAny) return false;

  notify(
    store,
    user.id,
    "new-device",
    "Вход в аккаунт с нового устройства.\n\n" +
      "Устройство: " +
      deviceLabel(ua) +
      "\nВремя: " +
      fmt(now) +
      "\nАдрес: " +
      (ip ? ip : "неизвестен") +
      "\n\nЕсли это были вы, ничего делать не нужно. Если нет, откройте Настройки → Устройства, завершите этот сеанс и напишите в поддержку.",
    { device: deviceLabel(ua), ip: ip },
  );
  return true;
}

// Неверный пароль: после трёх неудачных попыток за 15 минут предупреждаем владельца.
// Считаем по журналу, в котором каждая неудачная попытка записана с id аккаунта
function failedLogin(store, user, ip, now) {
  const row = store.get(
    "SELECT COUNT(*) AS n FROM audit WHERE action = 'auth.login_fail' AND target = ? AND time > ?",
    user.id,
    now - FAILS_WINDOW_MS,
  );
  if (!row || row.n < FAILS_LIMIT) return false;
  if (!allowed(user.id, "failed-login", now)) return false;

  notify(
    store,
    user.id,
    "failed-login",
    "За последние 15 минут к вашему аккаунту несколько раз вводили неверный пароль.\n\n" +
      "Время: " +
      fmt(now) +
      "\nАдрес: " +
      (ip ? ip : "неизвестен") +
      "\n\nВойти без пароля нельзя, поэтому ничего делать не нужно. Если попытки повторяются, напишите в поддержку.",
    { ip: ip },
  );
  return true;
}

// Вход администратора в NovaControl: уведомляем каждый раз
function adminLogin(store, user, ua, ip, now) {
  notify(
    store,
    user.id,
    "admin-login",
    "Выполнен вход в панель управления NovaControl с вашего аккаунта.\n\n" +
      "Время: " +
      fmt(now) +
      "\nУстройство: " +
      deviceLabel(ua) +
      "\nАдрес: " +
      (ip ? ip : "неизвестен") +
      "\n\nЕсли вход выполнили не вы, срочно напишите в поддержку.",
    { device: deviceLabel(ua), ip: ip },
  );
}

// Решение по жалобе, которую подал пользователь. Того, на кого жаловались, не называем
function reportDecided(store, userId, status, now) {
  const result =
    status === "resolved"
      ? "Ваша жалоба рассмотрена: по ней приняты меры."
      : "Ваша жалоба рассмотрена: нарушений не найдено.";
  notify(store, userId, "report-decided", result + "\n\nВремя: " + fmt(now), {
    status: status,
  });
}

// Модератор открыл текст сообщения автора по жалобе (Условия, п. 5.3)
function messageViewed(store, authorId, now) {
  notify(
    store,
    authorId,
    "message-viewed",
    "Модератор открыл текст вашего сообщения в рамках рассмотрения жалобы.\n\n" +
      "Время: " +
      fmt(now) +
      "\n\nРешение по жалобе вы получите отдельным уведомлением.",
    {},
  );
}

module.exports = {
  SECURITY_ID: SECURITY_ID,
  migrate: migrate,
  ensureConv: ensureConv,
  remember: remember,
  loginSeen: loginSeen,
  failedLogin: failedLogin,
  adminLogin: adminLogin,
  reportDecided: reportDecided,
  messageViewed: messageViewed,
  deviceLabel: deviceLabel,
};
