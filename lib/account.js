// ============================================================
//  NovaChat: удаление аккаунта (lib/account.js).
//  blocker() проверяет, можно ли удалить аккаунт.
//  deleteAccount() удаляет данные одной транзакцией.
//  Журнал действий не трогаем: остаётся запись user.delete без содержимого.
//  Личные чаты удаляются у обоих участников: собеседник
//  не сможет писать аккаунту, которого больше нет.
// ============================================================

// Что мешает удалить аккаунт. Возвращает текст для пользователя или null
function blocker(store, userId) {
  if (store.get("SELECT role FROM admin_roles WHERE user_id = ?", userId)) {
    return "Сначала снимите роль администратора в NovaControl";
  }
  const owned = store.get(
    "SELECT id FROM convs WHERE owner_id = ? AND kind IN ('channel', 'group') LIMIT 1",
    userId,
  );
  if (owned)
    return "Сначала удалите свой канал или группу: без создателя они не могут работать";
  return null;
}

// Удаляет аккаунт и связанные с ним данные
function deleteAccount(store, userId) {
  return store.tx(() => {
    const privateIds = store
      .all("SELECT id FROM convs WHERE kind = 'private'")
      .map((row) => row.id)
      .filter((id) => id.slice(2).split("-").indexOf(userId) !== -1);
    privateIds.forEach((id) => store.deleteConv(id));
    store.deleteConv("bot-" + userId);
    store.deleteConv("sec-" + userId);
    store.run("DELETE FROM security_devices WHERE user_id = ?", userId);

    const messages = store.get(
      "SELECT COUNT(*) AS n FROM messages WHERE from_id = ?",
      userId,
    ).n;
    store.run("DELETE FROM messages WHERE from_id = ?", userId);
    store.run("DELETE FROM comments WHERE from_id = ?", userId);
    store.run("DELETE FROM reactions WHERE user_id = ?", userId);
    store.run("DELETE FROM message_seen WHERE user_id = ?", userId);
    store.run("DELETE FROM message_hidden WHERE user_id = ?", userId);
    store.run(
      "UPDATE convs SET pinned_id = NULL WHERE pinned_id IS NOT NULL AND pinned_id NOT IN (SELECT id FROM messages)",
    );
    store.run("DELETE FROM members WHERE user_id = ?", userId);
    store.run("DELETE FROM cleared WHERE user_id = ?", userId);
    store.run(
      "DELETE FROM blocks WHERE user_id = ? OR blocked_id = ?",
      userId,
      userId,
    );
    store.run("DELETE FROM sessions WHERE user_id = ?", userId);
    store.run(
      "UPDATE reports SET snapshot = NULL, accused_id = NULL WHERE accused_id = ?",
      userId,
    );
    store.run(
      "UPDATE reports SET reporter_id = NULL, reporter_contact = NULL WHERE reporter_id = ?",
      userId,
    );
    store.run("DELETE FROM user_plus WHERE user_id = ?", userId);
    store.run("DELETE FROM users WHERE id = ?", userId);
    store.run("DELETE FROM media WHERE owner_id = ?", userId);

    const result = { privateChats: privateIds.length, messages: messages };
    store.audit(userId, "user.delete", userId, result);
    return result;
  });
}

module.exports = { blocker: blocker, deleteAccount: deleteAccount };
