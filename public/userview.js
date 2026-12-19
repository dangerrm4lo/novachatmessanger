// ============================================================
//  NovaChat: профиль другого пользователя (только просмотр).
//  Открывается из поиска, из упоминания @username в чате и из
//  списка пользователей. Телефон, почта и дата рождения сюда
//  не попадают. Полоски фото лежат сверху экрана, как в Telegram,
//  и видны только при двух и более фото.
//  Подключается после db.js, app.js и auth.js.
// ============================================================

(() => {
  const SVG_NS = "http://www.w3.org/2000/svg";
  let screen = null; // открытый экран или null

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

  function initials(name) {
    return name
      .split(" ")
      .slice(0, 2)
      .map((w) => w[0])
      .join("")
      .toUpperCase();
  }

  // Русские окончания: plural(5, ["подписчик", "подписчика", "подписчиков"])
  function plural(n, forms) {
    const m100 = n % 100;
    const m10 = n % 10;
    if (m100 > 10 && m100 < 20) return forms[2];
    if (m10 === 1) return forms[0];
    if (m10 >= 2 && m10 <= 4) return forms[1];
    return forms[2];
  }

  const formatNumber = (n) => n.toLocaleString("ru-RU");

  function infoRow(value, label) {
    const row = el("div", "prow");
    row.append(el("div", "prow-value", value), el("div", "prow-label", label));
    return row;
  }

  function pact(iconName, label, onClick) {
    const btn = el("button", "pact");
    btn.type = "button";
    btn.append(icon(iconName), el("span", "", label));
    btn.addEventListener("click", onClick);
    return btn;
  }

  function close() {
    if (screen) {
      screen.remove(); // вместе с экраном уходят полоски и звук
      screen = null;
    }
  }

  // Фото и листание. Полоски кладём в host (весь экран), а не внутрь фото
  function buildPhoto(person, host) {
    const photo = el("div", "pphoto");
    const initialsEl = el("span", "pinitials", initials(person.name));
    const prev = el("button", "pzone prev");
    prev.type = "button";
    prev.setAttribute("aria-label", "Предыдущее фото");
    const next = el("button", "pzone next");
    next.type = "button";
    next.setAttribute("aria-label", "Следующее фото");
    photo.append(initialsEl, prev, next);

    const bars = el("div", "pprogress hidden");
    host.append(bars);

    const sources = person.avatarUrl
      ? [person.avatarUrl]
      : (person.avatarIds || []).map((id) => "avatar:" + id);
    let index = 0;
    let request = 0;

    // Полоска видна только при двух и более фото
    function drawBars() {
      bars.classList.toggle("hidden", sources.length < 2);
      bars.replaceChildren(
        ...sources.map((_, i) => el("span", i <= index ? "on" : "")),
      );
    }

    function show() {
      const current = ++request;
      drawBars();
      photo.classList.toggle("no-photo", sources.length === 0);

      const src = sources[index];
      let load = Promise.resolve(null);
      if (src && src.indexOf("avatar:") === 0) load = NovaDB.mediaUrl(src);
      else if (src) load = Promise.resolve(src);

      load
        .then((url) => {
          if (current !== request) return; // пока грузили, открыли другое фото
          photo.classList.toggle("no-photo", !url);
          photo.style.backgroundImage = url ? 'url("' + url + '")' : "";
        })
        .catch(() => {});
    }

    function step(delta) {
      const target = index + delta;
      if (target < 0 || target >= sources.length) return;
      index = target;
      show();
    }

    prev.addEventListener("click", (e) => {
      e.stopPropagation();
      step(-1);
    });
    next.addEventListener("click", (e) => {
      e.stopPropagation();
      step(1);
    });
    photo.addEventListener("click", (e) => {
      if (e.target.closest(".pzone")) return;
      photo.classList.toggle("expanded");
    });

    show();
    return photo;
  }

  function buildMusic(person) {
    const section = el("section", "psection");
    section.append(el("h3", "", "Музыка"));

    const list = el("ul", "track-list");
    (person.music || []).forEach((t) => {
      const li = el("li", "utrack");
      li.append(el("span", "track-title", t.title));

      const audio = el("audio");
      audio.controls = true;
      audio.preload = "none";
      NovaDB.mediaUrl("track:" + t.id)
        .then((url) => {
          if (url) audio.src = url;
        })
        .catch(() => {});

      li.append(audio);
      list.append(li);
    });

    section.append(list);
    return section;
  }

  function buildChannel(person, me, isMe) {
    const ch = person.channel;
    const conv = NovaDB.get(ch.id);
    const subscribed = Boolean(conv && conv.members.indexOf(me.id) !== -1);
    const count = conv ? conv.members.length : 0;
    const canOpen = isMe || subscribed;

    const section = el("section", "psection");
    section.append(el("h3", "", "Канал"));

    const text = el("div");
    text.append(
      el("strong", "", ch.name),
      el("span", "", ch.about || "Без описания"),
      el(
        "span",
        "",
        formatNumber(count) +
          " " +
          plural(count, ["подписчик", "подписчика", "подписчиков"]),
      ),
    );
    const card = el("div", "channel-card");
    card.append(icon("megaphone"), text);
    section.append(card);

    const main = el(
      "button",
      "primary-btn full",
      canOpen ? "Открыть канал" : "Подписаться и открыть",
    );
    main.type = "button";
    main.addEventListener("click", () => {
      if (!canOpen) NovaChats.subscribe(ch.id, true);
      close();
      NovaChats.open(ch.id);
    });
    section.append(main);

    if (subscribed && !isMe) {
      const leave = el("button", "link-btn", "Отписаться");
      leave.type = "button";
      leave.addEventListener("click", () => {
        NovaChats.subscribe(ch.id, false);
        open(person.id);
      });
      section.append(leave);
    }
    return section;
  }

  function build(person, me) {
    const isMe = person.id === me.id;
    const root = el("section", "pscreen uview");

    const top = el("header", "ptop");
    const back = el("button", "ptop-btn");
    back.type = "button";
    back.title = "Назад";
    back.append(icon("back"));
    back.addEventListener("click", close);
    top.append(back);

    const scroll = el("div", "pscroll");
    const hero = el("div", "phero");
    hero.append(buildPhoto(person, root));

    const name = el("h2", "pname uview-name");
    name.append(el("span", "", person.name));
    if (person.verified) name.append(icon("verified", "icon verified"));

    let status = "";
    if (person.official) status = "официальный бот";
    else if (isMe) status = "это ваш аккаунт";
    else if (person.username) status = "@" + person.username;
    hero.append(name, el("div", "pstatus", status));

    if (!isMe) {
      const actions = el("div", "pactions");
      actions.append(
        pact("comment", "Написать", () => {
          close();
          NovaChats.openPrivate(person.id);
        }),
      );
      hero.append(actions);
      actions.append(
        pact("rep-flag", "Пожаловаться", () =>
          NovaReports.open({
            type: "user",
            userId: person.id,
            name: person.name,
          }),
        ),
      );
    }

    const info = el("div", "pinfo");
    info.append(infoRow(person.bio || "Не указано", "О себе"));
    info.append(
      infoRow(
        person.username ? "@" + person.username : "Не задано",
        "Имя пользователя",
      ),
    );

    scroll.append(hero, info);
    if ((person.music || []).length) scroll.append(buildMusic(person));
    if (person.channel) scroll.append(buildChannel(person, me, isMe));

    root.append(top, scroll);
    return root;
  }

  function open(userId) {
    const person = NovaDB.userById(userId);
    const me = NovaAuth.currentUser();
    if (!person || !me) return;
    close();
    screen = build(person, me);
    document.getElementById("app").append(screen);
  }

  window.NovaUserView = { open: open, close: close };
})();
