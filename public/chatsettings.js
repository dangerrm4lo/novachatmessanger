// ============================================================
//  NovaChat: настройки чатов (chatsettings.js).
//  Тема, обои, размер текста и способ отправки сообщений.
//  Тема хранится в app.js (novachat-theme), остальное здесь
//  (novachat-chats). Открывается из settings.js.
//  Подключается после i18n.js и animations.js, до settings.js.
// ============================================================

(() => {
  const KEY = "novachat-chats";
  const SVG_NS = "http://www.w3.org/2000/svg";
  const DEFAULTS = { wall: "gradient", size: "m", enter: "enter" };
  const T = (key) => window.NovaI18n.t(key);

  // Иконки раздела. Id получится i-cs-text и i-cs-enter
  const SYMBOLS = {
    "cs-text": '<path d="M4 7V5h16v2M12 5v14M9 19h6" />',
    "cs-enter":
      '<path d="M20 4v7a4 4 0 0 1-4 4H4" /><path d="M9 10l-5 5 5 5" />',
  };

  document.body.insertAdjacentHTML(
    "afterbegin",
    '<svg class="sprite" aria-hidden="true">' +
    Object.keys(SYMBOLS)
      .map(
        (key) =>
          '<symbol id="i-' +
          key +
          '" viewBox="0 0 24 24">' +
          SYMBOLS[key] +
          "</symbol>",
      )
      .join("") +
    "</svg>",
  );

  const app = document.getElementById("app");
  const menu = document.getElementById("menu");
  const themeBtn = document.getElementById("themeBtn");
  const composer = document.getElementById("composer");
  const messageInput = document.getElementById("messageInput");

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

  // ---------- Хранение и применение ----------
  function read() {
    let saved;
    try {
      saved = JSON.parse(localStorage.getItem(KEY));
    } catch (err) {
      saved = null;
    }
    return Object.assign({}, DEFAULTS, saved ? saved : {});
  }

  // Классы на <html>: CSS сам решает, как выглядят обои и текст
  function apply(s) {
    const root = document.documentElement;
    root.classList.toggle("plain-wall", s.wall === "plain");
    root.classList.toggle("text-s", s.size === "s");
    root.classList.toggle("text-l", s.size === "l");
  }

  function write(patch) {
    const next = Object.assign({}, read(), patch);
    localStorage.setItem(KEY, JSON.stringify(next));
    apply(next);
  }

  function currentTheme() {
    return document.documentElement.dataset.theme === "light"
      ? "light"
      : "dark";
  }

  // Варианты каждого пункта: значение и ключ перевода
  const CHOICES = {
    theme: [
      ["dark", "chats.theme.dark"],
      ["light", "chats.theme.light"],
    ],
    wall: [
      ["gradient", "chats.wall.gradient"],
      ["plain", "chats.wall.plain"],
    ],
    size: [
      ["s", "chats.size.s"],
      ["m", "chats.size.m"],
      ["l", "chats.size.l"],
    ],
    enter: [
      ["enter", "chats.enter.enter"],
      ["ctrl", "chats.enter.ctrl"],
    ],
  };

  function valueOf(key) {
    return key === "theme" ? currentTheme() : read()[key];
  }

  function labelOf(key, value) {
    const found = CHOICES[key].find((c) => c[0] === value);
    return found ? T(found[1]) : "";
  }

  function setValue(key, value) {
    if (key === "theme") {
      // Тему переключает кнопка в шапке (app.js): нажимаем её, если нужна другая
      if (currentTheme() !== value) themeBtn.click();
      return;
    }
    write({ [key]: value });
  }

  // ---------- Нижнее меню выбора ----------
  function pick(titleKey, key) {
    const overlay = el("div", "overlay");
    const sheet = el("div", "sheet");
    sheet.append(el("p", "sheet-title", T(titleKey)));
    const current = valueOf(key);
    CHOICES[key].forEach((choice) => {
      const btn = el("button", "sheet-item");
      btn.type = "button";
      btn.append(el("span", "", T(choice[1])));
      if (choice[0] === current) btn.append(icon("check", "icon small check"));
      btn.addEventListener("click", () => {
        overlay.remove();
        setValue(key, choice[0]);
        render();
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

  // ---------- Экран ----------
  const panel = el("section", "pscreen chats-screen hidden");
  const head = el("header", "settings-head");
  const backBtn = el("button", "ptop-btn");
  backBtn.type = "button";
  backBtn.title = T("common.back");
  backBtn.append(icon("back"));
  head.append(backBtn, el("h2", "", T("chats.title")));

  const body = el("div", "settings-body");
  panel.append(head, body);
  app.append(panel);

  // Строка настроек: иконка, название и текущее значение справа
  function row(label, iconName, tile, key, onClick) {
    const node = el("button", "srow");
    node.type = "button";

    const tileEl = el("span", "stile");
    tileEl.style.setProperty("--tile", tile);
    tileEl.append(icon(iconName));

    const text = el("span", "stext");
    text.append(el("span", "stitle", label));

    node.append(tileEl, text, el("span", "svalue", labelOf(key, valueOf(key))));
    node.addEventListener("click", onClick);
    return node;
  }

  function render() {
    const look = el("div", "sgroup");
    look.append(el("div", "sgroup-title", T("chats.group.look")));
    look.append(
      row(T("chats.theme"), "moon", "#5288c1", "theme", () =>
        pick("chats.theme", "theme"),
      ),
      row(T("chats.wall"), "palette", "#a174e6", "wall", () =>
        pick("chats.wall", "wall"),
      ),
      row(T("chats.size"), "cs-text", "#3b9ee8", "size", () =>
        pick("chats.size", "size"),
      ),
    );

    const send = el("div", "sgroup");
    send.append(el("div", "sgroup-title", T("chats.group.send")));
    send.append(
      row(T("chats.enter"), "cs-enter", "#4cc26b", "enter", () =>
        pick("chats.enter", "enter"),
      ),
    );

    body.replaceChildren(
      look,
      send,
      el("div", "sversion", T("chats.enter.hint")),
    );
  }

  function open() {
    menu.classList.add("hidden");
    // Прячем панель настроек, как это делают экраны конфиденциальности и анимаций
    const settings = document.querySelector(".settings");
    if (settings) settings.classList.add("hidden");
    render();
    body.scrollTop = 0;
    panel.classList.remove("hidden");
  }

  function back() {
    panel.classList.add("hidden");
    const settings = document.querySelector(".settings");
    if (settings) settings.classList.remove("hidden");
  }

  backBtn.addEventListener("click", back);

  // ---------- Отправка по Enter или по Ctrl+Enter ----------
  // Перехватываем клавишу раньше app.js (фаза захвата на document).
  // В режиме Enter ничего не делаем: работает обычная отправка из app.js.
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Enter") return;
      if (e.isComposing === true) return;
      if (e.target !== messageInput) return;
      if (read().enter !== "ctrl") return;

      // В режиме Ctrl+Enter обычный Enter только переносит строку: app.js не должен отправлять
      e.stopPropagation();
      const combo = e.ctrlKey === true ? true : e.metaKey === true;
      if (combo) {
        e.preventDefault();
        composer.requestSubmit();
      }
    },
    true,
  );

  apply(read());
  window.NovaChatSettings = { open: open, back: back };
})();
