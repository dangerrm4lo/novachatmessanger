// ============================================================
//  NovaChat: тема по умолчанию (public/theme.js).
//  По умолчанию включена светлая тема. Тёмную пользователь выбирает
//  в настройках чатов. Один раз после обновления тема сбрасывается
//  на светлую у всех, дальше выбор пользователя не меняется.
//  Подключается в <head> до стилей, чтобы тема не мигала при загрузке.
//  Тема хранится в localStorage под ключом novachat-theme (см. app.js).
// ============================================================

(() => {
  const KEY = "novachat-theme";
  const FLAG = "novachat-theme-light-default";
  let theme = "light";
  try {
    if (localStorage.getItem(FLAG) !== "1") {
      localStorage.setItem(KEY, "light");
      localStorage.setItem(FLAG, "1");
    }
    theme = localStorage.getItem(KEY) === "dark" ? "dark" : "light";
  } catch (err) {
    // Хранилище недоступно: остаётся светлая тема
  }
  document.documentElement.dataset.theme = theme;
})();