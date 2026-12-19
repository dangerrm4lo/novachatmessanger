// ============================================================
//  NovaChat: группы и каналы (groups.js).
//  Экран «как видят другие»: баннер, аватар, название, кнопки,
//  описание, создатель, списки подписчиков и администраторов.
//  Владелец нажимает «Изменить»: название, описание, фото и разделы
//  управления. Круглая кнопка с карандашом создаёт группу или канал.
//  Фото лежат в IndexedDB этого браузера, на сервере только их id.
// ============================================================

(() => {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const BANNER = { w: 800, h: 300 };
  const AVATAR = { w: 256, h: 256 };
  const SUB_FORMS = ["подписчик", "подписчика", "подписчиков"];
  const MEMBER_FORMS = ["участник", "участника", "участников"];
  const ADMIN_FORMS = ["администратор", "администратора", "администраторов"];
  const PALETTE = [
    ["#ff8a65", "#e64a19"],
    ["#4db6ac", "#00796b"],
    ["#7986cb", "#3949ab"],
    ["#f06292", "#c2185b"],
    ["#aed581", "#558b2f"],
    ["#4fc3f7", "#0277bd"],
    ["#ffb74d", "#ef6c00"],
  ];

  const SYMBOLS = {
    "g-users":
      '<circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 2.9-6.5 6.5-6.5s6.5 2.9 6.5 6.5" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20c0-3-1.9-5.4-4.5-6.2" />',
    "g-admin":
      '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" /><path d="M8.5 12l2.5 2.5 4.5-4.5" />',
    "g-remove":
      '<circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 2.9-6.5 6.5-6.5s6.5 2.9 6.5 6.5" /><path d="M15 9h6" />',
    "g-link":
      '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />',
    "g-clock": '<circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />',
    "g-globe":
      '<circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3z" />',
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

  function iconBtn(name, title, onClick) {
    const btn = el("button", "ptop-btn");
    btn.type = "button";
    btn.title = title;
    btn.append(icon(name));
    btn.addEventListener("click", onClick);
    return btn;
  }

  function cameraButton(cls, title, onClick) {
    const btn = el("button", cls);
    btn.type = "button";
    btn.title = title;
    btn.append(icon("camera", "icon small"));
    btn.addEventListener("click", onClick);
    return btn;
  }

  // Кнопка действия: круг с иконкой и подпись под ним
  function actionBtn(iconName, label, onClick) {
    const btn = el("button", "gm-action");
    btn.type = "button";
    const circle = el("span", "gm-action-ico");
    circle.append(icon(iconName));
    btn.append(circle, el("span", "", label));
    btn.addEventListener("click", onClick);
    return btn;
  }

  function initials(name) {
    return String(name)
      .split(" ")
      .slice(0, 2)
      .map((w) => w[0])
      .join("")
      .toUpperCase();
  }

  function hashId(id) {
    let h = 0;
    for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return h;
  }

  function plural(n, forms) {
    const m100 = n % 100;
    const m10 = n % 10;
    if (m100 > 10 && m100 < 20) return forms[2];
    if (m10 === 1) return forms[0];
    if (m10 >= 2 && m10 <= 4) return forms[1];
    return forms[2];
  }

  function countText(n, forms) {
    return n.toLocaleString("ru-RU") + " " + plural(n, forms);
  }

  function timeText(ts) {
    return new Date(ts).toLocaleString("ru-RU", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function clip(text) {
    return text.length > 160 ? text.slice(0, 160) + "…" : text;
  }

  const currentMe = () => NovaAuth.currentUser();
  const isOwner = (conv, id) => conv.ownerId === id;
  const isAdmin = (conv, id) => (conv.admins || []).indexOf(id) !== -1;
  const isStaff = (conv, id) => isOwner(conv, id) || isAdmin(conv, id);
  const isMember = (conv, id) => conv.members.indexOf(id) !== -1;

  function nameOf(id) {
    const p = NovaDB.userById(id);
    return p ? p.name : "Аккаунт";
  }

  function roleLabel(conv, id) {
    if (isOwner(conv, id)) return "создатель";
    if (isAdmin(conv, id)) return "администратор";
    return conv.kind === "channel" ? "подписчик" : "участник";
  }

  // Порядок в списке: сначала создатель, потом администраторы, потом остальные
  function listIds(conv, mode) {
    const rank = (id) => (isOwner(conv, id) ? 0 : isAdmin(conv, id) ? 1 : 2);
    const pool =
      mode === "admins"
        ? [conv.ownerId].concat(conv.admins)
        : conv.members.slice();
    return pool.sort(
      (a, b) => rank(a) - rank(b) || nameOf(a).localeCompare(nameOf(b), "ru"),
    );
  }

  function fail(err) {
    NovaChats.flash(err && err.message ? err.message : "Ошибка");
  }

  // Действие над чатом. После ответа копия данных перечитывается
  function act(convId, action, body) {
    const url = "/api/conv/" + encodeURIComponent(convId) + "/" + action;
    return NovaDB.api("POST", url, body ? body : {}).then(() =>
      NovaDB.refresh(),
    );
  }

  // Градиент по id: у одного и того же канала или группы цвет всегда один
  function gradientFor(id) {
    const pair = PALETTE[hashId(id) % PALETTE.length];
    return "linear-gradient(135deg, " + pair[0] + ", " + pair[1] + ")";
  }

  function divider() {
    return el("div", "gm-div");
  }

  function field(parent, label, max) {
    const wrap = el("label", "field");
    wrap.append(el("span", "", label));
    const input = el("input");
    input.type = "text";
    input.maxLength = max;
    input.autocomplete = "off";
    wrap.append(input);
    parent.append(wrap);
    return input;
  }

  function fieldArea(parent, label, max) {
    const wrap = el("label", "field");
    wrap.append(el("span", "", label));
    const area = el("textarea");
    area.rows = 2;
    area.maxLength = max;
    wrap.append(area);
    parent.append(wrap);
    return area;
  }

  // Нижнее меню со списком действий
  function pick(title, items) {
    const overlay = el("div", "overlay");
    const sheet = el("div", "sheet");
    sheet.append(el("p", "sheet-title", title));
    items.forEach((item) => {
      const btn = el(
        "button",
        item.danger ? "sheet-item danger" : "sheet-item",
      );
      btn.type = "button";
      btn.append(icon(item.icon, "icon small"), el("span", "", item.label));
      btn.addEventListener("click", () => {
        overlay.remove();
        item.run();
      });
      sheet.append(btn);
    });
    const cancel = el("button", "sheet-item cancel", "Отмена");
    cancel.type = "button";
    cancel.addEventListener("click", () => overlay.remove());
    sheet.append(cancel);
    overlay.append(sheet);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) overlay.remove();
    });
    app.append(overlay);
  }

  // Строка с иконкой в цветном квадрате, как в настройках
  function infoRow(opts) {
    const row = el("button", opts.danger ? "srow danger" : "srow");
    row.type = "button";
    const tile = el("span", "stile");
    tile.style.setProperty("--tile", opts.tile);
    tile.append(icon(opts.icon));
    const text = el("span", "stext");
    text.append(el("span", "stitle", opts.title));
    row.append(tile, text);
    row.addEventListener("click", opts.onClick);
    return row;
  }

  // Строка со значением справа: например, «Подписчики, 11»
  function setRow(label, iconName, tile, value, onClick) {
    const row = infoRow({
      icon: iconName,
      tile: tile,
      title: label,
      onClick: onClick,
    });
    if (value) row.append(el("span", "svalue", value));
    return row;
  }

  // Текст с подписью под ним: описание, пункт «О себе»
  function valueRow(value, label) {
    const box = el("div", "gm-value");
    box.append(el("div", "prow-value", value), el("div", "prow-label", label));
    return box;
  }

  // Человек: аватар, имя и подпись
  function personRow(id, subtitle, onClick) {
    const me = currentMe();
    const row = el("button", "srow");
    row.type = "button";
    const text = el("span", "stext");
    const label = nameOf(id) + (id === me.id ? ", это вы" : "");
    text.append(el("span", "stitle", label), el("span", "ssub", subtitle));
    row.append(memberAvatar(id), text);
    row.addEventListener("click", onClick);
    return row;
  }

  function memberAvatar(id) {
    const node = el("div", "avatar gav", initials(nameOf(id)));
    node.style.backgroundImage = gradientFor(id);
    NovaDB.photoUrl(NovaDB.userById(id))
      .then((url) => {
        if (!url) return;
        node.textContent = "";
        node.style.backgroundImage = 'url("' + url + '")';
      })
      .catch(() => { });
    return node;
  }

  function chooseFile(onFile) {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.addEventListener("change", () => {
      const file = input.files && input.files[0];
      if (file) onFile(file);
    });
    input.click();
  }

  // Обрезает картинку по центру под нужный размер и сжимает в JPEG
  function imageBlob(file, w, h) {
    return new Promise((resolve, reject) => {
      if (!file.type.startsWith("image/")) {
        reject(new Error("Выберите изображение"));
        return;
      }
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.max(w / img.width, h / img.height);
        const sw = w / scale;
        const sh = h / scale;
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        canvas
          .getContext("2d")
          .drawImage(
            img,
            (img.width - sw) / 2,
            (img.height - sh) / 2,
            sw,
            sh,
            0,
            0,
            w,
            h,
          );
        URL.revokeObjectURL(url);
        canvas.toBlob(
          (blob) =>
            blob ? resolve(blob) : reject(new Error("Не удалось сжать фото")),
          "image/jpeg",
          0.85,
        );
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Не удалось открыть изображение"));
      };
      img.src = url;
    });
  }

  // kind: "avatar" или "banner". Картинка сохраняется в браузере, на сервер уходит её id
  function changePhoto(conv, kind) {
    const isBanner = kind === "banner";
    const size = isBanner ? BANNER : AVATAR;
    const column = isBanner ? "bannerId" : "avatarId";
    const oldId = conv[column];
    chooseFile((file) => {
      imageBlob(file, size.w, size.h)
        .then((blob) => NovaMedia.upload(blob))
        .then((id) => act(conv.id, "media", { kind: kind, id: id }))
        .then(() => {
          if (oldId) NovaMedia.remove(oldId);
          NovaChats.flash(isBanner ? "Баннер обновлён" : "Фото обновлено");
        })
        .catch(fail);
    });
  }

  function removePhoto(conv, kind) {
    const column = kind === "banner" ? "bannerId" : "avatarId";
    const oldId = conv[column];
    act(conv.id, "media", { kind: kind, id: null })
      .then(() => {
        if (oldId) NovaMedia.remove(oldId);
        NovaChats.flash("Удалено");
      })
      .catch(fail);
  }

  function photoMenu(conv, kind) {
    const isBanner = kind === "banner";
    const has = Boolean(conv[isBanner ? "bannerId" : "avatarId"]);
    const items = [
      {
        label: "Выбрать фото",
        icon: "camera",
        run: () => changePhoto(conv, kind),
      },
    ];
    if (has)
      items.push({
        label: "Удалить фото",
        icon: "trash",
        danger: true,
        run: () => removePhoto(conv, kind),
      });
    pick(isBanner ? "Баннер" : "Фото", items);
  }

  // Аватар канала или группы: инициалы на градиенте, а если есть фото, то фото
  function paintBig(node, conv) {
    node.textContent = initials(conv.name);
    node.style.backgroundImage = gradientFor(conv.id);
    node.style.backgroundSize = "cover";
    node.style.backgroundPosition = "center";
    if (!conv.avatarId) return;
    NovaDB.mediaUrl("conv-avatar:" + conv.avatarId)
      .then((url) => {
        if (!url) return;
        node.textContent = "";
        node.style.backgroundImage = 'url("' + url + '")';
      })
      .catch(() => { });
  }

  function paintBanner(node, conv) {
    node.style.backgroundImage = gradientFor(conv.id);
    if (!conv.bannerId) return;
    NovaDB.mediaUrl("conv-banner:" + conv.bannerId)
      .then((url) => {
        if (url) node.style.backgroundImage = 'url("' + url + '")';
      })
      .catch(() => { });
  }

  // ---------- Создание группы или канала ----------
  function openCreateSheet() {
    pick("Создать", [
      {
        label: "Новая группа",
        icon: "g-users",
        run: () => openCreateForm("group"),
      },
      {
        label: "Новый канал",
        icon: "megaphone",
        run: () => {
          if (currentMe().channel) fail(new Error("У вас уже есть канал"));
          else openCreateForm("channel");
        },
      },
    ]);
  }

  function openCreateForm(kind) {
    const isChannel = kind === "channel";
    const overlay = el("div", "overlay center");
    const form = el("form", "modal");
    form.noValidate = true;
    form.append(el("h2", "", isChannel ? "Новый канал" : "Новая группа"));

    const nameInput = field(form, "Название", 48);
    const aboutInput = isChannel ? fieldArea(form, "Описание", 120) : null;
    const peopleInput = field(
      form,
      isChannel
        ? "Администраторы: @username через запятую"
        : "Участники: @username через запятую",
      300,
    );
    peopleInput.placeholder = "@user1, @user2";
    form.append(
      el(
        "p",
        "auth-hint",
        isChannel
          ? "Писать посты смогут создатель и администраторы. Подписчики смогут комментировать."
          : "В группе пишут все участники. Людей можно добавить позже.",
      ),
    );

    const error = el("p", "form-error hidden");
    const row = el("div", "btn-row");
    const cancel = el("button", "ghost-btn", "Отмена");
    cancel.type = "button";
    const submit = el("button", "primary-btn", "Создать");
    submit.type = "submit";
    row.append(cancel, submit);
    form.append(error, row);

    cancel.addEventListener("click", () => overlay.remove());
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) overlay.remove();
    });

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      error.classList.add("hidden");
      const name = nameInput.value.trim();
      const min = isChannel ? 3 : 2;
      if (name.length < min) {
        error.textContent = "Название: не короче " + min + " символов";
        error.classList.remove("hidden");
        return;
      }
      const people = peopleInput.value
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const body = { name: name, people: people };
      if (isChannel) body.about = aboutInput.value.trim();

      submit.disabled = true;
      NovaDB.api("POST", isChannel ? "/api/channels" : "/api/groups", body)
        .then((res) =>
          NovaDB.refresh().then(() => {
            overlay.remove();
            NovaChats.open(res.id);
          }),
        )
        .catch((err) => {
          error.textContent = err.message;
          error.classList.remove("hidden");
          submit.disabled = false;
        });
    });

    overlay.append(form);
    app.append(overlay);
    nameInput.focus();
  }

  // Круглая кнопка с карандашом справа внизу списка чатов
  const fab = el("button", "fab");
  fab.type = "button";
  fab.title = "Создать группу или канал";
  fab.setAttribute("aria-label", "Создать группу или канал");
  fab.append(icon("pencil"));
  fab.addEventListener("click", openCreateSheet);
  document.querySelector(".sidebar").append(fab);

  // ---------- Состояние экрана и переходы ----------
  let screenNode = null; // открытый экран или null
  let view = null; // { kind, convId, mode, msgId, back, scrollEnd }
  const draft = { name: null, about: null, comment: "" };

  function closeScreen() {
    if (screenNode) screenNode.remove();
    screenNode = null;
    view = null;
    draft.name = null;
    draft.about = null;
    draft.comment = "";
  }

  // Показать экран без истории (из списка чатов, шапки или меню)
  function show(next) {
    if (screenNode) screenNode.remove();
    screenNode = null;
    if (next.kind !== "edit") {
      draft.name = null;
      draft.about = null;
    }
    view = next;
    render();
  }

  // Открыть вложенный экран и запомнить, куда вернуться
  function push(next) {
    next.back = view;
    show(next);
  }

  function goBack() {
    if (view && view.back) show(view.back);
    else closeScreen();
  }

  function titleBar(title) {
    const head = el("header", "settings-head");
    head.append(iconBtn("back", "Назад", goBack), el("h2", "", title));
    return head;
  }

  // Перерисовка открытого экрана по текущим данным
  function render() {
    if (!view) return;
    const conv = NovaDB.get(view.convId);
    const user = currentMe();
    if (!conv || !user) {
      closeScreen();
      return;
    }

    let node;
    if (view.kind === "comments") {
      const msg = conv.messages.find((m) => m.id === view.msgId);
      if (!msg) {
        closeScreen();
        return;
      }
      node = buildComments(conv, msg);
    } else if (view.kind === "edit") {
      node = buildEdit(conv);
    } else if (view.kind === "list") {
      node = buildList(conv, view.mode);
    } else {
      node = buildInfo(conv);
    }
    const oldBody = screenNode
      ? screenNode.querySelector(".settings-body")
      : null;
    const top = oldBody ? oldBody.scrollTop : 0;
    if (screenNode) screenNode.replaceWith(node);
    else app.append(node);
    screenNode = node;

    const body = node.querySelector(".settings-body");
    if (body) body.scrollTop = view.scrollEnd ? body.scrollHeight : top;
    view.scrollEnd = false;
  }

  // ---------- Экран «как видят другие» ----------
  function buildInfo(conv) {
    const user = currentMe();
    const owner = isOwner(conv, user.id);
    const member = isMember(conv, user.id);
    const isChannel = conv.kind === "channel";

    const node = el("section", "pscreen gm-screen");
    const top = el("header", "ptop");
    top.append(iconBtn("back", "Назад", goBack));
    node.append(top);

    const body = el("div", "settings-body");
    const banner = el("div", "gm-banner");
    paintBanner(banner, conv);
    body.append(banner);

    const profile = el("div", "gm-profile");
    const avwrap = el("div", "gm-avwrap");
    const avatar = el("div", "gm-avatar");
    paintBig(avatar, conv);
    avwrap.append(avatar);
    profile.append(
      avwrap,
      el("div", "gm-name", conv.name),
      el(
        "div",
        "gm-sub",
        countText(conv.members.length, isChannel ? SUB_FORMS : MEMBER_FORMS),
      ),
    );

    const actions = el("div", "gm-actions");
    if (owner) {
      actions.append(
        actionBtn("edit", "Изменить", () =>
          push({ kind: "edit", convId: conv.id }),
        ),
      );
    } else if (isChannel) {
      if (member)
        actions.append(
          actionBtn("bell-off", "Отписаться", () => leaveChat(conv)),
        );
      else
        actions.append(
          actionBtn("bell", "Подписаться", () => subscribe(conv, true)),
        );
    }
    actions.append(actionBtn("more", "Ещё", () => moreMenu(conv)));
    profile.append(actions);
    body.append(profile, divider());

    body.append(
      valueRow(conv.about ? conv.about : "Описание не указано", "Описание"),
      divider(),
    );

    const creator = NovaDB.userById(conv.ownerId);
    const creatorBox = el("div", "gm-sec");
    creatorBox.append(el("div", "gm-sec-title", "Создатель"));
    creatorBox.append(
      personRow(
        conv.ownerId,
        creator && creator.username ? "@" + creator.username : "создатель",
        () => NovaUserView.open(conv.ownerId),
      ),
    );
    body.append(creatorBox, divider());

    const lists = el("div", "gm-sec");
    lists.append(
      setRow(
        isChannel ? "Подписчики" : "Участники",
        "g-users",
        "#4cc26b",
        String(conv.members.length),
        () => push({ kind: "list", convId: conv.id, mode: "members" }),
      ),
      setRow(
        "Администраторы",
        "g-admin",
        "#f5a33b",
        String(1 + conv.admins.length),
        () => push({ kind: "list", convId: conv.id, mode: "admins" }),
      ),
    );
    body.append(lists, divider());

    const bottom = el("div", "gm-sec");
    if (owner) {
      bottom.append(
        infoRow({
          icon: "trash",
          tile: "#ef5b5b",
          title: isChannel ? "Удалить канал" : "Удалить группу",
          danger: true,
          onClick: () => destroyChat(conv),
        }),
      );
    } else if (member) {
      bottom.append(
        infoRow({
          icon: "logout",
          tile: "#ef5b5b",
          title: isChannel ? "Отписаться от канала" : "Покинуть группу",
          danger: true,
          onClick: () => leaveChat(conv),
        }),
      );
    }
    body.append(bottom);

    node.append(body);
    return node;
  }

  function subscribe(conv, on) {
    act(conv.id, "subscribe", { on: on })
      .then(() => NovaChats.flash(on ? "Вы подписались" : "Вы отписались"))
      .catch(fail);
  }

  function leaveChat(conv) {
    const question =
      conv.kind === "channel" ? "Отписаться от канала?" : "Покинуть группу?";
    if (!window.confirm(question)) return;
    NovaDB.deleteChat(conv.id)
      .then(() =>
        NovaChats.flash(
          conv.kind === "channel" ? "Вы отписались" : "Вы покинули группу",
        ),
      )
      .catch(fail);
  }

  function destroyChat(conv) {
    const question =
      conv.kind === "channel"
        ? "Удалить канал для всех? Это нельзя отменить."
        : "Удалить группу для всех? Это нельзя отменить.";
    if (!window.confirm(question)) return;
    act(conv.id, "destroy")
      .then(() => {
        closeScreen();
        NovaChats.flash("Удалено");
      })
      .catch(fail);
  }

  // Меню «Ещё»: зависит от того, кто смотрит
  function moreMenu(conv) {
    const user = currentMe();
    const owner = isOwner(conv, user.id);
    const member = isMember(conv, user.id);
    const isChannel = conv.kind === "channel";
    const items = [];
    if (owner) {
      items.push({
        label: "Изменить",
        icon: "edit",
        run: () => push({ kind: "edit", convId: conv.id }),
      });
      items.push({
        label: isChannel ? "Удалить канал" : "Удалить группу",
        icon: "trash",
        danger: true,
        run: () => destroyChat(conv),
      });
    } else {
      if (isChannel && !member)
        items.push({
          label: "Подписаться",
          icon: "bell",
          run: () => subscribe(conv, true),
        });
      if (member) {
        items.push({
          label: isChannel ? "Отписаться" : "Покинуть группу",
          icon: "logout",
          danger: true,
          run: () => leaveChat(conv),
        });
      }
      items.push({
        label: "Профиль создателя",
        icon: "user",
        run: () => NovaUserView.open(conv.ownerId),
      });
    }
    if (!owner) {
      items.push({
        label: "Пожаловаться",
        icon: "rep-flag",
        danger: true,
        run: () =>
          NovaReports.open({ type: "conv", convId: conv.id, name: conv.name }),
      });
    }
    pick(conv.name, items);
  }

  // ---------- Редактирование (только владелец) ----------
  function buildEdit(conv) {
    const user = currentMe();
    if (!isOwner(conv, user.id)) return buildInfo(conv);

    const isChannel = conv.kind === "channel";
    const node = el("section", "pscreen gm-screen");
    node.append(titleBar(isChannel ? "Канал" : "Группа"));
    const body = el("div", "settings-body");

    const banner = el("div", "gm-banner");
    paintBanner(banner, conv);
    banner.append(
      cameraButton("gm-banner-cam", "Сменить баннер", () =>
        photoMenu(conv, "banner"),
      ),
    );
    body.append(banner);

    const profile = el("div", "gm-profile");
    const avwrap = el("div", "gm-avwrap");
    const avatar = el("div", "gm-avatar");
    paintBig(avatar, conv);
    avwrap.append(
      avatar,
      cameraButton("gm-avcam", "Сменить фото", () => photoMenu(conv, "avatar")),
    );
    profile.append(avwrap);
    body.append(profile);

    // Название и описание. Черновик сохраняется, даже если экран перерисовался
    const form = el("form", "gm-form");
    form.noValidate = true;
    const nameInput = field(
      form,
      isChannel ? "Название канала" : "Название группы",
      48,
    );
    nameInput.value = draft.name !== null ? draft.name : conv.name;
    nameInput.addEventListener("input", () => {
      draft.name = nameInput.value;
    });
    let aboutInput = null;
    if (isChannel) {
      aboutInput = fieldArea(form, "Описание", 120);
      aboutInput.value = draft.about !== null ? draft.about : conv.about || "";
      aboutInput.addEventListener("input", () => {
        draft.about = aboutInput.value;
      });
    }
    const save = el("button", "primary-btn", "Сохранить");
    save.type = "submit";
    form.append(save);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const name = nameInput.value.trim();
      const min = isChannel ? 3 : 2;
      if (name.length < min) {
        fail(new Error("Название: не короче " + min + " символов"));
        return;
      }
      const about = aboutInput ? aboutInput.value.trim() : "";
      act(conv.id, "rename", { name: name, about: about })
        .then(() => {
          draft.name = null;
          draft.about = null;
          NovaChats.flash("Сохранено");
        })
        .catch(fail);
    });
    body.append(form, divider());

    // Разделы управления. Всё, что ещё не работает, отмечено как «Скоро»
    const soon = () =>
      NovaChats.flash("Скоро: этот раздел появится в следующих версиях");
    const rows = el("div", "gm-sec");
    if (isChannel) {
      rows.append(
        setRow("Тип канала", "g-globe", "#4d7ff0", "Публичный", () =>
          NovaChats.flash(
            "Закрытые каналы появятся вместе со ссылками-приглашениями",
          ),
        ),
      );
    }
    rows.append(
      setRow(
        "Реакции",
        "heart",
        "#ef5b5b",
        String(NovaDB.reactionList().length),
        soon,
      ),
      setRow("Ссылки-приглашения", "g-link", "#2fb3c4", "", soon),
      setRow(
        "Администраторы",
        "g-admin",
        "#f5a33b",
        String(1 + conv.admins.length),
        () => push({ kind: "list", convId: conv.id, mode: "admins" }),
      ),
      setRow(
        isChannel ? "Подписчики" : "Участники",
        "g-users",
        "#4cc26b",
        String(conv.members.length),
        () => push({ kind: "list", convId: conv.id, mode: "members" }),
      ),
    );
    if (isChannel) {
      rows.append(
        setRow("Удалённые пользователи", "g-remove", "#8a95a3", "", soon),
        setRow("Последние действия", "g-clock", "#a174e6", "", soon),
      );
    }
    body.append(rows, divider());

    const bottom = el("div", "gm-sec");
    bottom.append(
      infoRow({
        icon: "trash",
        tile: "#ef5b5b",
        title: isChannel ? "Удалить канал" : "Удалить группу",
        danger: true,
        onClick: () => destroyChat(conv),
      }),
    );
    body.append(bottom);

    node.append(body);
    return node;
  }

  // ---------- Списки: подписчики, участники, администраторы ----------
  // Добавление по @username: создатель и администраторы
  function addForm(conv) {
    const form = el("form", "gm-add");
    const row = el("div", "gadd");
    const input = el("input", "gadd-input");
    input.type = "text";
    input.placeholder = "@username";
    input.autocomplete = "off";
    const btn = el("button", "primary-btn gadd-btn", "Добавить");
    btn.type = "submit";
    row.append(input, btn);
    form.append(row);

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const username = input.value.trim().replace(/^@/, "").toLowerCase();
      const person = username ? NovaDB.findByUsername(username) : null;
      if (!person || person.id === NovaDB.BOT_ID) {
        fail(new Error("Пользователь с таким @username не найден"));
        return;
      }
      if (isMember(conv, person.id)) {
        fail(new Error("Уже в списке"));
        return;
      }
      input.value = "";
      act(conv.id, "members", { userId: person.id, on: true })
        .then(() => NovaChats.flash("Добавлено"))
        .catch(fail);
    });
    return form;
  }

  function buildList(conv, mode) {
    const user = currentMe();
    const adminsMode = mode === "admins";
    const isChannel = conv.kind === "channel";
    const node = el("section", "pscreen gm-screen");
    node.append(
      titleBar(
        adminsMode ? "Администраторы" : isChannel ? "Подписчики" : "Участники",
      ),
    );
    const body = el("div", "settings-body");

    if (!adminsMode && isStaff(conv, user.id)) body.append(addForm(conv));

    const ids = listIds(conv, mode);
    const forms = adminsMode
      ? ADMIN_FORMS
      : isChannel
        ? SUB_FORMS
        : MEMBER_FORMS;
    body.append(el("div", "gm-sec-title", countText(ids.length, forms)));
    const list = el("div", "gm-sec");
    ids.forEach((id) =>
      list.append(
        personRow(id, roleLabel(conv, id), () => memberMenu(conv, id)),
      ),
    );
    body.append(list);

    node.append(body);
    return node;
  }

  function setRole(conv, id, on) {
    act(conv.id, "role", { userId: id, admin: on })
      .then(() =>
        NovaChats.flash(on ? "Назначен администратором" : "Права сняты"),
      )
      .catch(fail);
  }

  function removeMember(conv, id) {
    if (!window.confirm("Удалить " + nameOf(id) + "?")) return;
    act(conv.id, "members", { userId: id, on: false }).catch(fail);
  }

  // Меню участника: профиль, роль, удаление
  function memberMenu(conv, id) {
    const user = currentMe();
    const items = [];
    if (id !== user.id && NovaDB.userById(id)) {
      items.push({
        label: "Открыть профиль",
        icon: "user",
        run: () => NovaUserView.open(id),
      });
    }
    if (id !== user.id && !isOwner(conv, id)) {
      if (isOwner(conv, user.id)) {
        if (isAdmin(conv, id)) {
          items.push({
            label: "Убрать из администраторов",
            icon: "g-admin",
            run: () => setRole(conv, id, false),
          });
        } else {
          items.push({
            label: "Сделать администратором",
            icon: "g-admin",
            run: () => setRole(conv, id, true),
          });
        }
      }
      if (
        isStaff(conv, user.id) &&
        (isOwner(conv, user.id) || !isAdmin(conv, id))
      ) {
        items.push({
          label:
            conv.kind === "channel" ? "Удалить из канала" : "Удалить из группы",
          icon: "g-remove",
          danger: true,
          run: () => removeMember(conv, id),
        });
      }
    }
    if (items.length) pick(nameOf(id), items);
  }

  // ---------- Комментарии ----------
  function commentRow(c) {
    const row = el("div", "gcomment");
    const head = el("div", "gcomment-head");
    head.append(
      el("span", "gcomment-name", nameOf(c.from)),
      el("span", "gcomment-time", timeText(c.time)),
    );
    row.append(head, el("div", "gcomment-text", c.text));
    return row;
  }

  function commentComposer(conv, msg) {
    const form = el("form", "composer gcomposer");
    const pill = el("div", "composer-pill");
    const input = el("input", "gc-input");
    input.type = "text";
    input.placeholder = "Комментарий";
    input.maxLength = 1000;
    input.value = draft.comment;
    input.addEventListener("input", () => {
      draft.comment = input.value;
    });

    const send = el("button", "send-btn");
    send.type = "submit";
    send.title = "Отправить";
    send.append(icon("send"));

    pill.append(input);
    form.append(pill, send);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      draft.comment = "";
      if (view) view.scrollEnd = true;
      act(conv.id, "comment", { msgId: msg.id, text: text }).catch(fail);
    });
    return form;
  }

  function buildComments(conv, msg) {
    const user = currentMe();
    const node = el("section", "pscreen gm-screen");
    node.append(titleBar("Комментарии"));
    const body = el("div", "settings-body");
    const post = el("div", "gpost");
    post.append(
      el("div", "gpost-author", conv.name),
      el("div", "gpost-text", clip(msg.text)),
    );
    body.append(post);

    const comments = msg.comments || [];
    if (!comments.length)
      body.append(el("div", "empty-note", "Комментариев пока нет"));
    comments.forEach((c) => body.append(commentRow(c)));

    node.append(body);
    if (isMember(conv, user.id)) node.append(commentComposer(conv, msg));
    return node;
  }

  // ---------- Публичный API для app.js ----------
  window.NovaGroups = {
    openManage(convId) {
      show({ kind: "info", convId: convId });
    },
    openComments(convId, msgId) {
      draft.comment = "";
      show({ kind: "comments", convId: convId, msgId: msgId, scrollEnd: true });
    },
    refresh() {
      render();
    },
  };
})();
