// ============================================================
//  NovaControl: разделы «Пользователи» и «Модерация» (admin-moderation.js).
//  «Пользователи»: поиск по ID, @username или имени, карточка аккаунта,
//  блокировка и заморозка (правило из каталога, срок, комментарий), снятие.
//  «Модерация»: все активные ограничения и снятие в один клик.
//  Окно выбора правила берётся из admin-rules.js (window.NovaRules).
//  Права проверяет сервер на каждом запросе, здесь только показ и кнопки.
//  Порядок скриптов в admin.html: admin.js, admin-rules.js,
//  admin-reports.js, admin-moderation.js.
// ============================================================

(() => {
  const TOKEN_KEY = "novachat-admin";
  const STATE_TITLES = {
    active: "Активен",
    banned: "Заблокирован",
    frozen: "Заморожен",
  };
  const ROLE_TITLES = {
    founder: "Founder",
    owner: "Owner",
    administrator: "Administrator",
    senior_moderator: "Senior Moderator",
    moderator: "Moderator",
    support: "Support",
    developer: "Developer",
  };

  let perms = [];
  let users = null; // элементы раздела «Пользователи», создаются при первом открытии
  let restrictions = null; // элементы раздела «Модерация»

  const $ = (id) => document.getElementById(id);

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function can(perm) {
    return perms.indexOf(perm) !== -1;
  }

  function setHidden(id, value) {
    const node = $(id);
    if (node) node.hidden = value;
  }

  function formatDate(ts) {
    return new Date(ts).toLocaleString("ru-RU", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function untilText(until) {
    return until === null ? "навсегда" : "до " + formatDate(until);
  }

  function roleTitle(key) {
    return Object.prototype.hasOwnProperty.call(ROLE_TITLES, key)
      ? ROLE_TITLES[key]
      : key;
  }

  function stateBadge(state) {
    const title = Object.prototype.hasOwnProperty.call(STATE_TITLES, state)
      ? STATE_TITLES[state]
      : state;
    return el("span", "badge st-" + state, title);
  }

  // Снежинка рядом с именем замороженного аккаунта
  function frostIcon() {
    const img = el("img", "frost-ico");
    img.src = "/snowflake.svg";
    img.alt = "";
    img.title = "Аккаунт заморожен";
    return img;
  }

  function button(label, onClick, cls) {
    const btn = el("button", cls ? cls : "ghost", label);
    btn.type = "button";
    btn.addEventListener("click", onClick);
    return btn;
  }

  // Сообщение внутри раздела
  function say(box, text, isError) {
    box.textContent = text;
    box.className = (isError ? "msg error" : "msg ok") + " mod-msg";
    box.hidden = !text;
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

  // ---------- Раздел «Пользователи» ----------
  function buildUsers() {
    if (users) return users;

    const query = el("input", "field-input");
    query.type = "text";
    query.placeholder = "ID, @username или имя";
    query.autocomplete = "off";
    query.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        search(query.value);
      }
    });
    const find = button("Найти", () => search(query.value), "primary");
    const toolbar = el("div", "toolbar");
    toolbar.append(query, find);

    const msg = el("p", "msg mod-msg");
    msg.hidden = true;
    const results = el("div", "mod-results");
    const card = el("div", "mod-card");

    $("secUsers").replaceChildren(
      el("h2", "", "Пользователи"),
      el(
        "p",
        "muted small",
        "Поиск по ID, @username или имени. Блокировка и заморозка пишутся в журнал, пользователь получает уведомление от службы безопасности.",
      ),
      toolbar,
      msg,
      results,
      card,
    );

    users = { query: query, msg: msg, results: results, card: card };
    return users;
  }

  async function search(raw) {
    const box = buildUsers();
    const q = String(raw).trim();
    box.results.replaceChildren();
    box.card.replaceChildren();
    if (!q) {
      say(box.msg, "Введите ID, @username или имя", true);
      return;
    }
    try {
      const data = await call(
        "GET",
        "/api/admin/users?q=" + encodeURIComponent(q),
      );
      say(box.msg, "", false);
      renderResults(data.users);
    } catch (err) {
      say(box.msg, err.message, true);
    }
  }

  function renderResults(rows) {
    const box = buildUsers();
    if (rows.length === 0) {
      box.results.replaceChildren(el("p", "muted", "Никого не найдено."));
      return;
    }
    box.results.replaceChildren(
      ...rows.map((row) => {
        const item = el("button", "found-item");
        item.type = "button";
        const head = el("span", "mod-row-head");
        head.append(el("strong", "", row.name));
        if (row.state === "frozen") head.append(frostIcon());
        if (row.username)
          head.append(el("span", "muted small", "@" + row.username));
        head.append(stateBadge(row.state));
        const meta = el(
          "span",
          "muted small",
          (row.role ? roleTitle(row.role) + ", " : "") + "ID " + row.id,
        );
        item.append(head, meta);
        item.addEventListener("click", () => openCard(row.id));
        return item;
      }),
    );
  }

  async function openCard(id) {
    const box = buildUsers();
    box.card.replaceChildren(el("p", "muted", "Загружаем..."));
    try {
      const data = await call(
        "GET",
        "/api/admin/users/" + encodeURIComponent(id),
      );
      renderCard(data.user);
    } catch (err) {
      box.card.replaceChildren();
      say(box.msg, err.message, true);
    }
  }

  function renderCard(u) {
    const box = buildUsers();

    const name = el("div", "mod-name");
    name.append(el("strong", "", u.name));
    if (u.state === "frozen") name.append(frostIcon());
    if (u.username) name.append(el("span", "muted", "@" + u.username));

    const status = el("div", "mod-status");
    status.append(stateBadge(u.state));
    if (u.role)
      status.append(el("span", "badge", "роль: " + roleTitle(u.role)));

    const meta = el(
      "div",
      "muted small",
      "ID " +
        u.id +
        ", аккаунт создан " +
        formatDate(u.createdAt) +
        ", активных сеансов: " +
        u.sessions,
    );

    const nodes = [name, status, meta];
    if (u.state !== "active") {
      nodes.push(
        el(
          "p",
          "mod-reason",
          "Причина: " + u.reason + ". Срок: " + untilText(u.until) + ".",
        ),
      );
    }
    nodes.push(actionsFor(u));
    box.card.replaceChildren(...nodes);
    if (window.NovaAdminPlus) window.NovaAdminPlus.mount(box.card, u.id);
  }

  // Кнопки зависят от состояния аккаунта и от прав роли
  function actionsFor(u) {
    const wrap = el("div", "mod-actions");

    if (u.state === "banned") {
      if (can("users.block")) {
        wrap.append(
          button(
            "Снять блокировку",
            () =>
              liftAction(u, "unban", buildUsers().msg, () => openCard(u.id)),
            "primary",
          ),
        );
      } else {
        wrap.append(
          el(
            "p",
            "muted small",
            "Снять блокировку может роль с правом users.block.",
          ),
        );
      }
      return wrap;
    }

    if (u.state === "frozen") {
      if (can("moderation.manage")) {
        wrap.append(
          button(
            "Снять заморозку",
            () =>
              liftAction(u, "unfreeze", buildUsers().msg, () => openCard(u.id)),
            "primary",
          ),
        );
      } else {
        wrap.append(
          el(
            "p",
            "muted small",
            "Снять заморозку может роль с правом moderation.manage.",
          ),
        );
      }
      return wrap;
    }

    if (!can("users.block") && !can("moderation.manage")) {
      wrap.append(
        el(
          "p",
          "muted small",
          "У вашей роли нет прав на блокировку и заморозку.",
        ),
      );
      return wrap;
    }

    const buttons = el("div", "mod-btn-row");
    if (can("moderation.manage"))
      buttons.append(button("Заморозить", () => restrict(u, "freeze")));
    if (can("users.block"))
      buttons.append(
        button("Заблокировать", () => restrict(u, "ban"), "primary danger"),
      );
    wrap.append(buttons);
    return wrap;
  }

  // Окно выбора правила и срока, затем запрос на сервер
  function restrict(u, action) {
    const box = buildUsers();
    if (!window.NovaRules) {
      say(box.msg, "Окно выбора правила не загружено. Обновите страницу", true);
      return;
    }
    const verb = action === "ban" ? "Заблокировать" : "Заморозить";
    window.NovaRules.ask({ title: verb + " " + u.name, days: true })
      .then((pick) => {
        if (!pick) return undefined;
        return call(
          "POST",
          "/api/admin/users/" + encodeURIComponent(u.id) + "/restrict",
          {
            action: action,
            rule: pick.rule,
            reason: pick.comment,
            days: pick.days,
          },
        ).then(() => {
          say(box.msg, "Записано в журнал. Пользователь уведомлён.");
          return openCard(u.id);
        });
      })
      .catch((err) => say(box.msg, err.message, true));
  }

  // Снятие блокировки или заморозки. done вызывается после успеха и обновляет вид
  function liftAction(target, action, msgBox, done) {
    const question =
      action === "unban"
        ? "Снять блокировку с " + target.name + "?"
        : "Снять заморозку с " + target.name + "?";
    if (!window.confirm(question)) return;

    call(
      "POST",
      "/api/admin/users/" + encodeURIComponent(target.id) + "/restrict",
      { action: action },
    )
      .then(() => done())
      .then(() =>
        say(msgBox, "Снято. Записано в журнал, пользователь уведомлён."),
      )
      .catch((err) => say(msgBox, err.message, true));
  }

  // ---------- Раздел «Модерация» ----------
  function buildRestrictions() {
    if (restrictions) return restrictions;

    const msg = el("p", "msg mod-msg");
    msg.hidden = true;
    const list = el("div", "mod-list");
    const toolbar = el("div", "toolbar");
    toolbar.append(button("Обновить", () => loadRestrictions()));

    $("secRestrictions").replaceChildren(
      el("h2", "", "Модерация"),
      el(
        "p",
        "muted small",
        "Все активные блокировки и заморозки. Истёкшие снимаются сами. Каждое действие пишется в журнал.",
      ),
      toolbar,
      msg,
      list,
    );

    restrictions = { msg: msg, list: list };
    return restrictions;
  }

  async function loadRestrictions() {
    const box = buildRestrictions();
    try {
      const data = await call("GET", "/api/admin/restrictions");
      say(box.msg, "", false);
      renderRestrictions(data.rows);
    } catch (err) {
      say(box.msg, err.message, true);
    }
  }

  function renderRestrictions(rows) {
    const box = buildRestrictions();
    if (rows.length === 0) {
      box.list.replaceChildren(el("p", "muted", "Активных ограничений нет."));
      return;
    }
    box.list.replaceChildren(
      ...rows.map((row) => {
        const line = el("div", "log-row mod-line");

        const head = el("div", "mod-row-head");
        head.append(el("strong", "", row.name));
        if (row.state === "frozen") head.append(frostIcon());
        if (row.username)
          head.append(el("span", "muted small", "@" + row.username));
        head.append(stateBadge(row.state));

        const info = el(
          "div",
          "muted small",
          "Причина: " +
            row.reason +
            ", срок " +
            untilText(row.until) +
            ", с " +
            formatDate(row.setAt),
        );

        const actions = el("div", "mod-btn-row");
        actions.append(button("Открыть", () => openFromList(row.userId)));
        const isBan = row.state === "banned";
        const canLift = isBan ? can("users.block") : can("moderation.manage");
        if (canLift) {
          const action = isBan ? "unban" : "unfreeze";
          actions.append(
            button("Снять", () =>
              liftAction(
                { id: row.userId, name: row.name },
                action,
                box.msg,
                loadRestrictions,
              ),
            ),
          );
        }

        line.append(head, info, actions);
        return line;
      }),
    );
  }

  // Переход из раздела «Модерация» в карточку пользователя
  function goTo(name) {
    const btn = document.querySelector(
      '.nav-item[data-section="' + name + '"]',
    );
    if (btn) btn.click();
  }

  function openFromList(id) {
    goTo("users");
    openCard(id);
  }

  // ---------- Переключение разделов ----------
  // admin.js переключает свои разделы и подсвечивает кнопку. Здесь показываем наши
  function showSection(name) {
    setHidden("secUsers", name !== "users");
    setHidden("secRestrictions", name !== "restrictions");
    if (name === "users") buildUsers();
    if (name === "restrictions") loadRestrictions();
  }

  document.querySelectorAll(".nav-item[data-section]").forEach((btn) => {
    btn.addEventListener("click", () => showSection(btn.dataset.section));
  });

  // ---------- Права и показ кнопок меню ----------
  async function refreshPerms() {
    try {
      const me = await call("GET", "/api/admin/me");
      perms = me.perms;
    } catch (err) {
      perms = [];
    }
    setHidden("navUsers", !can("users.view"));
    setHidden("navRestrictions", !can("moderation.manage"));
  }

  function resetViews() {
    if (!users) return;
    users.query.value = "";
    users.results.replaceChildren();
    users.card.replaceChildren();
    say(users.msg, "");
  }

  // Когда панель открывается (вход или восстановление сессии), сбрасываем наши разделы и читаем права
  const panel = $("panel");
  if (panel) {
    new MutationObserver(() => {
      if (panel.hidden) return;
      resetViews();
      showSection("");
      refreshPerms();
    }).observe(panel, { attributes: true, attributeFilter: ["hidden"] });
  }
})();
