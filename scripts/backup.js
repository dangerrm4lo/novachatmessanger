// ============================================================
//  NovaChat: резервная копия базы (scripts/backup.js).
//  Копия делается через VACUUM INTO, сервер останавливать не нужно.
//  Запуск: node scripts/backup.js (или npm run backup)
//  Копии лежат в data/backups/, папка data/ уже в .gitignore.
// ============================================================

const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const root = path.join(__dirname, "..");
const source = path.join(root, "data", "novachat.db");
const folder = path.join(root, "data", "backups");

if (!fs.existsSync(source)) {
  console.error("База не найдена: " + source);
  process.exit(1);
}

fs.mkdirSync(folder, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const target = path.join(folder, "novachat-" + stamp + ".db");

const db = new DatabaseSync(source);
db.exec("VACUUM INTO '" + target.replace(/'/g, "''") + "'");
db.close();
console.log("Копия сохранена: " + target);
