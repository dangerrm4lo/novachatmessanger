// ============================================================
//  NovaChat: нижняя панель для телефонов (public/bottomnav.js).
//  Вкладки: «Чаты», «Звонки», «Контакты», «Профиль».
//  «Чаты» закрывают контакты и показывают список.
//  «Звонки» пока показывают подсказку: звонков в NovaChat ещё нет.
//  «Контакты» открывают список пользователей с поиском. Это пока все
//  пользователи, как в поиске, отдельный список контактов добавим позже.
//  «Профиль» открывает свой профиль. Когда профиль закрыт, снова активны «Чаты».
//  Видимость панели задаёт style.css: внутри чата и профиля она прячется.
// ============================================================

(() => {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const bar = document.getElementById("bottomNav");
  if (!bar) return;

  let contactsScreen = null;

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
    return String(name).split(" ").slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  }

  // Подсвечивает вкладку
  function setActive(tab) {
    bar.querySelectorAll(".bn-item").forEach((item) => {
      item.classList.toggle("active", item.dataset.tab === tab);
    });
  }

  // Люди для списка: без себя, служебных аккаунтов и заблокированных
  function people() {
    const state = NovaDB.state();
    const meId = state.me ? state.me.id : "";
    return (state.users || [])
      .filter((u) => u.id !== meId && !NovaDB.isSystem(u.id) && u.status !== "banned")
      .sort((a, b) => a.name.localeCompare(b.name, "ru"));
  }

  function personRow(person) {
    const row = el("button", "contact-row");
    row.type = "button";

    const avatar = el("span", "contact-avatar", initials(person.name));
    NovaDB.photoUrl(person)
      .then((url) => {
        if (!url) return;
        avatar.textContent = "";
        avatar.style.backgroundImage = 'url("' + url + '")';
      })
      .catch(() => { });

    const text = el("span", "contact-text");
    text.append(el("span", "contact-name", person.name));
    if (person.username) text.append(el("span", "contact-sub", "@" + person.username));

    row.append(avatar, text);
    row.addEventListener("click", () => {
      closeContacts();
      NovaUserView.open(person.id);
    });
    return row;
  }

  // Список с фильтром по имени и @username
  function renderList(list, raw) {
    const q = raw.trim().toLowerCase().replace(/^@/, "");
    const rows = people().filter((p) => {
      if (q === "") return true;
      if (p.name.toLowerCase().indexOf(q) !== -1) return true;
      return Boolean(p.username && p.username.indexOf(q) !== -1);
    });
    list.replaceChildren();
    if (rows.length === 0) {
      list.append(el("p", "contacts-empty", q ? "Никого не найдено" : "Пользователей пока нет"));
      return;
    }
    rows.forEach((p) => list.append(personRow(p)));
  }

  function closeContacts() {
    if (contactsScreen) contactsScreen.remove();
    contactsScreen = null;
    setActive("chats");
  }

  function openContacts() {
    closeContacts();

    const back = el("button", "ptop-btn");
    back.type = "button";
    back.title = "Назад";
    back.append(icon("back"));
    back.addEventListener("click", closeContacts);

    const head = el("header", "settings-head");
    head.append(back, el("h2", "", "Контакты"));

    const search = el("input", "contacts-search");
    search.type = "search";
    search.placeholder = "Поиск людей";
    search.autocomplete = "off";

    const list = el("div", "contacts-list");
    search.addEventListener("input", () => renderList(list, search.value));
    contactsScreen = el("section", "contacts-screen");
    contactsScreen.append(head, search, list);
    document.getElementById("app").append(contactsScreen);
    renderList(list, "");
    setActive("contacts");
  }

  bar.addEventListener("click", (e) => {
    const item = e.target.closest(".bn-item");
    if (!item) return;
    const tab = item.dataset.tab;

    if (tab === "chats") {
      closeContacts();
      return;
    }
    if (tab === "calls") {
      NovaChats.flash("Звонки появятся позже");
      return;
    }
    if (tab === "contacts") {
      openContacts();
      return;
    }
    if (tab === "profile") {
      setActive("profile");
      document.getElementById("openProfileBtn").click();
    }
  });

  // Когда профиль закрыт, снова активна вкладка «Чаты»
  const profile = document.getElementById("profileScreen");
  if (profile) {
    new MutationObserver(() => {
      if (profile.classList.contains("hidden") && !contactsScreen) setActive("chats");
    }).observe(profile, { attributes: true, attributeFilter: ["class"] });
  }
})();