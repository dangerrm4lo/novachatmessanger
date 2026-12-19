// ============================================================
//  NovaChat: уведомления от бота (lib/notices.js).
//  Администрация пишет уведомление о плановых работах, обновлении,
//  исправлении или временной недоступности. Его можно отправить сразу
//  или запланировать заранее, например за сутки до работ.
//  Планировщик в server.js проверяет очередь раз в 30 секунд и пишет
//  сообщение в чат бота каждому аккаунту. До отправки уведомление
//  можно отменить. Время вводится по Москве (МСК).
//  Таблица bot_notices создаётся через CREATE TABLE IF NOT EXISTS.
//  Создание, отправка и отмена пишутся в журнал действий.
// ============================================================

const crypto = require("node:crypto");
const admin = require("./admin");

const KINDS = {
  maintenance: "Плановые работы",
  update: "Обновление",
  fix: "Исправление ошибок",
  outage: "Временная недоступность",
};
const TEXT_MIN = 10;
const TEXT_MAX = 1500;
const AHEAD_MAX_MS = 60 * 24 * 60 * 60 * 1000; // не дальше 60 дней вперёд
const LATE_OK_MS = 60 * 1000; // допускаем минуту разницы при отправке сейчас
const MSK_OFFSET = "+03:00"; // Москва без перехода на летнее время

function migrate(store) {
  store.db.exec(
    "CREATE TABLE IF NOT EXISTS bot_notices (" +
    "id TEXT PRIMARY KEY, " +
    "kind TEXT NOT NULL, " +
    "text TEXT NOT NULL, " +
    "window_start INTEGER, " +
    "window_end INTEGER, " +
    "send_at INTEGER NOT NULL, " +
    "status TEXT NOT NULL, " +
    "created_by TEXT, " +
    "created_at INTEGER NOT NULL, " +
    "sent_at INTEGER, " +
    "sent_count INTEGER NOT NULL DEFAULT 0" +
    "); " +
    "CREATE INDEX IF NOT EXISTS bot_notices_queue ON bot_notices (status, send_at);",
  );
}

// Время для людей по Москве: «25 декабря, 02:00»
function moscow(ts) {
  return new Date(ts).toLocaleString("ru-RU", {
    timeZone: "Europe/Moscow",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// Текст, который получит пользователь в чате бота
function bodyText(n) {
  const lines = [KINDS[n.kind] + ". " + n.text];
  if (n.window_start !== null && n.window_end !== null) {
    lines.push("Когда: с " + moscow(n.window_start) + " до " + moscow(n.window_end) + " МСК.");
  } else if (n.window_start !== null) {
    lines.push("Когда: с " + moscow(n.window_start) + " МСК.");
  }
  return lines.join("\n\n");
}

// Строка из поля ввода «2026-12-25T02:00» считается московским временем
function parseMoscow(value) {
  if (value === undefined || value === null || value === "") return null;
  const text = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text)) throw new admin.AdminError(400, "Некорректное время");
  const ts = Date.parse(text + ":00" + MSK_OFFSET);
  if (Number.isNaN(ts)) throw new admin.AdminError(400, "Некорректное время");
  return ts;
}

// Текст уведомления: переносы строк сохраняем, управляющие символы убираем
function cleanText(value) {
  const text = value === undefined || value === null ? "" : String(value);
  return text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();
}

// Отправка одного уведомления всем аккаунтам: по сообщению в чат бота каждого
function deliver(store, notice, opts) {
  const now = Date.now();
  const text = bodyText(notice);
  const people = store.allUsers();
  people.forEach((u) => {
    store.insertMessage({
      id: crypto.randomBytes(8).toString("hex"),
      convId: opts.botConvFor(u.id),
      from: opts.botId,
      text: text,
      time: now,
      edited: false,
      replyId: null,
      replyFrom: null,
      replyText: null,
      fwdFrom: null,
    });
  });
  store.run(
    "UPDATE bot_notices SET status = 'sent', sent_at = ?, sent_count = ? WHERE id = ?",
    now,
    people.length,
    notice.id,
  );
  store.audit("bot", "bot.notice_send", notice.id, { kind: notice.kind, sent: people.length });
}

// Отправляет всё, что созрело. Вызывается планировщиком и сразу после создания «сейчас»
function runDue(store, opts) {
  const due = store.all(
    "SELECT * FROM bot_notices WHERE status = 'scheduled' AND send_at <= ? ORDER BY send_at",
    Date.now(),
  );
  due.forEach((notice) => deliver(store, notice, opts));
  return due.length;
}

// Создание уведомления. Если время отправки наступило, отправляем сразу
function create(store, actor, body, opts) {
  const kind = String(body.kind || "");
  if (!Object.prototype.hasOwnProperty.call(KINDS, kind)) {
    throw new admin.AdminError(400, "Выберите тип уведомления");
  }

  const text = cleanText(body.text);
  if (text.length < TEXT_MIN) throw new admin.AdminError(400, "Текст уведомления: от 10 символов");
  if (text.length > TEXT_MAX) throw new admin.AdminError(400, "Текст уведомления: не больше 1500 символов");

  const windowStart = parseMoscow(body.windowStart);
  const windowEnd = parseMoscow(body.windowEnd);
  if ((windowStart === null) !== (windowEnd === null)) {
    throw new admin.AdminError(400, "Укажите и начало, и конец работ");
  }
  if (windowStart !== null && windowEnd <= windowStart) {
    throw new admin.AdminError(400, "Конец работ должен быть позже начала");
  }
  const needsWindow = kind === "maintenance" || kind === "outage";
  if (needsWindow && windowStart === null) {
    throw new admin.AdminError(400, "Для работ и недоступности укажите время");
  }

  const now = Date.now();
  const requested = parseMoscow(body.sendAt);
  const sendAt = requested === null ? now : requested;
  if (sendAt < now - LATE_OK_MS) throw new admin.AdminError(400, "Время отправки уже прошло");
  if (sendAt > now + AHEAD_MAX_MS) throw new admin.AdminError(400, "Отправить можно не позже чем через 60 дней");
  if (windowStart !== null && sendAt > windowStart) {
    throw new admin.AdminError(400, "Отправить нужно до начала работ");
  }

  const id = crypto.randomBytes(8).toString("hex");
  store.run(
    "INSERT INTO bot_notices (id, kind, text, window_start, window_end, send_at, status, created_by, created_at) " +
    "VALUES (?, ?, ?, ?, ?, ?, 'scheduled', ?, ?)",
    id,
    kind,
    text,
    windowStart,
    windowEnd,
    sendAt,
    actor.user.id,
    now,
  );
  store.audit(actor.user.id, "bot.notice_create", id, { kind: kind, sendAt: sendAt });
  if (sendAt <= now) runDue(store, opts);
  return { ok: true, id: id, sent: sendAt <= now };
}

// Отмена: только пока уведомление ждёт отправки
function cancel(store, actor, id) {
  const row = store.get("SELECT status FROM bot_notices WHERE id = ?", id);
  if (!row) throw new admin.AdminError(404, "Уведомление не найдено");
  if (row.status !== "scheduled") throw new admin.AdminError(400, "Уже отправлено или отменено");
  store.run("UPDATE bot_notices SET status = 'cancelled' WHERE id = ?", id);
  store.audit(actor.user.id, "bot.notice_cancel", id, {});
  return { ok: true };
}

// Последние уведомления для NovaControl
function list(store, limit) {
  const max = Math.min(Math.max(Number(limit) || 50, 1), 200);
  return store.all("SELECT * FROM bot_notices ORDER BY created_at DESC LIMIT ?", max).map((r) => ({
    id: r.id,
    kind: r.kind,
    kindTitle: KINDS[r.kind],
    text: r.text,
    windowStart: r.window_start,
    windowEnd: r.window_end,
    sendAt: r.send_at,
    status: r.status,
    sentAt: r.sent_at,
    sentCount: r.sent_count,
    createdAt: r.created_at,
  }));
}

module.exports = { KINDS: KINDS, migrate: migrate, create: create, cancel: cancel, list: list, runDue: runDue };