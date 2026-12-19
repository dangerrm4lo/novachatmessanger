// ============================================================
//  NovaChat: сервер (server.js).
//  Данные: data/novachat.db (SQLite). Старый data/db.json переносится
//  один раз при первом запуске.
//  Любое изменение сразу уходит открытым вкладкам по WebSocket.
//  Внешние библиотеки: ws (WebSocket), nodemailer (почта, lib/mail.js).
//  Модули: lib/store (база), lib/admin (NovaControl), lib/media (файлы),
//  lib/reports (жалобы), lib/security (служба безопасности),
//  lib/moderation (баны и заморозки), lib/account (удаление аккаунта),
//  lib/legal (страницы документов).
//  Запуск: node --env-file=.env --watch server.js
// ============================================================

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execSync } = require("node:child_process");
const { promisify } = require("node:util");
const { WebSocketServer, WebSocket } = require("ws");
const { Limiter } = require("./lib/limiter");
const mail = require("./lib/mail");
const { openStore, importJson } = require("./lib/store");
const admin = require("./lib/admin");
const media = require("./lib/media");
const reports = require("./lib/reports");
const security = require("./lib/security");
const moderation = require("./lib/moderation");
const novaplus = require("./lib/novaplus");
const notices = require("./lib/notices");
const account = require("./lib/account");
const { renderMarkdown, pageHtml } = require("./lib/legal");
const rules = require("./lib/rules");

const pbkdf2 = promisify(crypto.pbkdf2);

// ---------- Настройки ----------
const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;
const PUBLIC_DIR = path.join(__dirname, "public");
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, "data");
const DB_FILE = path.join(DATA_DIR, "novachat.db");
const OLD_JSON = path.join(DATA_DIR, "db.json");
const SUPPORT_LOG = path.join(DATA_DIR, "support.log");
const BOT_TOKEN = process.env.BOT_TOKEN ? process.env.BOT_TOKEN : "";
const SHOW_DEMO_CODE = process.env.DEMO_CODES !== "off";
// Адрес панели NovaControl. Если в .env задан ADMIN_PATH, по /admin панель не открывается
const ADMIN_ROUTE = process.env.ADMIN_PATH
  ? "/" + process.env.ADMIN_PATH.replace(/^\/+/, "")
  : "/admin";

// Аккаунты с галочкой. Список через запятую в .env: VERIFIED_USERNAMES=dangerrm4lo
const VERIFIED = new Set(
  (process.env.VERIFIED_USERNAMES
    ? process.env.VERIFIED_USERNAMES
    : "dangerrm4lo"
  )
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
);

const MAX_BODY = 64 * 1024;
const MAX_MSG = 4000;
const MAX_COMMENT = 1000;
const MAX_PEOPLE = 30;
const SESSION_TTL = 30 * 24 * 60 * 60 * 1000;
const CODE_TTL = 10 * 60 * 1000;
const PBKDF2_ITER = 150000;
const BOT_ID = "novachat-bot";
const SECURITY_ID = security.SECURITY_ID;
const WELCOME =
  "Привет! Я официальный бот NovaChat. Здесь я буду сообщать об обновлениях и неполадках на сервере.";
const TERMS_VERSION = "1.0";
const RESERVED = ["novachat", "novachat_security", "admin", "support"];
const USERNAME_RE = /^[a-z][a-z0-9_]{4,31}$/;
const ITEM_RE = /^[a-z0-9]{4,40}$/;
const CHANNEL_RE = /^ch-[a-z0-9]{4,40}$/;
const FROM_RE = /^[a-z0-9-]{4,60}$/;
const REACTIONS = ["❤️", "👍", "🔥", "😂", "😮", "😢"];
const QR_KEYS = ["sea", "sunset", "mint", "night", "rose"];
const PRIVACY_KEYS = ["phone", "lastSeen", "photo", "bio"];
const DEFAULT_PRIVACY = {
  phone: "all",
  lastSeen: "all",
  photo: "all",
  bio: "all",
};
const SUPPORT_TOPICS = ["password", "hacked", "bug", "other"];
const MEDIA_MAX_BYTES = 6 * 1024 * 1024;
const MEDIA_QUOTA_BYTES = 300 * 1024 * 1024;

// Действия над чатом, которые замороженный аккаунт делать не может
const FROZEN_CHAT_ACTIONS = ["send", "edit", "comment", "media", "rename"];
const FROZEN_TEXT =
  "Аккаунт заморожен: писать сообщения и менять профиль нельзя";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".mp3": "audio/mpeg",
};

// Юридические страницы: читаются из .md при каждом открытии
const LEGAL_PAGES = {
  "/privacy": { file: "PRIVACY.md", title: "Политика конфиденциальности" },
  "/terms": { file: "TERMS.md", title: "Пользовательское соглашение" },
};

// Правила для браузера: скрипты только с нашего сайта и с cdnjs (QR-библиотека)
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://cdnjs.cloudflare.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob: data:",
  "connect-src 'self' ws: wss:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join("; ");

// ---------- Версия сборки ----------
const APP_VERSION = (() => {
  try {
    return JSON.parse(
      fs.readFileSync(path.join(__dirname, "package.json"), "utf8"),
    ).version;
  } catch (err) {
    return "0.0.0";
  }
})();

const BUILD_ID = (() => {
  if (process.env.BUILD_ID) return process.env.BUILD_ID;
  try {
    return execSync("git rev-parse --short HEAD", {
      cwd: __dirname,
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
  } catch (err) {
    return "local";
  }
})();

const STARTED_AT = new Date().toISOString();

function appInfo() {
  return {
    ok: true,
    version: APP_VERSION,
    build: BUILD_ID,
    node: process.version,
    startedAt: STARTED_AT,
  };
}

// ---------- Лимиты попыток (в памяти, сбрасываются при перезапуске) ----------
const loginByIp = new Limiter(20, 15 * 60 * 1000);
const loginByContact = new Limiter(5, 15 * 60 * 1000);
const regByIp = new Limiter(20, 60 * 60 * 1000);
const codeCooldown = new Limiter(1, 60 * 1000);
const confirmByIp = new Limiter(30, 15 * 60 * 1000);
const supportByIp = new Limiter(1, 30 * 1000);
const webReports = new Limiter(5, 60 * 60 * 1000);
const mediaUploads = new Limiter(300, 15 * 60 * 1000);

const pending = new Map(); // регистрации, которые ждут кода
const clients = new Set(); // открытые WebSocket-соединения

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ---------- База данных ----------
const db = openStore(DB_FILE);
admin.migrate(db);
media.migrate(db);
reports.migrate(db);
reports.cleanup(db);
security.migrate(db);
moderation.migrate(db);
novaplus.migrate(db);
notices.migrate(db);

// ---------- Помощники ----------
function asText(value) {
  if (value === undefined || value === null) return "";
  return String(value);
}

// Строка без управляющих символов, обрезанная до max
function clean(value, max) {
  return asText(value)
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, max);
}

// Для сообщений переносы строк сохраняем
function cleanText(value, max) {
  return asText(value)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .trim()
    .slice(0, max);
}

function emptyToNull(value) {
  if (value === undefined || value === null || value === "") return null;
  return String(value);
}

const newId = () => crypto.randomBytes(8).toString("hex");
const tokenKey = (token) =>
  crypto.createHash("sha256").update(token).digest("hex");

function normalizeContact(raw) {
  const value = clean(raw, 120);
  if (value.indexOf("@") !== -1) {
    const email = value.toLowerCase();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
      ? { type: "email", value: email }
      : null;
  }
  const hasPlus = value.indexOf("+") === 0;
  let digits = value.replace(/\D/g, "");
  if (!hasPlus && digits.length === 11 && digits.indexOf("8") === 0)
    digits = "7" + digits.slice(1);
  if (!hasPlus && digits.length === 10) digits = "7" + digits;
  if (digits.length >= 11 && digits.length <= 15)
    return { type: "phone", value: "+" + digits };
  return null;
}

// Email или телефон для обращений и жалоб
function validContact(value) {
  if (value.indexOf("@") !== -1)
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  return value.replace(/\D/g, "").length >= 10;
}

async function hashPassword(password, saltHex) {
  const key = await pbkdf2(
    password,
    Buffer.from(saltHex, "hex"),
    PBKDF2_ITER,
    32,
    "sha256",
  );
  return key.toString("hex");
}

function safeEqualHex(a, b) {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function bearerToken(req) {
  const header = req.headers.authorization ? req.headers.authorization : "";
  return header.indexOf("Bearer ") === 0 ? header.slice(7) : "";
}

// IP клиента. За прокси (Caddy) берём X-Forwarded-For, только если TRUST_PROXY=on
function clientIp(req) {
  if (process.env.TRUST_PROXY === "on") {
    const fwd = req.headers["x-forwarded-for"];
    if (typeof fwd === "string" && fwd.length > 0)
      return fwd.split(",")[0].trim();
  }
  return req.socket.remoteAddress ? req.socket.remoteAddress : "unknown";
}

function userAgent(req) {
  const ua = req.headers["user-agent"];
  return ua ? clean(ua, 200) : null;
}

// Текст ожидания: «45 сек.» или «12 мин.»
function waitText(ms) {
  const sec = Math.ceil(ms / 1000);
  if (sec < 120) return sec + " сек.";
  return Math.ceil(sec / 60) + " мин.";
}

// ---------- Ограничения аккаунта: бан и заморозка ----------
function isBanned(userId) {
  return moderation.current(db, userId).state === "banned";
}

// Замороженный аккаунт не может писать и менять профиль
function assertWritable(me) {
  if (moderation.current(db, me.id).state === "frozen")
    throw new HttpError(403, FROZEN_TEXT);
}

// Текст для человека: что случилось, почему и до какого срока
function restrictionText(r) {
  const what =
    r.state === "banned" ? "Аккаунт заблокирован." : "Аккаунт заморожен.";
  const when =
    r.until === null
      ? "Срок: навсегда."
      : "Срок до " +
      new Date(r.until).toLocaleString("ru-RU", {
        timeZone: "Europe/Moscow",
        day: "numeric",
        month: "long",
        hour: "2-digit",
        minute: "2-digit",
      }) +
      " МСК.";
  return what + " Причина: " + r.reason + ". " + when;
}

// ---------- Что видят другие и что видит сам пользователь ----------
// ctx: { channels: Map (владелец -> канал), statuses: Map (id -> ограничение) }
function publicUser(u, viewerId, ctx) {
  const isSelf = u.id === viewerId;
  const status = ctx.statuses.get(u.id) || null;
  const state = status ? status.state : "active";

  // Забаненный аккаунт для остальных выглядит как удалённый: имя, ник и фото скрыты
  if (state === "banned") {
    return {
      id: u.id,
      name: moderation.DELETED_NAME,
      username: null,
      verified: false,
      bio: "",
      avatarIds: [],
      music: [],
      channel: null,
      status: "banned",
      avatarUrl: "/badge-banned.svg",
    };
  }

  const privacy = Object.assign({}, DEFAULT_PRIVACY, u.privacy);
  const hideBio = !isSelf && privacy.bio === "nobody";
  const hidePhoto = !isSelf && privacy.photo === "nobody";
  return {
    id: u.id,
    name: u.name,
    username: u.username ? u.username : null,
    verified: VERIFIED.has(u.username),
    bio: hideBio ? "" : u.bio,
    avatarIds: hidePhoto ? [] : u.avatarIds,
    music: u.music,
    channel: ctx.channels.has(u.id) ? ctx.channels.get(u.id) : null,
    status: state,
  };
}

function privateUser(u, ctx) {
  const status = ctx.statuses.get(u.id) || null;
  return Object.assign(publicUser(u, u.id, ctx), {
    contact: u.contact,
    birthday: u.birthday,
    privacy: Object.assign({}, DEFAULT_PRIVACY, u.privacy),
    qrBg: u.qrBg,
    createdAt: u.createdAt,
    blocked: db.blockedIds(u.id),
    plus: novaplus.current(db, u.id),
    restriction: status
      ? { state: status.state, reason: status.reason, until: status.until }
      : null,
  });
}

// Данные, которые нужны для показа пользователей: каналы и ограничения одним запросом
function viewContext() {
  return { channels: db.channelsByOwner(), statuses: moderation.statusMap(db) };
}

// ---------- Личные чаты, служебные чаты, сообщения ----------
// Личный чат: id вида p-<id1>-<id2>, оба участника записаны в самом id
function privateId(a, b) {
  return "p-" + [a, b].sort().join("-");
}

function privateParts(convId) {
  return convId.slice(2).split("-");
}

function privateOther(convId, meId) {
  const parts = privateParts(convId);
  return parts[0] === meId ? parts[1] : parts[0];
}

function newMessage(convId, from, content) {
  return {
    id: newId(),
    convId: convId,
    from: from,
    text: content,
    time: Date.now(),
    edited: false,
    replyId: null,
    replyFrom: null,
    replyText: null,
    fwdFrom: null,
  };
}

// Чат с ботом создаётся для каждого аккаунта
function ensureBotConv(userId) {
  const id = "bot-" + userId;
  if (db.convExists(id)) return id;
  const now = Date.now();
  db.insertConv({ id: id, kind: "bot", createdAt: now });
  db.addMember(id, userId, false);
  db.addMember(id, BOT_ID, false);
  db.insertMessage(newMessage(id, BOT_ID, WELCOME));
  return id;
}

// Клиентский вид чата. Сообщения канала отдаём только подписчикам
function clientConv(row, userId) {
  const conv = db.convFull(row.id);
  const isMember = conv.members.indexOf(userId) !== -1;
  return {
    id: conv.id,
    kind: conv.kind,
    ownerId: conv.ownerId,
    name: conv.name,
    about: conv.about,
    avatarId: conv.avatarId,
    bannerId: conv.bannerId,
    pinnedId: conv.pinnedId,
    members: conv.members,
    admins: conv.admins,
    messages: isMember ? db.messagesFor(conv.id, userId) : [],
  };
}

// ---------- Роли в каналах и группах ----------
function isOwner(conv, userId) {
  return conv.ownerId === userId;
}

function isAdmin(conv, userId) {
  return conv.admins.indexOf(userId) !== -1;
}

function isStaff(conv, userId) {
  return isOwner(conv, userId) || isAdmin(conv, userId);
}

// Превращает список @username в id аккаунтов. Неизвестные и забаненные имена дают ошибку
function resolvePeople(raw, meId) {
  const list = Array.isArray(raw) ? raw.slice(0, MAX_PEOPLE) : [];
  const ids = [];
  const unknown = [];
  list.forEach((item) => {
    const name = clean(item, 40).replace(/^@/, "").toLowerCase();
    if (!name) return;
    const user = db.userByUsername(name);
    if (!user || isBanned(user.id)) {
      unknown.push("@" + name);
      return;
    }
    if (user.id !== meId && ids.indexOf(user.id) === -1) ids.push(user.id);
  });
  if (unknown.length > 0)
    throw new HttpError(400, "Не найдены: " + unknown.join(", "));
  return ids;
}

// ---------- Запись и уведомления вкладок ----------
function notifyAll() {
  const msg = JSON.stringify({ type: "changed" });
  clients.forEach((ws) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(msg);
  });
}

// Флаг: в этом запросе данные изменились и вкладкам нужно сообщить
let dirty = false;

function commit() {
  dirty = true;
}

// Изменение в одной транзакции. Вкладки получают уведомление только после успешной записи
function write(fn) {
  dirty = false;
  let out;
  try {
    out = db.tx(fn);
  } catch (err) {
    dirty = false;
    throw err;
  }
  if (dirty) {
    dirty = false;
    notifyAll();
  }
  return out;
}

// ---------- Сессии ----------
// Забаненный аккаунт не получает пользователя ни по одному токену
function userFromToken(token) {
  if (!token) return null;
  const user = db.sessionUser(tokenKey(token), Date.now());
  if (user && isBanned(user.id)) return null;
  return user;
}

function requireUser(req) {
  const user = userFromToken(bearerToken(req));
  if (!user) throw new HttpError(401, "Войдите в аккаунт");
  return user;
}

// Создаёт сессию и возвращает токен. В базе хранится только его хеш
function startSession(userId, req) {
  const token = crypto.randomBytes(32).toString("hex");
  const now = Date.now();
  db.createSession(
    tokenKey(token),
    userId,
    now,
    now + SESSION_TTL,
    clientIp(req),
    userAgent(req),
  );
  return token;
}

// ---------- Регистрация и вход ----------
async function registerStart(req, body) {
  const ip = clientIp(req);
  const ipWait = regByIp.blockedFor(ip);
  if (ipWait > 0)
    throw new HttpError(
      429,
      "Слишком много запросов. Подождите " + waitText(ipWait),
    );
  regByIp.hit(ip);

  const name = clean(body.name, 40);
  if (name.length < 2) throw new HttpError(400, "Введите имя: от 2 символов");

  const contact = normalizeContact(body.contact);
  if (!contact)
    throw new HttpError(400, "Введите корректный email или телефон");
  if (body.terms !== true)
    throw new HttpError(400, "Примите Условия и Политику конфиденциальности");

  const coolWait = codeCooldown.blockedFor(contact.value);
  if (coolWait > 0) {
    throw new HttpError(
      429,
      "Код уже отправлен. Повторно запросить можно через " + waitText(coolWait),
    );
  }

  const password = typeof body.password === "string" ? body.password : "";
  if (password.length < 8)
    throw new HttpError(400, "Пароль должен быть не короче 8 символов");
  if (db.userByContact(contact.value))
    throw new HttpError(409, "Этот email или телефон уже зарегистрирован");

  codeCooldown.hit(contact.value);

  const salt = crypto.randomBytes(16).toString("hex");
  const hash = await hashPassword(password, salt);
  const code = String(crypto.randomInt(100000, 1000000));
  pending.set(contact.value, {
    name: name,
    contact: contact,
    salt: salt,
    hash: hash,
    code: code,
    expires: Date.now() + CODE_TTL,
    tries: 0,
    terms: TERMS_VERSION,
  });

  if (contact.type === "email" && mail.isConfigured()) {
    try {
      await mail.sendCode(contact.value, code, name);
    } catch (err) {
      pending.delete(contact.value);
      console.error("Код не отправлен на почту:", err.message);
      throw new HttpError(502, "Не удалось отправить письмо. Попробуйте позже");
    }
    return { ok: true, demoCode: null };
  }
  return { ok: true, demoCode: SHOW_DEMO_CODE ? code : null };
}

function registerConfirm(req, body) {
  const ip = clientIp(req);
  const ipWait = confirmByIp.blockedFor(ip);
  if (ipWait > 0)
    throw new HttpError(
      429,
      "Слишком много попыток. Подождите " + waitText(ipWait),
    );
  confirmByIp.hit(ip);

  const contact = normalizeContact(body.contact);
  const p = contact ? pending.get(contact.value) : undefined;
  if (!p) throw new HttpError(400, "Сначала запросите код");

  if (p.expires < Date.now()) {
    pending.delete(p.contact.value);
    throw new HttpError(400, "Код устарел. Запросите новый");
  }

  const code = typeof body.code === "string" ? body.code.trim() : "";
  if (code !== p.code) {
    p.tries += 1;
    if (p.tries >= 5) pending.delete(p.contact.value);
    throw new HttpError(400, "Неверный код");
  }

  return write(() => {
    if (db.userByContact(p.contact.value)) {
      pending.delete(p.contact.value);
      throw new HttpError(409, "Этот email или телефон уже зарегистрирован");
    }
    const user = {
      id: newId(),
      name: p.name,
      contact: p.contact,
      salt: p.salt,
      hash: p.hash,
      createdAt: Date.now(),
      username: null,
      bio: "",
      birthday: null,
      qrBg: "sea",
      privacy: Object.assign({}, DEFAULT_PRIVACY),
      avatarIds: [],
      music: [],
    };
    db.insertUser(user);
    ensureBotConv(user.id);
    security.ensureConv(db, user.id);
    security.remember(db, user.id, userAgent(req), Date.now());
    db.audit(user.id, "auth.register", user.id, { ip: ip });
    db.audit(user.id, "auth.terms", user.id, { version: p.terms });
    pending.delete(p.contact.value);
    commit();
    return { ok: true, token: startSession(user.id, req) };
  });
}

async function login(req, body) {
  const ip = clientIp(req);
  const contact = normalizeContact(body.contact);
  if (!contact)
    throw new HttpError(400, "Введите корректный email или телефон");

  const password = typeof body.password === "string" ? body.password : "";
  if (password.length === 0) throw new HttpError(400, "Введите пароль");

  const wait = Math.max(
    loginByIp.blockedFor(ip),
    loginByContact.blockedFor(contact.value),
  );
  if (wait > 0)
    throw new HttpError(
      429,
      "Слишком много неудачных попыток. Попробуйте через " + waitText(wait),
    );

  const user = db.userByContact(contact.value);
  if (!user) {
    loginByIp.hit(ip);
    write(() => db.audit(null, "auth.login_fail", null, { ip: ip }));
    throw new HttpError(404, "Аккаунт не найден. Зарегистрируйтесь");
  }

  const hash = await hashPassword(password, user.salt);
  if (!safeEqualHex(hash, user.hash)) {
    loginByIp.hit(ip);
    loginByContact.hit(contact.value);
    write(() => {
      db.audit(user.id, "auth.login_fail", user.id, { ip: ip });
      security.ensureConv(db, user.id);
      security.failedLogin(db, user, ip, Date.now());
      commit();
    });
    throw new HttpError(401, "Неверный пароль");
  }

  // Пароль верный, но аккаунт заблокирован: говорим причину. Заморозка входу не мешает
  const restriction = moderation.current(db, user.id);
  if (restriction.state === "banned") {
    write(() => db.audit(user.id, "auth.login_blocked", user.id, { ip: ip }));
    throw new HttpError(403, restrictionText(restriction));
  }

  loginByContact.reset(contact.value);
  return write(() => {
    db.audit(user.id, "auth.login", user.id, { ip: ip });
    security.ensureConv(db, user.id);
    security.loginSeen(db, user, userAgent(req), ip, Date.now());
    commit();
    return { ok: true, token: startSession(user.id, req) };
  });
}

function logout(req) {
  const token = bearerToken(req);
  const user = userFromToken(token);
  if (token) {
    write(() => {
      db.deleteSession(tokenKey(token));
      if (user) db.audit(user.id, "auth.logout", user.id, {});
    });
  }
  return { ok: true };
}

// ---------- Состояние для клиента ----------
function getState(me) {
  return write(() => {
    ensureBotConv(me.id);
    security.ensureConv(db, me.id);
    const ctx = viewContext();
    return {
      me: privateUser(me, ctx),
      users: db.allUsers().map((u) => publicUser(u, me.id, ctx)),
      convs: db.convRowsFor(me.id).map((row) => clientConv(row, me.id)),
      reactions: REACTIONS,
    };
  });
}

// ---------- Профиль ----------
// Файл фото или музыки можно привязать к профилю, только если он принадлежит аккаунту
function ownedMedia(userId, id) {
  const meta = media.meta(db, id);
  return Boolean(meta && meta.ownerId === userId);
}

function updateMe(me, body) {
  assertWritable(me);
  const patch = {};

  if (body.name !== undefined) {
    const name = clean(body.name, 40);
    if (name.length < 2) throw new HttpError(400, "Имя: не короче 2 символов");
    patch.name = name;
  }

  if (body.username !== undefined) {
    const username = clean(body.username, 40).replace(/^@/, "").toLowerCase();
    if (username && !USERNAME_RE.test(username)) {
      throw new HttpError(
        400,
        "Имя пользователя: латиница, цифры и _, от 5 до 32 символов, начинается с буквы",
      );
    }
    if (username && RESERVED.indexOf(username) !== -1)
      throw new HttpError(400, "Этот @username зарезервирован");
    if (username) {
      const taken = db.userByUsername(username);
      if (taken && taken.id !== me.id)
        throw new HttpError(409, "Этот @username уже занят");
    }
    patch.username = username ? username : null;
  }

  if (body.bio !== undefined) patch.bio = clean(body.bio, 70);

  if (body.birthday !== undefined) {
    const day = typeof body.birthday === "string" ? body.birthday : "";
    if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day))
      throw new HttpError(400, "Некорректная дата рождения");
    if (day && day > new Date().toISOString().slice(0, 10)) {
      throw new HttpError(400, "Дата рождения не может быть в будущем");
    }
    patch.birthday = day ? day : null;
  }

  if (body.privacy && typeof body.privacy === "object") {
    const next = Object.assign({}, DEFAULT_PRIVACY, me.privacy);
    PRIVACY_KEYS.forEach((key) => {
      const value = body.privacy[key];
      if (["all", "nobody"].indexOf(value) !== -1) next[key] = value;
    });
    patch.privacy = next;
  }

  if (QR_KEYS.indexOf(body.qrBg) !== -1) patch.qrBg = body.qrBg;

  if (Array.isArray(body.avatarIds)) {
    patch.avatarIds = body.avatarIds
      .filter(
        (id) =>
          typeof id === "string" && ITEM_RE.test(id) && ownedMedia(me.id, id),
      )
      .slice(0, 1000);
  }

  if (Array.isArray(body.music)) {
    patch.music = body.music
      .filter(
        (t) =>
          t &&
          typeof t.id === "string" &&
          ITEM_RE.test(t.id) &&
          ownedMedia(me.id, t.id),
      )
      .slice(0, 500)
      .map((t) => ({ id: t.id, title: clean(t.title, 60) }));
  }

  return write(() => {
    db.updateUser(me.id, patch);
    commit();
    return privateUser(db.userById(me.id), viewContext());
  });
}

// Удаление аккаунта: пароль проверяем заново, даже если сессия открыта
async function deleteMe(me, body) {
  const wait = loginByContact.blockedFor(me.contact.value);
  if (wait > 0)
    throw new HttpError(
      429,
      "Слишком много неудачных попыток. Попробуйте через " + waitText(wait),
    );

  const password = typeof body.password === "string" ? body.password : "";
  if (password.length === 0)
    throw new HttpError(400, "Введите пароль, чтобы подтвердить удаление");

  const hash = await hashPassword(password, me.salt);
  if (!safeEqualHex(hash, me.hash)) {
    loginByContact.hit(me.contact.value);
    throw new HttpError(401, "Неверный пароль");
  }

  const problem = account.blocker(db, me.id);
  if (problem) throw new HttpError(409, problem);

  loginByContact.reset(me.contact.value);
  return write(() => {
    const removed = account.deleteAccount(db, me.id);
    commit();
    return { ok: true, removed: removed };
  });
}

// ---------- Каналы и группы ----------
// Канал: пишут создатель и администраторы, подписчики комментируют.
// Администраторы сразу становятся подписчиками
function createChannel(me, body) {
  assertWritable(me);
  if (db.channelOf(me.id)) throw new HttpError(409, "У вас уже есть канал");

  const name = clean(body.name, 48);
  if (name.length < 3)
    throw new HttpError(400, "Название канала: не короче 3 символов");
  const about = clean(body.about, 120);
  const id =
    typeof body.id === "string" && CHANNEL_RE.test(body.id)
      ? body.id
      : "ch-" + newId();
  const admins = resolvePeople(body.people, me.id);

  return write(() => {
    if (db.convExists(id)) throw new HttpError(409, "Такой канал уже есть");
    db.insertConv({
      id: id,
      kind: "channel",
      ownerId: me.id,
      name: name,
      about: about,
      createdAt: Date.now(),
    });
    db.addMember(id, me.id, false);
    admins.forEach((adminId) => db.addMember(id, adminId, true));
    db.audit(me.id, "conv.create", id, { kind: "channel" });
    commit();
    return { ok: true, id: id };
  });
}

// Группа: все участники пишут. Видна только участникам
function createGroup(me, body) {
  assertWritable(me);
  const name = clean(body.name, 48);
  if (name.length < 2)
    throw new HttpError(400, "Название группы: не короче 2 символов");
  const people = resolvePeople(body.people, me.id);
  const id = "g-" + newId();

  return write(() => {
    db.insertConv({
      id: id,
      kind: "group",
      ownerId: me.id,
      name: name,
      createdAt: Date.now(),
    });
    db.addMember(id, me.id, false);
    people.forEach((pid) => db.addMember(id, pid, false));
    db.audit(me.id, "conv.create", id, { kind: "group" });
    commit();
    return { ok: true, id: id };
  });
}

// ---------- Личные чаты ----------
function privateConv(me, body) {
  if (body.userId === BOT_ID) {
    return write(() => {
      const id = ensureBotConv(me.id);
      commit();
      return { ok: true, id: id };
    });
  }
  if (body.userId === SECURITY_ID) {
    return write(() => {
      const id = security.ensureConv(db, me.id);
      commit();
      return { ok: true, id: id };
    });
  }

  assertWritable(me);
  const other = db.userById(body.userId);
  if (!other || isBanned(other.id))
    throw new HttpError(404, "Пользователь не найден");
  if (other.id === me.id)
    throw new HttpError(400, "Нельзя написать самому себе");

  const id = privateId(me.id, other.id);
  return write(() => {
    if (!db.convExists(id))
      db.insertConv({ id: id, kind: "private", createdAt: Date.now() });
    // Если один из участников удалил чат, он снова появляется у обоих
    db.addMember(id, me.id, false);
    db.addMember(id, other.id, false);
    commit();
    return { ok: true, id: id };
  });
}

// ---------- Блокировка собеседника ----------
function setBlock(me, targetId, body) {
  if (targetId === BOT_ID || targetId === SECURITY_ID) {
    throw new HttpError(400, "Служебный аккаунт нельзя заблокировать");
  }
  if (targetId === me.id) throw new HttpError(400, "Нельзя заблокировать себя");
  if (!db.userById(targetId))
    throw new HttpError(404, "Пользователь не найден");

  const on = body.on === true;
  return write(() => {
    db.setBlock(me.id, targetId, on);
    db.audit(me.id, on ? "user.block" : "user.unblock", targetId, {});
    commit();
    return { ok: true };
  });
}

// ---------- Действия в чатах ----------
function needMsg(convId, msgId) {
  const msg = db.messageIn(convId, msgId);
  if (!msg) throw new HttpError(404, "Сообщение не найдено");
  return msg;
}

function convAction(me, convId, action, body) {
  const conv = db.convFull(convId);
  if (!conv) throw new HttpError(404, "Чат не найден");

  // Подписка на канал доступна тем, кто ещё не подписан
  if (action === "subscribe") {
    if (conv.kind !== "channel")
      throw new HttpError(400, "Подписка доступна только для каналов");
    if (isOwner(conv, me.id))
      throw new HttpError(400, "Создатель и так подписан на свой канал");
    const member = conv.members.indexOf(me.id) !== -1;
    if (body.on === true && !member) db.addMember(conv.id, me.id, false);
    if (body.on !== true && member) db.removeMember(conv.id, me.id);
    commit();
    return { ok: true };
  }

  if (conv.members.indexOf(me.id) === -1)
    throw new HttpError(404, "Чат не найден");
  if (FROZEN_CHAT_ACTIONS.indexOf(action) !== -1) assertWritable(me);

  if (action === "send") {
    if (conv.kind === "bot")
      throw new HttpError(403, "Бот только отправляет уведомления");
    if (conv.kind === "channel" && !isStaff(conv, me.id)) {
      throw new HttpError(
        403,
        "Писать в канал могут только создатель и администраторы",
      );
    }
    if (conv.kind === "private") {
      const other = privateOther(conv.id, me.id);
      if (db.isBlockedEither(me.id, other) || isBanned(other)) {
        throw new HttpError(
          403,
          "Сообщение не отправлено: пользователь заблокирован",
        );
      }
      privateParts(conv.id).forEach((uid) => db.addMember(conv.id, uid, false));
    }

    const content = cleanText(body.text, MAX_MSG);
    if (!content) throw new HttpError(400, "Сообщение пустое");

    const msg = newMessage(conv.id, me.id, content);
    if (typeof body.replyTo === "string" && body.replyTo) {
      const target = db.messageIn(conv.id, body.replyTo);
      if (target) {
        msg.replyId = target.id;
        msg.replyFrom = target.from;
        msg.replyText = target.text.slice(0, 140);
      }
    }
    if (
      body.fwd &&
      typeof body.fwd === "object" &&
      typeof body.fwd.from === "string" &&
      FROM_RE.test(body.fwd.from)
    ) {
      msg.fwdFrom = body.fwd.from;
    }
    db.insertMessage(msg);
    commit();
    return { ok: true, id: msg.id };
  }

  if (action === "edit") {
    const msg = needMsg(conv.id, body.msgId);
    if (conv.kind !== "private")
      throw new HttpError(403, "Редактирование доступно только в личных чатах");
    if (msg.from !== me.id)
      throw new HttpError(403, "Редактировать можно только свои сообщения");
    const text = cleanText(body.text, MAX_MSG);
    if (!text) throw new HttpError(400, "Сообщение пустое");
    db.updateMessageText(msg.id, text);
    commit();
    return { ok: true };
  }

  if (action === "delete") {
    const msg = needMsg(conv.id, body.msgId);
    if (body.forAll === true) {
      const own = msg.from === me.id;
      const moderator =
        conv.kind !== "private" && conv.kind !== "bot" && isStaff(conv, me.id);
      if (!own && !moderator)
        throw new HttpError(403, "Удалить у всех можно только свои сообщения");
      db.deleteMessage(msg.id);
      db.clearPinnedIf(conv.id, msg.id);
    } else {
      db.hideMessage(msg.id, me.id);
    }
    commit();
    return { ok: true };
  }

  if (action === "react") {
    const msg = needMsg(conv.id, body.msgId);
    if (REACTIONS.indexOf(body.emoji) === -1)
      throw new HttpError(400, "Такой реакции нет");
    if (db.hasReaction(msg.id, me.id, body.emoji))
      db.removeReaction(msg.id, me.id, body.emoji);
    else db.addReaction(msg.id, me.id, body.emoji);
    commit();
    return { ok: true };
  }

  if (action === "pin") {
    if (
      conv.kind !== "private" &&
      conv.kind !== "bot" &&
      !isStaff(conv, me.id)
    ) {
      throw new HttpError(403, "Закреплять сообщения может администратор");
    }
    if (!body.msgId) db.updateConv(conv.id, { pinned_id: null });
    else db.updateConv(conv.id, { pinned_id: needMsg(conv.id, body.msgId).id });
    commit();
    return { ok: true };
  }

  if (action === "comment") {
    if (conv.kind !== "channel")
      throw new HttpError(400, "Комментарии есть только в каналах");
    const msg = needMsg(conv.id, body.msgId);
    const comment = cleanText(body.text, MAX_COMMENT);
    if (!comment) throw new HttpError(400, "Комментарий пустой");
    db.insertComment({
      id: newId(),
      messageId: msg.id,
      from: me.id,
      text: comment,
      time: Date.now(),
    });
    commit();
    return { ok: true };
  }

  if (action === "read") {
    if (db.markSeen(conv.id, me.id)) commit();
    return { ok: true };
  }

  // Очистка истории только у себя: сообщения до этого момента скрываются
  if (action === "clear") {
    if (conv.kind !== "private" && conv.kind !== "bot") {
      throw new HttpError(400, "Очистка недоступна для канала и группы");
    }
    db.setCleared(conv.id, me.id, Date.now());
    commit();
    return { ok: true };
  }

  // Выход из чата или удаление личного чата только у себя
  if (action === "leave") {
    if (conv.kind === "private") {
      db.setCleared(conv.id, me.id, Date.now());
      db.removeMember(conv.id, me.id);
      commit();
      return { ok: true };
    }
    if (conv.kind !== "channel" && conv.kind !== "group")
      throw new HttpError(400, "Этот чат нельзя покинуть");
    if (isOwner(conv, me.id))
      throw new HttpError(400, "Создатель не может выйти. Удалите чат");
    db.removeMember(conv.id, me.id);
    commit();
    return { ok: true };
  }

  // Участники: добавить (on по умолчанию) или удалить (on: false)
  if (action === "members") {
    if (conv.kind !== "channel" && conv.kind !== "group") {
      throw new HttpError(
        400,
        "Участников можно менять только в каналах и группах",
      );
    }
    if (!isStaff(conv, me.id))
      throw new HttpError(
        403,
        "Менять участников может создатель или администратор",
      );
    const target = db.userById(body.userId);
    if (!target) throw new HttpError(404, "Пользователь не найден");
    if (body.on === false) {
      if (isOwner(conv, target.id))
        throw new HttpError(400, "Нельзя удалить создателя");
      if (isAdmin(conv, target.id) && !isOwner(conv, me.id)) {
        throw new HttpError(
          403,
          "Удалить администратора может только создатель",
        );
      }
      db.removeMember(conv.id, target.id);
      db.audit(me.id, "conv.member_remove", conv.id, { user: target.id });
    } else {
      if (isBanned(target.id))
        throw new HttpError(404, "Пользователь не найден");
      db.addMember(conv.id, target.id, false);
    }
    commit();
    return { ok: true };
  }

  // Назначить или снять администратора: только создатель
  if (action === "role") {
    if (conv.kind !== "channel" && conv.kind !== "group")
      throw new HttpError(400, "Роли есть только в каналах и группах");
    if (!isOwner(conv, me.id))
      throw new HttpError(
        403,
        "Назначать администраторов может только создатель",
      );
    const target = db.userById(body.userId);
    if (!target || conv.members.indexOf(target.id) === -1)
      throw new HttpError(404, "Участник не найден");
    if (isOwner(conv, target.id))
      throw new HttpError(400, "Создатель и так главный");
    const on = body.admin === true;
    db.setAdmin(conv.id, target.id, on);
    db.audit(me.id, on ? "conv.admin_add" : "conv.admin_remove", conv.id, {
      user: target.id,
    });
    commit();
    return { ok: true };
  }

  // Название и описание: только создатель
  if (action === "rename") {
    if (conv.kind !== "channel" && conv.kind !== "group")
      throw new HttpError(400, "Переименовать можно канал или группу");
    if (!isOwner(conv, me.id))
      throw new HttpError(403, "Менять название может только создатель");
    const name = clean(body.name, 48);
    const min = conv.kind === "channel" ? 3 : 2;
    if (name.length < min)
      throw new HttpError(400, "Название: не короче " + min + " символов");
    const fields = { name: name };
    if (conv.kind === "channel") fields.about = clean(body.about, 120);
    db.updateConv(conv.id, fields);
    commit();
    return { ok: true };
  }

  // Удаление канала или группы для всех: только создатель
  if (action === "destroy") {
    if (conv.kind !== "channel" && conv.kind !== "group")
      throw new HttpError(400, "Удалить можно канал или группу");
    if (!isOwner(conv, me.id))
      throw new HttpError(403, "Удалить может только создатель");
    [conv.avatarId, conv.bannerId].forEach((mid) => {
      if (mid) media.remove(db, mid);
    });
    db.deleteConv(conv.id);
    db.audit(me.id, "conv.destroy", conv.id, { kind: conv.kind });
    commit();
    return { ok: true };
  }

  // Фото канала или группы: меняет только создатель. В базе хранится id картинки
  if (action === "media") {
    if (conv.kind !== "channel" && conv.kind !== "group")
      throw new HttpError(400, "Фото есть только у канала и группы");
    if (!isOwner(conv, me.id))
      throw new HttpError(403, "Менять фото может только создатель");
    const id = emptyToNull(body.id);
    if (id !== null && !ITEM_RE.test(id))
      throw new HttpError(400, "Некорректный файл");
    if (id !== null && !ownedMedia(me.id, id))
      throw new HttpError(400, "Файл не найден или он не ваш");
    const fields = {};
    fields[body.kind === "banner" ? "banner_id" : "avatar_id"] = id;
    db.updateConv(conv.id, fields);
    commit();
    return { ok: true };
  }

  throw new HttpError(404, "Нет такого действия");
}

// ---------- Жалобы ----------
// Цель жалобы: пользователь, канал или группа, или сообщение. Проверяем, что жаловаться имеет смысл
function resolveReportTarget(me, body) {
  const kind = clean(body.targetType, 20);

  if (kind === "user") {
    const other = db.userById(clean(body.userId, 64));
    if (!other) throw new HttpError(404, "Пользователь не найден");
    if (other.id === me.id)
      throw new HttpError(400, "Нельзя пожаловаться на себя");
    return {
      type: "user",
      id: other.id,
      label: other.username ? "@" + other.username : other.name,
      accused: other.id,
      snapshot: null,
    };
  }

  if (kind === "conv") {
    const conv = db.convFull(clean(body.convId, 64));
    if (!conv) throw new HttpError(404, "Чат не найден");
    if (conv.kind !== "channel" && conv.kind !== "group")
      throw new HttpError(400, "Пожаловаться можно на канал или группу");
    if (conv.kind === "group" && conv.members.indexOf(me.id) === -1)
      throw new HttpError(404, "Чат не найден");
    return {
      type: "conv",
      id: conv.id,
      label: conv.name,
      accused: conv.ownerId,
      snapshot: null,
    };
  }

  if (kind === "message") {
    const conv = db.convFull(clean(body.convId, 64));
    if (!conv) throw new HttpError(404, "Чат не найден");
    if (conv.kind === "private" || conv.kind === "group") {
      if (conv.members.indexOf(me.id) === -1)
        throw new HttpError(404, "Чат не найден");
    } else if (conv.kind !== "channel") {
      throw new HttpError(400, "На это сообщение нельзя пожаловаться");
    }
    const msg = db.messageIn(conv.id, clean(body.msgId, 64));
    if (!msg) throw new HttpError(404, "Сообщение не найдено");
    if (msg.from === BOT_ID || msg.from === SECURITY_ID)
      throw new HttpError(400, "На сообщения бота нельзя пожаловаться");
    if (msg.from === me.id)
      throw new HttpError(400, "Нельзя пожаловаться на своё сообщение");
    const where =
      conv.kind === "private" ? "в личном чате" : "в «" + conv.name + "»";
    return {
      type: "message",
      id: msg.id,
      label: "Сообщение " + where,
      accused: msg.from,
      snapshot: msg.text.slice(0, 1000),
    };
  }

  throw new HttpError(400, "Выберите, на что жалуетесь");
}

// Жалоба из приложения: только вошедший пользователь
function createAppReport(me, body) {
  const reason = clean(body.reason, 40);
  const details = cleanText(body.details, 1000);
  const problem = reports.checkReason(reason, details);
  if (problem) throw new HttpError(400, problem);

  const since = Date.now() - 24 * 60 * 60 * 1000;
  if (reports.countSince(db, me.id, since) >= 20) {
    throw new HttpError(
      429,
      "Сегодня уже отправлено 20 жалоб. Попробуйте завтра",
    );
  }

  const target = resolveReportTarget(me, body);
  return write(() => {
    if (reports.hasOpen(db, me.id, target.type, target.id)) {
      throw new HttpError(
        409,
        "Вы уже отправили жалобу на это. Она на рассмотрении",
      );
    }
    const id = newId();
    reports.create(db, {
      id: id,
      source: "app",
      reporterId: me.id,
      reporterContact: null,
      targetType: target.type,
      targetId: target.id,
      targetLabel: target.label,
      accusedId: target.accused,
      reason: reason,
      details: details,
      snapshot: target.snapshot,
      priority: reports.priorityOf(reason),
    });
    db.audit(me.id, "report.create", id, {
      type: target.type,
      reason: reason,
      source: "app",
    });
    commit();
    return { ok: true, id: id };
  });
}

// Жалоба со страницы /novachatreport: без входа, с контактом для ответа
function createWebReport(req, body) {
  const ip = clientIp(req);
  const wait = webReports.blockedFor(ip);
  if (wait > 0)
    throw new HttpError(
      429,
      "Слишком много жалоб с этого адреса. Попробуйте через " + waitText(wait),
    );

  const contact = clean(body.contact, 120);
  if (!validContact(contact))
    throw new HttpError(
      400,
      "Укажите email или телефон, чтобы мы могли ответить",
    );

  const reason = clean(body.reason, 40);
  const details = cleanText(body.details, 1000);
  const problem = reports.checkReason(reason, details);
  if (problem) throw new HttpError(400, problem);
  if (details.length < 20)
    throw new HttpError(400, "Опишите ситуацию подробнее: от 20 символов");

  const kind = clean(body.targetType, 20);
  if (["user", "conv", "other"].indexOf(kind) === -1)
    throw new HttpError(400, "Выберите, на что жалуетесь");
  const label = clean(body.target, 80).replace(/^@/, "").trim();
  if (label.length < 2)
    throw new HttpError(400, "Укажите @username, название канала или описание");

  // Если пользователь найден по @username, жалоба привязывается к его аккаунту
  let targetType = "label";
  let targetId = null;
  if (kind === "user") {
    const user = db.userByUsername(label.toLowerCase());
    if (user) {
      targetType = "user";
      targetId = user.id;
    }
  } else if (kind === "conv") {
    targetType = "conv";
  }

  webReports.hit(ip);
  return write(() => {
    const id = newId();
    reports.create(db, {
      id: id,
      source: "web",
      reporterId: null,
      reporterContact: contact,
      targetType: targetType,
      targetId: targetId,
      targetLabel: label,
      accusedId: targetType === "user" ? targetId : null,
      reason: reason,
      details: details,
      snapshot: null,
      priority: reports.priorityOf(reason),
    });
    db.audit(null, "report.create", id, {
      type: targetType,
      reason: reason,
      source: "web",
    });
    commit();
    return { ok: true, id: id };
  });
}

// ---------- Устройства: сеансы аккаунта ----------
function listSessions(me, req) {
  const current = tokenKey(bearerToken(req));
  const rows = db.all(
    "SELECT token_hash, created_at, last_seen, ip, user_agent FROM sessions " +
    "WHERE user_id = ? AND expires_at > ? ORDER BY last_seen DESC",
    me.id,
    Date.now(),
  );
  return {
    ok: true,
    sessions: rows.map((r) => ({
      id: r.token_hash,
      label: security.deviceLabel(r.user_agent),
      ip: r.ip,
      createdAt: r.created_at,
      lastSeen: r.last_seen,
      current: r.token_hash === current,
    })),
  };
}

function endSession(me, req, id) {
  if (id === tokenKey(bearerToken(req))) {
    throw new HttpError(400, "Это текущий сеанс. Чтобы выйти, нажмите «Выйти»");
  }
  return write(() => {
    const removed = db.run(
      "DELETE FROM sessions WHERE user_id = ? AND token_hash = ?",
      me.id,
      id,
    ).changes;
    if (removed === 0) throw new HttpError(404, "Сеанс не найден");
    db.audit(me.id, "security.session_end", me.id, { count: 1 });
    commit();
    return { ok: true };
  });
}

function endOtherSessions(me, req) {
  const current = tokenKey(bearerToken(req));
  return write(() => {
    const removed = db.run(
      "DELETE FROM sessions WHERE user_id = ? AND token_hash != ?",
      me.id,
      current,
    ).changes;
    db.audit(me.id, "security.session_end", me.id, {
      count: removed,
      all: true,
    });
    commit();
    return { ok: true, removed: removed };
  });
}

// ---------- Бот NovaChat: рассылка всем аккаунтам ----------
function botBroadcast(req, body) {
  if (!BOT_TOKEN)
    throw new HttpError(
      503,
      "Рассылка выключена: добавьте BOT_TOKEN в файл .env",
    );
  if (req.headers["x-bot-token"] !== BOT_TOKEN)
    throw new HttpError(403, "Неверный токен бота");

  const content = cleanText(body.text, 2000);
  if (!content) throw new HttpError(400, "Текст рассылки пустой");

  return write(() => {
    const people = db.allUsers();
    people.forEach((u) => {
      const convId = ensureBotConv(u.id);
      db.insertMessage(newMessage(convId, BOT_ID, content));
    });
    db.audit("bot", "bot.broadcast", null, {
      sent: people.length,
      length: content.length,
    });
    commit();
    return { ok: true, sent: people.length };
  });
}

// ---------- Поддержка: журнал и письмо на почту ----------
async function handleSupport(req, body) {
  const ip = clientIp(req);
  const wait = supportByIp.blockedFor(ip);
  if (wait > 0)
    throw new HttpError(
      429,
      "Подождите " + waitText(wait) + " перед следующим обращением",
    );

  const contact = clean(body.contact, 120);
  if (!validContact(contact))
    throw new HttpError(
      400,
      "Укажите email или телефон, привязанные к аккаунту",
    );

  const message = cleanText(body.text, 2000);
  if (message.length < 10)
    throw new HttpError(400, "Опишите проблему подробнее: от 10 символов");

  const category =
    SUPPORT_TOPICS.indexOf(body.category) !== -1 ? body.category : "other";
  // Если пользователь вошёл, его id попадёт в письмо: поддержке проще найти аккаунт
  const me = userFromToken(bearerToken(req));

  const entry = {
    time: new Date().toISOString(),
    category: category,
    name: clean(body.name, 60),
    username: clean(body.username, 32).replace(/^@/, ""),
    contact: contact,
    userId: me ? me.id : null,
    text: message,
  };
  supportByIp.hit(ip);

  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.appendFileSync(SUPPORT_LOG, JSON.stringify(entry) + "\n", "utf8");

  try {
    await mail.sendSupport(entry);
  } catch (err) {
    console.error("Письмо поддержки не отправлено:", err.message);
  }
  return { ok: true };
}

function health() {
  return {
    ok: true,
    time: new Date().toISOString(),
    uptime: Math.round(process.uptime()),
  };
}

// ---------- NovaControl: вход админов, роли, журнал, жалобы, пользователи ----------
function adminToken(req) {
  const value = req.headers["x-admin-token"];
  return typeof value === "string" ? value : "";
}

// Первый шаг входа: пароль. Аккаунт без роли получает тот же ответ, что и при неверном пароле
async function adminLoginStart(req, body) {
  const ip = clientIp(req);
  const contact = normalizeContact(body.contact);
  if (!contact)
    throw new HttpError(400, "Введите корректный email или телефон");
  const password = typeof body.password === "string" ? body.password : "";
  if (password.length === 0) throw new HttpError(400, "Введите пароль");

  const wait = Math.max(
    loginByIp.blockedFor(ip),
    loginByContact.blockedFor(contact.value),
  );
  if (wait > 0)
    throw new HttpError(
      429,
      "Слишком много неудачных попыток. Попробуйте через " + waitText(wait),
    );

  const user = db.userByContact(contact.value);
  if (!user) {
    loginByIp.hit(ip);
    throw new HttpError(401, "Неверный email/телефон или пароль");
  }

  const hash = await hashPassword(password, user.salt);
  if (!safeEqualHex(hash, user.hash)) {
    loginByIp.hit(ip);
    loginByContact.hit(contact.value);
    write(() => db.audit(user.id, "admin.login_fail", user.id, { ip: ip }));
    throw new HttpError(401, "Неверный email/телефон или пароль");
  }

  const restriction = moderation.current(db, user.id);
  if (restriction.state === "banned")
    throw new HttpError(403, restrictionText(restriction));

  loginByContact.reset(contact.value);
  // Аккаунт без роли получает тот же ответ, что и при неверном пароле: по ответу не видно, админ он или нет
  const started = write(() => {
    const result = admin.beginLogin(db, user);
    if (!result)
      db.audit(user.id, "admin.login_fail", user.id, {
        ip: ip,
        reason: "no-role",
      });
    return result;
  });
  if (!started) throw new HttpError(401, "Неверный email/телефон или пароль");
  return { ok: true, stage: started.stage, preToken: started.pre };
}

function adminSetupStart(body) {
  const preToken = clean(body.preToken, 64);
  return Object.assign({ ok: true }, admin.setupStart(preToken));
}

function adminSetupConfirm(body) {
  const preToken = clean(body.preToken, 64);
  const session = write(() => admin.setupConfirm(db, preToken, body.code));
  return { ok: true, token: session.token, expiresAt: session.expiresAt };
}

function adminTotpVerify(body) {
  const preToken = clean(body.preToken, 64);
  const session = write(() => admin.totpVerify(db, preToken, body.code));
  return { ok: true, token: session.token, expiresAt: session.expiresAt };
}

// Владельцу аккаунта сообщаем о входе в NovaControl. Вызывается после успешного входа
function announceAdminLogin(req, session) {
  write(() => {
    const actor = admin.authorize(db, session.token, null);
    security.adminLogin(
      db,
      actor.user,
      userAgent(req),
      clientIp(req),
      Date.now(),
    );
    commit();
  });
  return session;
}

function adminMe(token) {
  return write(() => {
    const actor = admin.authorize(db, token, null);
    return {
      ok: true,
      user: {
        id: actor.user.id,
        name: actor.user.name,
        username: actor.user.username,
      },
      role: actor.role,
      perms: actor.perms,
      expiresAt: actor.expiresAt,
    };
  });
}

function adminRoles(token) {
  const actor = admin.authorize(db, token, "roles.manage");
  return {
    ok: true,
    definitions: admin.roleDefinitions(),
    assigned: admin.listRoles(db),
    actorRole: actor.role,
  };
}

function adminSetRole(token, body) {
  return write(() => {
    const actor = admin.authorize(db, token, "roles.manage");
    const targetId = clean(body.userId, 64);
    const role = body.role === null ? null : clean(body.role, 32);
    const result = admin.setRole(db, actor, targetId, role);
    commit();
    return result;
  });
}

// Пользователи и ограничения: поиск, карточка, бан и заморозка
function adminUsersRoute(token, method, pathname, body, query) {
  if (method === "GET" && pathname === "/api/admin/users") {
    admin.authorize(db, token, "users.view");
    return { ok: true, users: moderation.search(db, query.get("q")) };
  }
  if (method === "GET" && pathname === "/api/admin/restrictions") {
    admin.authorize(db, token, "moderation.manage");
    return { ok: true, rows: moderation.restricted(db) };
  }

  const match = pathname.match(
    /^\/api\/admin\/users\/([a-z0-9]{4,40})(\/restrict)?$/,
  );
  if (!match) throw new HttpError(404, "Нет такого запроса");
  const id = match[1];

  if (method === "GET" && !match[2]) {
    admin.authorize(db, token, "users.view");
    return { ok: true, user: moderation.detail(db, id) };
  }

  if (method === "POST" && match[2]) {
    const action = clean(body.action, 20);
    // Заморозка и её снятие: модерация. Бан и его снятие: блокировка аккаунтов
    const perm =
      action === "freeze" || action === "unfreeze"
        ? "moderation.manage"
        : "users.block";
    const actor = admin.authorize(db, token, perm);
    return write(() => {
      const result = moderation.act(db, actor, id, action, body);
      commit();
      return result;
    });
  }

  throw new HttpError(404, "Нет такого запроса");
}

// NovaChat+ для пользователя: статус (нужно users.view) и выдача или снятие (нужно nova.manage)
function adminPlusRoute(token, method, id, body) {
  if (method === "GET") {
    admin.authorize(db, token, "users.view");
    return { ok: true, plus: novaplus.detail(db, id) };
  }
  if (method === "POST") {
    const actor = admin.authorize(db, token, "nova.manage");
    return write(() => {
      const result = novaplus.act(db, actor, id, body);
      commit();
      return result;
    });
  }
  throw new HttpError(404, "Нет такого запроса");
}

// Уведомления от бота: список, создание и отмена. Право notifications.send
function adminNoticesRoute(token, method, pathname, body) {
  if (method === "GET" && pathname === "/api/admin/notices") {
    admin.authorize(db, token, "notifications.send");
    return { ok: true, kinds: notices.KINDS, rows: notices.list(db, 50) };
  }
  if (method === "POST" && pathname === "/api/admin/notices") {
    const actor = admin.authorize(db, token, "notifications.send");
    return write(() => {
      const result = notices.create(db, actor, body, NOTICE_OPTS);
      commit();
      return result;
    });
  }
  const match = pathname.match(/^\/api\/admin\/notices\/([a-z0-9]{4,40})\/cancel$/);
  if (method === "POST" && match) {
    const actor = admin.authorize(db, token, "notifications.send");
    return write(() => {
      const result = notices.cancel(db, actor, match[1]);
      commit();
      return result;
    });
  }
  throw new HttpError(404, "Нет такого запроса");
}

function adminAudit(token, query) {
  admin.authorize(db, token, "audit.view");
  const check = db.verifyAudit();
  const rows = admin.auditPage(db, {
    action: clean(query.get("action"), 60),
    actor: clean(query.get("actor"), 64),
    limit: query.get("limit"),
  });
  return {
    ok: true,
    chainOk: check.ok,
    brokenAt: check.ok ? null : check.seq,
    rows: rows,
  };
}

function adminLogoutRoute(token) {
  return write(() => {
    const result = admin.adminLogout(db, token);
    commit();
    return result;
  });
}

// Жалобы: очередь, карточка, текст сообщения (с причиной) и решение
function adminReports(token, method, pathname, body, query) {
  if (method === "GET" && pathname === "/api/admin/reports") {
    admin.authorize(db, token, "moderation.manage");
    const status = query.get("status") ? query.get("status") : "open";
    if (status !== "all" && reports.STATUSES.indexOf(status) === -1)
      throw new HttpError(400, "Неизвестный статус");
    return {
      ok: true,
      rows: reports.list(db, status, Number(query.get("limit")) || 100),
    };
  }

  const match = pathname.match(
    /^\/api\/admin\/reports\/([a-z0-9]{4,40})(\/message|\/decide)?$/,
  );
  if (!match) throw new HttpError(404, "Нет такого запроса");
  const id = match[1];
  const action = match[2] ? match[2] : "";

  if (method === "GET" && action === "") {
    admin.authorize(db, token, "moderation.manage");
    const row = reports.detail(db, id);
    if (!row) throw new HttpError(404, "Жалоба не найдена");
    return { ok: true, report: row };
  }

  if (method === "POST" && action === "/message") {
    const actor = admin.authorize(db, token, "messages.view_reported");
    const reason = clean(body.reason, 300);
    if (reason.length < 10)
      throw new HttpError(400, "Укажите причину просмотра: от 10 символов");
    return write(() => {
      const text = reports.snapshot(db, id);
      if (text === null)
        throw new HttpError(
          404,
          "Текст недоступен: сообщение не сохранено или снимок удалён",
        );
      db.audit(actor.user.id, "report.view_message", id, { reason: reason });
      const viewed = reports.detail(db, id);
      if (viewed && viewed.accused)
        security.messageViewed(db, viewed.accused.id, Date.now());
      commit();
      return { ok: true, text: text };
    });
  }

  if (method === "POST" && action === "/decide") {
    const actor = admin.authorize(db, token, "moderation.manage");
    if (body.status !== "resolved" && body.status !== "dismissed") {
      throw new HttpError(400, "Выберите решение: принять или отклонить");
    }
    const rule = rules.find(clean(body.rule, 20));
    const comment = clean(body.resolution, 300);
    // Если жалоба подтверждена, правило обязательно. Если отклонена, нужен хотя бы комментарий
    if (body.status === "resolved" && !rule)
      throw new HttpError(400, "Выберите правило из списка");
    if (!rule && comment.length < 3)
      throw new HttpError(400, "Напишите решение: от 3 символов");
    return write(() => {
      const current = reports.detail(db, id);
      if (!current) throw new HttpError(404, "Жалоба не найдена");
      if (current.status !== "open")
        throw new HttpError(409, "Жалоба уже закрыта");
      const text = rule
        ? rules.label(rule.code) + (comment ? ". " + comment : "")
        : comment;
      reports.decide(db, id, body.status, text, actor.user.id);
      db.audit(actor.user.id, "report.decide", id, {
        status: body.status,
        rule: rule ? rule.code : null,
      });
      if (current.reporter)
        security.reportDecided(
          db,
          current.reporter.id,
          body.status,
          Date.now(),
        );
      commit();
      return { ok: true };
    });
  }

  throw new HttpError(404, "Нет такого запроса");
}

// Все маршруты NovaControl. Права проверяются на сервере для каждого запроса
function adminRoute(req, method, pathname, body, query) {
  const token = adminToken(req);
  if (method === "POST" && pathname === "/api/admin/login/start")
    return adminLoginStart(req, body);
  if (method === "POST" && pathname === "/api/admin/login/setup-start")
    return adminSetupStart(body);
  if (method === "POST" && pathname === "/api/admin/login/setup-confirm") {
    return announceAdminLogin(req, adminSetupConfirm(body));
  }
  if (method === "POST" && pathname === "/api/admin/login/totp")
    return announceAdminLogin(req, adminTotpVerify(body));
  if (method === "POST" && pathname === "/api/admin/logout")
    return adminLogoutRoute(token);
  if (method === "GET" && pathname === "/api/admin/me") return adminMe(token);
  if (method === "GET" && pathname === "/api/admin/roles")
    return adminRoles(token);
  if (method === "POST" && pathname === "/api/admin/roles")
    return adminSetRole(token, body);
  const plusMatch = pathname.match(
    /^\/api\/admin\/users\/([a-z0-9]{4,40})\/plus$/,
  );
  if (plusMatch) return adminPlusRoute(token, method, plusMatch[1], body);
  if (
    pathname === "/api/admin/users" ||
    pathname.indexOf("/api/admin/users/") === 0
  ) {
    return adminUsersRoute(token, method, pathname, body, query);
  }
  if (pathname === "/api/admin/restrictions")
    return adminUsersRoute(token, method, pathname, body, query);
  if (pathname === "/api/admin/notices" || pathname.indexOf("/api/admin/notices/") === 0) {
    return adminNoticesRoute(token, method, pathname, body);
  }
  if (method === "GET" && pathname === "/api/admin/audit")
    return adminAudit(token, query);
  if (pathname.indexOf("/api/admin/reports") === 0)
    return adminReports(token, method, pathname, body, query);
  throw new HttpError(404, "Нет такого запроса");
}

// ---------- Фото и музыка: файлы на сервере ----------
// Файл приходит телом запроса, без JSON. Больше max байт не читаем
function readRaw(req, max) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > max) {
        reject(new HttpError(413, "Файл больше 6 МБ"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function uploadMedia(req, res) {
  const me = requireUser(req);
  assertWritable(me);
  if (mediaUploads.blockedFor(me.id) > 0)
    throw new HttpError(429, "Слишком много загрузок. Попробуйте позже");

  const mime = String(req.headers["content-type"] || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  if (media.MEDIA_MIME.indexOf(mime) === -1)
    throw new HttpError(415, "Этот тип файла не поддерживается");
  if (Number(req.headers["content-length"] || 0) > MEDIA_MAX_BYTES)
    throw new HttpError(413, "Файл больше 6 МБ");

  const data = await readRaw(req, MEDIA_MAX_BYTES);
  if (data.length === 0) throw new HttpError(400, "Файл пустой");
  mediaUploads.hit(me.id);

  // Перенос старого файла: клиент передаёт прежний id, он должен быть корректным
  const wanted = new URL(req.url, "http://localhost").searchParams.get("id");
  if (wanted !== null && !ITEM_RE.test(wanted))
    throw new HttpError(400, "Некорректный файл");

  const result = db.tx(() => {
    if (wanted !== null) {
      const existing = media.meta(db, wanted);
      if (existing) {
        if (existing.ownerId !== me.id)
          throw new HttpError(409, "Этот файл уже занят");
        return { ok: true, id: wanted };
      }
    }
    if (media.bytes(db, me.id) + data.length > MEDIA_QUOTA_BYTES) {
      throw new HttpError(413, "Превышен лимит файлов аккаунта: 300 МБ");
    }
    const id =
      wanted !== null ? wanted : crypto.randomBytes(12).toString("hex");
    media.insert(db, id, me.id, mime, data, Date.now());
    return { ok: true, id: id };
  });
  return sendJson(res, 200, result);
}

// Файл отдаём только вошедшим пользователям
function getMedia(req, res, id) {
  requireUser(req);
  const row = media.read(db, id);
  if (!row) throw new HttpError(404, "Файл не найден");
  res.writeHead(200, {
    "Content-Type": row.mime,
    "Content-Length": row.data.length,
    "Cache-Control": "no-store",
    "Content-Security-Policy": CSP,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  });
  res.end(Buffer.from(row.data));
}

function deleteMedia(req, res, id) {
  const me = requireUser(req);
  const meta = media.meta(db, id);
  if (!meta) return sendJson(res, 200, { ok: true });
  if (meta.ownerId !== me.id)
    throw new HttpError(403, "Удалить файл может только его владелец");
  media.remove(db, id);
  return sendJson(res, 200, { ok: true });
}

async function mediaRoute(req, res, pathname) {
  if (req.method === "POST" && pathname === "/api/media")
    return uploadMedia(req, res);
  const match = pathname.match(/^\/api\/media\/([a-z0-9]{4,40})$/);
  if (match && req.method === "GET") return getMedia(req, res, match[1]);
  if (match && req.method === "DELETE") return deleteMedia(req, res, match[1]);
  throw new HttpError(404, "Нет такого запроса");
}

// ---------- HTTP: ответы, тело запроса, адреса ----------
function send(res, status, type, data) {
  res.writeHead(status, {
    "Content-Type": type,
    "Content-Length": Buffer.byteLength(data),
    "Cache-Control": "no-store",
    "Content-Security-Policy": CSP,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
  });
  res.end(data);
}

function sendJson(res, status, data) {
  send(res, status, "application/json; charset=utf-8", JSON.stringify(data));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new HttpError(413, "Слишком большой запрос"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        resolve(data && typeof data === "object" ? data : {});
      } catch (err) {
        reject(new HttpError(400, "Некорректные данные"));
      }
    });
    req.on("error", reject);
  });
}

// Таблица адресов: какой запрос куда попадает
async function dispatch(req, method, pathname, body, query) {
  if (method === "GET" && pathname === "/api/health") return health();
  if (method === "GET" && pathname === "/api/version") return appInfo();
  if (method === "GET" && pathname === "/api/rules")
    return { ok: true, rules: rules.publicList() };
  if (method === "POST" && pathname === "/api/support")
    return handleSupport(req, body);
  if (method === "POST" && pathname === "/api/reports/web")
    return createWebReport(req, body);
  if (method === "POST" && pathname === "/api/bot/broadcast")
    return botBroadcast(req, body);
  if (method === "POST" && pathname === "/api/auth/register-start")
    return registerStart(req, body);
  if (method === "POST" && pathname === "/api/auth/register-confirm")
    return registerConfirm(req, body);
  if (method === "POST" && pathname === "/api/auth/login")
    return login(req, body);
  if (method === "POST" && pathname === "/api/auth/logout") return logout(req);
  if (method === "GET" && pathname === "/api/state")
    return getState(requireUser(req));
  if (method === "PATCH" && pathname === "/api/me")
    return updateMe(requireUser(req), body);
  if (method === "POST" && pathname === "/api/me/delete")
    return deleteMe(requireUser(req), body);
  if (method === "POST" && pathname === "/api/channels")
    return createChannel(requireUser(req), body);
  if (method === "POST" && pathname === "/api/groups")
    return createGroup(requireUser(req), body);
  if (method === "POST" && pathname === "/api/conv/private")
    return privateConv(requireUser(req), body);
  if (method === "POST" && pathname === "/api/reports")
    return createAppReport(requireUser(req), body);
  if (method === "GET" && pathname === "/api/security/sessions")
    return listSessions(requireUser(req), req);
  if (method === "POST" && pathname === "/api/security/end-others")
    return endOtherSessions(requireUser(req), req);

  const sessionMatch = pathname.match(
    /^\/api\/security\/sessions\/([a-f0-9]{64})\/end$/,
  );
  if (method === "POST" && sessionMatch)
    return endSession(requireUser(req), req, sessionMatch[1]);
  const convMatch = pathname.match(/^\/api\/conv\/([a-z0-9-]+)\/([a-z]+)$/);
  if (method === "POST" && convMatch) {
    const me = requireUser(req);
    return write(() => convAction(me, convMatch[1], convMatch[2], body));
  }

  const blockMatch = pathname.match(/^\/api\/users\/([a-z0-9]+)\/block$/);
  if (method === "POST" && blockMatch)
    return setBlock(requireUser(req), blockMatch[1], body);

  if (pathname.indexOf("/api/admin/") === 0)
    return adminRoute(req, method, pathname, body, query);
  throw new HttpError(404, "Нет такого запроса");
}

async function handleApi(req, res, pathname) {
  // Файлы идут не в JSON, поэтому обрабатываем их раньше чтения тела
  if (pathname.indexOf("/api/media") === 0)
    return mediaRoute(req, res, pathname);
  const takesBody = req.method === "POST" || req.method === "PATCH";
  const body = takesBody ? await readJson(req) : {};
  const query = new URL(req.url, "http://localhost").searchParams;
  const result = await dispatch(req, req.method, pathname, body, query);
  return sendJson(res, 200, result);
}

// Отдаёт файл из public/. Выйти за пределы папки нельзя
function serveFile(res, pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch (err) {
    sendJson(res, 400, { ok: false, error: "Некорректный адрес" });
    return;
  }
  if (rel === "/") rel = "/index.html";

  const file = path.join(PUBLIC_DIR, rel);
  if (file.indexOf(PUBLIC_DIR + path.sep) !== 0) {
    sendJson(res, 403, { ok: false, error: "Доступ запрещён" });
    return;
  }

  fs.readFile(file, (err, data) => {
    if (err) {
      sendJson(res, 404, { ok: false, error: "Файл не найден" });
      return;
    }
    const type = MIME_TYPES[path.extname(file).toLowerCase()];
    send(res, 200, type ? type : "application/octet-stream", data);
  });
}

// Юридические страницы: читаем .md из корня проекта при каждом открытии
function serveLegal(res, page) {
  let md;
  try {
    md = fs.readFileSync(path.join(__dirname, page.file), "utf8");
  } catch (err) {
    sendJson(res, 404, { ok: false, error: "Документ не найден" });
    return;
  }
  send(
    res,
    200,
    "text/html; charset=utf-8",
    pageHtml(page.title, renderMarkdown(md)),
  );
}

async function route(req, res) {
  const url = new URL(req.url, "http://localhost");
  const pathname = url.pathname;
  if (pathname.indexOf("/api/") === 0) return handleApi(req, res, pathname);
  if (req.method !== "GET")
    return sendJson(res, 405, { ok: false, error: "Метод не разрешён" });
  // Панель открывается только по секретному адресу. Файл admin.html напрямую не отдаём
  if (pathname === ADMIN_ROUTE) return serveFile(res, "/admin.html");
  if (pathname === "/admin.html")
    return sendJson(res, 404, { ok: false, error: "Файл не найден" });
  if (pathname === "/rules")
    return send(
      res,
      200,
      "text/html; charset=utf-8",
      pageHtml("Правила NovaChat", rules.html()),
    );
  if (pathname === "/novachatreport" || pathname === "/novachatreport/")
    return serveFile(res, "/report.html");
  if (Object.prototype.hasOwnProperty.call(LEGAL_PAGES, pathname))
    return serveLegal(res, LEGAL_PAGES[pathname]);
  return serveFile(res, pathname);
}

// Ошибки, которые понятно объяснить пользователю
function toHttpError(err) {
  if (err instanceof HttpError) return err;
  const fromAdmin =
    err &&
    (err.name === "AdminError" ||
      (err.constructor && err.constructor.name === "AdminError"));
  if (fromAdmin && typeof err.status === "number")
    return new HttpError(err.status, err.message);
  const msg = err && err.message ? err.message : "";
  if (msg.indexOf("UNIQUE constraint failed: users.username") !== -1) {
    return new HttpError(409, "Этот @username уже занят");
  }
  if (msg.indexOf("UNIQUE constraint failed: users.contact") !== -1) {
    return new HttpError(409, "Этот email или телефон уже зарегистрирован");
  }
  return null;
}

const server = http.createServer((req, res) => {
  route(req, res).catch((err) => {
    const known = toHttpError(err);
    if (known) {
      sendJson(res, known.status, { ok: false, error: known.message });
      return;
    }
    console.error("Ошибка запроса:", err);
    if (!res.headersSent)
      sendJson(res, 500, { ok: false, error: "Ошибка сервера" });
  });
});

// ---------- WebSocket: подключение вкладки и уведомления ----------
const wss = new WebSocketServer({ noServer: true });

server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname !== "/ws") {
    socket.destroy();
    return;
  }
  // Забаненный аккаунт не получает подключение: userFromToken вернёт null
  const user = userFromToken(url.searchParams.get("token"));
  if (!user) {
    socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    clients.add(ws);
    ws.on("close", () => clients.delete(ws));
    ws.on("error", () => clients.delete(ws));
  });
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.error(
      "Порт " +
      PORT +
      " уже занят. Закройте старый сервер (Ctrl+C) и запустите заново.",
    );
  } else {
    console.error("Ошибка сервера:", err.message);
  }
  process.exit(1);
});

// ---------- Остановка: база закрывается корректно ----------
function shutdown() {
  db.close();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

// ---------- Запуск ----------
// Однократный перенос данных из старого db.json (если он есть и ещё не перенесён)
const migrated = importJson(db, OLD_JSON, REACTIONS[0]);
if (migrated) {
  console.log(
    "Данные из data/db.json перенесены в data/novachat.db. Файл db.json не удаляйте, пока всё не проверите.",
  );
}

// Проверка цепочки журнала действий
const auditCheck = db.verifyAudit();
if (!auditCheck.ok) {
  console.error(
    "ВНИМАНИЕ: журнал действий нарушен, начиная с записи №" + auditCheck.seq,
  );
}
admin.configWarnings().forEach((w) => console.warn("NovaControl: " + w));

// Служебные чаты для всех аккаунтов, которые уже есть в базе
write(() => {
  db.allUsers().forEach((u) => {
    ensureBotConv(u.id);
    security.ensureConv(db, u.id);
  });
});

// Планировщик уведомлений бота: раз в 30 секунд отправляет то, что созрело
const NOTICE_OPTS = { botId: BOT_ID, botConvFor: ensureBotConv };
setInterval(() => {
  const sent = write(() => {
    const count = notices.runDue(db, NOTICE_OPTS);
    if (count > 0) commit();
    return count;
  });
  if (sent > 0) console.log("Бот: отправлено уведомлений: " + sent);
}, 30000);

server.listen(PORT, () => {
  console.log("NovaChat запущен: http://localhost:" + PORT);
  mail
    .verify()
    .then((ok) =>
      console.log(
        ok
          ? "Почта: подключена"
          : "Почта: выключена, нет SUPPORT_EMAIL или GMAIL_APP_PASSWORD",
      ),
    )
    .catch((err) =>
      console.error(
        "Почта: вход не прошёл, проверь пароль приложения:",
        err.message,
      ),
    );
});