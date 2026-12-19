// ============================================================
//  NovaControl: раздел «Жалобы» (public/admin-reports.js).
//  Очередь жалоб с фильтром по статусу, решение «принять» или «отклонить»
//  с комментарием. Текст сообщения открывается только с указанием причины
//  (право messages.view_reported). Каждое действие пишется в журнал.
//  admin.js вызывает window.NovaAdminReports.load() при открытии раздела.
// ============================================================

(() => {
  const TOKEN_KEY = "novachat-admin";

  const REASON_TITLES = {
    spam: "Спам или реклама",
    abuse: "Оскорбления или угрозы",
    fraud: "Мошенничество",
    impersonation: "Выдаёт себя за другого",
    violence: "Призывы к насилию",
    illegal: "Незаконный контент",
    child: "Материалы с участием детей",
    other: "Другое",
  };
  const SOURCE_TITLES = { app: "из приложения", web: "со страницы жалоб" };
  const TARGET_TITLES = {
    user: "пользователь",
    conv: "канал или группа",
    message: "сообщение",
    label: "указано вручную",
  };
  const STATUS_TITLES = {
    open: "Открыта",
    resolved: "Приняты меры",
    dismissed: "Отклонена",
    all: "Все",
  };

  let perms = [];
  let filter = "open";

  function root() {
    return document.getElementById("secReports");
  }

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function title(map, key) {
    return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : key;
  }

  function button(label, onClick, cls) {
    const btn = el("button", cls ? cls : "ghost", label);
    btn.type = "button";
    btn.addEventListener("click", onClick);
    return btn;
  }

  function formatDate(ts) {
    return new Date(ts).toLocaleString("ru-RU", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function can(perm) {
    return perms.indexOf(perm) !== -1;
  }

  // Запрос к серверу с токеном админа. При 401 страница перезагружается и покажет вход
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

  function note(text, isError) {
    const box = root() ? root().querySelector(".rep-msg") : null;
    if (!box) return;
    box.textContent = text;
    box.className = (isError ? "msg error" : "msg ok") + " rep-msg";
    box.hidden = !text;
  }

  // Каркас раздела создаётся один раз, список обновляется отдельно
  function build() {
    const toolbar = el("div", "toolbar");
    const select = el("select", "field-input");
    Object.keys(STATUS_TITLES).forEach((key) => {
      const opt = el("option", "", STATUS_TITLES[key]);
      opt.value = key;
      select.append(opt);
    });
    select.value = filter;
    select.addEventListener("change", () => {
      filter = select.value;
      load();
    });
    toolbar.append(
      select,
      button("Обновить", () => load()),
    );

    const msg = el("p", "msg rep-msg");
    msg.hidden = true;
    root().replaceChildren(
      el("h2", "", "Жалобы"),
      el(
        "p",
        "muted small",
        "Каждое решение и каждый просмотр текста записываются в журнал действий.",
      ),
      toolbar,
      msg,
      el("div", "rep-list"),
    );
  }

  // Текст сообщения показываем только после указания причины
  function viewText(report, slot) {
    const reason = window.prompt(
      "Причина просмотра текста: минимум 10 символов. Просмотр запишется в журнал.",
    );
    if (reason === null) return;
    if (reason.trim().length < 10) {
      note("Укажите причину от 10 символов", true);
      return;
    }
    call(
      "POST",
      "/api/admin/reports/" + encodeURIComponent(report.id) + "/message",
      { reason: reason.trim() },
    )
      .then((data) => {
        slot.replaceChildren(
          el("blockquote", "rep-quote", data.text),
          el("p", "muted small", "Просмотр записан в журнал."),
        );
      })
      .catch((err) => note(err.message, true));
  }

  // Решение с правилом: для подтверждённой жалобы правило обязательно, для отклонённой нет
  function decide(report, status) {
    const verb = status === "resolved" ? "Принять жалобу" : "Отклонить жалобу";
    window.NovaRules.ask({ title: verb, ruleOptional: status !== "resolved" })
      .then((pick) => {
        if (!pick) return undefined;
        return call(
          "POST",
          "/api/admin/reports/" + encodeURIComponent(report.id) + "/decide",
          {
            status: status,
            rule: pick.rule,
            resolution: pick.comment,
          },
        ).then(() => {
          note("Решение записано в журнал");
          load();
        });
      })
      .catch((err) => note(err.message, true));
  }

  function card(report) {
    const box = el("article", "rep-card");

    const head = el("div", "rep-head");
    head.append(
      el("span", "rep-reason-title", title(REASON_TITLES, report.reason)),
    );
    if (report.priority === 1)
      head.append(el("span", "badge rep-urgent", "срочно"));
    head.append(el("span", "muted small", formatDate(report.createdAt)));
    box.append(head);

    box.append(
      el(
        "div",
        "muted small",
        "Цель: " +
          title(TARGET_TITLES, report.targetType) +
          ", " +
          report.targetLabel +
          ", " +
          title(SOURCE_TITLES, report.source),
      ),
    );

    if (report.accused) {
      const handle = report.accused.username
        ? " @" + report.accused.username
        : "";
      const name = report.accused.name ? report.accused.name : "аккаунт удалён";
      box.append(el("div", "small", "На кого: " + name + handle));
    }
    if (report.reporter) {
      const reporterName = report.reporter.name
        ? report.reporter.name
        : "аккаунт удалён";
      box.append(el("div", "small", "Кто пожаловался: " + reporterName));
    }
    if (report.reporterContact)
      box.append(
        el("div", "small", "Контакт для ответа: " + report.reporterContact),
      );
    if (report.details) box.append(el("p", "rep-details-text", report.details));
    if (report.status !== "open") {
      const result = report.resolution ? ": " + report.resolution : "";
      box.append(
        el("div", "muted small", title(STATUS_TITLES, report.status) + result),
      );
    }

    const slot = el("div", "rep-slot");
    const actions = el("div", "rep-actions");
    if (report.hasSnapshot && can("messages.view_reported")) {
      actions.append(
        button("Показать текст сообщения", () => viewText(report, slot)),
      );
    }
    if (report.status === "open" && can("moderation.manage")) {
      actions.append(
        button("Принять", () => decide(report, "resolved"), "primary"),
        button("Отклонить", () => decide(report, "dismissed")),
      );
    }
    box.append(actions, slot);
    return box;
  }

  function render(rows) {
    const list = root().querySelector(".rep-list");
    list.replaceChildren();
    if (rows.length === 0) {
      list.append(el("p", "muted", "Жалоб по этому фильтру нет."));
      return;
    }
    rows.forEach((row) => list.append(card(row)));
  }

  async function loadPerms() {
    const me = await call("GET", "/api/admin/me");
    perms = me.perms;
  }

  async function load() {
    if (!root().querySelector(".rep-list")) build();
    note("", false);
    try {
      if (perms.length === 0) await loadPerms();
      const data = await call(
        "GET",
        "/api/admin/reports?status=" +
          encodeURIComponent(filter) +
          "&limit=200",
      );
      render(data.rows);
    } catch (err) {
      note(err.message, true);
    }
  }

  window.NovaAdminReports = { load: load };
})();
