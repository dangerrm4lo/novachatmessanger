// ============================================================
//  NovaControl: права, роли и вход админов с 2FA (lib/admin.js).
//  Только встроенный модуль crypto, сторонних библиотек нет.
//  - TOTP по RFC 6238, совместим с Google Authenticator:
//    6 цифр, шаг 30 секунд, алгоритм SHA-1.
//  - Секрет 2FA шифруется AES-256-GCM ключом из .env (ADMIN_KEY).
//  - Схема версии 2 (admin_roles, admin_totp, admin_sessions)
//    создаётся функцией migrate(). lib/store.js не меняется.
//  Файл не знает про HTTP: server.js вызывает его функции.
// ============================================================

const crypto = require("node:crypto");
const { Limiter } = require("./limiter");

const ADMIN_SCHEMA_VERSION = 2;
const ADMIN_SESSION_MS = 8 * 60 * 60 * 1000; // сессия админа: 8 часов
const ADMIN_IDLE_MS = 30 * 60 * 1000; // без активности 30 минут сессия закрывается
const PRE_TTL_MS = 5 * 60 * 1000; // время между вводом пароля и кода 2FA
const TOTP_STEP_MS = 30 * 1000;
const TOTP_DIGITS = 6;
const TOTP_WINDOW = 1; // соседний интервал: учитываем небольшой сдвиг часов

const ADMIN_KEY = process.env.ADMIN_KEY ? process.env.ADMIN_KEY : "";
const FOUNDER_USERNAME = process.env.FOUNDER_USERNAME
  ? process.env.FOUNDER_USERNAME.trim().toLowerCase()
  : "";

// Неверные коды 2FA: 5 попыток за 15 минут на аккаунт
const totpLimit = new Limiter(5, 15 * 60 * 1000);
// Вход в два шага: после пароля выдаётся короткий токен, он нужен для кода 2FA
const preLogins = new Map();

class AdminError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
    this.name = "AdminError";
  }
}

// ---------- Права ----------
// Каждое право проверяет сервер. Скрытые кнопки в браузере ничего не защищают
const PERMISSIONS = [
  "admin.access", // вход в NovaControl
  "audit.view", // журнал действий
  "security.view", // история входов и сессии
  "roles.manage", // выдача и снятие ролей
  "users.view", // просмотр пользователей
  "users.edit", // смена username и описания
  "users.block", // блокировка аккаунтов
  "verified.manage", // выдача и снятие галочки
  "moderation.manage", // жалобы, предупреждения, муты, баны
  "messages.view_reported", // открыть сообщение из жалобы (с причиной)
  "messages.delete", // удаление сообщений
  "notifications.send", // рассылки
  "analytics.view", // аналитика
  "nova.manage", // Nova+
  "devtools.view", // инструменты разработчика
];

// Ранг: выдать или снять можно только роль ниже своей
const ROLE_ORDER = [
  "founder",
  "owner",
  "administrator",
  "senior_moderator",
  "moderator",
  "support",
  "developer",
];

const ROLES = {
  founder: { rank: 100, title: "Founder", perms: "all" },
  owner: { rank: 90, title: "Owner", perms: "all" },
  administrator: {
    rank: 80,
    title: "Administrator",
    perms: [
      "admin.access",
      "audit.view",
      "security.view",
      "users.view",
      "users.edit",
      "users.block",
      "verified.manage",
      "moderation.manage",
    ],
  },
  senior_moderator: {
    rank: 70,
    title: "Senior Moderator",
    perms: [
      "admin.access",
      "audit.view",
      "users.view",
      "moderation.manage",
      "messages.view_reported",
      "messages.delete",
    ],
  },
  moderator: {
    rank: 60,
    title: "Moderator",
    perms: ["admin.access", "users.view", "moderation.manage"],
  },
  support: {
    rank: 50,
    title: "Support",
    perms: ["admin.access", "users.view"],
  },
  developer: {
    rank: 40,
    title: "Developer",
    perms: ["admin.access", "analytics.view", "devtools.view"],
  },
};

// Проверка без «наследования» свойств объекта (чтобы строка «constructor» не прошла)
function hasRole(name) {
  return Object.prototype.hasOwnProperty.call(ROLES, name);
}

function permsOf(role) {
  if (!role || !hasRole(role)) return [];
  const def = ROLES[role];
  return def.perms === "all" ? PERMISSIONS.slice() : def.perms.slice();
}

// ---------- Схема версии 2 ----------
const ADMIN_SCHEMA = [
  "CREATE TABLE admin_roles (",
  "  user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,",
  "  role TEXT NOT NULL,",
  "  granted_by TEXT,",
  "  granted_at INTEGER NOT NULL",
  ");",
  "CREATE TABLE admin_totp (",
  "  user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,",
  "  secret_enc TEXT NOT NULL,",
  "  enabled INTEGER NOT NULL DEFAULT 0,",
  "  last_step INTEGER NOT NULL DEFAULT 0,",
  "  created_at INTEGER NOT NULL",
  ");",
  "CREATE TABLE admin_sessions (",
  "  token_hash TEXT PRIMARY KEY,",
  "  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,",
  "  created_at INTEGER NOT NULL,",
  "  expires_at INTEGER NOT NULL,",
  "  last_seen INTEGER NOT NULL",
  ");",
  "CREATE INDEX admin_sessions_user ON admin_sessions (user_id);",
].join("\n");

// Создаёт таблицы админки, если их ещё нет. Версия хранится в PRAGMA user_version
function migrate(store) {
  const version = store.db.prepare("PRAGMA user_version").get().user_version;
  if (version >= ADMIN_SCHEMA_VERSION) return false;
  store.db.exec("BEGIN IMMEDIATE");
  try {
    store.db.exec(ADMIN_SCHEMA);
    store.db.exec("PRAGMA user_version = " + ADMIN_SCHEMA_VERSION);
    store.db.exec("COMMIT");
  } catch (err) {
    store.db.exec("ROLLBACK");
    throw err;
  }
  return true;
}

// Что сообщить при запуске, если в .env не хватает настроек
function configWarnings() {
  const out = [];
  if (!ADMIN_KEY)
    out.push("ADMIN_KEY не задан: вход в NovaControl с 2FA не заработает");
  else if (ADMIN_KEY.length < 32)
    out.push("ADMIN_KEY слишком короткий: нужно минимум 32 символа");
  if (!FOUNDER_USERNAME)
    out.push("FOUNDER_USERNAME не задан: Founder не назначится");
  return out;
}

// ---------- Base32 и TOTP ----------
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Encode(buf) {
  let out = "";
  let bits = 0;
  let value = 0;
  for (let i = 0; i < buf.length; i += 1) {
    value = value * 256 + buf[i];
    bits += 8;
    while (bits >= 5) {
      out += B32.charAt(Math.floor(value / Math.pow(2, bits - 5)) % 32);
      bits -= 5;
    }
    value = value % Math.pow(2, bits);
  }
  if (bits > 0) out += B32.charAt((value * Math.pow(2, 5 - bits)) % 32);
  return out;
}

function base32Decode(text) {
  const clean = String(text)
    .toUpperCase()
    .replace(/[^A-Z2-7]/g, "");
  const out = [];
  let bits = 0;
  let value = 0;
  for (let i = 0; i < clean.length; i += 1) {
    value = value * 32 + B32.indexOf(clean.charAt(i));
    bits += 5;
    if (bits >= 8) {
      out.push(Math.floor(value / Math.pow(2, bits - 8)));
      bits -= 8;
      value = value % Math.pow(2, bits);
    }
  }
  return Buffer.from(out);
}

// HOTP (RFC 4226): код для счётчика
function hotp(keyBuf, counter) {
  const msg = Buffer.alloc(8);
  let c = counter;
  for (let i = 7; i >= 0; i -= 1) {
    msg[i] = c % 256;
    c = Math.floor(c / 256);
  }
  const digest = crypto.createHmac("sha1", keyBuf).update(msg).digest();
  const offset = digest[digest.length - 1] % 16;
  const code =
    (digest[offset] % 128) * 16777216 +
    digest[offset + 1] * 65536 +
    digest[offset + 2] * 256 +
    digest[offset + 3];
  return String(code % Math.pow(10, TOTP_DIGITS)).padStart(TOTP_DIGITS, "0");
}

// Код на момент времени timeMs (миллисекунды)
function totpAt(keyBuf, timeMs) {
  return hotp(keyBuf, Math.floor(timeMs / TOTP_STEP_MS));
}

// Возвращает номер интервала, если код верный. Иначе -1.
// lastStep защищает от повторного использования того же кода
function verifyCode(keyBuf, code, nowMs, lastStep) {
  const base = Math.floor(nowMs / TOTP_STEP_MS);
  for (let d = -TOTP_WINDOW; d <= TOTP_WINDOW; d += 1) {
    const step = base + d;
    if (step > lastStep && hotp(keyBuf, step) === code) return step;
  }
  return -1;
}

// ---------- Шифрование секрета 2FA ----------
function keyFromEnv() {
  if (!ADMIN_KEY)
    throw new AdminError(
      503,
      "В .env не задан ADMIN_KEY. Вход в NovaControl закрыт",
    );
  return crypto.createHash("sha256").update(ADMIN_KEY).digest();
}

function encryptSecret(plain) {
  const key = keyFromEnv();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return (
    iv.toString("hex") + ":" + tag.toString("hex") + ":" + data.toString("hex")
  );
}

function decryptSecret(text) {
  const key = keyFromEnv();
  try {
    const parts = String(text).split(":");
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      key,
      Buffer.from(parts[0], "hex"),
    );
    decipher.setAuthTag(Buffer.from(parts[1], "hex"));
    return Buffer.concat([
      decipher.update(Buffer.from(parts[2], "hex")),
      decipher.final(),
    ]);
  } catch (err) {
    throw new AdminError(
      500,
      "Не удалось прочитать 2FA. Проверьте ADMIN_KEY в .env",
    );
  }
}

// ---------- Служебные функции ----------
function tokenHash(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch (err) {
    return {};
  }
}

// Код из приложения: ровно 6 цифр, пробелы убираем
function checkCode(code) {
  const text = String(code === undefined || code === null ? "" : code).replace(
    /\s/g,
    "",
  );
  if (!/^[0-9]{6}$/.test(text))
    throw new AdminError(400, "Введите 6 цифр из приложения");
  return text;
}

// Ссылка для Google Authenticator (превращается в QR-код на странице)
function buildUri(username, secretB32) {
  const label = "NovaControl:" + encodeURIComponent(username);
  return (
    "otpauth://totp/" +
    label +
    "?secret=" +
    secretB32 +
    "&issuer=NovaControl&algorithm=SHA1&digits=6&period=30"
  );
}

function requirePerm(actor, perm) {
  if (actor.perms.indexOf(perm) === -1)
    throw new AdminError(403, "Недостаточно прав");
}

function currentRole(store, userId) {
  const row = store.get(
    "SELECT role FROM admin_roles WHERE user_id = ?",
    userId,
  );
  return row ? row.role : null;
}

// Founder назначается один раз: первый вход аккаунта с FOUNDER_USERNAME.
// Дальше роль привязана к id, поэтому смена username ничего не даст
function claimFounder(store, user) {
  if (!FOUNDER_USERNAME) return;
  if (user.username !== FOUNDER_USERNAME) return;
  const taken = store.get(
    "SELECT user_id FROM admin_roles WHERE role = 'founder' LIMIT 1",
  );
  if (taken) return;
  store.run(
    "INSERT INTO admin_roles (user_id, role, granted_by, granted_at) VALUES (?, 'founder', 'env', ?) " +
      "ON CONFLICT (user_id) DO UPDATE SET role = 'founder', granted_by = 'env', granted_at = excluded.granted_at",
    user.id,
    Date.now(),
  );
  store.audit(user.id, "roles.founder_claim", user.id, {});
}

function roleOf(store, user) {
  if (!user) return null;
  claimFounder(store, user);
  return currentRole(store, user.id);
}

// ---------- Вход в два шага ----------
function newPre(user, stage) {
  const now = Date.now();
  preLogins.forEach((value, key) => {
    if (value.expires < now) preLogins.delete(key);
  });
  const token = crypto.randomBytes(24).toString("hex");
  preLogins.set(token, {
    userId: user.id,
    username: user.username,
    stage: stage,
    secret: null,
    expires: now + PRE_TTL_MS,
  });
  return token;
}

function takePre(token) {
  const key = String(token);
  const found = preLogins.get(key);
  if (!found || found.expires < Date.now()) {
    preLogins.delete(key);
    throw new AdminError(401, "Сессия входа истекла. Войдите заново");
  }
  return found;
}

// ---------- Сессии админа (отдельно от обычных сессий мессенджера) ----------
function createAdminSession(store, userId) {
  const token = crypto.randomBytes(32).toString("hex");
  const now = Date.now();
  store.run(
    "INSERT INTO admin_sessions (token_hash, user_id, created_at, expires_at, last_seen) VALUES (?, ?, ?, ?, ?)",
    tokenHash(token),
    userId,
    now,
    now + ADMIN_SESSION_MS,
    now,
  );
  return { token: token, expiresAt: now + ADMIN_SESSION_MS };
}

// Проверяет админ-сессию. Возвращает того, кто делает запрос, или бросает AdminError.
// need: нужное право. Если не задано, достаточно самой сессии
function authorize(store, token, need) {
  const hash = token ? tokenHash(token) : "";
  const row = hash
    ? store.get("SELECT * FROM admin_sessions WHERE token_hash = ?", hash)
    : null;
  if (!row) throw new AdminError(401, "Войдите в NovaControl");

  const now = Date.now();
  if (row.expires_at < now || now - row.last_seen > ADMIN_IDLE_MS) {
    store.run("DELETE FROM admin_sessions WHERE token_hash = ?", hash);
    throw new AdminError(401, "Сессия закончилась. Войдите снова");
  }
  if (now - row.last_seen > 60000) {
    store.run(
      "UPDATE admin_sessions SET last_seen = ? WHERE token_hash = ?",
      now,
      hash,
    );
  }

  const user = store.userById(row.user_id);
  const role = roleOf(store, user);
  if (!role) throw new AdminError(403, "Доступ к NovaControl закрыт");

  const actor = {
    user: user,
    role: role,
    perms: permsOf(role),
    expiresAt: row.expires_at,
  };
  if (need) requirePerm(actor, need);
  return actor;
}

function adminLogout(store, token) {
  if (!token) return { ok: true };
  const hash = tokenHash(token);
  const row = store.get(
    "SELECT user_id FROM admin_sessions WHERE token_hash = ?",
    hash,
  );
  store.run("DELETE FROM admin_sessions WHERE token_hash = ?", hash);
  if (row) store.audit(row.user_id, "admin.logout", row.user_id, {});
  return { ok: true };
}

// ---------- Шаги входа ----------
// Вызывается после того, как сервер проверил пароль. Возвращает null, если аккаунт не админ
function beginLogin(store, user) {
  return store.tx(() => {
    const role = roleOf(store, user);
    if (!role) return null;
    const row = store.get(
      "SELECT enabled FROM admin_totp WHERE user_id = ?",
      user.id,
    );
    const stage = row && row.enabled === 1 ? "totp" : "setup";
    return { stage: stage, pre: newPre(user, stage) };
  });
}

// Первый вход: создаём секрет, показываем его, но пока не сохраняем
function setupStart(preToken) {
  const p = takePre(preToken);
  if (p.stage !== "setup")
    throw new AdminError(400, "2FA уже настроена: введите код из приложения");
  p.secret = crypto.randomBytes(20);
  const secretB32 = base32Encode(p.secret);
  return {
    secret: secretB32,
    uri: buildUri(p.username ? p.username : "admin", secretB32),
  };
}

// Подтверждение первого кода: только после него секрет сохраняется и вход открывается
function setupConfirm(store, preToken, code) {
  const p = takePre(preToken);
  if (p.stage !== "setup" || !p.secret)
    throw new AdminError(400, "Сначала откройте настройку 2FA");
  if (totpLimit.blockedFor(p.userId) > 0) {
    throw new AdminError(
      429,
      "Слишком много неверных кодов. Попробуйте через 15 минут",
    );
  }

  const step = verifyCode(p.secret, checkCode(code), Date.now(), 0);
  if (step < 0) {
    totpLimit.hit(p.userId);
    throw new AdminError(
      400,
      "Неверный код. Проверьте, что на телефоне включено автоматическое время",
    );
  }

  const encrypted = encryptSecret(p.secret);
  totpLimit.reset(p.userId);
  return store.tx(() => {
    store.run(
      "INSERT INTO admin_totp (user_id, secret_enc, enabled, last_step, created_at) VALUES (?, ?, 1, ?, ?) " +
        "ON CONFLICT (user_id) DO UPDATE SET secret_enc = excluded.secret_enc, enabled = 1, last_step = excluded.last_step",
      p.userId,
      encrypted,
      step,
      Date.now(),
    );
    store.audit(p.userId, "admin.totp_enable", p.userId, {});
    preLogins.delete(String(preToken));
    store.audit(p.userId, "admin.login", p.userId, {});
    return createAdminSession(store, p.userId);
  });
}

// Обычный вход: код из приложения
function totpVerify(store, preToken, code) {
  const p = takePre(preToken);
  if (p.stage !== "totp")
    throw new AdminError(400, "Сначала войдите с паролем");
  if (totpLimit.blockedFor(p.userId) > 0) {
    throw new AdminError(
      429,
      "Слишком много неверных кодов. Попробуйте через 15 минут",
    );
  }

  const row = store.get(
    "SELECT secret_enc, last_step FROM admin_totp WHERE user_id = ? AND enabled = 1",
    p.userId,
  );
  if (!row) throw new AdminError(400, "2FA не настроена для этого аккаунта");

  const step = verifyCode(
    decryptSecret(row.secret_enc),
    checkCode(code),
    Date.now(),
    row.last_step,
  );
  if (step < 0) {
    totpLimit.hit(p.userId);
    store.audit(p.userId, "admin.totp_fail", p.userId, {});
    throw new AdminError(400, "Неверный код");
  }

  totpLimit.reset(p.userId);
  return store.tx(() => {
    store.run(
      "UPDATE admin_totp SET last_step = ? WHERE user_id = ?",
      step,
      p.userId,
    );
    preLogins.delete(String(preToken));
    store.audit(p.userId, "admin.login", p.userId, {});
    return createAdminSession(store, p.userId);
  });
}

// ---------- Роли ----------
// Описание ролей для экрана «Роли и права»
function roleDefinitions() {
  return ROLE_ORDER.map((key) => ({
    key: key,
    title: ROLES[key].title,
    rank: ROLES[key].rank,
    perms: permsOf(key),
  }));
}

// Кому выданы роли (без Founder, он хранится тоже, но показывается отдельно)
function listRoles(store) {
  return store
    .all(
      "SELECT r.user_id, r.role, r.granted_by, r.granted_at, u.name, u.username " +
        "FROM admin_roles r JOIN users u ON u.id = r.user_id ORDER BY r.granted_at, r.user_id",
    )
    .map((r) => ({
      userId: r.user_id,
      name: r.name,
      username: r.username,
      role: r.role,
      grantedBy: r.granted_by,
      grantedAt: r.granted_at,
    }));
}

// Выдать роль (role: ключ из ROLES) или снять (role: null)
function setRole(store, actor, targetId, role) {
  requirePerm(actor, "roles.manage");
  if (targetId === actor.user.id)
    throw new AdminError(403, "Нельзя менять свою роль");

  const target = store.userById(targetId);
  if (!target) throw new AdminError(404, "Пользователь не найден");
  if (FOUNDER_USERNAME && target.username === FOUNDER_USERNAME) {
    throw new AdminError(403, "Роль этого аккаунта задаётся автоматически");
  }

  const current = currentRole(store, targetId);
  if (current === "founder")
    throw new AdminError(403, "Роль Founder нельзя изменить из панели");
  if (current && ROLES[current].rank >= ROLES[actor.role].rank) {
    throw new AdminError(403, "Нельзя менять роль, которая не ниже вашей");
  }

  if (role === null) {
    return store.tx(() => {
      store.run("DELETE FROM admin_roles WHERE user_id = ?", targetId);
      store.audit(actor.user.id, "roles.revoke", targetId, { was: current });
      return { ok: true, role: null };
    });
  }

  if (!hasRole(role) || role === "founder")
    throw new AdminError(400, "Такой роли нет");
  if (ROLES[role].rank >= ROLES[actor.role].rank) {
    throw new AdminError(403, "Нельзя выдать роль не ниже своей");
  }

  return store.tx(() => {
    store.run(
      "INSERT INTO admin_roles (user_id, role, granted_by, granted_at) VALUES (?, ?, ?, ?) " +
        "ON CONFLICT (user_id) DO UPDATE SET role = excluded.role, granted_by = excluded.granted_by, granted_at = excluded.granted_at",
      targetId,
      role,
      actor.user.id,
      Date.now(),
    );
    store.audit(actor.user.id, "roles.grant", targetId, {
      role: role,
      was: current,
    });
    return { ok: true, role: role };
  });
}

// ---------- Журнал действий ----------
// Страница записей с фильтрами: по действию и по админу. Новые записи сверху
function auditPage(store, opts) {
  const options = opts ? opts : {};
  const where = [];
  const args = [];
  if (options.action) {
    where.push("a.action = ?");
    args.push(String(options.action));
  }
  if (options.actor) {
    where.push("a.actor = ?");
    args.push(String(options.actor));
  }
  const raw = Number(options.limit);
  const limit = raw > 0 ? Math.min(raw, 300) : 100;
  args.push(limit);

  const sql =
    "SELECT a.seq, a.time, a.actor, a.action, a.target, a.details, a.hash, " +
    "u.name AS actor_name, u.username AS actor_username " +
    "FROM audit a LEFT JOIN users u ON u.id = a.actor" +
    (where.length > 0 ? " WHERE " + where.join(" AND ") : "") +
    " ORDER BY a.seq DESC LIMIT ?";
  return store.all(sql, ...args).map((r) => ({
    seq: r.seq,
    time: r.time,
    actor: r.actor,
    actorName: r.actor_name,
    actorUsername: r.actor_username,
    action: r.action,
    target: r.target,
    details: parseJson(r.details),
    hash: r.hash,
  }));
}

module.exports = {
  AdminError,
  PERMISSIONS,
  ROLE_ORDER,
  ROLES,
  migrate,
  configWarnings,
  roleDefinitions,
  beginLogin,
  setupStart,
  setupConfirm,
  totpVerify,
  adminLogout,
  authorize,
  listRoles,
  setRole,
  auditPage,
  base32Encode,
  base32Decode,
  totpAt,
  verifyCode,
};
