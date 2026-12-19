// ============================================================
//  NovaChat: удаление аккаунта (account.js).
//  Окно с предупреждением и паролем. Сервер проверяет пароль и
//  условия удаления. После успеха здесь стираются локальные данные:
//  фото и музыка в IndexedDB, настройки анимаций и чатов, токен входа.
//  Тема и язык остаются: они не личные.
// ============================================================

(() => {
  const LOCAL_KEYS = [
    "novachat-animations",
    "novachat-chats",
    "novachat-scale",
  ];

  const TEXT_WARN =
    "Аккаунт и все ваши данные будут удалены без возможности восстановления: профиль, сообщения, реакции, комментарии, подписки, блокировки и фото в этом браузере.";
  const TEXT_CHATS = "Личные чаты с другими людьми удалятся и у собеседников.";
  const TEXT_LOG =
    "Записи журнала безопасности хранятся по срокам из Политики конфиденциальности. Если вы создатель канала или группы, сначала удалите их.";

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // Стираем то, что хранится в этом браузере
  function clearLocal() {
    LOCAL_KEYS.forEach((key) => localStorage.removeItem(key));
    sessionStorage.clear();
    try {
      indexedDB.deleteDatabase("novachat-media");
    } catch (err) {
      // IndexedDB недоступна: аккаунт на сервере уже удалён, фото остаются только здесь
    }
  }

  function finish() {
    clearLocal();
    NovaDB.clearToken();
    setTimeout(() => location.reload(), 300);
  }

  function openDelete() {
    if (!NovaAuth.currentUser()) return;

    const overlay = el("div", "overlay center");
    const form = el("form", "modal");
    form.noValidate = true;
    form.append(el("h2", "", "Удалить аккаунт"));
    form.append(el("p", "auth-hint", TEXT_WARN));
    form.append(el("p", "auth-hint", TEXT_CHATS));
    form.append(el("p", "auth-hint", TEXT_LOG));

    const label = el("label", "field");
    label.append(el("span", "", "Пароль для подтверждения"));
    const input = el("input");
    input.type = "password";
    input.autocomplete = "current-password";
    label.append(input);

    const error = el("p", "form-error hidden");
    const row = el("div", "btn-row");
    const cancel = el("button", "ghost-btn", "Отмена");
    cancel.type = "button";
    const confirm = el("button", "primary-btn danger-btn", "Удалить навсегда");
    confirm.type = "submit";
    row.append(cancel, confirm);
    form.append(label, error, row);

    cancel.addEventListener("click", () => overlay.remove());
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) overlay.remove();
    });

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      error.classList.add("hidden");
      if (!input.value) {
        error.textContent = "Введите пароль";
        error.classList.remove("hidden");
        return;
      }
      confirm.disabled = true;
      NovaDB.api("POST", "/api/me/delete", { password: input.value })
        .then(() => {
          overlay.remove();
          finish();
        })
        .catch((err) => {
          error.textContent = err.message;
          error.classList.remove("hidden");
          input.value = "";
          confirm.disabled = false;
        });
    });

    overlay.append(form);
    document.getElementById("app").append(overlay);
    input.focus();
  }

  window.NovaAccount = { openDelete: openDelete };
})();
