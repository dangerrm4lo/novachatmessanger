// ============================================================
//  NovaControl: страница админки (admin.js).
//  Вход в два шага: пароль, затем код Google Authenticator.
//  При первой настройке показываются QR-код и ключ для ручного ввода.
//  Токен админ-сессии хранится в sessionStorage этой вкладки.
//  Права проверяет сервер на каждом запросе, здесь только показ.
//  Разделы: «Роли и права», «Журнал действий», «Жалобы» (жалобы в admin-reports.js).
//  Если какого-то элемента нет в admin.html, страница его пропускает.
// ============================================================

(() => {
  const TOKEN_KEY = "novachat-admin";
  const IDLE_MS = 30 * 60 * 1000; // как на сервере: без активности сессия закрывается
  const PING_MS = 5 * 60 * 1000; // раз в 5 минут продлеваем сессию на сервере

  const ROLE_TITLES = {
    founder: "Founder",
    owner: "Owner",
    administrator: "Administrator",
    senior_moderator: "Senior Moderator",
    moderator: "Moderator",
    support: "Support",
    developer: "Developer",
  };

  const ACTION_TITLES = {
    "auth.register": "Регистрация аккаунта",
    "auth.terms": "Согласие с Условиями",
    "auth.login": "Вход пользователя",
    "auth.login_fail": "Неудачный вход",
    "auth.logout": "Выход пользователя",
    "user.delete": "Аккаунт удалён",
    "admin.login": "Вход в NovaControl",
    "admin.login_fail": "Неудачный вход в NovaControl",
    "admin.totp_enable": "Включена 2FA",
    "admin.totp_fail": "Неверный код 2FA",
    "admin.logout": "Выход из NovaControl",
    "roles.founder_claim": "Назначен Founder",
    "roles.grant": "Выдана роль",
    "roles.revoke": "Снята роль",
    "user.block": "Пользователь заблокирован",
    "user.unblock": "Пользователь разблокирован",
    "conv.create": "Создан чат или канал",
    "conv.destroy": "Удалён чат или канал",
    "conv.member_remove": "Участник удалён",
    "conv.admin_add": "Назначен администратор канала",
    "conv.admin_remove": "Снят администратор канала",
    "bot.broadcast": "Рассылка от бота",
    "bot.notice_create": "Создано уведомление бота",
    "bot.notice_send": "Отправлено уведомление бота",
    "bot.notice_cancel": "Отменено уведомление бота",
    "report.create": "Создана жалоба",
    "report.view_message": "Открыт текст по жалобе",
    "report.decide": "Решение по жалобе",
    "nova.grant": "Выдан NovaChat+",
    "nova.revoke": "Снят NovaChat+",
    "security.notify": "Уведомление службы безопасности",
    "security.session_end": "Сеансы завершены пользователем",
  };

  const state = {
    token: "",
    me: null,
    role: "",
    perms: [],
    expiresAt: 0,
    pre: "",
  };

  let definitions = []; // описания ролей с сервера
  let actorRole = ""; // роль того, кто смотрит страницу
  let picked = null; // пользователь, выбранный для выдачи роли
  let idleTimer = 0;
  let clockTimer = 0;
  let lastPing = 0;

  // ---------- Помощники ----------
  const $ = (id) => document.getElementById(id);

  // Все обращения к элементам идут через эти функции: если элемента нет, страница не падает
  function setHidden(id, value) {
    const node = $(id);
    if (node) node.hidden = value;
  }

  function setText(id, text) {
    const node = $(id);
    if (node) node.textContent = text;
  }

  function setValue(id, value) {
    const node = $(id);
    if (node) node.value = value;
  }

  function getValue(id) {
    const node = $(id);
    return node ? node.value : "";
  }

  function on(id, type, fn) {
    const node = $(id);
    if (node) node.addEventListener(type, fn);
  }

  // Заменяет содержимое блока новыми узлами
  function put(id, ...nodes) {
    const node = $(id);
    if (node) node.replaceChildren(...nodes);
  }

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function titleOf(map, key) {
    return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : key;
  }

  function formatDate(ts) {
    return new Date(ts).toLocaleString("ru-RU", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  }

  function shortId(id) {
    if (!id) return "";
    return id.length > 10 ? id.slice(0, 8) + "…" : id;
  }

  // Ключ по группам по четыре символа, так его легче переписать вручную
  function groupSecret(text) {
    return String(text).replace(/(.{4})(?=.)/g, "$1 ");
  }

  function formatLeft(ms) {
    const total = Math.max(0, Math.floor(ms / 60000));
    return Math.floor(total / 60) + " ч " + (total % 60) + " мин";
  }

  function can(perm) {
    return state.perms.indexOf(perm) !== -1;
  }

  // Запрос к серверу. Токен админа уходит в заголовке X-Admin-Token
  async function api(method, url, body) {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (state.token) headers["X-Admin-Token"] = state.token;

    let res;
    try {
      res = await fetch(url, {
        method: method,
        headers: headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch (err) {
      throw new Error("Нет связи с сервером. Запущен ли node server.js?", {
        cause: err,
      });
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const error = new Error(data.error ? data.error : "Ошибка сервера");
      error.status = res.status;
      throw error;
    }
    return data;
  }

  // ---------- Экран входа ----------
  function loginError(text) {
    setText("loginError", text);
    setHidden("loginError", false);
  }

  function clearLoginError() {
    setHidden("loginError", true);
  }

  // Показывает один из шагов: password, setup или totp
  function showStep(step) {
    setHidden("stepPassword", step !== "password");
    setHidden("stepSetup", step !== "setup");
    setHidden("stepTotp", step !== "totp");
    setHidden("backBtn", step === "password");
    clearLoginError();
  }

  function clearQr() {
    setText("secretText", "");
    const img = $("qrImg");
    if (img) {
      img.hidden = true;
      img.removeAttribute("src");
    }
  }

  function resetLogin() {
    state.pre = "";
    clearQr();
    setValue("setupCode", "");
    setValue("totpCode", "");
    showStep("password");
  }

  // Если токен входа истёк (401), возвращаемся к паролю
  function failLogin(err) {
    if (err.status === 401) resetLogin();
    loginError(err.message);
  }

  // QR-код строим в браузере библиотекой qrcode-generator. Если её нет, остаётся ключ
  function drawQr(uri) {
    const img = $("qrImg");
    setHidden("qrFallback", true);
    if (img) img.hidden = true;
    if (typeof qrcode !== "function") {
      setHidden("qrFallback", false);
      return;
    }
    try {
      const qr = qrcode(0, "M");
      qr.addData(uri);
      qr.make();
      if (img) {
        img.src = qr.createDataURL(5, 0);
        img.hidden = false;
      }
    } catch (err) {
      setHidden("qrFallback", false);
    }
  }

  async function startSetup() {
    const res = await api("POST", "/api/admin/login/setup-start", {
      preToken: state.pre,
    });
    setText("secretText", groupSecret(res.secret));
    drawQr(res.uri);
    showStep("setup");
    const code = $("setupCode");
    if (code) code.focus();
  }

  // Шаг 1: пароль
  on("stepPassword", "submit", async (e) => {
    e.preventDefault();
    clearLoginError();
    const contact = getValue("contact").trim();
    const password = getValue("password");
    if (!contact || !password) {
      loginError("Введите email или телефон и пароль");
      return;
    }
    try {
      const res = await api("POST", "/api/admin/login/start", {
        contact: contact,
        password: password,
      });
      setValue("password", "");
      state.pre = res.preToken;
      if (res.stage === "setup") {
        await startSetup();
      } else {
        showStep("totp");
        const code = $("totpCode");
        if (code) code.focus();
      }
    } catch (err) {
      setValue("password", "");
      failLogin(err);
    }
  });

  // Шаг 2а: первая настройка 2FA
  on("stepSetup", "submit", async (e) => {
    e.preventDefault();
    clearLoginError();
    try {
      const res = await api("POST", "/api/admin/login/setup-confirm", {
        preToken: state.pre,
        code: getValue("setupCode"),
      });
      await finishLogin(res);
    } catch (err) {
      failLogin(err);
    }
  });

  // Шаг 2б: обычный код из приложения
  on("stepTotp", "submit", async (e) => {
    e.preventDefault();
    clearLoginError();
    try {
      const res = await api("POST", "/api/admin/login/totp", {
        preToken: state.pre,
        code: getValue("totpCode"),
      });
      await finishLogin(res);
    } catch (err) {
      failLogin(err);
    }
  });

  async function finishLogin(res) {
    state.token = res.token;
    state.expiresAt = res.expiresAt;
    sessionStorage.setItem(TOKEN_KEY, res.token);
    state.pre = "";
    clearQr();
    setValue("setupCode", "");
    setValue("totpCode", "");
    try {
      await loadMe();
      showPanel();
    } catch (err) {
      await leave(err.message);
    }
  }

  // ---------- Сессия ----------
  async function loadMe() {
    const me = await api("GET", "/api/admin/me");
    state.me = me.user;
    state.role = me.role;
    state.perms = me.perms;
    state.expiresAt = me.expiresAt;
  }

  function showLogin() {
    setHidden("panel", true);
    setHidden("login", false);
    resetLogin();
  }

  function showPanel() {
    setHidden("login", true);
    setHidden("panel", false);
    setText(
      "whoName",
      state.me.name + (state.me.username ? "  @" + state.me.username : ""),
    );
    setText("whoRole", titleOf(ROLE_TITLES, state.role));
    setHidden("navRoles", !can("roles.manage"));
    setHidden("navAudit", !can("audit.view"));
    setHidden("navReports", !can("moderation.manage"));

    lastPing = Date.now();
    clearInterval(clockTimer);
    clockTimer = setInterval(tick, 15000);
    tick();
    onActivity();

    if (can("roles.manage")) setSection("roles");
    else if (can("audit.view")) setSection("audit");
    else if (can("moderation.manage")) setSection("reports");
    else
      panelMsg("У вашей роли пока нет разделов. Обратитесь к Founder.", true);
  }

  // Сколько осталось до конца сессии
  function tick() {
    if (!state.token) return;
    const left = state.expiresAt - Date.now();
    if (left <= 0) {
      leave("Срок сессии истёк. Войдите снова");
      return;
    }
    setText("sessionLeft", "Сессия: ещё " + formatLeft(left));
  }

  // Любая активность продлевает таймер простоя. Раз в 5 минут делаем запрос,
  // чтобы сервер тоже видел активность
  function onActivity() {
    if (!state.token) return;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(
      () => leave("Вы долго не были активны. Войдите снова"),
      IDLE_MS,
    );
    if (Date.now() - lastPing > PING_MS) {
      lastPing = Date.now();
      loadMe().catch((err) => {
        if (err.status === 401) leave("Сессия закончилась. Войдите снова");
      });
    }
  }

  // Выход: сообщаем серверу, затем чистим вкладку
  async function leave(message) {
    if (state.token) {
      try {
        await api("POST", "/api/admin/logout", {});
      } catch (err) {
        // Сервер недоступен или сессия уже закрыта: всё равно выходим здесь
      }
    }
    state.token = "";
    state.me = null;
    state.role = "";
    state.perms = [];
    state.expiresAt = 0;
    picked = null;
    sessionStorage.removeItem(TOKEN_KEY);
    clearInterval(clockTimer);
    clearTimeout(idleTimer);
    showLogin();
    if (message) loginError(message);
  }

  // ---------- Панель: сообщения и разделы ----------
  function panelMsg(text, isError) {
    const node = $("panelMsg");
    if (!node) return;
    node.textContent = text;
    node.className = isError ? "msg error" : "msg ok";
    node.hidden = !text;
  }

  // Любое действие панели: ошибки показываем, а 401 возвращает к входу
  async function guarded(fn) {
    panelMsg("", false);
    try {
      await fn();
    } catch (err) {
      if (err.status === 401) {
        leave("Сессия закончилась. Войдите снова");
        return;
      }
      panelMsg(err.message, true);
    }
  }

  function setSection(name) {
    document.querySelectorAll(".nav-item[data-section]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.section === name);
    });
    setHidden("secRoles", name !== "roles");
    setHidden("secAudit", name !== "audit");
    setHidden("secReports", name !== "reports");
    if (name === "roles") guarded(loadRoles);
    if (name === "audit") guarded(loadAudit);
    if (name === "reports" && window.NovaAdminReports)
      window.NovaAdminReports.load();
  }

  // ---------- Роли и права ----------
  async function loadRoles() {
    const data = await api("GET", "/api/admin/roles");
    definitions = data.definitions;
    actorRole = data.actorRole;
    renderDefinitions();
    renderAssigned(data.assigned);
    renderGrantForm();
  }

  function rankOf(key) {
    const found = definitions.find((d) => d.key === key);
    return found ? found.rank : 0;
  }

  // Роли, которые можно выдать: ниже своей и не Founder
  function assignable() {
    const mine = rankOf(actorRole);
    return definitions.filter((d) => d.key !== "founder" && d.rank < mine);
  }

  function canRevoke(roleKey) {
    return roleKey !== "founder" && rankOf(roleKey) < rankOf(actorRole);
  }

  function renderDefinitions() {
    const grid = el("div", "defs");
    definitions.forEach((d) => {
      const card = el("div", "def");
      const head = el("div", "def-head");
      head.append(
        el("strong", "", d.title),
        el("span", "muted small", "ранг " + d.rank),
      );
      const perms = el("div", "perms");
      d.perms.forEach((p) => perms.append(el("span", "perm", p)));
      card.append(head, perms);
      grid.append(card);
    });
    put("rolesDefs", grid);
  }

  function grantedByText(grantedBy, rows) {
    if (!grantedBy) return "";
    if (grantedBy === "env") return "назначен автоматически";
    const who = rows.find((r) => r.userId === grantedBy);
    return "выдал: " + (who ? who.name : shortId(grantedBy));
  }

  function renderAssigned(rows) {
    const list = el("div");
    if (rows.length === 0)
      list.append(el("p", "muted", "Роли пока никому не выданы."));
    rows.forEach((r) => {
      const line = el("div", "row-line");
      const info = el("div", "who-cell");
      info.append(
        el("strong", "", r.name),
        el(
          "span",
          "muted small",
          r.username ? "@" + r.username : "без @username",
        ),
        el(
          "span",
          "muted small",
          titleOf(ROLE_TITLES, r.role) +
          ", " +
          formatDate(r.grantedAt) +
          ", " +
          grantedByText(r.grantedBy, rows),
        ),
      );
      line.append(info);

      if (canRevoke(r.role)) {
        const btn = el("button", "ghost", "Снять роль");
        btn.type = "button";
        btn.addEventListener("click", () => revokeRole(r));
        line.append(btn);
      } else if (r.role === "founder") {
        line.append(el("span", "muted small", "задаётся в .env"));
      }
      list.append(line);
    });
    put("rolesAssigned", list);
  }

  function revokeRole(row) {
    if (
      !window.confirm(
        "Снять роль «" +
        titleOf(ROLE_TITLES, row.role) +
        "» у " +
        row.name +
        "?",
      )
    )
      return;
    guarded(async () => {
      await api("POST", "/api/admin/roles", { userId: row.userId, role: null });
      panelMsg("Роль снята", false);
      await loadRoles();
    });
  }

  // Форма выдачи: сначала находим пользователя, потом выбираем роль
  function renderGrantForm() {
    picked = null;
    const options = assignable();
    if (options.length === 0) {
      put(
        "rolesGrant",
        el("p", "muted", "У вашей роли нет ролей ниже для выдачи."),
      );
      return;
    }
    const search = el("input", "field-input");
    search.type = "text";
    search.placeholder = "@username или имя";
    search.autocomplete = "off";
    const findBtn = el("button", "ghost", "Найти");
    findBtn.type = "button";
    const found = el("div", "found");
    const chosen = el("p", "muted small", "Пользователь не выбран");

    const select = el("select", "field-input");
    options.forEach((d) => {
      const opt = el("option", "", d.title);
      opt.value = d.key;
      select.append(opt);
    });
    const grantBtn = el("button", "primary", "Выдать роль");
    grantBtn.type = "button";

    function runSearch() {
      const q = search.value.trim();
      if (!q) {
        panelMsg("Введите @username или имя", true);
        return;
      }
      guarded(async () => {
        const data = await api(
          "GET",
          "/api/admin/users?q=" + encodeURIComponent(q),
        );
        found.replaceChildren();
        if (data.users.length === 0)
          found.append(el("p", "muted small", "Никого не найдено"));
        data.users.forEach((u) => {
          const label = u.name + (u.username ? "  @" + u.username : "");
          const item = el("button", "found-item", label);
          item.type = "button";
          item.addEventListener("click", () => {
            picked = u;
            chosen.textContent = "Выбран: " + label;
          });
          found.append(item);
        });
      });
    }

    findBtn.addEventListener("click", runSearch);
    search.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        runSearch();
      }
    });

    grantBtn.addEventListener("click", () => {
      if (!picked) {
        panelMsg("Сначала найдите и выберите пользователя", true);
        return;
      }
      const who = picked;
      const roleKey = select.value;
      const question =
        "Выдать роль «" +
        titleOf(ROLE_TITLES, roleKey) +
        "» пользователю " +
        who.name +
        "?";
      if (!window.confirm(question)) return;
      guarded(async () => {
        await api("POST", "/api/admin/roles", {
          userId: who.id,
          role: roleKey,
        });
        panelMsg("Роль выдана", false);
        await loadRoles();
      });
    });

    const row1 = el("div", "grant-row");
    row1.append(search, findBtn);
    const row2 = el("div", "grant-row");
    row2.append(select, grantBtn);
    put("rolesGrant", row1, found, chosen, row2);
  }

  // ---------- Журнал действий ----------
  function fillAuditFilter() {
    const select = $("auditAction");
    if (!select || select.options.length > 0) return;
    const all = el("option", "", "Все действия");
    all.value = "";
    select.append(all);
    Object.keys(ACTION_TITLES).forEach((key) => {
      const opt = el("option", "", ACTION_TITLES[key]);
      opt.value = key;
      select.append(opt);
    });
  }

  function detailsText(details) {
    const keys = Object.keys(
      details && typeof details === "object" ? details : {},
    );
    return keys.length ? JSON.stringify(details) : "";
  }

  function renderAudit(rows) {
    const list = el("div");
    if (rows.length === 0)
      list.append(el("p", "muted", "Записей по этому фильтру нет."));
    rows.forEach((r) => {
      const item = el("div", "log-row");

      const head = el("div", "log-head");
      head.append(
        el("span", "log-action", titleOf(ACTION_TITLES, r.action)),
        el("span", "muted small", formatDate(r.time)),
      );

      let who = "система";
      if (r.actorName)
        who = r.actorName + (r.actorUsername ? "  @" + r.actorUsername : "");
      else if (r.actor) who = "id " + shortId(r.actor);
      const meta = el(
        "div",
        "muted small",
        "Кто: " + who + (r.target ? ", объект: " + shortId(r.target) : ""),
      );

      const extra = detailsText(r.details);
      const foot = el(
        "div",
        "mono small muted",
        (extra ? extra + " ,  " : "") +
        "отпечаток " +
        String(r.hash).slice(0, 12),
      );

      item.append(head, meta, foot);
      list.append(item);
    });
    put("auditList", list);
  }
  async function loadAudit() {
    fillAuditFilter();
    const action = getValue("auditAction");
    let url = "/api/admin/audit?limit=200";
    if (action) url += "&action=" + encodeURIComponent(action);
    const data = await api("GET", url);

    const banner = $("chainBanner");
    if (banner) {
      banner.hidden = false;
      banner.className = data.chainOk ? "banner ok" : "banner bad";
      banner.textContent = data.chainOk
        ? "Цепочка журнала цела: ни одна запись не подменена и не удалена."
        : "Внимание: цепочка нарушена, начиная с записи №" +
        data.brokenAt +
        ". Журнал мог быть изменён.";
    }
    renderAudit(data.rows);
  }

  // ---------- Кнопки и события ----------
  document.querySelectorAll(".nav-item[data-section]").forEach((btn) => {
    btn.addEventListener("click", () => setSection(btn.dataset.section));
  });
  on("auditRefresh", "click", () => guarded(loadAudit));
  on("auditAction", "change", () => guarded(loadAudit));
  on("logoutBtn", "click", () => leave(""));
  on("backBtn", "click", () => resetLogin());

  ["click", "keydown", "mousemove", "touchstart"].forEach((name) => {
    document.addEventListener(name, onActivity, { passive: true });
  });

  // ---------- Запуск ----------
  // Если токен этой вкладки ещё действует, сразу открываем панель
  async function boot() {
    const saved = sessionStorage.getItem(TOKEN_KEY);
    if (saved) {
      state.token = saved;
      try {
        await loadMe();
        showPanel();
        return;
      } catch (err) {
        state.token = "";
        sessionStorage.removeItem(TOKEN_KEY);
      }
    }
    showLogin();
  }

  boot();
})();
