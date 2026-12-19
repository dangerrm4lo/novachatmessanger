// ============================================================
//  NovaChat: поддержка (support.js).
//  Форма обращения: тема, имя, @username, email или телефон аккаунта,
//  текст. Письмо уходит на supportnovachat@gmail.com через сервер.
//  Если пользователь вошёл, сервер прикладывает его id к обращению.
//  FAQ: частые вопросы и кнопка «Написать в поддержку».
//  Открывается из настроек (window.NovaSupport) и с экрана входа
//  (кнопка forgotBtn). Текст пока на русском.
// ============================================================

(() => {
  const SVG_NS = "http://www.w3.org/2000/svg";

  const TOPICS = [
    { id: "password", title: "Забыл пароль", icon: "lock", tile: "#4d7ff0" },
    {
      id: "hacked",
      title: "Взломали аккаунт",
      icon: "shield",
      tile: "#ef5b5b",
    },
    { id: "bug", title: "Ошибка в приложении", icon: "bulb", tile: "#f5a33b" },
    { id: "other", title: "Другой вопрос", icon: "ask", tile: "#4cc26b" },
  ];

  const HINTS = {
    password:
      "Укажите email или телефон, привязанные к аккаунту. Ответим на почту, которую вы укажете.",
    hacked:
      "Укажите email или телефон аккаунта и опишите, что изменилось: вход, имя, @username или сообщения. Поддержка проверит вход и поможет вернуть доступ. Пароль никому не сообщайте и не присылайте в обращении.",
    bug: "Опишите, что делали и что пошло не так. Укажите устройство и браузер, если знаете.",
    other:
      "Задайте вопрос или напишите предложение. Ответим на указанную почту.",
  };

  const FAQ = [
    {
      q: "Как восстановить доступ, если забыл пароль?",
      a: "Сброс пока делает поддержка. Выберите «Забыл пароль» и напишите email или телефон аккаунта. Ответим на почту, которую вы укажете.",
    },
    {
      q: "Аккаунт взломали. Что делать?",
      a: "Напишите в поддержку с темой «Взломали аккаунт» и укажите email или телефон аккаунта. Опишите, что изменилось. Пароль никому не сообщайте и не присылайте его в обращении.",
    },
    {
      q: "Не приходит код подтверждения?",
      a: "Проверьте папку «Спам». Код действует 10 минут. Повторно запросить его можно через минуту. Если письма нет, напишите в поддержку.",
    },
    {
      q: "Что такое @username?",
      a: "Уникальное имя, по которому вас находят в поиске. Латиница, цифры и «_», от 5 до 32 символов, с буквы. Меняется в профиле.",
    },
    {
      q: "Как создать канал или группу?",
      a: "Нажмите круглую кнопку с карандашом внизу списка чатов и выберите «Новый канал» или «Новая группа».",
    },
    {
      q: "Как удалить сообщение у всех?",
      a: "Нажмите на сообщение правой кнопкой мыши или долгим нажатием на телефоне и выберите «Удалить у всех». Свои сообщения можно удалить у всех. В канале и группе это могут делать администраторы.",
    },
    {
      q: "Что такое NovaChat+?",
      a: "Подписка с дополнительными возможностями. Она в разработке, подробности появятся позже.",
    },
  ];

  // Черновик формы: сохраняется, если экран перерисовался или сменилась тема
  const formDraft = {
    name: "",
    username: "",
    contact: "",
    text: "",
    prefilled: false,
  };
  let topic = "other";
  let screen = null;
  let fromSettings = false;

  // ---------- Помощники ----------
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

  function currentUser() {
    return window.NovaAuth ? window.NovaAuth.currentUser() : null;
  }

  function validContact(value) {
    if (value.indexOf("@") !== -1)
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
    return value.replace(/\D/g, "").length >= 10;
  }

  // Подставляем имя, @username и контакт вошедшего пользователя, если поля пустые
  function prefill() {
    if (formDraft.prefilled) return;
    const me = currentUser();
    if (!me) return;
    formDraft.name = formDraft.name || me.name;
    formDraft.username = formDraft.username || (me.username ? me.username : "");
    formDraft.contact = formDraft.contact || me.contact.value;
    formDraft.prefilled = true;
  }

  function field(parent, label, key, max, multi) {
    const wrap = el("label", "field");
    wrap.append(el("span", "", label));
    const input = el(multi ? "textarea" : "input");
    if (!multi) input.type = "text";
    input.maxLength = max;
    input.autocomplete = "off";
    input.value = formDraft[key];
    input.addEventListener("input", () => {
      formDraft[key] = input.value;
    });
    wrap.append(input);
    parent.append(wrap);
    return input;
  }

  // ---------- Окно: поверх всего, над экраном входа ----------
  // Из настроек окно открывается поверх панели настроек, которую мы прячем
  function mount(node, viaSettings) {
    if (screen) screen.remove();
    screen = node;
    if (viaSettings && !fromSettings) {
      const settings = document.querySelector(".settings");
      if (settings) settings.classList.add("hidden");
      fromSettings = true;
    }
    document.body.append(node);
  }

  function close() {
    if (screen) screen.remove();
    screen = null;
    if (fromSettings) {
      const settings = document.querySelector(".settings");
      if (settings) settings.classList.remove("hidden");
    }
    fromSettings = false;
  }

  function header(title, onBack) {
    const head = el("header", "settings-head");
    const back = el("button", "ptop-btn");
    back.type = "button";
    back.title = "Назад";
    back.append(icon("back"));
    back.addEventListener("click", onBack);
    head.append(back, el("h2", "", title));
    return head;
  }

  function newScreen(title, onBack) {
    const node = el("section", "sup-screen");
    node.append(header(title, onBack));
    return node;
  }

  // ---------- FAQ ----------
  function openFaq(viaSettings) {
    const node = newScreen("Вопросы о NovaChat", close);
    const body = el("div", "settings-body");
    const list = el("div", "faq");
    FAQ.forEach((item) => {
      const box = el("details", "faq-item");
      box.append(el("summary", "", item.q), el("p", "faq-a", item.a));
      list.append(box);
    });
    const ask = el("button", "primary-btn sup-cta", "Написать в поддержку");
    ask.type = "button";
    ask.addEventListener("click", () => openForm("other", false, true));
    body.append(list, ask);
    node.append(body);
    mount(node, viaSettings);
  }

  // ---------- Форма обращения ----------
  function openForm(chosen, viaSettings, fromFaq) {
    topic = chosen;
    prefill();
    const node = newScreen("Поддержка", () =>
      fromFaq ? openFaq(false) : close(),
    );
    const body = el("div", "settings-body");

    body.append(el("div", "sgroup-title", "Тема"));
    const topics = el("div", "sgroup");
    TOPICS.forEach((t) => {
      const row = el("button", "srow");
      row.type = "button";
      const tile = el("span", "stile");
      tile.style.setProperty("--tile", t.tile);
      tile.append(icon(t.icon));
      const text = el("span", "stext");
      text.append(el("span", "stitle", t.title));
      row.append(tile, text);
      if (t.id === topic) row.append(icon("check", "icon small check"));
      row.addEventListener("click", () => openForm(t.id, false, fromFaq));
      topics.append(row);
    });
    body.append(topics, el("p", "auth-hint sup-hint", HINTS[topic]));

    const form = el("form", "sup-form");
    form.noValidate = true;
    field(form, "Ваше имя", "name", 60, false);
    field(form, "Ваш @username, если есть", "username", 32, false);
    field(form, "Email или телефон аккаунта", "contact", 120, false);
    field(form, "Что случилось", "text", 2000, true);
    const error = el("p", "form-error hidden");
    const say = (msg) => {
      error.textContent = msg;
      error.classList.remove("hidden");
    };
    const submit = el("button", "primary-btn", "Отправить обращение");
    submit.type = "submit";
    form.append(error, submit);

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      error.classList.add("hidden");
      const contact = formDraft.contact.trim();
      const text = formDraft.text.trim();
      if (!validContact(contact)) {
        say("Укажите email или телефон, привязанные к аккаунту");
        return;
      }
      if (text.length < 10) {
        say("Опишите проблему подробнее: от 10 символов");
        return;
      }
      submit.disabled = true;
      NovaDB.api("POST", "/api/support", {
        category: topic,
        name: formDraft.name.trim(),
        username: formDraft.username.trim(),
        contact: contact,
        text: text,
      })
        .then(() => {
          formDraft.text = "";
          openSent();
        })
        .catch((err) => {
          say(err.message);
          submit.disabled = false;
        });
    });

    body.append(form);
    node.append(body);
    mount(node, viaSettings);
  }

  // ---------- Экран после отправки ----------
  function openSent() {
    const node = newScreen("Поддержка", close);
    const body = el("div", "settings-body");
    const done = el("div", "sup-done");
    done.append(
      el("div", "sup-title", "Обращение отправлено"),
      el(
        "p",
        "",
        "Ответим, как только разберёмся. Если ответа долго нет, проверьте папку «Спам» и почту, которую указали.",
      ),
    );
    const ok = el("button", "primary-btn sup-cta", "Готово");
    ok.type = "button";
    ok.addEventListener("click", close);
    done.append(ok);
    body.append(done);
    node.append(body);
    mount(node, false);
  }

  // ---------- Публичный API ----------
  window.NovaSupport = {
    open: (chosen) => openForm(chosen || "other", true, false),
    openFaq: () => openFaq(true),
  };

  // Ссылка на экране входа: сразу тема «Забыл пароль»
  const forgot = document.getElementById("forgotBtn");
  if (forgot)
    forgot.addEventListener("click", () => openForm("password", false, false));
})();
