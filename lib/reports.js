// ============================================================
//  NovaChat: жалобы (lib/reports.js).
//  Таблица reports создаётся через CREATE TABLE IF NOT EXISTS,
//  версия схемы базы не меняется.
//  Жалобу отправляет вошедший пользователь из приложения или
//  любой человек со страницы /novachatreport (без входа).
//  Текст сообщения сохраняется в жалобе в момент подачи, поэтому
//  модератор увидит его, даже если сообщение удалят. Открыть текст
//  может только сотрудник с правом messages.view_reported, указав
//  причину; каждое открытие пишется в журнал действий.
//  Сроки: снимок текста удаляется через 90 дней после решения или
//  через 180 дней, если жалоба не рассмотрена. Закрытые жалобы
//  удаляются через год. IP-адреса в жалобах не сохраняются.
// ============================================================

const DAY_MS = 24 * 60 * 60 * 1000;

const REASONS = [
  "spam",
  "abuse",
  "fraud",
  "impersonation",
  "violence",
  "illegal",
  "child",
  "other",
];
const STATUSES = ["open", "resolved", "dismissed"];

// Срочные категории уходят в начало очереди
const URGENT = ["child", "violence"];

const BASE_SQL =
  "SELECT r.*, a.name AS accused_name, a.username AS accused_username, p.name AS reporter_name " +
  "FROM reports r " +
  "LEFT JOIN users a ON a.id = r.accused_id " +
  "LEFT JOIN users p ON p.id = r.reporter_id";

function migrate(store) {
  store.db.exec(
    "CREATE TABLE IF NOT EXISTS reports (" +
      "id TEXT PRIMARY KEY, " +
      "created_at INTEGER NOT NULL, " +
      "source TEXT NOT NULL, " +
      "reporter_id TEXT, " +
      "reporter_contact TEXT, " +
      "target_type TEXT NOT NULL, " +
      "target_id TEXT, " +
      "target_label TEXT NOT NULL, " +
      "accused_id TEXT, " +
      "reason TEXT NOT NULL, " +
      "details TEXT NOT NULL DEFAULT '', " +
      "snapshot TEXT, " +
      "status TEXT NOT NULL DEFAULT 'open', " +
      "priority INTEGER NOT NULL DEFAULT 0, " +
      "handled_by TEXT, " +
      "handled_at INTEGER, " +
      "resolution TEXT" +
      "); " +
      "CREATE INDEX IF NOT EXISTS reports_queue ON reports (status, priority, created_at); " +
      "CREATE INDEX IF NOT EXISTS reports_dupes ON reports (reporter_id, target_type, target_id);",
  );
}

// Проверка причины и подробностей. Возвращает текст ошибки или null
function checkReason(reason, details) {
  if (REASONS.indexOf(reason) === -1) return "Выберите причину жалобы";
  if (reason === "other" && String(details ? details : "").trim().length < 10) {
    return "Опишите причину подробнее: от 10 символов";
  }
  return null;
}

function priorityOf(reason) {
  return URGENT.indexOf(reason) !== -1 ? 1 : 0;
}

function create(store, row) {
  store.run(
    "INSERT INTO reports (id, created_at, source, reporter_id, reporter_contact, target_type, target_id, " +
      "target_label, accused_id, reason, details, snapshot, priority) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    row.id,
    Date.now(),
    row.source,
    row.reporterId,
    row.reporterContact,
    row.targetType,
    row.targetId,
    row.targetLabel,
    row.accusedId,
    row.reason,
    row.details,
    row.snapshot,
    row.priority,
  );
}

// Есть ли у этого пользователя уже открытая жалоба на тот же объект
function hasOpen(store, reporterId, targetType, targetId) {
  return Boolean(
    store.get(
      "SELECT 1 AS found FROM reports WHERE reporter_id = ? AND target_type = ? AND target_id = ? AND status = 'open'",
      reporterId,
      targetType,
      targetId,
    ),
  );
}

// Сколько жалоб отправил аккаунт с момента since
function countSince(store, reporterId, since) {
  return store.get(
    "SELECT COUNT(*) AS n FROM reports WHERE reporter_id = ? AND created_at >= ?",
    reporterId,
    since,
  ).n;
}

// Строка для клиента без текста сообщения. Текст отдаётся отдельно и только по причине
function view(r) {
  return {
    id: r.id,
    createdAt: r.created_at,
    source: r.source,
    targetType: r.target_type,
    targetLabel: r.target_label,
    reason: r.reason,
    details: r.details,
    status: r.status,
    priority: r.priority,
    reporter: r.reporter_id
      ? { id: r.reporter_id, name: r.reporter_name }
      : null,
    reporterContact: r.reporter_contact,
    accused: r.accused_id
      ? { id: r.accused_id, name: r.accused_name, username: r.accused_username }
      : null,
    hasSnapshot: r.snapshot !== null && r.snapshot !== undefined,
    handledBy: r.handled_by,
    handledAt: r.handled_at,
    resolution: r.resolution,
  };
}

// Очередь: сначала срочные, потом новые. status: open, resolved, dismissed или all
function list(store, status, limit) {
  const max = Math.min(Math.max(Number(limit) || 100, 1), 300);
  return store
    .all(
      BASE_SQL +
        " WHERE (? = 'all' OR r.status = ?) ORDER BY r.priority DESC, r.created_at DESC LIMIT ?",
      status,
      status,
      max,
    )
    .map(view);
}

function detail(store, id) {
  const row = store.get(BASE_SQL + " WHERE r.id = ?", id);
  return row ? view(row) : null;
}

// Текст сообщения из жалобы или null, если его нет
function snapshot(store, id) {
  const row = store.get("SELECT snapshot FROM reports WHERE id = ?", id);
  return row && row.snapshot !== null && row.snapshot !== undefined
    ? row.snapshot
    : null;
}

function decide(store, id, status, resolution, actorId) {
  return store.run(
    "UPDATE reports SET status = ?, resolution = ?, handled_by = ?, handled_at = ? WHERE id = ? AND status = 'open'",
    status,
    resolution,
    actorId,
    Date.now(),
    id,
  );
}

// Сроки хранения из политики конфиденциальности. Запускается при старте сервера
function cleanup(store) {
  const now = Date.now();
  store.run(
    "UPDATE reports SET snapshot = NULL WHERE snapshot IS NOT NULL AND status != 'open' AND handled_at < ?",
    now - 90 * DAY_MS,
  );
  store.run(
    "UPDATE reports SET snapshot = NULL WHERE snapshot IS NOT NULL AND status = 'open' AND created_at < ?",
    now - 180 * DAY_MS,
  );
  store.run(
    "DELETE FROM reports WHERE status != 'open' AND handled_at < ?",
    now - 365 * DAY_MS,
  );
}

module.exports = {
  REASONS: REASONS,
  STATUSES: STATUSES,
  migrate: migrate,
  checkReason: checkReason,
  priorityOf: priorityOf,
  create: create,
  hasOpen: hasOpen,
  countSince: countSince,
  list: list,
  detail: detail,
  snapshot: snapshot,
  decide: decide,
  cleanup: cleanup,
};
