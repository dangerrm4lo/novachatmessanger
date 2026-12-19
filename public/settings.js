// ============================================================
//  NovaChat: настройки (settings.js).
//  ПК: список под кнопкой ☰. Телефон: экран в стиле Telegram:
//  карточка профиля вверху, пункты в скруглённых группах.
//  Каждый пункт открывает свой экран. Язык переключается здесь (i18n.js).
//  Подключается после chatsettings, animations, privacy, support,
//  account, reports и security.
// ============================================================

(() => {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const DESKTOP = window.matchMedia("(min-width: 680px)");
  const PHOTO_BG = "linear-gradient(135deg, #4db6ac, #00796b)";
  const T = (key) => window.NovaI18n.t(key);

  // Масштаб интерфейса убран: чистим сохранённое значение
  localStorage.removeItem("novachat-scale");
  document.documentElement.style.zoom = "";

  const $ = (id) => document.getElementById(id);
  const app = $("app");
  const menu = $("menu");
  const logoutBtn = $("logoutBtn");
  const openProfileBtn = $("openProfileBtn");

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function icon(name, cls) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", cls ? cls : "icon");
    svg.setAttribute("aria-hidden", "true");
    const use = document.createElementNS(SVG_NS, "use");
    use.setAttribute("href", "#i-" + name);
    svg.append(use);
    return svg;
  }

  function initials(name) {
    return String(name)
      .split(" ")
      .slice(0, 2)
      .map((w) => w[0])
      .join("")
      .toUpperCase();
  }

  // Всплывающее сообщение
  const toastEl = el("div", "toast");
  app.append(toastEl);
  let toastTimer = 0;

  function toast(text) {
    toastEl.textContent = text;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 1800);
  }

  function soon() {
    toast(T("settings.toast.soon"));
  }

  // Нижнее меню выбора
  function pick(title, items) {
    const overlay = el("div", "overlay");
    const sheet = el("div", "sheet");
    sheet.append(el("p", "sheet-title", title));
    items.forEach((item) => {
      const btn = el("button", "sheet-item");
      btn.type = "button";
      btn.append(el("span", "", item.label));
      if (item.active) btn.append(icon("check", "icon small check"));
      btn.addEventListener("click", () => {
        overlay.remove();
        item.run();
      });
      sheet.append(btn);
    });
    const cancel = el("button", "sheet-item cancel", T("common.cancel"));
    cancel.type = "button";
    cancel.addEventListener("click", () => overlay.remove());
    sheet.append(cancel);
    overlay.append(sheet);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) overlay.remove();
    });
    app.append(overlay);
  }

  // Язык
  function languageName() {
    return window.NovaI18n.lang() === "en" ? "English" : "Русский";
  }

  // Страница перезагружается, чтобы применились все надписи. Вход сохраняется
  function chooseLanguage(lang) {
    if (lang === window.NovaI18n.lang()) return;
    window.NovaI18n.set(lang);
    location.reload();
  }

  function openLanguage() {
    const current = window.NovaI18n.lang();
    pick(T("lang.title"), [
      {
        label: "Русский",
        active: current === "ru",
        run: () => chooseLanguage("ru"),
      },
      {
        label: "English",
        active: current === "en",
        run: () => chooseLanguage("en"),
      },
    ]);
  }

  // Переходы к экранам
  function openAccount() {
    closePanel();
    openProfileBtn.click();
  }

  function openChats() {
    window.NovaChatSettings.open();
  }

  function openAnimations() {
    window.NovaAnimations.open();
  }

  function openPrivacy() {
    window.NovaPrivacy.open();
  }

  function openDevices() {
    window.NovaSecurity.openDevices();
  }

  function signOut() {
    logoutBtn.click();
  }

  // Пункты настроек. label и sub: ключи перевода или русский текст
  const GROUPS = [
    {
      items: [
        {
          label: "settings.account",
          sub: "settings.account.sub",
          icon: "user",
          tile: "#3b9ee8",
          run: openAccount,
        },
        {
          label: "settings.chats",
          sub: "settings.chats.sub",
          icon: "comment",
          tile: "#f5a33b",
          run: openChats,
        },
        {
          label: "settings.animations",
          sub: "settings.animations.sub",
          icon: "anim-sparkle",
          tile: "#e8a33b",
          run: openAnimations,
        },
        {
          label: "settings.privacy",
          sub: "settings.privacy.sub",
          icon: "lock",
          tile: "#4cc26b",
          run: openPrivacy,
        },
        {
          label: "settings.notifications",
          sub: "settings.notifications.sub",
          icon: "bell",
          tile: "#ef5b5b",
          run: soon,
        },
        {
          label: "settings.data",
          sub: "settings.data.sub",
          icon: "data",
          tile: "#4d7ff0",
          phoneOnly: true,
          run: soon,
        },
        {
          label: "settings.folders",
          sub: "settings.folders.sub",
          icon: "folder",
          tile: "#3aa5e8",
          run: soon,
        },
        {
          label: "settings.devices",
          sub: "settings.devices.sub",
          icon: "laptop",
          tile: "#2fb3c4",
          run: openDevices,
        },
        {
          label: "settings.power",
          sub: "settings.power.sub",
          icon: "battery",
          tile: "#f08a3c",
          phoneOnly: true,
          run: soon,
        },
        {
          label: "settings.advanced",
          icon: "sliders",
          tile: "#8a95a3",
          pcOnly: true,
          run: soon,
        },
        {
          label: "settings.speakers",
          icon: "speaker",
          tile: "#8a95a3",
          pcOnly: true,
          run: soon,
        },
        {
          label: "settings.language",
          icon: "globe",
          tile: "#a174e6",
          value: languageName,
          run: openLanguage,
        },
      ],
    },
    {
      items: [
        {
          label: "settings.plus",
          icon: "star",
          tile: "#8e6cf0",
          run: () => window.NovaPlus.open(),
        },
        { label: "settings.stars", icon: "star", tile: "#f5a623", run: soon },
        { label: "settings.gift", icon: "gift", tile: "#ff8a3d", run: soon },
      ],
    },
    {
      title: "settings.help",
      items: [
        {
          label: "settings.ask",
          icon: "ask",
          tile: "#f5a33b",
          run: () => window.NovaSupport.open("other"),
        },
        {
          label: "settings.faq",
          icon: "help",
          tile: "#3a9de6",
          run: () => window.NovaSupport.openFaq(),
        },
        {
          label: "settings.features",
          icon: "bulb",
          tile: "#a86ce8",
          phoneOnly: true,
          run: soon,
        },
        {
          label: "settings.policy",
          icon: "shield",
          tile: "#4caf50",
          run: () => window.open("/privacy", "_blank"),
        },
        {
          label: "Условия использования",
          icon: "shield",
          tile: "#8a95a3",
          run: () => window.open("/terms", "_blank"),
        },
        {
          label: "Правила NovaChat",
          icon: "shield",
          tile: "#4caf50",
          run: () => window.open("/rules", "_blank"),
        },
      ],
    },
    {
      title: "Поддержка",
      items: [
        {
          label: "Связаться с поддержкой",
          sub: "supportnovachat@gmail.com",
          icon: "ask",
          tile: "#3a9de6",
          run: () => window.NovaSupport.open("other"),
        },
        {
          label: "Забыл пароль",
          icon: "lock",
          tile: "#4d7ff0",
          run: () => window.NovaSupport.open("password"),
        },
        {
          label: "Взломали аккаунт",
          icon: "shield",
          tile: "#ef5b5b",
          run: () => window.NovaSupport.open("hacked"),
        },
        {
          label: "Пожаловаться на нарушение",
          icon: "rep-flag",
          tile: "#f5a33b",
          run: () => window.open("/novachatreport", "_blank"),
        },
      ],
    },
    {
      items: [
        {
          label: "settings.delete",
          icon: "trash",
          tile: "#ef5b5b",
          danger: true,
          run: () => window.NovaAccount.openDelete(),
        },
        {
          label: "settings.logout",
          icon: "logout",
          tile: "#ef5b5b",
          danger: true,
          run: signOut,
        },
      ],
    },
  ];

  function visible(item, pc) {
    if (item.pcOnly && !pc) return false;
    if (item.phoneOnly && pc) return false;
    return true;
  }

  // Строка пункта. На телефоне значение показываем под названием, на ПК справа
  function buildRow(item, pc) {
    const btn = el("button", item.danger ? "srow danger" : "srow");
    btn.type = "button";

    const tile = el("span", "stile");
    tile.style.setProperty("--tile", item.tile);
    tile.append(icon(item.icon));

    const value = typeof item.value === "function" ? item.value() : "";
    const text = el("span", "stext");
    text.append(el("span", "stitle", T(item.label)));
    const sub = item.sub ? T(item.sub) : value;
    if (sub && !pc) text.append(el("span", "ssub", sub));

    btn.append(tile, text);
    if (value && pc) btn.append(el("span", "svalue", value));
    btn.addEventListener("click", item.run);
    return btn;
  }

  // Карточка профиля вверху настроек (только телефон), как в Telegram
  // Карточка профиля вверху настроек (только телефон), как в Telegram
  function profileCard() {
    const me = NovaDB.state().me;
    if (!me) return null;

    const card = el("button", "sprofile");
    card.type = "button";

    const wrap = el("span", "sprofile-wrap");
    const avatar = el("span", "sprofile-avatar", initials(me.name));
    // Фон задаём только через backgroundImage: сокращённое свойство background сбрасывает размер фото
    avatar.style.backgroundImage = PHOTO_BG;
    const cam = el("span", "sprofile-cam");
    cam.append(icon("camera", "icon small"));
    wrap.append(avatar, cam);

    NovaDB.photoUrl(me)
      .then((url) => {
        if (!url) return;
        avatar.textContent = "";
        avatar.style.backgroundImage = 'url("' + url + '")';
      })
      .catch(() => { });

    const text = el("span", "sprofile-text");
    text.append(el("span", "sprofile-name", me.name));
    const parts = [me.contact ? me.contact.value : "", me.username ? "@" + me.username : ""].filter(Boolean);
    text.append(el("span", "sprofile-sub", parts.join(", ")));

    card.append(wrap, text);
    card.addEventListener("click", openAccount);
    return card;
  }

  // Версия и сборка с сервера (/api/version)
  let about = null;

  function aboutRow() {
    const text = about
      ? "NovaChat " +
      about.version +
      ", " +
      T("settings.build") +
      " " +
      about.build
      : T("settings.version");
    const box = el("button", "sversion sabout", text);
    box.type = "button";
    box.addEventListener("click", () => {
      if (about)
        toast(
          about.node +
          ", " +
          T("settings.started") +
          " " +
          new Date(about.startedAt).toLocaleString(),
        );
    });
    return box;
  }

  function loadAbout() {
    fetch("/api/version")
      .then((res) => res.json())
      .then((data) => {
        if (!data.ok) return;
        about = data;
        renderBody();
      })
      .catch(() => { });
  }

  // Экран настроек
  const panel = el("section", "settings hidden");
  const head = el("header", "settings-head");
  const backBtn = el("button", "ptop-btn");
  backBtn.type = "button";
  backBtn.title = T("common.back");
  backBtn.append(icon("back"));
  const titleEl = el("h2", "", T("settings.title"));
  const searchBtn = el("button", "ptop-btn");
  searchBtn.type = "button";
  searchBtn.title = T("common.search");
  searchBtn.append(icon("search"));
  const moreBtn = el("button", "ptop-btn");
  moreBtn.type = "button";
  moreBtn.title = T("common.more");
  moreBtn.append(icon("more"));
  head.append(backBtn, titleEl, searchBtn, moreBtn);

  const search = el("input", "settings-search hidden");
  search.type = "search";
  search.placeholder = T("settings.search");
  search.autocomplete = "off";

  const body = el("div", "settings-body");
  panel.append(head, search, body);
  app.append(panel);

  // Поиск на телефоне: скрываем строки, которые не подходят
  function applyFilter() {
    const q = search.value.trim().toLowerCase();
    body.querySelectorAll(".srow").forEach((row) => {
      const match = q === "" || row.textContent.toLowerCase().indexOf(q) !== -1;
      row.classList.toggle("hidden", !match);
    });
  }

  function renderBody() {
    const pc = DESKTOP.matches;
    panel.classList.toggle("is-pc", pc);

    const nodes = [];
    if (!pc) {
      const card = profileCard();
      if (card) nodes.push(card);
    }
    GROUPS.forEach((group) => {
      const items = group.items.filter((item) => visible(item, pc));
      if (items.length === 0) return;
      if (group.title) nodes.push(el("div", "sgroup-title", T(group.title)));
      const wrap = el("div", "sgroup");
      items.forEach((item) => wrap.append(buildRow(item, pc)));
      nodes.push(wrap);
    });
    nodes.push(aboutRow());
    body.replaceChildren(...nodes);
    applyFilter();
  }

  function openPanel() {
    menu.classList.add("hidden");
    search.value = "";
    search.classList.add("hidden");
    renderBody();
    body.scrollTop = 0;
    panel.classList.remove("hidden");
  }

  function closePanel() {
    panel.classList.add("hidden");
  }

  // Пункт «Настройки» в меню ☰, перед «Выйти»
  const menuItem = el("button", "menu-item");
  menuItem.type = "button";
  menuItem.id = "openSettingsBtn";
  menuItem.append(
    icon("gear", "icon small"),
    el("span", "", T("settings.title")),
  );
  menu.insertBefore(menuItem, logoutBtn);
  menuItem.addEventListener("click", openPanel);

  // Кнопка «Настройки» на странице профиля открывает этот экран
  document.addEventListener(
    "click",
    (e) => {
      const target = e.target;
      if (target && target.closest && target.closest("#pSettingsBtn")) {
        e.stopPropagation();
        openPanel();
      }
    },
    true,
  );

  // На ПК панель закрывается по клику за её пределами
  document.addEventListener("click", (e) => {
    if (panel.classList.contains("hidden")) return;
    if (!DESKTOP.matches) return;
    const target = e.target;
    if (panel.contains(target)) return;
    if (target.closest && target.closest("#openSettingsBtn")) return;
    closePanel();
  });

  backBtn.addEventListener("click", closePanel);

  searchBtn.addEventListener("click", () => {
    const nowHidden = search.classList.toggle("hidden");
    if (nowHidden) {
      search.value = "";
      applyFilter();
    } else {
      search.focus();
    }
  });

  search.addEventListener("input", applyFilter);
  moreBtn.addEventListener("click", () => toast(T("settings.toast.more")));
  DESKTOP.addEventListener("change", renderBody);

  renderBody();
  loadAbout();
})();
