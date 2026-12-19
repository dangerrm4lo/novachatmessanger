// ============================================================
//  NovaChat: раздел «Плавные анимации».
//  Настройки хранятся на этом устройстве (localStorage).
//  Работают через классы на <html>, которые читает style.css:
//  anim-off (всё выключено), no-screen-anim, no-msg-anim,
//  no-press. Скорость задаёт переменная --anim-scale.
//  Новое сообщение в открытом чате получает класс msg-in.
//  Подключается ДО settings.js: добавляет свои иконки в спрайт.
// ============================================================

(() => {
  const KEY = "novachat-animations";
  const SVG_NS = "http://www.w3.org/2000/svg";
  const REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)");

  const SPEEDS = [
    { id: "slow", label: "Медленно", scale: 1.6 },
    { id: "normal", label: "Обычно", scale: 1 },
    { id: "fast", label: "Быстро", scale: 0.6 },
  ];

  // Иконки раздела. Id получится i-anim-имя, например i-anim-sparkle
  const SYMBOLS = {
    "anim-sparkle":
      '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" /><path d="M19 17v4M17 19h4" />',
    "anim-gauge":
      '<path d="M4 15a8 8 0 1 1 16 0" /><path d="M12 15l3.5-3.5" /><circle cx="12" cy="15" r="1" />',
    "anim-layers":
      '<path d="M12 3l9 5-9 5-9-5 9-5z" /><path d="M3 13l9 5 9-5" />',
    "anim-message":
      '<path d="M21 11.5a8.4 8.4 0 0 1-12.3 7.4L3 21l2.1-5.6A8.5 8.5 0 1 1 21 11.5z" />',
    "anim-tap":
      '<circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2" />',
  };

  const spriteHtml =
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
    "</svg>";
  document.body.insertAdjacentHTML("afterbegin", spriteHtml);

  // ---------- Настройки ----------
  const DEFAULTS = {
    on: !REDUCED.matches, // если в системе включено «Уменьшить движение», анимации выключены
    speed: "normal",
    screens: true,
    messages: true,
    press: true,
  };

  function read() {
    let saved;
    try {
      saved = JSON.parse(localStorage.getItem(KEY));
    } catch (err) {
      saved = null;
    }
    return Object.assign({}, DEFAULTS, saved || {});
  }

  // Переключает классы на <html>: CSS сам решает, что выключить
  function applyAll(s) {
    const root = document.documentElement;
    const speed = SPEEDS.find((x) => x.id === s.speed) || SPEEDS[1];
    root.style.setProperty("--anim-scale", String(s.on ? speed.scale : 1));
    root.classList.toggle("anim-off", !s.on);
    root.classList.toggle("no-screen-anim", !s.screens);
    root.classList.toggle("no-msg-anim", !s.messages);
    root.classList.toggle("no-press", !s.press);
  }

  function write(patch) {
    const next = Object.assign({}, read(), patch);
    localStorage.setItem(KEY, JSON.stringify(next));
    applyAll(next);
    return next;
  }

  function flip(key) {
    write({ [key]: !read()[key] });
    render();
  }

  // ---------- Помощники ----------
  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function icon(name, cls) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", cls || "icon");
    svg.setAttribute("aria-hidden", "true");
    const use = document.createElementNS(SVG_NS, "use");
    use.setAttribute("href", "#i-" + name);
    svg.append(use);
    return svg;
  }

  // Строка настроек: иконка, название, пояснение и справа переключатель или значение
  function row(opts) {
    const node = el("div", "srow");
    if (opts.disabled) node.classList.add("is-off");

    const tile = el("span", "stile");
    tile.style.setProperty("--tile", opts.tile);
    tile.append(icon(opts.icon));

    const text = el("span", "stext");
    text.append(el("span", "stitle", opts.label));
    if (opts.note) text.append(el("span", "ssub", opts.note));
    node.append(tile, text);

    if (opts.toggle !== undefined) {
      const toggle = el("button", "toggle");
      toggle.type = "button";
      toggle.tabIndex = -1;
      toggle.setAttribute("aria-pressed", String(opts.toggle));
      node.append(toggle);
    } else if (opts.value) {
      node.append(el("span", "svalue", opts.value));
    }

    node.addEventListener("click", opts.onClick);
    return node;
  }

  // Короткий показ примера: убираем и возвращаем класс, чтобы анимация пошла заново
  function playDemo(node) {
    node.classList.remove("msg-in");
    void node.offsetWidth;
    node.classList.add("msg-in");
  }

  // ---------- Экран ----------
  const app = document.getElementById("app");
  const menu = document.getElementById("menu");

  const panel = el("section", "pscreen anim-screen hidden");
  const head = el("header", "settings-head");
  const backBtn = el("button", "ptop-btn");
  backBtn.type = "button";
  backBtn.title = "Назад";
  backBtn.append(icon("back"));
  head.append(backBtn, el("h2", "", "Плавные анимации"));

  const body = el("div", "settings-body");
  panel.append(head, body);

  // Нижнее меню выбора скорости
  const overlay = el("div", "overlay hidden");
  const sheet = el("div", "sheet");
  const sheetTitle = el("p", "sheet-title");
  const sheetList = el("div");
  const cancelBtn = el("button", "sheet-item cancel", "Отмена");
  cancelBtn.type = "button";
  sheet.append(sheetTitle, sheetList, cancelBtn);
  overlay.append(sheet);

  app.append(panel, overlay);

  function closeSheet() {
    overlay.classList.add("hidden");
  }

  function openSpeedSheet() {
    const current = read().speed;
    sheetTitle.textContent = "Скорость анимаций";
    sheetList.replaceChildren(
      ...SPEEDS.map((sp) => {
        const btn = el("button", "sheet-item");
        btn.type = "button";
        btn.append(el("span", "", sp.label));
        if (sp.id === current) btn.append(icon("check", "icon small check"));
        btn.addEventListener("click", () => {
          write({ speed: sp.id });
          closeSheet();
          render();
        });
        return btn;
      }),
    );
    overlay.classList.remove("hidden");
  }

  function render() {
    const s = read();
    const off = !s.on;
    const speed = SPEEDS.find((x) => x.id === s.speed) || SPEEDS[1];

    // Главный переключатель
    const master = el("div", "sgroup");
    master.append(
      row({
        label: "Плавные анимации",
        note: "Выключите, если устройство тормозит",
        icon: "anim-sparkle",
        tile: "#e8a33b",
        toggle: s.on,
        onClick: () => {
          write({ on: !read().on });
          render();
        },
      }),
    );

    // Что именно анимировать. При выключенном главном переключателе строки неактивны
    const list = el("div", "sgroup");
    list.append(el("div", "sgroup-title", "Что анимировать"));
    list.append(
      row({
        label: "Скорость",
        icon: "anim-gauge",
        tile: "#4d7ff0",
        value: speed.label,
        disabled: off,
        onClick: openSpeedSheet,
      }),
      row({
        label: "Переходы между экранами",
        note: "Выезд чата и открытие панелей",
        icon: "anim-layers",
        tile: "#3b9ee8",
        toggle: s.screens,
        disabled: off,
        onClick: () => flip("screens"),
      }),
      row({
        label: "Появление сообщений",
        note: "Новые сообщения плавно появляются",
        icon: "anim-message",
        tile: "#4cc26b",
        toggle: s.messages,
        disabled: off,
        onClick: () => flip("messages"),
      }),
      row({
        label: "Нажатия кнопок",
        note: "Кнопка чуть уменьшается при нажатии",
        icon: "anim-tap",
        tile: "#ef5b5b",
        toggle: s.press,
        disabled: off,
        onClick: () => flip("press"),
      }),
    );

    // Пример: новое сообщение, которое можно показать ещё раз
    const demo = el("div", "sgroup");
    demo.append(el("div", "sgroup-title", "Пример"));
    const box = el("div", "anim-demo");
    const line = el("div", "msg-row out msg-in");
    const bubble = el("div", "bubble");
    bubble.append(el("span", "msg-text", "Так выглядит новое сообщение"));
    line.append(bubble);
    const again = el("button", "ghost-btn", "Показать ещё раз");
    again.type = "button";
    again.addEventListener("click", () => playDemo(line));
    box.append(line, again);
    demo.append(box);

    const hint = el(
      "div",
      "sversion",
      "Настройки сохраняются на этом устройстве. Если в системе включено «Уменьшить движение», анимации по умолчанию выключены.",
    );

    body.replaceChildren(master, list, demo, hint);
  }

  // Открывается из settings.js. Экран настроек прячем, как в конфиденциальности
  function open() {
    menu.classList.add("hidden");
    const settings = document.querySelector(".settings");
    if (settings) settings.classList.add("hidden");
    closeSheet();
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

  // ---------- Появление новых сообщений ----------
  // Анимируем только новые строки в том же открытом чате.
  // При открытии другого чата или перерисовке без новых сообщений класс не добавляется.
  const messagesEl = document.getElementById("messages");
  const chatNameEl = document.getElementById("chatName");
  let seenChat = "";
  let seenCount = 0;

  const observer = new MutationObserver(() => {
    const rows = messagesEl.querySelectorAll(".msg-row, .post-row");
    const chat = chatNameEl.textContent;
    const count = rows.length;
    const s = read();

    if (s.on && s.messages && chat === seenChat && count > seenCount) {
      Array.prototype.slice
        .call(rows, seenCount)
        .forEach((r) => r.classList.add("msg-in"));
    }
    seenChat = chat;
    seenCount = count;
  });
  observer.observe(messagesEl, { childList: true });

  // ---------- Запуск ----------
  applyAll(read());

  window.NovaAnimations = {
    open: open,
    back: back,
    read: read,
    write: write,
  };
})();
