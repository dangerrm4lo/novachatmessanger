// ============================================================
//  NovaChat: список чатов, переписка и действия.
//  Данные: NovaDB (db.js). Вход: auth.js вызывает window.startApp.
//  Группы, каналы, комментарии: groups.js (window.NovaGroups).
//  Меню действий: ПКМ на ПК, долгое нажатие на телефоне.
// ============================================================

const ACTION_SYMBOLS = {
  "act-ban": '<circle cx="12" cy="12" r="9" /><path d="M5.6 5.6l12.8 12.8" />',
  "act-unlock":
    '<rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 7.7-1.5" />',
  "act-copy":
    '<rect x="8" y="8" width="13" height="13" rx="2" /><path d="M4 16V5a2 2 0 0 1 2-2h11" />',
  "act-reply":
    '<path d="M9 17l-5-5 5-5" /><path d="M4 12h10a6 6 0 0 1 6 6v1" />',
  "act-history":
    '<path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5M12 7v5l3 2" />',
  "act-unpin":
    '<path d="M12 17v5M5 17h14l-2-7V4h1V2H6v2h1v6z" /><path d="M3 3l18 18" />',
  "act-users":
    '<circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 2.9-6.5 6.5-6.5s6.5 2.9 6.5 6.5" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20c0-3-1.9-5.4-4.5-6.2" />',
  "verified-on":
    '<circle cx="12" cy="12" r="10" fill="#ffffff" stroke="none" /><path d="M7.5 12.4l3 3 6-6.2" fill="none" stroke="#1f8f7b" stroke-width="2.2" />',
};

document.body.insertAdjacentHTML(
  "afterbegin",
  '<svg class="sprite" aria-hidden="true">' +
  Object.keys(ACTION_SYMBOLS)
    .map(
      (key) =>
        '<symbol id="i-' +
        key +
        '" viewBox="0 0 24 24">' +
        ACTION_SYMBOLS[key] +
        "</symbol>",
    )
    .join("") +
  "</svg>",
);

const SVG_NS = "http://www.w3.org/2000/svg";
const THEME_KEY = "novachat-theme";
const AVATAR_PALETTES = [
  ["#ff8a65", "#e64a19"],
  ["#4db6ac", "#00796b"],
  ["#7986cb", "#3949ab"],
  ["#f06292", "#c2185b"],
  ["#aed581", "#558b2f"],
  ["#4fc3f7", "#0277bd"],
  ["#ffb74d", "#ef6c00"],
];

// ---------- Состояние ----------
let me = null; // свой аккаунт (копия из db.js)
let activeId = null; // открытый чат
let searchQuery = "";
let booted = false;
let composerMode = null; // { kind: "reply" | "edit", convId, msg } или null
let menuLayer = null; // открытое контекстное меню
let pickerLayer = null; // окно «Переслать в...»
let toastTimer = 0;

// ---------- Элементы страницы ----------
const $ = (id) => document.getElementById(id);
const app = $("app");
const chatList = $("chatList");
const searchInput = $("searchInput");
const themeBtn = $("themeBtn");
const backBtn = $("backBtn");
const emptyState = $("emptyState");
const chatView = $("chatView");
const chatAvatar = $("chatAvatar");
const chatName = $("chatName");
const chatVerified = $("chatVerified");
const chatStatus = $("chatStatus");
const callBtn = $("callBtn");
const statsBtn = $("statsBtn");
const pinnedBar = $("pinnedBar");
const pinnedText = $("pinnedText");
const messagesEl = $("messages");
const scrollDownBtn = $("scrollDownBtn");
const composer = $("composer");
const messageInput = $("messageInput");
const sendBtn = $("sendBtn");
const micBtn = $("micBtn");
const channelFooter = $("channelFooter");
const muteBtn = $("muteBtn");

// Полоса «ответ / редактирование» над полем ввода и всплывающее сообщение
const replyBar = el("div", "reply-bar hidden");
const toastNode = el("div", "toast");

// ---------- Помощники ----------
const findActive = () => (activeId ? NovaDB.get(activeId) : null);
const isMember = (conv, id) => conv.members.indexOf(id) !== -1;
const isPinned = (conv) => conv.kind === "bot";
const lastOf = (conv) =>
  conv.messages.length ? conv.messages[conv.messages.length - 1] : null;
const lastTime = (conv) => (lastOf(conv) ? lastOf(conv).time : 0);
const isNearBottom = () =>
  messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight <
  120;
const otherId = (conv) => conv.members.find((x) => x !== me.id);

// Личный чат и бот: собеседник. Группы и каналы: открываем экран участников
const isDirect = (conv) => conv.kind === "private" || conv.kind === "bot";
// Канал видно всем, личный чат и группу только участникам
const canView = (conv) => conv.kind === "channel" || isMember(conv, me.id);

// Создатель или администратор канала или группы
function hasStaff(conv, id) {
  const admins = conv.admins || [];
  return conv.ownerId === id || admins.indexOf(id) !== -1;
}

// Писать можно: в личный чат, если собеседник не заблокирован;
// в канал только создателю и админам; в группу всем участникам
function canWrite(conv) {
  if (conv.kind === "private") return !NovaDB.isBlocked(otherId(conv));
  if (conv.kind === "channel") return hasStaff(conv, me.id);
  if (conv.kind === "group") return isMember(conv, me.id);
  return false;
}

// Закреплять в канале и группе могут только администраторы
function canPin(conv) {
  if (conv.kind === "channel" || conv.kind === "group")
    return hasStaff(conv, me.id);
  return true;
}

// Удалять у всех: свои сообщения, а в канале и группе ещё и администраторам
function canDeleteAll(conv, msg) {
  if (msg.from === me.id) return true;
  return (
    conv.kind !== "private" && conv.kind !== "bot" && hasStaff(conv, me.id)
  );
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// SVG-иконка из спрайта
function icon(name, cls) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", cls || "icon");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(SVG_NS, "use");
  use.setAttribute("href", "#i-" + name);
  svg.append(use);
  return svg;
}

function hashId(id) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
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
const formatCompact = (n) =>
  n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, "") + "K" : String(n);

function formatTime(ts) {
  return new Date(ts).toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatListTime(ts) {
  const d = new Date(ts);
  if (d.toDateString() === new Date().toDateString()) return formatTime(ts);
  return d.toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
}

function formatDateLabel(ts) {
  const d = new Date(ts);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Сегодня";
  if (d.toDateString() === yesterday.toDateString()) return "Вчера";
  return d.toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
}

function senderName(id) {
  const p = NovaDB.userById(id);
  return p ? p.name : "Аккаунт";
}

// ---------- Собеседники и названия ----------
// Личный чат и бот: второй участник. Канал: создатель (для галочки)
function otherPerson(conv) {
  if (conv.kind === "channel") return NovaDB.userById(conv.ownerId);
  if (isDirect(conv)) return NovaDB.userById(otherId(conv));
  return null;
}

// У каналов и групп своего фото нет: только инициалы
function avatarPerson(conv) {
  return isDirect(conv) ? otherPerson(conv) : null;
}

function convTitle(conv) {
  if (conv.kind === "channel" || conv.kind === "group") return conv.name;
  if (conv.kind === "bot")
    return otherPerson(conv) ? otherPerson(conv).name : "NovaChat";
  const p = otherPerson(conv);
  return p ? p.name : "Аккаунт удалён";
}

function isVerified(conv) {
  const p = otherPerson(conv);
  return Boolean(p && p.verified);
}

// Круглая аватарка: градиент с инициалами, а если есть фото, то фото поверх.
// loadPhoto возвращает Promise с адресом картинки или null.
function paintAvatar(node, name, seed, loadPhoto) {
  const sameSeed = node.dataset.seed === seed;
  const pair = AVATAR_PALETTES[hashId(seed) % AVATAR_PALETTES.length];
  const gradient = "linear-gradient(135deg, " + pair[0] + ", " + pair[1] + ")";
  node.dataset.seed = seed;
  node.style.backgroundSize = "cover";
  node.style.backgroundPosition = "center";

  if (!(sameSeed && node.dataset.photo)) {
    node.textContent = initials(name);
    node.style.backgroundImage = gradient;
  }

  loadPhoto()
    .then((url) => {
      if (node.dataset.seed !== seed) return;
      if (!url) {
        node.dataset.photo = "";
        node.textContent = initials(name);
        node.style.backgroundImage = gradient;
        return;
      }
      node.dataset.photo = url;
      node.textContent = "";
      node.style.backgroundImage = 'url("' + url + '")';
    })
    .catch(() => { });
  return node;
}

// Фото чата: у группы и канала своё, у личного чата и бота фото собеседника
function photoFor(conv) {
  if (conv.avatarId) return NovaDB.mediaUrl("conv-avatar:" + conv.avatarId);
  return NovaDB.photoUrl(avatarPerson(conv));
}

function avatarFor(conv) {
  return paintAvatar(el("div", "avatar"), convTitle(conv), conv.id, () =>
    photoFor(conv),
  );
}

// Прокручивать вниз, если уже внизу или последнее сообщение наше
function shouldStick(conv) {
  if (!conv) return false;
  if (isNearBottom()) return true;
  return Boolean(lastOf(conv) && lastOf(conv).from === me.id);
}

// ---------- Всплывающие сообщения и ошибки ----------
function flash(text) {
  toastNode.textContent = text;
  toastNode.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastNode.classList.remove("show"), 1800);
}

function fail(err) {
  flash(err && err.message ? err.message : "Что-то пошло не так");
}

function openManage(id) {
  if (window.NovaGroups) NovaGroups.openManage(id);
}

// ---------- Контекстное меню ----------
function menuItem(label, iconName, run, danger) {
  return { label: label, icon: iconName, run: run, danger: Boolean(danger) };
}

function closeActions() {
  if (menuLayer) {
    menuLayer.remove();
    menuLayer = null;
  }
}

function closePicker() {
  if (pickerLayer) {
    pickerLayer.remove();
    pickerLayer = null;
  }
}

// Ряд эмодзи-реакций внутри меню
function buildEmojiRow(group) {
  const row = el("div", "ctx-emojis");
  group.list.forEach((item) => {
    const btn = el(
      "button",
      item.active ? "ctx-emoji on" : "ctx-emoji",
      item.emoji,
    );
    btn.type = "button";
    btn.addEventListener("click", () => {
      closeActions();
      group.onPick(item.emoji);
    });
    row.append(btn);
  });
  return row;
}

// Ставит меню у курсора. Если не помещается, сдвигает внутрь экрана
function placeBox(box, point) {
  const pad = 8;
  let x = point.x;
  let y = point.y;
  const w = box.offsetWidth;
  const h = box.offsetHeight;
  if (x + w > window.innerWidth - pad) x = window.innerWidth - w - pad;
  if (y + h > window.innerHeight - pad) y = window.innerHeight - h - pad;
  box.style.left = Math.max(pad, x) + "px";
  box.style.top = Math.max(pad, y) + "px";
}

// На телефоне меню снизу, на ПК рядом с курсором
function openActions(point, title, items) {
  closeActions();
  const phone = window.innerWidth < 680;
  const layer = el("div", phone ? "ctx-layer phone" : "ctx-layer");
  const box = el("div", phone ? "ctx-menu ctx-sheet" : "ctx-menu");
  if (title) box.append(el("div", "ctx-title", title));

  items.forEach((item) => {
    if (item.sep) {
      box.append(el("div", "ctx-sep"));
    } else if (item.emojis) {
      box.append(buildEmojiRow(item));
    } else {
      const btn = el("button", item.danger ? "ctx-item danger" : "ctx-item");
      btn.type = "button";
      btn.append(icon(item.icon, "icon small"), el("span", "", item.label));
      btn.addEventListener("click", () => {
        closeActions();
        item.run();
      });
      box.append(btn);
    }
  });

  layer.append(box);
  layer.addEventListener("click", (e) => {
    if (e.target === layer) closeActions();
  });
  layer.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    closeActions();
  });
  app.append(layer);
  menuLayer = layer;
  if (!phone) placeBox(box, point);
}

function showMenuFor(point, build) {
  const data = build();
  if (data.items.length) openActions(point, data.title, data.items);
}

// ПКМ на ПК, долгое нажатие (450 мс) на телефоне
function attachMenu(node, build) {
  node.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    showMenuFor({ x: e.clientX, y: e.clientY }, build);
  });

  let timer = 0;
  let startX = 0;
  let startY = 0;
  node.addEventListener(
    "touchstart",
    (e) => {
      const t = e.touches[0];
      startX = t.clientX;
      startY = t.clientY;
      node.dataset.longpress = "";
      clearTimeout(timer);
      timer = setTimeout(() => {
        node.dataset.longpress = "1";
        if (navigator.vibrate) navigator.vibrate(10);
        showMenuFor({ x: startX, y: startY }, build);
      }, 450);
    },
    { passive: true },
  );
  node.addEventListener(
    "touchmove",
    (e) => {
      const t = e.touches[0];
      if (
        Math.abs(t.clientX - startX) > 10 ||
        Math.abs(t.clientY - startY) > 10
      )
        clearTimeout(timer);
    },
    { passive: true },
  );
  node.addEventListener("touchend", () => clearTimeout(timer));
  node.addEventListener("touchcancel", () => clearTimeout(timer));
}

// После долгого нажатия обычный клик не открывает чат
function guardTap(node, fn) {
  return () => {
    if (node.dataset.longpress === "1") {
      node.dataset.longpress = "";
      return;
    }
    fn();
  };
}

// Опасные действия подтверждаем стандартным окном
function confirmDo(question, run) {
  if (!window.confirm(question)) return;
  Promise.resolve().then(run).catch(fail);
}

function copyText(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(
      () => flash("Скопировано"),
      () => flash("Не удалось скопировать"),
    );
    return;
  }
  flash("Браузер не разрешил копирование");
}

function pinIt(conv, msgId) {
  NovaDB.pinMessage(conv.id, msgId).catch(fail);
}

function toggleBlock(person, on) {
  NovaDB.setBlocked(person.id, on)
    .then(() =>
      flash(on ? "Пользователь заблокирован" : "Пользователь разблокирован"),
    )
    .catch(fail);
}

function blockItem(person) {
  if (NovaDB.isBlocked(person.id))
    return menuItem("Разблокировать", "act-unlock", () =>
      toggleBlock(person, false),
    );
  return menuItem(
    "Заблокировать",
    "act-ban",
    () => toggleBlock(person, true),
    true,
  );
}

// Меню чата в списке: зависит от типа чата
function chatActions(conv) {
  const items = [];
  if (conv.kind === "private") {
    const other = otherPerson(conv);
    if (other) {
      items.push(
        menuItem("Открыть профиль", "user", () => NovaUserView.open(other.id)),
      );
      items.push(blockItem(other));
      items.push(
        menuItem(
          "Пожаловаться",
          "rep-flag",
          () =>
            NovaReports.open({
              type: "user",
              userId: other.id,
              name: other.name,
            }),
          true,
        ),
      );
    }
    items.push(
      menuItem("Очистить историю", "act-history", () =>
        confirmDo("Очистить историю? Сообщения исчезнут только у вас.", () =>
          NovaDB.clearHistory(conv.id),
        ),
      ),
    );
    items.push(
      menuItem(
        "Удалить чат",
        "trash",
        () =>
          confirmDo(
            "Удалить чат из списка? Собеседник сохранит переписку.",
            () => NovaDB.deleteChat(conv.id),
          ),
        true,
      ),
    );
  } else if (conv.kind === "bot") {
    items.push(
      menuItem("Очистить историю", "act-history", () =>
        confirmDo("Очистить историю? Сообщения исчезнут только у вас.", () =>
          NovaDB.clearHistory(conv.id),
        ),
      ),
    );
  } else if (conv.kind === "channel") {
    items.push(
      menuItem("Информация о канале", "act-users", () => openManage(conv.id)),
    );
    if (conv.ownerId !== me.id && isMember(conv, me.id)) {
      items.push(
        menuItem("Отписаться", "bell-off", () =>
          NovaDB.setSubscribed(conv.id, me.id, false),
        ),
      );
    }
  } else if (conv.kind === "group") {
    items.push(
      menuItem("Участники и настройки", "act-users", () => openManage(conv.id)),
    );
    if (conv.ownerId !== me.id) {
      items.push(
        menuItem(
          "Покинуть группу",
          "logout",
          () => confirmDo("Покинуть группу?", () => NovaDB.deleteChat(conv.id)),
          true,
        ),
      );
    }
  }
  return { title: convTitle(conv), items: items };
}

// Меню человека из поиска
function personActions(person) {
  const items = [
    menuItem("Открыть профиль", "user", () => NovaUserView.open(person.id)),
  ];
  if (!NovaDB.isSystem(person.id) && person.id !== me.id) {
    items.push(
      menuItem("Написать", "comment", () => openPrivateChat(person.id)),
    );
    items.push(blockItem(person));
    items.push(
      menuItem(
        "Пожаловаться",
        "rep-flag",
        () =>
          NovaReports.open({
            type: "user",
            userId: person.id,
            name: person.name,
          }),
        true,
      ),
    );
  }
  return { title: person.name, items: items };
}

function hasMyReaction(msg, emoji) {
  const list =
    msg.reactions && msg.reactions[emoji] ? msg.reactions[emoji] : [];
  return list.indexOf(me.id) !== -1;
}

// Меню сообщения: реакции, комментарии, ответ, копирование, пересылка, закреп, правка, удаление
function messageActions(conv, msg) {
  const mine = msg.from === me.id;
  const writable = canWrite(conv);
  const items = [];

  const emojis = NovaDB.reactionList();
  if (emojis.length) {
    items.push({
      emojis: true,
      list: emojis.map((emoji) => ({
        emoji: emoji,
        active: hasMyReaction(msg, emoji),
      })),
      onPick: (emoji) => NovaDB.react(conv.id, msg.id, emoji).catch(fail),
    });
  }

  if (conv.kind === "channel") {
    if (isMember(conv, me.id) && window.NovaGroups) {
      items.push(
        menuItem("Комментарии", "comment", () =>
          NovaGroups.openComments(conv.id, msg.id),
        ),
      );
    }
  } else if (writable) {
    items.push(
      menuItem("Ответить", "act-reply", () =>
        setComposerMode("reply", conv, msg),
      ),
    );
  }

  items.push(menuItem("Копировать", "act-copy", () => copyText(msg.text)));
  items.push(menuItem("Переслать", "forward", () => openForward(msg)));

  if (canPin(conv)) {
    if (conv.pinnedId === msg.id)
      items.push(menuItem("Открепить", "act-unpin", () => pinIt(conv, null)));
    else items.push(menuItem("Закрепить", "pin", () => pinIt(conv, msg.id)));
  }
  if (mine && writable && conv.kind === "private") {
    items.push(
      menuItem("Редактировать", "edit", () =>
        setComposerMode("edit", conv, msg),
      ),
    );
  }

  if (!mine && conv.kind !== "bot") {
    items.push(
      menuItem(
        "Пожаловаться",
        "rep-flag",
        () =>
          NovaReports.open({
            type: "message",
            convId: conv.id,
            msgId: msg.id,
            text: msg.text,
          }),
        true,
      ),
    );
  }

  items.push({ sep: true });
  if (canDeleteAll(conv, msg)) {
    items.push(
      menuItem(
        "Удалить у всех",
        "trash",
        () =>
          confirmDo("Удалить сообщение у всех?", () =>
            NovaDB.deleteMessage(conv.id, msg.id, true),
          ),
        true,
      ),
    );
  }
  items.push(
    menuItem(
      "Удалить у меня",
      "trash",
      () =>
        confirmDo("Удалить сообщение только у вас?", () =>
          NovaDB.deleteMessage(conv.id, msg.id, false),
        ),
      true,
    ),
  );
  return { title: "", items: items };
}

// Окно «Переслать в...»: список своих чатов, куда можно писать
function openForward(msg) {
  closeActions();
  closePicker();
  const layer = el("div", "overlay");
  const sheet = el("div", "sheet");
  sheet.append(el("p", "sheet-title", "Переслать в..."));

  const list = el("div", "fwd-list");
  const targets = NovaDB.visibleFor(me.id).filter(
    (c) => c.kind !== "bot" && canWrite(c),
  );
  if (targets.length === 0)
    list.append(el("div", "empty-list", "Некуда переслать"));
  targets.forEach((c) => {
    const btn = el("button", "sheet-item");
    btn.type = "button";
    btn.append(
      icon(c.kind === "channel" ? "megaphone" : "act-users", "icon small"),
      el("span", "", convTitle(c)),
    );
    btn.addEventListener("click", () => {
      closePicker();
      NovaDB.send(c.id, msg.text, { fwd: { from: msg.from } })
        .then(() => {
          openChat(c.id);
          flash("Переслано");
        })
        .catch(fail);
    });
    list.append(btn);
  });

  const cancel = el("button", "sheet-item cancel", "Отмена");
  cancel.type = "button";
  cancel.addEventListener("click", closePicker);
  sheet.append(list, cancel);
  layer.append(sheet);
  layer.addEventListener("click", (e) => {
    if (e.target === layer) closePicker();
  });
  app.append(layer);
  pickerLayer = layer;
}

// ---------- Список чатов и поиск ----------
function cleanQuery() {
  return searchQuery.trim().replace(/^@/, "").toLowerCase();
}

// Сначала закреплённые (бот), потом по времени последнего сообщения
function compareChats(a, b) {
  const pinDiff = Number(isPinned(b)) - Number(isPinned(a));
  if (pinDiff !== 0) return pinDiff;
  return lastTime(b) - lastTime(a);
}

// Чаты, где я участник
function visibleChats(q) {
  return NovaDB.visibleFor(me.id)
    .filter((c) => convTitle(c).toLowerCase().indexOf(q) !== -1)
    .sort(compareChats);
}

// Каналы, на которые ещё не подписан: находятся только через поиск
function publicChannels(q) {
  return NovaDB.state().convs.filter(
    (c) =>
      c.kind === "channel" &&
      !isMember(c, me.id) &&
      convTitle(c).toLowerCase().indexOf(q) !== -1,
  );
}

function unreadCount(conv) {
  return conv.messages.filter(
    (m) => m.from !== me.id && m.seenBy.indexOf(me.id) === -1,
  ).length;
}

function buildPreview(conv, last) {
  const span = el("span", "preview");
  if (!last) {
    span.append(el("span", "preview-text", "Нет сообщений"));
    return span;
  }
  if (conv.kind === "private" && last.from === me.id) {
    const read = last.seenBy.length > 0;
    span.append(
      icon(read ? "checks" : "check", read ? "icon ticks read" : "icon ticks"),
    );
  }
  const prefix =
    conv.kind === "group" && last.from !== me.id
      ? senderName(last.from) + ": "
      : "";
  span.append(el("span", "preview-text", prefix + last.text));
  return span;
}

function buildChatItem(conv) {
  const li = el("li", "chat-item");
  li.tabIndex = 0;
  const active = conv.id === activeId;
  if (active) li.classList.add("active");

  const name = el("span", "item-name");
  if (conv.kind === "channel") name.append(icon("megaphone", "icon small"));
  if (conv.kind === "group") name.append(icon("act-users", "icon small"));
  name.append(el("span", "name-text", convTitle(conv)));
  if (isVerified(conv))
    name.append(icon(active ? "verified-on" : "verified", "icon verified"));

  const last = lastOf(conv);
  const top = el("div", "row");
  top.append(name, el("span", "time", last ? formatListTime(last.time) : ""));

  const right = el("span", "item-right");
  if (isPinned(conv)) right.append(icon("pin", "icon small"));
  const unread = unreadCount(conv);
  if (unread > 0) right.append(el("span", "badge", String(unread)));

  const bottom = el("div", "row");
  bottom.append(buildPreview(conv, last), right);

  const info = el("div", "chat-info");
  info.append(top, bottom);
  li.append(avatarFor(conv), info);

  li.addEventListener(
    "click",
    guardTap(li, () => openChat(conv.id)),
  );
  li.addEventListener("keydown", (e) => {
    if (e.key === "Enter") openChat(conv.id);
  });
  attachMenu(li, () => chatActions(conv));
  return li;
}

// Человек из поиска (даже если с ним ещё нет чата)
function buildPersonItem(person) {
  const li = el("li", "chat-item");
  li.tabIndex = 0;

  const name = el("span", "item-name");
  name.append(el("span", "name-text", person.name));
  if (person.verified) name.append(icon("verified", "icon verified"));

  const top = el("div", "row");
  top.append(name);

  const sub = el("div", "row");
  sub.append(
    el(
      "span",
      "preview",
      person.username ? "@" + person.username : "Без @username",
    ),
  );

  const info = el("div", "chat-info");
  info.append(top, sub);
  li.append(
    paintAvatar(el("div", "avatar"), person.name, person.id, () =>
      NovaDB.photoUrl(person),
    ),
    info,
  );

  const show = () => NovaUserView.open(person.id);
  li.addEventListener("click", guardTap(li, show));
  li.addEventListener("keydown", (e) => {
    if (e.key === "Enter") show();
  });
  attachMenu(li, () => personActions(person));
  return li;
}

// Строка списка с id чата: по нему фильтры понимают вид чата
function withId(node, conv) {
  node.dataset.id = conv.id;
  return node;
}

function renderChatList() {
  const q = cleanQuery();
  const chats = visibleChats(q);
  const channels = q ? publicChannels(q) : [];
  const people = q ? NovaDB.searchUsers(q).filter((p) => p.id !== me.id) : [];
  const nodes = [];

  if (q && chats.length) nodes.push(el("li", "list-title", "Чаты"));
  chats.forEach((c) => nodes.push(withId(buildChatItem(c), c)));
  if (q && channels.length) nodes.push(el("li", "list-title", "Каналы"));
  channels.forEach((c) => nodes.push(buildChatItem(c)));
  if (q && people.length) nodes.push(el("li", "list-title", "Пользователи"));
  people.forEach((p) => nodes.push(buildPersonItem(p)));
  if (!nodes.length) {
    nodes.push(el("li", "empty-list", q ? "Ничего не найдено" : "Чатов пока нет"));
  }

  chatList.replaceChildren(...nodes);
}

// ---------- Шапка, закреп, футер ----------
function countText(n, forms) {
  return formatNumber(n) + " " + plural(n, forms);
}

function statusText(conv) {
  if (conv.kind === "bot") {
    const bot = otherPerson(conv);
    return bot && bot.id === NovaDB.SECURITY_ID
      ? "служба безопасности"
      : "официальный бот";
  }
  if (conv.kind === "channel")
    return countText(conv.members.length, [
      "подписчик",
      "подписчика",
      "подписчиков",
    ]);
  if (conv.kind === "group")
    return countText(conv.members.length, [
      "участник",
      "участника",
      "участников",
    ]);
  if (NovaDB.isBlocked(otherId(conv))) return "заблокирован";
  const p = otherPerson(conv);
  return p && p.username ? "@" + p.username : "";
}

function renderHeader(conv) {
  const title = convTitle(conv);
  paintAvatar(chatAvatar, title, conv.id, () => photoFor(conv));
  chatName.textContent = title;
  chatVerified.replaceChildren(
    ...(isVerified(conv) ? [icon("verified", "icon verified")] : []),
  );
  chatStatus.textContent = statusText(conv);
  chatStatus.classList.toggle("accent", conv.kind === "bot");
  callBtn.classList.toggle("hidden", conv.kind !== "private");

  const manageable = conv.kind === "channel" || conv.kind === "group";
  statsBtn.classList.toggle("hidden", !manageable);
  if (manageable) statsBtn.replaceChildren(icon("act-users"));
  statsBtn.title = "Участники и настройки";
}

// Закреплённое сообщение: текст видно, если оно есть в видимой переписке
function renderPinned(conv) {
  const msg = conv.pinnedId
    ? conv.messages.find((m) => m.id === conv.pinnedId)
    : null;
  pinnedBar.classList.toggle("hidden", !msg);
  if (msg) pinnedText.textContent = msg.text;
}

function renderFooter(conv) {
  const writable = canWrite(conv);
  composer.classList.toggle("hidden", !writable);
  channelFooter.classList.toggle("hidden", writable);
  messageInput.placeholder =
    conv.kind === "channel" ? "Написать пост" : "Сообщение";
  if (writable) return;

  muteBtn.disabled = false;
  if (conv.kind === "private") {
    muteBtn.textContent = "Разблокировать собеседника";
  } else if (conv.kind === "bot") {
    muteBtn.textContent = "Бот только отправляет уведомления";
    muteBtn.disabled = true;
  } else if (conv.kind === "channel") {
    muteBtn.textContent = isMember(conv, me.id)
      ? "Отписаться от канала"
      : "Подписаться на канал";
  } else {
    muteBtn.textContent = "Вы не участник";
    muteBtn.disabled = true;
  }
}

// ---------- Сообщения ----------
// Текст с @username: существующие пользователи становятся ссылками
function textFragment(text) {
  const frag = document.createDocumentFragment();
  const re = /@([a-z][a-z0-9_]{4,31})/gi;
  let last = 0;
  let m = re.exec(text);

  while (m !== null) {
    const person = NovaDB.findByUsername(m[1]);
    if (person) {
      if (m.index > last) frag.append(text.slice(last, m.index));
      const link = el("span", "mention", m[0]);
      const id = person.id;
      link.addEventListener("click", (e) => {
        e.stopPropagation();
        NovaUserView.open(id);
      });
      frag.append(link);
      last = m.index + m[0].length;
    }
    m = re.exec(text);
  }

  if (last < text.length) frag.append(text.slice(last));
  return frag;
}

// Кнопки реакций под сообщением. Нажатие ставит или снимает свою реакцию
function reactionRow(conv, msg) {
  const row = el("div", "reactions");
  Object.keys(msg.reactions || {}).forEach((emoji) => {
    const list = msg.reactions[emoji] || [];
    if (!list.length) return;
    const pill = el(
      "button",
      hasMyReaction(msg, emoji) ? "reaction liked" : "reaction",
    );
    pill.type = "button";
    pill.append(
      el("span", "re-emoji", emoji),
      el("span", "", formatCompact(list.length)),
    );
    pill.addEventListener("click", (e) => {
      e.stopPropagation();
      NovaDB.react(conv.id, msg.id, emoji).catch(fail);
    });
    row.append(pill);
  });
  return row.children.length ? row : null;
}

// Плашка цитаты над текстом ответа. Клик прокручивает к исходному сообщению
function quoteFor(msg) {
  const box = el("div", "quote");
  box.append(
    el("span", "quote-name", senderName(msg.replyTo.from)),
    el("span", "quote-text", msg.replyTo.text),
  );
  box.addEventListener("click", (e) => {
    e.stopPropagation();
    scrollToMessage(msg.replyTo.id);
  });
  return box;
}

function metaFor(conv, msg, isMine) {
  const meta = el(
    "span",
    "meta",
    (msg.edited ? "изм. " : "") + formatTime(msg.time),
  );
  if (isMine && conv.kind === "private") {
    const read = msg.seenBy.length > 0;
    meta.append(
      icon(read ? "checks" : "check", read ? "icon ticks read" : "icon ticks"),
    );
  }
  return meta;
}

// Сообщение в личном чате, боте и группе
function buildMessage(conv, msg) {
  const isMine = msg.from === me.id;
  const row = el("div", isMine ? "msg-row out" : "msg-row");
  row.dataset.id = msg.id;

  const bubble = el("div", "bubble");
  bubble.addEventListener("dblclick", (e) => {
    if (e.target.closest(".mention, .reaction, .quote")) return;
    const first = NovaDB.reactionList()[0];
    if (first) NovaDB.react(conv.id, msg.id, first).catch(fail);
  });

  if (conv.kind === "group" && !isMine)
    bubble.append(el("div", "sender-name", senderName(msg.from)));
  if (msg.fwd)
    bubble.append(
      el("div", "fwd-label", "Переслано от " + senderName(msg.fwd.from)),
    );
  if (msg.replyTo) bubble.append(quoteFor(msg));

  const text = el("span", "msg-text");
  text.append(textFragment(msg.text));

  const foot = el("div", "bubble-foot");
  const reacts = reactionRow(conv, msg);
  if (reacts) foot.append(reacts);
  foot.append(metaFor(conv, msg, isMine));

  bubble.append(text, foot);
  attachMenu(bubble, () => messageActions(conv, msg));
  row.append(bubble);
  return row;
}

// Пост канала: текст, реакции, просмотры и полоса комментариев на всю ширину
function buildPost(conv, msg) {
  const row = el("div", "msg-row post-row");
  row.dataset.id = msg.id;

  const bubble = el("article", "bubble post");
  bubble.addEventListener("dblclick", (e) => {
    if (e.target.closest(".mention, .reaction")) return;
    const first = NovaDB.reactionList()[0];
    if (first) NovaDB.react(conv.id, msg.id, first).catch(fail);
  });

  const body = el("div", "post-body");
  const author = el("div", "post-author", conv.name);
  if (isVerified(conv)) author.append(icon("verified", "icon verified"));

  const text = el("p", "msg-text");
  text.append(textFragment(msg.text));

  const foot = el("div", "post-foot");
  const reacts = reactionRow(conv, msg);
  if (reacts) foot.append(reacts);
  const meta = el("span", "post-meta");
  meta.append(
    icon("eye"),
    el("span", "", formatCompact(msg.seenBy.length)),
    el("span", "", formatTime(msg.time)),
  );
  foot.append(meta);
  body.append(author, text, foot);

  const comments = msg.comments || [];
  const commentBar = el("button", "comment-bar");
  commentBar.type = "button";
  commentBar.append(
    icon("comment", "icon small"),
    el(
      "span",
      "",
      comments.length
        ? "Комментарии: " + formatCompact(comments.length)
        : "Оставить комментарий",
    ),
    icon("chevron-right", "icon small chevron"),
  );
  commentBar.addEventListener("click", () => {
    if (window.NovaGroups) NovaGroups.openComments(conv.id, msg.id);
  });

  bubble.append(body, commentBar);
  attachMenu(bubble, () => messageActions(conv, msg));
  const forward = el("button", "icon-btn forward-btn");
  forward.type = "button";
  forward.title = "Переслать";
  forward.append(icon("forward"));
  forward.addEventListener("click", () => openForward(msg));

  row.append(bubble, forward);
  return row;
}

function emptyText(conv) {
  if (conv.kind === "channel") {
    return isMember(conv, me.id)
      ? "В канале пока нет постов"
      : "Подпишитесь, чтобы читать посты";
  }
  if (conv.kind === "group") return "В группе пока нет сообщений";
  if (conv.kind === "bot") return "Пока нет уведомлений";
  return "Напишите первое сообщение";
}

function renderMessages(conv, stick) {
  const top = messagesEl.scrollTop;
  const nodes = [];
  let lastDay = "";

  conv.messages.forEach((msg) => {
    const day = new Date(msg.time).toDateString();
    if (day !== lastDay) {
      lastDay = day;
      nodes.push(el("div", "date-sep", formatDateLabel(msg.time)));
    }
    nodes.push(
      conv.kind === "channel" ? buildPost(conv, msg) : buildMessage(conv, msg),
    );
  });
  if (!nodes.length) nodes.push(el("div", "empty-chat", emptyText(conv)));

  messagesEl.replaceChildren(...nodes);
  messagesEl.scrollTop = stick ? messagesEl.scrollHeight : top;
  updateScrollButton();
}

// Прокрутка к сообщению и короткая подсветка пузыря
function scrollToMessage(id) {
  const row = messagesEl.querySelector('[data-id="' + id + '"]');
  if (!row) return;
  row.scrollIntoView({ block: "center", behavior: "smooth" });
  const bubble = row.querySelector(".bubble");
  if (bubble) {
    bubble.classList.add("hl");
    setTimeout(() => bubble.classList.remove("hl"), 1200);
  }
}

function updateScrollButton() {
  scrollDownBtn.classList.toggle("hidden", isNearBottom());
}

function renderChatView(conv, stick) {
  renderHeader(conv);
  renderPinned(conv);
  renderFooter(conv);
  renderReplyBar();
  renderMessages(conv, stick);
}

function renderAll(stick) {
  renderChatList();
  const conv = findActive();
  if (conv) renderChatView(conv, stick);
}

// ---------- Полоса ответа и редактирования ----------
function renderReplyBar() {
  const conv = findActive();
  if (!composerMode || !conv || composerMode.convId !== conv.id) {
    replyBar.classList.add("hidden");
    return;
  }
  const mode = composerMode;
  const title =
    mode.kind === "edit"
      ? "Редактирование"
      : "Ответ: " + senderName(mode.msg.from);
  const info = el("div", "reply-info");
  info.append(
    el("span", "reply-title", title),
    el("span", "reply-text", mode.msg.text),
  );

  const close = el("button", "icon-btn reply-close");
  close.type = "button";
  close.title = "Отменить";
  close.append(icon("x", "icon small"));
  close.addEventListener("click", cancelComposerMode);

  replyBar.replaceChildren(el("span", "reply-line"), info, close);
  replyBar.classList.remove("hidden");
}

function setComposerMode(kind, conv, msg) {
  composerMode = { kind: kind, convId: conv.id, msg: msg };
  if (kind === "edit") messageInput.value = msg.text;
  resizeInput();
  updateSendButton();
  renderReplyBar();
  messageInput.focus();
}

function cancelComposerMode() {
  if (composerMode && composerMode.kind === "edit") messageInput.value = "";
  composerMode = null;
  resizeInput();
  updateSendButton();
  renderReplyBar();
}

// ---------- Открыть и закрыть чат ----------
function openChat(id) {
  const conv = NovaDB.get(id);
  if (!conv || !canView(conv)) return;
  closeActions();
  closePicker();

  if (id !== activeId) {
    composerMode = null;
    messageInput.value = "";
    resizeInput();
    updateSendButton();
  }
  activeId = id;
  NovaDB.markRead(id, me.id);

  emptyState.classList.add("hidden");
  chatView.classList.remove("hidden");
  app.classList.add("chat-open"); // на телефоне чат выезжает поверх списка

  renderAll(true);
  if (canWrite(conv) && window.innerWidth >= 680) messageInput.focus();
}

function openPrivateChat(userId) {
  if (!me || userId === me.id) return;
  const id = NovaDB.isSystem(userId)
    ? NovaDB.systemChat(me.id, userId)
    : NovaDB.privateWith(me.id, userId);
  openChat(id);
}

function closeActive() {
  activeId = null;
  composerMode = null;
  chatView.classList.add("hidden");
  emptyState.classList.remove("hidden");
  app.classList.remove("chat-open");
  renderReplyBar();
}

// Любое изменение данных: эта вкладка или другая
function onDataChanged() {
  const fresh = window.NovaAuth ? NovaAuth.currentUser() : null;
  if (!fresh) return;
  me = fresh;

  let conv = findActive();
  if (activeId && (!conv || !canView(conv))) {
    closeActive();
    conv = null;
  }

  const stick = shouldStick(conv);
  if (conv) NovaDB.markRead(conv.id, me.id);
  renderAll(stick);
  if (window.NovaGroups) NovaGroups.refresh();
}

// ---------- Отправка и футер ----------
function onSubmit(e) {
  e.preventDefault();
  const conv = findActive();
  const text = messageInput.value.trim();
  if (!conv || !text || !canWrite(conv)) return;

  const mode =
    composerMode && composerMode.convId === conv.id ? composerMode : null;
  composerMode = null;
  messageInput.value = "";
  resizeInput();
  updateSendButton();
  renderReplyBar();

  if (mode && mode.kind === "edit") {
    NovaDB.editMessage(conv.id, mode.msg.id, text).catch(fail);
  } else {
    NovaDB.send(conv.id, text, mode ? { replyTo: mode.msg.id } : {}).catch(
      fail,
    );
  }
  messageInput.focus();
}

// Кнопка внизу: в личном чате разблокирует, в канале подписывает или отписывает
function onFooterClick() {
  const conv = findActive();
  if (!conv) return;
  if (conv.kind === "private") {
    NovaDB.setBlocked(otherId(conv), false)
      .then(() => flash("Пользователь разблокирован"))
      .catch(fail);
  } else if (conv.kind === "channel") {
    NovaDB.setSubscribed(conv.id, me.id, !isMember(conv, me.id));
  }
}

// Поле ввода растёт вместе с текстом, но не выше 140px
function resizeInput() {
  messageInput.style.height = "auto";
  messageInput.style.height = Math.min(messageInput.scrollHeight, 140) + "px";
}

// Справа: отправка, если есть текст, иначе микрофон
function updateSendButton() {
  const hasText = messageInput.value.trim() !== "";
  sendBtn.classList.toggle("hidden", !hasText);
  micBtn.classList.toggle("hidden", hasText);
}

// ---------- Элементы, которые создаём из JS ----------
function setupExtras() {
  app.append(toastNode);
  composer.parentNode.insertBefore(replyBar, composer);

  const unpin = el("button", "icon-btn pin-off");
  unpin.type = "button";
  unpin.title = "Открепить";
  unpin.append(icon("act-unpin", "icon small"));
  unpin.addEventListener("click", (e) => {
    e.stopPropagation();
    const conv = findActive();
    if (conv) pinIt(conv, null);
  });
  pinnedBar.append(unpin);

  pinnedBar.querySelector(".pinned-info").addEventListener("click", () => {
    const conv = findActive();
    if (conv && conv.pinnedId) scrollToMessage(conv.pinnedId);
  });
}

// ---------- Тема ----------
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  themeBtn.replaceChildren(icon(theme === "dark" ? "sun" : "moon"));
  themeBtn.title = theme === "dark" ? "Светлая тема" : "Тёмная тема";
  localStorage.setItem(THEME_KEY, theme);
}

function initTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  applyTheme(saved ? saved : "dark");
}

// ---------- События ----------
function bindEvents() {
  searchInput.addEventListener("input", () => {
    searchQuery = searchInput.value;
    renderChatList();
  });

  themeBtn.addEventListener("click", () => {
    applyTheme(
      document.documentElement.dataset.theme === "dark" ? "light" : "dark",
    );
  });

  backBtn.addEventListener("click", () => app.classList.remove("chat-open"));

  composer.addEventListener("submit", onSubmit);

  // Enter отправляет, Shift+Enter переносит строку
  messageInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      composer.requestSubmit();
    }
  });

  messageInput.addEventListener("input", () => {
    resizeInput();
    updateSendButton();
  });

  messagesEl.addEventListener("scroll", updateScrollButton);
  scrollDownBtn.addEventListener("click", () => {
    messagesEl.scrollTo({ top: messagesEl.scrollHeight, behavior: "smooth" });
  });

  muteBtn.addEventListener("click", onFooterClick);

  // Кнопка справа в шапке и клик по названию: участники или профиль
  statsBtn.addEventListener("click", () => {
    const conv = findActive();
    if (conv) openManage(conv.id);
  });
  // Вся полоска вверху чата нажимается: личный чат и бот открывают профиль,
  // канал и группа открывают участников. Кнопки в шапке не перехватываем
  chatView.querySelector(".chat-header").addEventListener("click", (e) => {
    if (e.target.closest("button")) return;
    const conv = findActive();
    if (!conv) return;
    if (isDirect(conv)) {
      const other = otherPerson(conv);
      if (other) NovaUserView.open(other.id);
    } else {
      openManage(conv.id);
    }
  });

  // Escape закрывает меню и окно пересылки, отменяет ответ или редактирование
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    closeActions();
    closePicker();
    if (composerMode) cancelComposerMode();
  });
  window.addEventListener("resize", () => closeActions());
}

// ---------- Публичный API ----------
// Вызывается из auth.js после входа
window.startApp = function startApp(user) {
  me = user;
  NovaDB.ensureBotChat(me.id);

  if (!booted) {
    setupExtras();
    initTheme();
    bindEvents();
    NovaDB.onChange(onDataChanged);
    booted = true;
  }

  closeActions();
  closePicker();
  closeActive();
  searchQuery = "";
  searchInput.value = "";
  renderChatList();
  updateSendButton();
};

// Используется из profile.js, userview.js и groups.js
window.NovaChats = {
  addChannel(channel) {
    if (!me) throw new Error("Сначала войдите в аккаунт");
    NovaDB.createChannel(me.id, channel);
  },
  open(id) {
    openChat(id);
  },
  openPrivate(userId) {
    openPrivateChat(userId);
  },
  subscribe(channelId, on) {
    if (me) NovaDB.setSubscribed(channelId, me.id, on !== false);
  },
  flash(text) {
    flash(text);
  },
};
