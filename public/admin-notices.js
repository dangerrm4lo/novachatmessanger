// ============================================================
//  NovaControl: уведомления от бота NovaChat (admin-notices.js).
//  Раздел «Уведомления бота»: тип, текст, время работ и время отправки
//  по Москве. Можно отправить сразу или запланировать заранее.
//  Запланированное можно отменить до отправки. Право notifications.send.
//  Скрипт подключается после admin-plus.js.
// ============================================================

(() => {
  const TOKEN_KEY = "novachat-admin";
  let box = null;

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

  function labeled(title, control) {
    const wrap = el("label", "field");
    wrap.append(el("span", "", title), control);
    return wrap;
  }

  // Время показываем по Москве, как оно и отправляется
  function fmt(ts) {
    return new Date(ts).toLocaleString("ru-RU", {
      timeZone: "Europe/Moscow",
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function say(text, isError) {
    box.msg.textContent = text;
    box.msg.className = (isError ? "msg error" : "msg ok") + " mod-msg";
    box.msg.hidden = !text;
  }

  // Запрос с токеном админа. При 401 страница перезагружается и покажет вход
  async function call(method, url, body) {
    const headers = { "X-Admin-Token": sessionStorage.getItem(TOKEN_KEY) || "" };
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

  function statusTitle(row) {
    if (row.status === "scheduled") return "Ждёт отправки";
    if (row.status === "sent") return "Отправлено";
    return "Отменено";
  }

  function metaLine(row) {
    const parts = [];
    if (row.status === "scheduled") parts.push("отправка " + fmt(row.sendAt));
    if (row.status === "sent") parts.push("отправлено " + fmt(row.sentAt) + ", аккаунтов " + row.sentCount);
    if (row.windowStart) parts.push("работы с " + fmt(row.windowStart) + " до " + fmt(row.windowEnd));
    return parts.length ? parts.join(", ") + " по МСК" : "";
  }

  function renderList(rows) {
    const b = build();
    if (rows.length === 0) {
      b.list.replaceChildren(el("p", "muted", "Уведомлений пока не было."));
      return;
    }
    b.list.replaceChildren(
      ...rows.map((row) => {
        const card = el("article", "notice-card");
        const head = el("div", "notice-head");
        head.append(el("strong", "", row.kindTitle), el("span", "badge", statusTitle(row)));
        card.append(head, el("p", "notice-body", row.text), el("div", "muted small", metaLine(row)));
        if (row.status === "scheduled") card.append(button("Отменить", () => cancel(row)));
        return card;
      }),
    );
  }

  function cancel(row) {
    if (!window.confirm("Отменить уведомление? Его не получит ни один пользователь.")) return;
    call("POST", "/api/admin/notices/" + encodeURIComponent(row.id) + "/cancel", {})
      .then(() => {
        say("Уведомление отменено. Записано в журнал.", false);
        return load();
      })
      .catch((err) => say(err.message, true));
  }

  // Форма и список строятся один раз, потом обновляются
  function build() {
    if (box) return box;
    const kind = el("select", "field-input");
    const text = el("textarea", "notice-text");
    text.rows = 4;
    text.maxLength = 1500;
    text.placeholder = "Что произойдёт и что нужно знать пользователю";

    const start = el("input", "field-input");
    start.type = "datetime-local";
    const end = el("input", "field-input");
    end.type = "datetime-local";
    const sendAt = el("input", "field-input");
    sendAt.type = "datetime-local";

    const msg = el("p", "msg mod-msg");
    msg.hidden = true;
    const list = el("div", "notice-list");

    const submit = el("button", "primary", "Отправить");
    submit.type = "submit";
    const form = el("form", "notice-form");
    form.noValidate = true;
    form.append(
      labeled("Тип уведомления", kind),
      labeled("Текст", text),
      labeled("Работы начнутся, по МСК", start),
      labeled("Работы закончатся, по МСК", end),
      labeled("Время отправки, по МСК", sendAt),
      el("p", "muted small", "Пустое время отправки значит сейчас. Для работ и недоступности укажите начало и конец."),
      submit,
    );

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const payload = {
        kind: kind.value,
        text: text.value.trim(),
        windowStart: start.value || null,
        windowEnd: end.value || null,
        sendAt: sendAt.value || null,
      };
      const question = payload.sendAt
        ? "Запланировать уведомление всем пользователям на " + sendAt.value.replace("T", " ") + " по МСК?"
        : "Отправить уведомление всем пользователям сейчас?";
      if (!window.confirm(question)) return;
      submit.disabled = true;
      call("POST", "/api/admin/notices", payload)
        .then((res) => {
          say(
            res.sent
              ? "Уведомление отправлено всем пользователям. Записано в журнал."
              : "Уведомление запланировано. Записано в журнал.",
            false,
          );
          text.value = "";
          return load();
        })
        .catch((err) => say(err.message, true))
        .finally(() => {
          submit.disabled = false;
        });
    });

    const toolbar = el("div", "toolbar");
    toolbar.append(button("Обновить", () => load()));

    document.getElementById("secNotices").replaceChildren(
      el("h2", "", "Уведомления бота"),
      el(
        "p",
        "muted small",
        "Сообщения от NovaChat получают все аккаунты в чате бота. Каждая отправка и отмена пишутся в журнал.",
      ),
      msg,
      form,
      el("h3", "", "История"),
      toolbar,
      list,
    );

    box = { msg: msg, list: list, kind: kind };
    return box;
  }

  async function load() {
    const b = build();
    try {
      const data = await call("GET", "/api/admin/notices");
      if (b.kind.options.length === 0) {
        Object.keys(data.kinds).forEach((key) => {
          const opt = el("option", "", data.kinds[key]);
          opt.value = key;
          b.kind.append(opt);
        });
      }
      renderList(data.rows);
    } catch (err) {
      say(err.message, true);
    }
  }

  // Кнопка раздела видна только роли с правом notifications.send
  async function refreshNav() {
    try {
      const me = await call("GET", "/api/admin/me");
      const nav = document.getElementById("navNotices");
      if (nav) nav.hidden = me.perms.indexOf("notifications.send") === -1;
    } catch (err) {
      // Без сессии кнопка остаётся скрытой
    }
  }

  function showSection(name) {
    const section = document.getElementById("secNotices");
    if (section) section.hidden = name !== "notices";
    if (name === "notices") load();
  }

  document.querySelectorAll(".nav-item[data-section]").forEach((btn) => {
    btn.addEventListener("click", () => showSection(btn.dataset.section));
  });

  const panel = document.getElementById("panel");
  if (panel) {
    new MutationObserver(() => {
      if (!panel.hidden) refreshNav();
    }).observe(panel, { attributes: true, attributeFilter: ["hidden"] });
  }
})();