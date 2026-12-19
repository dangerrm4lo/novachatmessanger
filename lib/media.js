// ============================================================
//  NovaChat: хранение фото и музыки на сервере (lib/media.js).
//  Таблица media: id, владелец, тип файла, размер и сами байты.
//  Id случайный (24 символа hex), угадать чужой файл нельзя.
//  Отдаёт файлы server.js только вошедшим пользователям.
//  Таблица создаётся через CREATE TABLE IF NOT EXISTS,
//  версия схемы не меняется.
// ============================================================

// Типы, которые принимаем. Всё остальное, включая HTML, отклоняем
const MEDIA_MIME = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "audio/mpeg",
  "audio/ogg",
  "audio/wav",
  "audio/mp4",
];

function migrate(store) {
  store.db.exec(
    "CREATE TABLE IF NOT EXISTS media (" +
      "id TEXT PRIMARY KEY, " +
      "owner_id TEXT NOT NULL, " +
      "mime TEXT NOT NULL, " +
      "size INTEGER NOT NULL, " +
      "created_at INTEGER NOT NULL, " +
      "data BLOB NOT NULL" +
      "); " +
      "CREATE INDEX IF NOT EXISTS media_owner ON media (owner_id);",
  );
}

// Метаданные без байтов: владелец и тип
function meta(store, id) {
  const row = store.get(
    "SELECT id, owner_id, mime, size FROM media WHERE id = ?",
    id,
  );
  return row
    ? { id: row.id, ownerId: row.owner_id, mime: row.mime, size: row.size }
    : null;
}

// Тип и байты для отдачи
function read(store, id) {
  const row = store.get("SELECT mime, data FROM media WHERE id = ?", id);
  return row ? { mime: row.mime, data: row.data } : null;
}

// Сколько байт уже занято аккаунтом
function bytes(store, ownerId) {
  const row = store.get(
    "SELECT COALESCE(SUM(size), 0) AS total FROM media WHERE owner_id = ?",
    ownerId,
  );
  return row ? row.total : 0;
}

function insert(store, id, ownerId, mime, data, createdAt) {
  store.run(
    "INSERT INTO media (id, owner_id, mime, size, created_at, data) VALUES (?, ?, ?, ?, ?, ?)",
    id,
    ownerId,
    mime,
    data.length,
    createdAt,
    data,
  );
}

function remove(store, id) {
  store.run("DELETE FROM media WHERE id = ?", id);
}

module.exports = { MEDIA_MIME, migrate, meta, read, bytes, insert, remove };
