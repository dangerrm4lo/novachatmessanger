// ============================================================
//  NovaChat: экран «Конфиденциальность» (как в Telegram).
//  Настройки лежат в аккаунте (поле privacy) и меняются через
//  NovaAuth.updateCurrentUser. Сейчас работают фото профиля и
//  «О себе» (правило применяется в db.js). Остальное сохраняется
//  и заработает вместе с сервером.
//  Открывается из settings.js: window.NovaPrivacy.open().
// ============================================================

(() => {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const DEFAULTS = { phone: "all", lastSeen: "all", photo: "all", bio: "all" };

  // Варианты ответа. «Контакты» появятся, когда будет список контактов
  const OPTIONS = [
    { id: "all", label: "Все" },
    { id: "nobody", label: "Никто" },
  ];

  // Пункты экрана
  const ROWS = [
    {
      key: "phone",
      label: "Номер телефона",
      icon: "phone",
      tile: "#4d7ff0",
      note: "Кто видит номер телефона",
    },
    {
      key: "lastSeen",
      label: "Время захода",
      icon: "eye",
      tile: "#2fb3c4",
      note: "Кто видит время захода",
    },
    {
      key: "photo",
      label: "Фотографии профиля",
      icon: "camera",
      tile: "#3b9ee8",
      note: "Кто видит фото профиля",
    },
    {
      key: "bio",
      label: "О себе",
      icon: "user",
      tile: "#f5a33b",
      note: "Кто видит раздел «О себе»",
    },
  ];

  const $ = (id) => document.getElementById(id);
  const app = $("app");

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

  // Текущие значения из аккаунта. Если поля нет, берём значение по умолчанию
  function privacyOf() {
    const user = window.NovaAuth ? window.NovaAuth.currentUser() : null;
    return Object.assign(
      {},
      DEFAULTS,
      user && user.privacy ? user.privacy : {},
    );
  }

  function labelFor(id) {
    const found = OPTIONS.find((o) => o.id === id);
    return found ? found.label : "Все";
  }

  // ---------- Экран ----------
  const panel = el("section", "pscreen privacy-screen hidden");
  const head = el("header", "settings-head");
  const backBtn = el("button", "ptop-btn");
  backBtn.type = "button";
  backBtn.title = "Назад";
  backBtn.append(icon("back"));
  head.append(backBtn, el("h2", "", "Конфиденциальность"));

  const body = el("div", "settings-body");
  panel.append(head, body);

  // Нижнее меню выбора значения
  const overlay = el("div", "overlay hidden");
  const sheet = el("div", "sheet");
  const sheetTitle = el("p", "sheet-title");
  const sheetList = el("div");
  const cancelBtn = el("button", "sheet-item cancel", "Отмена");
  cancelBtn.type = "button";
  sheet.append(sheetTitle, sheetList, cancelBtn);
  overlay.append(sheet);

  app.append(panel, overlay);

  function buildRow(row) {
    const btn = el("button", "srow");
    btn.type = "button";

    const tile = el("span", "stile");
    tile.style.setProperty("--tile", row.tile);
    tile.append(icon(row.icon));

    const text = el("span", "stext");
    text.append(el("span", "stitle", row.label), el("span", "ssub", row.note));

    const value = el("span", "svalue", labelFor(privacyOf()[row.key]));
    btn.append(tile, text, value);
    btn.addEventListener("click", () => openSheet(row));
    return btn;
  }

  function render() {
    const group = el("div", "sgroup");
    group.append(el("div", "sgroup-title", "Кто видит вашу информацию"));
    ROWS.forEach((row) => group.append(buildRow(row)));

    const hint = el(
      "div",
      "sversion",
      "Сейчас работают фото профиля и «О себе». Остальное сохраняется и заработает вместе с сервером.",
    );
    body.replaceChildren(group, hint);
  }
  function openSheet(row) {
    const current = privacyOf()[row.key];
    sheetTitle.textContent = row.label;
    sheetList.replaceChildren(
      ...OPTIONS.map((opt) => {
        const btn = el("button", "sheet-item");
        btn.type = "button";
        btn.append(el("span", "", opt.label));
        if (opt.id === current) btn.append(icon("check", "icon small check"));
        btn.addEventListener("click", () => choose(row.key, opt.id));
        return btn;
      }),
    );
    overlay.classList.remove("hidden");
  }

  function closeSheet() {
    overlay.classList.add("hidden");
  }

  function choose(key, value) {
    const user = window.NovaAuth ? window.NovaAuth.currentUser() : null;
    if (!user) return;
    const next = Object.assign({}, privacyOf(), { [key]: value });
    window.NovaAuth.updateCurrentUser({ privacy: next });
    closeSheet();
    render();
  }

  function open() {
    const menu = $("menu");
    if (menu) menu.classList.add("hidden");
    // Прячем панель настроек, иначе она окажется поверх этого экрана
    const settings = document.querySelector(".settings");
    if (settings) settings.classList.add("hidden");
    render();
    body.scrollTop = 0;
    panel.classList.remove("hidden");
  }

  function back() {
    panel.classList.add("hidden");
    closeSheet();
    const settings = document.querySelector(".settings");
    if (settings) settings.classList.remove("hidden");
  }

  backBtn.addEventListener("click", back);
  cancelBtn.addEventListener("click", closeSheet);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) closeSheet();
  });

  window.NovaPrivacy = { open: open };
})();
