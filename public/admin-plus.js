// ============================================================
//  NovaControl: NovaChat+ в карточке пользователя (admin-plus.js).
//  Блок внутри карточки в разделе «Пользователи»: статус подписки,
//  кнопки «3 дня», «7 дней», «30 дней», «Навсегда» и «Снять».
//  Кнопки видны только роли с правом nova.manage. Каждое действие
//  пишется в журнал. Вызывается из admin-moderation.js:
//  window.NovaAdminPlus.mount(контейнер, id пользователя).
// ============================================================

(() => {
  const TOKEN_KEY = "novachat-admin";
  const CHOICES = [
    { days: 3, label: "3 дня", ask: "на 3 дня" },
    { days: 7, label: "7 дней", ask: "на 7 дней" },
    { days: 30, label: "30 дней", ask: "на 30 дней" },
    { days: 0, label: "Навсегда", ask: "навсегда" },
  ];

  let permsCache = null;

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(label, onClick, cls) {
    const btn = el("button", cls ? cls : "ghost", label);
    btn.type = "button";
    btn.addEventListener("click", onClick);
    return btn;
  }

  function formatDate(ts) {
    return new Date(ts).toLocaleDateString("ru-RU", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  }

  // Запрос с токеном админа. При 401 страница перезагружается и покажет вход
  async function call(method, url, body) {
    const headers = {
      "X-Admin-Token": sessionStorage.getItem(TOKEN_KEY) || "",
    };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let res;
    try {
      res = await fetch(url, {
        method: method,
        headers: headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch (err) {
      throw new Error("Нет связи с сервером", { cause: err });
    }
    if (res.status === 401) {
      location.reload();
      throw new Error("Сессия закончилась. Войдите снова");
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ? data.error : "Ошибка сервера");
    return data;
  }

  // Права текущего администратора читаем один раз
  function getPerms() {
    if (!permsCache) {
      permsCache = call("GET", "/api/admin/me")
        .then((me) => me.perms)
        .catch((err) => {
          permsCache = null;
          throw err;
        });
    }
    return permsCache;
  }

  function statusText(plus) {
    if (plus.active && plus.until === null) return "Подписка активна навсегда.";
    if (plus.active)
      return "Подписка активна до " + formatDate(plus.until) + ".";
    if (plus.until !== null)
      return (
        "Подписка истекла " + formatDate(plus.until) + ". Можно выдать заново."
      );
    return "Подписки нет.";
  }

  function render(box, userId, plus, canManage, notice) {
    const nodes = [el("h3", "", "NovaChat+")];
    if (notice)
      nodes.push(
        el(
          "p",
          notice.error ? "msg error mod-msg" : "msg ok mod-msg",
          notice.text,
        ),
      );
    nodes.push(el("p", "muted small", statusText(plus)));

    if (canManage) {
      nodes.push(el("p", "muted small", "Выдать на срок:"));
      const row = el("div", "mod-btn-row");
      CHOICES.forEach((choice) => {
        row.append(button(choice.label, () => grant(box, userId, choice)));
      });
      if (plus.active || plus.until !== null) {
        row.append(button("Снять", () => revoke(box, userId)));
      }
      nodes.push(row);
    }
    box.replaceChildren(...nodes);
  }

  function load(box, userId, notice) {
    Promise.all([
      getPerms(),
      call("GET", "/api/admin/users/" + encodeURIComponent(userId) + "/plus"),
    ])
      .then((res) => {
        const canManage = res[0].indexOf("nova.manage") !== -1;
        render(box, userId, res[1].plus, canManage, notice);
      })
      .catch((err) =>
        box.replaceChildren(el("p", "msg error mod-msg", err.message)),
      );
  }

  function reload(box, userId, notice) {
    box.replaceChildren(el("p", "muted small", "Загружаем NovaChat+..."));
    load(box, userId, notice);
  }

  function grant(box, userId, choice) {
    if (!window.confirm("Выдать NovaChat+ " + choice.ask + "?")) return;
    call("POST", "/api/admin/users/" + encodeURIComponent(userId) + "/plus", {
      action: "grant",
      days: choice.days,
    })
      .then(() =>
        reload(box, userId, {
          text: "Выдано: NovaChat+ " + choice.ask + ". Записано в журнал.",
          error: false,
        }),
      )
      .catch((err) => reload(box, userId, { text: err.message, error: true }));
  }

  function revoke(box, userId) {
    if (!window.confirm("Снять NovaChat+ у пользователя?")) return;
    call("POST", "/api/admin/users/" + encodeURIComponent(userId) + "/plus", {
      action: "revoke",
    })
      .then(() =>
        reload(box, userId, {
          text: "Подписка снята. Записано в журнал.",
          error: false,
        }),
      )
      .catch((err) => reload(box, userId, { text: err.message, error: true }));
  }

  // Блок добавляется в конец карточки пользователя
  function mount(container, userId) {
    const box = el("div", "plus-box");
    container.append(box);
    box.append(el("p", "muted small", "Загружаем NovaChat+..."));
    load(box, userId, null);
  }

  window.NovaAdminPlus = { mount: mount };
})();
