// ============================================================
//  NovaChat: хранилище на SQLite (lib/store.js).
//  Файл: data/novachat.db. Модуль node:sqlite встроен в Node 22.13+.
//  Версия схемы хранится в PRAGMA user_version: новые изменения
//  добавляются как новые версии, данные при этом не теряются.
//  Здесь только SQL и преобразование строк. Правила доступа
//  (кто что может) находятся в server.js.
// ============================================================

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");

const SCHEMA_VERSION = 1;

const SCHEMA = [
  "CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);",
  "CREATE TABLE users (",
  "  id TEXT PRIMARY KEY,",
  "  name TEXT NOT NULL,",
  "  contact_type TEXT NOT NULL,",
  "  contact TEXT NOT NULL UNIQUE,",
  "  salt TEXT NOT NULL,",
  "  hash TEXT NOT NULL,",
  "  created_at INTEGER NOT NULL,",
  "  username TEXT UNIQUE,",
  "  bio TEXT NOT NULL DEFAULT '',",
  "  birthday TEXT,",
  "  qr_bg TEXT NOT NULL DEFAULT 'sea',",
  "  privacy TEXT NOT NULL DEFAULT '{}',",
  "  avatar_ids TEXT NOT NULL DEFAULT '[]',",
  "  music TEXT NOT NULL DEFAULT '[]',",
  "  last_seen INTEGER",
  ");",
  "CREATE TABLE blocks (",
  "  user_id TEXT NOT NULL,",
  "  blocked_id TEXT NOT NULL,",
  "  PRIMARY KEY (user_id, blocked_id)",
  ");",
  "CREATE TABLE sessions (",
  "  token_hash TEXT PRIMARY KEY,",
  "  user_id TEXT NOT NULL,",
  "  created_at INTEGER NOT NULL,",
  "  expires_at INTEGER NOT NULL,",
  "  last_seen INTEGER NOT NULL,",
  "  ip TEXT,",
  "  user_agent TEXT",
  ");",
  "CREATE INDEX sessions_user ON sessions (user_id);",
  "CREATE TABLE convs (",
  "  id TEXT PRIMARY KEY,",
  "  kind TEXT NOT NULL CHECK (kind IN ('private', 'bot', 'channel', 'group')),",
  "  owner_id TEXT,",
  "  name TEXT NOT NULL DEFAULT '',",
  "  about TEXT NOT NULL DEFAULT '',",
  "  avatar_id TEXT,",
  "  banner_id TEXT,",
  "  pinned_id TEXT,",
  "  created_at INTEGER NOT NULL",
  ");",
  "CREATE INDEX convs_owner ON convs (owner_id);",
  "CREATE TABLE members (",
  "  conv_id TEXT NOT NULL REFERENCES convs (id) ON DELETE CASCADE,",
  "  user_id TEXT NOT NULL,",
  "  is_admin INTEGER NOT NULL DEFAULT 0,",
  "  joined_at INTEGER NOT NULL,",
  "  PRIMARY KEY (conv_id, user_id)",
  ");",
  "CREATE INDEX members_user ON members (user_id);",
  "CREATE TABLE cleared (",
  "  conv_id TEXT NOT NULL REFERENCES convs (id) ON DELETE CASCADE,",
  "  user_id TEXT NOT NULL,",
  "  cleared_at INTEGER NOT NULL,",
  "  PRIMARY KEY (conv_id, user_id)",
  ");",
  "CREATE TABLE messages (",
  "  id TEXT PRIMARY KEY,",
  "  conv_id TEXT NOT NULL REFERENCES convs (id) ON DELETE CASCADE,",
  "  from_id TEXT NOT NULL,",
  "  text TEXT NOT NULL,",
  "  time INTEGER NOT NULL,",
  "  edited INTEGER NOT NULL DEFAULT 0,",
  "  reply_id TEXT,",
  "  reply_from TEXT,",
  "  reply_text TEXT,",
  "  fwd_from TEXT",
  ");",
  "CREATE INDEX messages_conv ON messages (conv_id, time);",
  "CREATE TABLE message_seen (",
  "  message_id TEXT NOT NULL REFERENCES messages (id) ON DELETE CASCADE,",
  "  user_id TEXT NOT NULL,",
  "  PRIMARY KEY (message_id, user_id)",
  ");",
  "CREATE TABLE message_hidden (",
  "  message_id TEXT NOT NULL REFERENCES messages (id) ON DELETE CASCADE,",
  "  user_id TEXT NOT NULL,",
  "  PRIMARY KEY (message_id, user_id)",
  ");",
  "CREATE TABLE reactions (",
  "  message_id TEXT NOT NULL REFERENCES messages (id) ON DELETE CASCADE,",
  "  user_id TEXT NOT NULL,",
  "  emoji TEXT NOT NULL,",
  "  PRIMARY KEY (message_id, user_id, emoji)",
  ");",
  "CREATE TABLE comments (",
  "  id TEXT PRIMARY KEY,",
  "  message_id TEXT NOT NULL REFERENCES messages (id) ON DELETE CASCADE,",
  "  from_id TEXT NOT NULL,",
  "  text TEXT NOT NULL,",
  "  time INTEGER NOT NULL",
  ");",
  "CREATE INDEX comments_msg ON comments (message_id, time);",
  "CREATE TABLE audit (",
  "  seq INTEGER PRIMARY KEY AUTOINCREMENT,",
  "  time INTEGER NOT NULL,",
  "  actor TEXT,",
  "  action TEXT NOT NULL,",
  "  target TEXT,",
  "  details TEXT NOT NULL,",
  "  prev_hash TEXT NOT NULL,",
  "  hash TEXT NOT NULL",
  ");",
].join("\n");

// ---------- Помощники ----------
// undefined превращаем в NULL, логические значения в 1 и 0
function norm(value) {
  if (value === undefined) return null;
  if (value === true) return 1;
  if (value === false) return 0;
  return value;
}

// JSON из колонки. Если значение испорчено, берём запасное
function parse(textValue, fallback) {
  if (typeof textValue !== "string") return fallback;
  try {
    const value = JSON.parse(textValue);
    return value === null ? fallback : value;
  } catch (err) {
    return fallback;
  }
}

function listArray(value) {
  return Array.isArray(value) ? value : [];
}

function listOf(map, key) {
  if (!map.has(key)) map.set(key, []);
  return map.get(key);
}

function sha256(textValue) {
  return crypto.createHash("sha256").update(textValue).digest("hex");
}

// Строка для хеша записи журнала. Порядок полей фиксированный
function auditLine(prev, time, actor, action, target, details) {
  return [
    prev,
    time,
    actor ? actor : "",
    action,
    target ? target : "",
    details,
  ].join("|");
}

function userFromRow(r) {
  return {
    id: r.id,
    name: r.name,
    contact: { type: r.contact_type, value: r.contact },
    salt: r.salt,
    hash: r.hash,
    createdAt: r.created_at,
    username: r.username,
    bio: r.bio,
    birthday: r.birthday,
    qrBg: r.qr_bg,
    privacy: parse(r.privacy, {}),
    avatarIds: parse(r.avatar_ids, []),
    music: parse(r.music, []),
    lastSeen: r.last_seen,
  };
}

function convFromRow(r, memberRows) {
  return {
    id: r.id,
    kind: r.kind,
    ownerId: r.owner_id ? r.owner_id : null,
    name: r.name,
    about: r.about,
    avatarId: r.avatar_id ? r.avatar_id : null,
    bannerId: r.banner_id ? r.banner_id : null,
    pinnedId: r.pinned_id ? r.pinned_id : null,
    members: memberRows.map((m) => m.user_id),
    admins: memberRows.filter((m) => m.is_admin === 1).map((m) => m.user_id),
    createdAt: r.created_at,
  };
}

class Store {
  constructor(db) {
    this.db = db;
    this.cache = new Map();
    this.depth = 0;
  }

  // Подготовленные запросы кешируются по тексту
  stmt(sql) {
    let found = this.cache.get(sql);
    if (!found) {
      found = this.db.prepare(sql);
      this.cache.set(sql, found);
    }
    return found;
  }

  run(sql, ...args) {
    return this.stmt(sql).run(...args.map(norm));
  }

  get(sql, ...args) {
    const row = this.stmt(sql).get(...args.map(norm));
    return row ? row : null;
  }

  all(sql, ...args) {
    return this.stmt(sql).all(...args.map(norm));
  }

  // Транзакция. Вложенный вызов выполняется внутри внешней
  tx(fn) {
    if (this.depth > 0) return fn();
    this.depth += 1;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const out = fn();
      this.db.exec("COMMIT");
      return out;
    } catch (err) {
      try {
        this.db.exec("ROLLBACK");
      } catch (ignored) {
        // транзакция уже закрыта, откатывать нечего
      }
      throw err;
    } finally {
      this.depth -= 1;
    }
  }

  close() {
    this.db.close();
  }

  // Количество строк в таблице. Имя таблицы передаётся только из кода
  count(table) {
    return this.get("SELECT COUNT(*) AS n FROM " + table).n;
  }

  // ---------- Служебные записи ----------
  getMeta(key) {
    const row = this.get("SELECT value FROM meta WHERE key = ?", key);
    return row ? row.value : null;
  }

  setMeta(key, value) {
    this.run(
      "INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)",
      key,
      value,
    );
  }

  // ---------- Пользователи ----------
  userById(id) {
    const row = this.get("SELECT * FROM users WHERE id = ?", id);
    return row ? userFromRow(row) : null;
  }

  userByContact(value) {
    const row = this.get("SELECT * FROM users WHERE contact = ?", value);
    return row ? userFromRow(row) : null;
  }

  userByUsername(name) {
    const row = this.get("SELECT * FROM users WHERE username = ?", name);
    return row ? userFromRow(row) : null;
  }

  allUsers() {
    return this.all("SELECT * FROM users ORDER BY created_at, id").map(
      userFromRow,
    );
  }

  insertUser(u) {
    this.run(
      "INSERT INTO users (id, name, contact_type, contact, salt, hash, created_at, username, bio, birthday, qr_bg, privacy, avatar_ids, music) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      u.id,
      u.name,
      u.contact.type,
      u.contact.value,
      u.salt,
      u.hash,
      u.createdAt,
      u.username ? u.username : null,
      u.bio ? u.bio : "",
      u.birthday ? u.birthday : null,
      u.qrBg ? u.qrBg : "sea",
      JSON.stringify(u.privacy ? u.privacy : {}),
      JSON.stringify(u.avatarIds ? u.avatarIds : []),
      JSON.stringify(u.music ? u.music : []),
    );
  }

  // Меняет только переданные поля. Остальные не трогаются
  updateUser(id, patch) {
    const sets = [];
    const args = [];
    const plain = {
      name: "name",
      username: "username",
      bio: "bio",
      birthday: "birthday",
      qrBg: "qr_bg",
    };
    Object.keys(plain).forEach((key) => {
      if (patch[key] !== undefined) {
        sets.push(plain[key] + " = ?");
        args.push(patch[key]);
      }
    });
    if (patch.privacy !== undefined) {
      sets.push("privacy = ?");
      args.push(JSON.stringify(patch.privacy));
    }
    if (patch.avatarIds !== undefined) {
      sets.push("avatar_ids = ?");
      args.push(JSON.stringify(patch.avatarIds));
    }
    if (patch.music !== undefined) {
      sets.push("music = ?");
      args.push(JSON.stringify(patch.music));
    }
    if (sets.length === 0) return;
    this.run(
      "UPDATE users SET " + sets.join(", ") + " WHERE id = ?",
      ...args,
      id,
    );
  }

  // ---------- Блокировки ----------
  blockedIds(userId) {
    return this.all(
      "SELECT blocked_id FROM blocks WHERE user_id = ? ORDER BY blocked_id",
      userId,
    ).map((r) => r.blocked_id);
  }

  setBlock(userId, targetId, on) {
    if (on)
      this.run(
        "INSERT OR IGNORE INTO blocks (user_id, blocked_id) VALUES (?, ?)",
        userId,
        targetId,
      );
    else
      this.run(
        "DELETE FROM blocks WHERE user_id = ? AND blocked_id = ?",
        userId,
        targetId,
      );
  }

  // Заблокировал ли кто-то из двух другого
  isBlockedEither(a, b) {
    return Boolean(
      this.get(
        "SELECT 1 AS found FROM blocks WHERE (user_id = ? AND blocked_id = ?) OR (user_id = ? AND blocked_id = ?)",
        a,
        b,
        b,
        a,
      ),
    );
  }

  // ---------- Сессии ----------
  createSession(hash, userId, createdAt, expiresAt, ip, userAgent) {
    this.run(
      "INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)",
      hash,
      userId,
      createdAt,
      expiresAt,
      createdAt,
      ip,
      userAgent,
    );
  }

  deleteSession(hash) {
    this.run("DELETE FROM sessions WHERE token_hash = ?", hash);
  }

  // Пользователь по хешу токена. Просроченная сессия удаляется.
  // Отметка активности обновляется не чаще раза в минуту
  sessionUser(hash, now) {
    const s = this.get("SELECT * FROM sessions WHERE token_hash = ?", hash);
    if (!s) return null;
    if (s.expires_at < now) {
      this.deleteSession(hash);
      return null;
    }
    if (now - s.last_seen > 60000) {
      this.run(
        "UPDATE sessions SET last_seen = ? WHERE token_hash = ?",
        now,
        hash,
      );
      this.run("UPDATE users SET last_seen = ? WHERE id = ?", now, s.user_id);
    }
    return this.userById(s.user_id);
  }

  // ---------- Чаты и участники ----------
  convExists(id) {
    return Boolean(this.get("SELECT 1 AS found FROM convs WHERE id = ?", id));
  }

  insertConv(c) {
    this.run(
      "INSERT INTO convs (id, kind, owner_id, name, about, avatar_id, banner_id, pinned_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      c.id,
      c.kind,
      c.ownerId ? c.ownerId : null,
      c.name ? c.name : "",
      c.about ? c.about : "",
      c.avatarId ? c.avatarId : null,
      c.bannerId ? c.bannerId : null,
      c.pinnedId ? c.pinnedId : null,
      c.createdAt,
    );
  }

  // fields: name, about, avatar_id, banner_id, pinned_id. null означает «сбросить»
  updateConv(id, fields) {
    const allowed = ["name", "about", "avatar_id", "banner_id", "pinned_id"];
    const sets = [];
    const args = [];
    allowed.forEach((col) => {
      if (fields[col] !== undefined) {
        sets.push(col + " = ?");
        args.push(fields[col]);
      }
    });
    if (sets.length === 0) return;
    this.run(
      "UPDATE convs SET " + sets.join(", ") + " WHERE id = ?",
      ...args,
      id,
    );
  }

  deleteConv(id) {
    this.run("DELETE FROM convs WHERE id = ?", id);
  }

  membersOf(convId) {
    return this.all(
      "SELECT user_id, is_admin FROM members WHERE conv_id = ? ORDER BY joined_at, user_id",
      convId,
    );
  }

  // Чат с участниками и администраторами, без сообщений
  convFull(id) {
    const row = this.get("SELECT * FROM convs WHERE id = ?", id);
    if (!row) return null;
    return convFromRow(row, this.membersOf(id));
  }

  // Чаты, которые видит пользователь: свои и все каналы
  convRowsFor(userId) {
    return this.all(
      "SELECT * FROM convs WHERE kind = 'channel' OR id IN (SELECT conv_id FROM members WHERE user_id = ?) ORDER BY created_at, id",
      userId,
    );
  }

  // Канал, который создал пользователь (у одного пользователя может быть один)
  channelOf(userId) {
    const row = this.get(
      "SELECT id FROM convs WHERE kind = 'channel' AND owner_id = ? LIMIT 1",
      userId,
    );
    return row ? row.id : null;
  }

  // Карта: id создателя -> его канал. Нужна для галочек и профилей
  channelsByOwner() {
    const map = new Map();
    this.all(
      "SELECT id, owner_id, name, about FROM convs WHERE kind = 'channel' AND owner_id IS NOT NULL",
    ).forEach((r) => {
      map.set(r.owner_id, { id: r.id, name: r.name, about: r.about });
    });
    return map;
  }

  addMember(convId, userId, isAdmin) {
    this.run(
      "INSERT OR IGNORE INTO members (conv_id, user_id, is_admin, joined_at) VALUES (?, ?, ?, ?)",
      convId,
      userId,
      isAdmin ? 1 : 0,
      Date.now(),
    );
  }

  removeMember(convId, userId) {
    this.run(
      "DELETE FROM members WHERE conv_id = ? AND user_id = ?",
      convId,
      userId,
    );
  }

  setAdmin(convId, userId, on) {
    this.run(
      "UPDATE members SET is_admin = ? WHERE conv_id = ? AND user_id = ?",
      on ? 1 : 0,
      convId,
      userId,
    );
  }

  // Момент, с которого пользователь видит историю чата (после очистки)
  clearedAt(convId, userId) {
    const row = this.get(
      "SELECT cleared_at FROM cleared WHERE conv_id = ? AND user_id = ?",
      convId,
      userId,
    );
    return row ? row.cleared_at : 0;
  }

  setCleared(convId, userId, at) {
    this.run(
      "INSERT INTO cleared (conv_id, user_id, cleared_at) VALUES (?, ?, ?) ON CONFLICT (conv_id, user_id) DO UPDATE SET cleared_at = excluded.cleared_at",
      convId,
      userId,
      at,
    );
  }

  // ---------- Сообщения ----------
  messageIn(convId, msgId) {
    const r = this.get(
      "SELECT id, from_id, text, time, edited FROM messages WHERE id = ? AND conv_id = ?",
      msgId,
      convId,
    );
    return r
      ? {
          id: r.id,
          from: r.from_id,
          text: r.text,
          time: r.time,
          edited: r.edited === 1,
        }
      : null;
  }

  insertMessage(m) {
    this.run(
      "INSERT INTO messages (id, conv_id, from_id, text, time, edited, reply_id, reply_from, reply_text, fwd_from) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      m.id,
      m.convId,
      m.from,
      m.text,
      m.time,
      m.edited ? 1 : 0,
      m.replyId ? m.replyId : null,
      m.replyFrom ? m.replyFrom : null,
      m.replyText ? m.replyText : null,
      m.fwdFrom ? m.fwdFrom : null,
    );
  }

  updateMessageText(id, text) {
    this.run("UPDATE messages SET text = ?, edited = 1 WHERE id = ?", text, id);
  }

  deleteMessage(id) {
    this.run("DELETE FROM messages WHERE id = ?", id);
  }

  clearPinnedIf(convId, msgId) {
    this.run(
      "UPDATE convs SET pinned_id = NULL WHERE id = ? AND pinned_id = ?",
      convId,
      msgId,
    );
  }

  // Отмечает все чужие сообщения чата прочитанными. Возвращает true, если что-то поменялось
  markSeen(convId, userId) {
    const r = this.run(
      "INSERT OR IGNORE INTO message_seen (message_id, user_id) SELECT id, ? FROM messages WHERE conv_id = ? AND from_id != ?",
      userId,
      convId,
      userId,
    );
    return r.changes > 0;
  }

  markSeenOne(msgId, userId) {
    this.run(
      "INSERT OR IGNORE INTO message_seen (message_id, user_id) VALUES (?, ?)",
      msgId,
      userId,
    );
  }

  hideMessage(msgId, userId) {
    this.run(
      "INSERT OR IGNORE INTO message_hidden (message_id, user_id) VALUES (?, ?)",
      msgId,
      userId,
    );
  }

  hasReaction(msgId, userId, emoji) {
    return Boolean(
      this.get(
        "SELECT 1 AS found FROM reactions WHERE message_id = ? AND user_id = ? AND emoji = ?",
        msgId,
        userId,
        emoji,
      ),
    );
  }

  addReaction(msgId, userId, emoji) {
    this.run(
      "INSERT OR IGNORE INTO reactions (message_id, user_id, emoji) VALUES (?, ?, ?)",
      msgId,
      userId,
      emoji,
    );
  }

  removeReaction(msgId, userId, emoji) {
    this.run(
      "DELETE FROM reactions WHERE message_id = ? AND user_id = ? AND emoji = ?",
      msgId,
      userId,
      emoji,
    );
  }

  insertComment(c) {
    this.run(
      "INSERT INTO comments (id, message_id, from_id, text, time) VALUES (?, ?, ?, ?, ?)",
      c.id,
      c.messageId,
      c.from,
      c.text,
      c.time,
    );
  }

  // Сообщения чата в том виде, в котором их получает клиент.
  // Учитываются очистка истории и скрытие сообщения у этого пользователя
  messagesFor(convId, userId) {
    const since = this.clearedAt(convId, userId);
    const rows = this.all(
      "SELECT * FROM messages WHERE conv_id = ? AND time > ?" +
        " AND id NOT IN (SELECT message_id FROM message_hidden WHERE user_id = ?)" +
        " ORDER BY time, rowid",
      convId,
      since,
      userId,
    );
    if (rows.length === 0) return [];

    const inConv = "(SELECT id FROM messages WHERE conv_id = ?)";

    const seen = new Map();
    this.all(
      "SELECT message_id, user_id FROM message_seen WHERE message_id IN " +
        inConv,
      convId,
    ).forEach((r) => {
      listOf(seen, r.message_id).push(r.user_id);
    });

    const reacts = new Map();
    this.all(
      "SELECT message_id, user_id, emoji FROM reactions WHERE message_id IN " +
        inConv +
        " ORDER BY rowid",
      convId,
    ).forEach((r) => {
      if (!reacts.has(r.message_id)) reacts.set(r.message_id, {});
      const bag = reacts.get(r.message_id);
      if (!bag[r.emoji]) bag[r.emoji] = [];
      bag[r.emoji].push(r.user_id);
    });

    const comments = new Map();
    this.all(
      "SELECT id, message_id, from_id, text, time FROM comments WHERE message_id IN " +
        inConv +
        " ORDER BY time, rowid",
      convId,
    ).forEach((r) => {
      listOf(comments, r.message_id).push({
        id: r.id,
        from: r.from_id,
        text: r.text,
        time: r.time,
      });
    });

    return rows.map((r) => {
      const msg = {
        id: r.id,
        from: r.from_id,
        text: r.text,
        time: r.time,
        seenBy: seen.has(r.id) ? seen.get(r.id) : [],
        reactions: reacts.has(r.id) ? reacts.get(r.id) : {},
        comments: comments.has(r.id) ? comments.get(r.id) : [],
      };
      if (r.edited === 1) msg.edited = true;
      if (r.reply_id)
        msg.replyTo = {
          id: r.reply_id,
          from: r.reply_from,
          text: r.reply_text,
        };
      if (r.fwd_from) msg.fwd = { from: r.fwd_from };
      return msg;
    });
  }

  // ---------- Журнал действий (только добавление) ----------
  // Каждая запись содержит хеш предыдущей, поэтому подмену или удаление видно
  audit(actor, action, target, details) {
    const last = this.get("SELECT hash FROM audit ORDER BY seq DESC LIMIT 1");
    const prev = last ? last.hash : "GENESIS";
    const time = Date.now();
    const body = JSON.stringify(details ? details : {});
    const hash = sha256(auditLine(prev, time, actor, action, target, body));
    this.run(
      "INSERT INTO audit (time, actor, action, target, details, prev_hash, hash) VALUES (?, ?, ?, ?, ?, ?, ?)",
      time,
      actor,
      action,
      target,
      body,
      prev,
      hash,
    );
  }

  // Проверка цепочки. Возвращает { ok: true } или номер первой испорченной записи
  verifyAudit() {
    let prev = "GENESIS";
    const rows = this.all("SELECT * FROM audit ORDER BY seq");
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      const hash = sha256(
        auditLine(prev, r.time, r.actor, r.action, r.target, r.details),
      );
      if (r.prev_hash !== prev || r.hash !== hash)
        return { ok: false, seq: r.seq };
      prev = r.hash;
    }
    return { ok: true, seq: 0 };
  }
}

// Открывает базу и создаёт схему при первом запуске
function openStore(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const raw = new DatabaseSync(file);
  raw.exec("PRAGMA foreign_keys = ON");
  raw.exec("PRAGMA busy_timeout = 5000");
  raw.exec("PRAGMA journal_mode = WAL");
  raw.exec("PRAGMA synchronous = NORMAL");

  const version = raw.prepare("PRAGMA user_version").get().user_version;
  if (version < SCHEMA_VERSION) {
    raw.exec("BEGIN IMMEDIATE");
    try {
      if (version === 0) raw.exec(SCHEMA);
      raw.exec("PRAGMA user_version = " + SCHEMA_VERSION);
      raw.exec("COMMIT");
    } catch (err) {
      raw.exec("ROLLBACK");
      throw err;
    }
  }
  return new Store(raw);
}

// Перенос одного сообщения из старого формата db.json
function importMessage(store, convId, m, defaultEmoji) {
  store.insertMessage({
    id: m.id,
    convId: convId,
    from: m.from,
    text: m.text,
    time: m.time,
    edited: m.edited === true,
    replyId: m.replyTo ? m.replyTo.id : null,
    replyFrom: m.replyTo ? m.replyTo.from : null,
    replyText: m.replyTo ? m.replyTo.text : null,
    fwdFrom: m.fwd ? m.fwd.from : null,
  });
  listArray(m.seenBy).forEach((uid) => store.markSeenOne(m.id, uid));
  // В старой версии лайки были списком. Превращаем их в реакцию по умолчанию
  listArray(m.likes).forEach((uid) =>
    store.addReaction(m.id, uid, defaultEmoji),
  );
  const reactions =
    m.reactions && typeof m.reactions === "object" ? m.reactions : {};
  Object.keys(reactions).forEach((emoji) => {
    listArray(reactions[emoji]).forEach((uid) =>
      store.addReaction(m.id, uid, emoji),
    );
  });
  listArray(m.comments).forEach((cm) => {
    store.insertComment({
      id: cm.id,
      messageId: m.id,
      from: cm.from,
      text: cm.text,
      time: cm.time,
    });
  });
  listArray(m.hiddenFor).forEach((uid) => store.hideMessage(m.id, uid));
}

// Однократный перенос из старого data/db.json. После успеха ставится метка,
// и файл больше не читается. Сам файл остаётся на месте как резервная копия
function importJson(store, file, defaultEmoji) {
  if (!fs.existsSync(file)) return false;
  if (store.getMeta("json_imported")) return false;
  if (store.count("users") > 0) return false;

  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  const now = Date.now();
  const kinds = ["private", "bot", "channel", "group"];

  store.tx(() => {
    listArray(data.users).forEach((u) => {
      store.insertUser({
        id: u.id,
        name: u.name,
        contact: u.contact,
        salt: u.salt,
        hash: u.hash,
        createdAt: u.createdAt ? u.createdAt : now,
        username: u.username ? u.username : null,
        bio: u.bio ? u.bio : "",
        birthday: u.birthday ? u.birthday : null,
        qrBg: u.qrBg ? u.qrBg : "sea",
        privacy: u.privacy ? u.privacy : {},
        avatarIds: listArray(u.avatarIds),
        music: listArray(u.music),
      });
      listArray(u.blocked).forEach((target) =>
        store.setBlock(u.id, target, true),
      );
    });

    listArray(data.convs).forEach((c) => {
      if (kinds.indexOf(c.kind) === -1) return;
      store.insertConv({
        id: c.id,
        kind: c.kind,
        ownerId: c.ownerId ? c.ownerId : null,
        name: c.name ? c.name : "",
        about: c.about ? c.about : "",
        avatarId: c.avatarId ? c.avatarId : null,
        bannerId: c.bannerId ? c.bannerId : null,
        pinnedId: null,
        createdAt: now,
      });

      const admins = listArray(c.admins);
      let members = listArray(c.members);
      if (members.length === 0 && c.kind === "private")
        members = c.id.slice(2).split("-");
      members.forEach((uid) =>
        store.addMember(c.id, uid, admins.indexOf(uid) !== -1),
      );

      listArray(c.messages).forEach((m) =>
        importMessage(store, c.id, m, defaultEmoji),
      );

      const cleared =
        c.clearedAt && typeof c.clearedAt === "object" ? c.clearedAt : {};
      Object.keys(cleared).forEach((uid) =>
        store.setCleared(c.id, uid, cleared[uid]),
      );

      // Закреп ставим после сообщений, чтобы ссылка на сообщение уже существовала
      if (c.pinnedId) store.updateConv(c.id, { pinned_id: c.pinnedId });
    });

    const sessions =
      data.sessions && typeof data.sessions === "object" ? data.sessions : {};
    Object.keys(sessions).forEach((hash) => {
      const s = sessions[hash];
      if (s && s.expires > now)
        store.createSession(hash, s.userId, now, s.expires, null, null);
    });

    store.setMeta("json_imported", new Date().toISOString());
  });
  return true;
}

module.exports = { openStore, importJson, SCHEMA_VERSION };
