// ============================================================
//  NovaChat: данные чатов (db.js).
//  Настоящие данные лежат на сервере. Здесь копия (state), которую
//  сервер обновляет через WebSocket. Действия (реакции, ответы,
//  редактирование, блокировка и т.д.) уходят на сервер, после ответа
//  копия перечитывается. Фото и музыка пока лежат в IndexedDB.
// ============================================================

(() => {
  const BOT_ID = "novachat-bot";
  const TOKEN_KEY = "novachat-token";
  const MEDIA_DB = "novachat-media";
  const MEDIA_STORE = "blobs";
  const SECURITY_ID = "novachat-security";

  const BOT = {
    id: BOT_ID,
    name: "NovaChat",
    username: "novachat",
    bio: "Официальный бот NovaChat. Сообщает об обновлениях и работе сервиса.",
    verified: true,
    official: true,
    avatarUrl: "logo.webp",
    avatarIds: [],
    music: [],
    channel: null,
  };

  // Служба безопасности: второй служебный аккаунт. Как и бот, только отправляет уведомления
  const SECURITY = {
    id: SECURITY_ID,
    name: "NovaChat Security",
    username: "novachat_security",
    bio: "Служба безопасности NovaChat. Сообщает о входах в аккаунт, попытках взлома и решениях по жалобам.",
    verified: true,
    official: true,
    avatarUrl: "security.png",
    avatarIds: [],
    music: [],
    channel: null,
  };

  const blankState = () => ({ me: null, users: [], convs: [], reactions: [] });
  let state = blankState();
  const listeners = [];
  let ws = null;

  // ---------- Токен входа (хранится во вкладке) ----------
  function getToken() {
    const saved = sessionStorage.getItem(TOKEN_KEY);
    return saved ? saved : "";
  }

  function setToken(token) {
    sessionStorage.setItem(TOKEN_KEY, token);
  }

  function clearToken() {
    sessionStorage.removeItem(TOKEN_KEY);
  }

  // ---------- Запросы к серверу ----------
  async function api(method, url, body) {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (getToken()) headers.Authorization = "Bearer " + getToken();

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

  function report(err) {
    console.warn("NovaDB: " + (err && err.message ? err.message : err));
  }

  function emit() {
    listeners.forEach((fn) => fn());
  }

  // Загружает копию данных с сервера. Если вход не выполнен, state.me пустой
  async function refresh() {
    if (!getToken()) {
      state = blankState();
      return state;
    }
    try {
      state = await api("GET", "/api/state");
    } catch (err) {
      if (err.status !== 401) throw err;
      clearToken();
      state = blankState();
    }
    if (state.me) connect();
    if (state.me) migrateLocal(state);
    emit();
    return state;
  }

  // Сервер присылает "changed" при любом изменении: перечитываем данные
  function connect() {
    if (ws) return;
    if (!getToken()) return;
    const scheme = location.protocol === "https:" ? "wss://" : "ws://";
    const socket = new WebSocket(
      scheme + location.host + "/ws?token=" + encodeURIComponent(getToken()),
    );
    ws = socket;
    socket.onopen = () => {
      refresh().catch(report);
    };
    socket.onmessage = () => {
      refresh().catch(report);
    };
    socket.onclose = () => {
      ws = null;
      setTimeout(() => {
        refresh().catch(() => setTimeout(connect, 2000));
      }, 1000);
    };
  }

  // Отправляет действие на сервер и после ответа перечитывает копию
  function mutate(url, body) {
    return api("POST", url, body || {})
      .then((res) => refresh().then(() => res))
      .catch((err) => {
        refresh().catch(report);
        throw err;
      });
  }

  // ---------- Люди ----------
  const allPeople = () => [BOT, SECURITY].concat(state.users);

  function userById(id) {
    if (id === BOT_ID) return BOT;
    if (id === SECURITY_ID) return SECURITY;
    return state.users.find((u) => u.id === id);
  }

  function matches(p, q) {
    if (p.username && p.username.indexOf(q) === 0) return true;
    return p.name.toLowerCase().indexOf(q) !== -1;
  }

  function findByUsername(name) {
    const u = name ? String(name).toLowerCase() : "";
    if (!u) return undefined;
    return allPeople().find((p) => p.username === u);
  }

  function searchUsers(query) {
    const q = query ? String(query).toLowerCase() : "";
    if (!q) return [];
    return allPeople()
      .filter((p) => matches(p, q))
      .slice(0, 20);
  }

  function isBlocked(userId) {
    return Boolean(state.me && (state.me.blocked || []).indexOf(userId) !== -1);
  }

  // ---------- Чаты ----------
  const pathOf = (convId) => "/api/conv/" + encodeURIComponent(convId);
  const act = (convId, action, body) =>
    mutate(pathOf(convId) + "/" + action, body);

  function get(id) {
    return state.convs.find((c) => c.id === id);
  }

  function visibleFor(userId) {
    return state.convs.filter((c) => c.members.indexOf(userId) !== -1);
  }

  // Чат с ботом создаёт сервер при регистрации
  function ensureBotChat(userId) {
    return "bot-" + userId;
  }

  // Служебные аккаунты нельзя заблокировать и написать им из списка
  function isSystem(id) {
    return id === BOT_ID || id === SECURITY_ID;
  }

  // Чат со служебным аккаунтом: у бота и у службы безопасности разные префиксы
  function systemChat(meId, systemId) {
    return (systemId === SECURITY_ID ? "sec-" : "bot-") + meId;
  }

  // Личный чат: id одинаковый у обоих собеседников, поэтому считаем его здесь
  function privateWith(meId, otherId) {
    const id = "p-" + [meId, otherId].sort().join("-");
    if (!get(id)) {
      state.convs.push({
        id: id,
        kind: "private",
        members: [meId, otherId],
        messages: [],
      });
      emit();
    }
    api("POST", "/api/conv/private", { userId: otherId })
      .then(refresh)
      .catch(report);
    return id;
  }

  function createChannel(ownerId, info) {
    if (!get(info.id)) {
      state.convs.push({
        id: info.id,
        kind: "channel",
        ownerId: ownerId,
        name: info.name,
        about: info.about ? info.about : "",
        members: [ownerId],
        messages: [],
      });
      emit();
    }
    api("POST", "/api/channels", {
      id: info.id,
      name: info.name,
      about: info.about ? info.about : "",
    })
      .then(refresh)
      .catch(report);
    return info.id;
  }

  function setSubscribed(convId, userId, on) {
    const conv = get(convId);
    if (!conv) return false;
    if (conv.kind !== "channel") return false;
    if (conv.ownerId === userId) return false;

    const i = conv.members.indexOf(userId);
    if (on && i === -1) conv.members.push(userId);
    if (!on && i !== -1) conv.members.splice(i, 1);
    emit();
    api("POST", pathOf(convId) + "/subscribe", { on: Boolean(on) })
      .then(refresh)
      .catch(report);
    return true;
  }

  // Сообщение сразу видно на экране, сервер подтверждает его позже.
  // extra: { replyTo: id } или { fwd: { from: id } }
  function send(convId, text, extra) {
    const conv = get(convId);
    if (!conv || !state.me) return Promise.reject(new Error("Чат не найден"));
    conv.messages.push({
      id: "tmp-" + Date.now(),
      from: state.me.id,
      text: text,
      time: Date.now(),
      seenBy: [],
      reactions: {},
    });
    emit();
    return act(convId, "send", Object.assign({ text: text }, extra || {}));
  }

  function editMessage(convId, msgId, text) {
    return act(convId, "edit", { msgId: msgId, text: text });
  }

  function deleteMessage(convId, msgId, forAll) {
    return act(convId, "delete", { msgId: msgId, forAll: Boolean(forAll) });
  }

  function pinMessage(convId, msgId) {
    return act(convId, "pin", { msgId: msgId });
  }

  function clearHistory(convId) {
    return act(convId, "clear");
  }

  function deleteChat(convId) {
    return act(convId, "leave");
  }

  function setBlocked(userId, on) {
    return mutate("/api/users/" + encodeURIComponent(userId) + "/block", {
      on: Boolean(on),
    });
  }

  function reactionList() {
    return state.reactions && state.reactions.length ? state.reactions : [];
  }

  // Реакция: сразу меняем копию, потом сервер
  function react(convId, msgId, emoji) {
    const conv = get(convId);
    const msg = conv ? conv.messages.find((m) => m.id === msgId) : undefined;

    if (msg && state.me) {
      msg.reactions = msg.reactions || {};
      const list = msg.reactions[emoji] ? msg.reactions[emoji] : [];
      const i = list.indexOf(state.me.id);
      if (i === -1) list.push(state.me.id);
      else list.splice(i, 1);
      if (list.length) msg.reactions[emoji] = list;
      else delete msg.reactions[emoji];
      emit();
    }
    return act(convId, "react", { msgId: msgId, emoji: emoji });
  }

  // Двойной клик: первая реакция из списка сервера
  function toggleLike(convId, msgId) {
    const first = reactionList()[0];
    if (!first) return false;
    react(convId, msgId, first).catch(report);
    return true;
  }

  // Отметка «прочитано» уходит на сервер, только если есть новые сообщения
  function markRead(convId, userId) {
    const conv = get(convId);
    if (!conv) return false;

    let changed = false;
    conv.messages.forEach((m) => {
      if (m.from !== userId && m.seenBy.indexOf(userId) === -1) {
        m.seenBy.push(userId);
        changed = true;
      }
    });
    if (changed)
      api("POST", pathOf(convId) + "/read", {})
        .then(refresh)
        .catch(report);
    return changed;
  }

  // ---------- Свой аккаунт ----------
  // Меняем свою копию сразу, сервер подтвердит позже
  function patchMe(patch) {
    state.me = Object.assign({}, state.me, patch);
    const pub = state.users.find((u) => u.id === state.me.id);
    if (pub) Object.assign(pub, patch);
    emit();
    return state.me;
  }

  // Заменяем копию данными, которые прислал сервер
  function setMe(serverMe) {
    state.me = serverMe;
    emit();
    return serverMe;
  }

  // ---------- Фото и музыка: файлы на сервере, IndexedDB как кеш ----------
  // Файлы лежат на сервере (/api/media). Браузер хранит копию в IndexedDB,
  // ключ копии: id файла. Старые записи с префиксом (avatar:id и т.д.) тоже читаются.
  let mediaDb = null;
  const urlCache = {};
  let migrating = false;
  const EXT_TYPES = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    mp3: "audio/mpeg",
    ogg: "audio/ogg",
    wav: "audio/wav",
    m4a: "audio/mp4",
  };

  function openMedia() {
    if (!mediaDb) {
      mediaDb = new Promise((resolve, reject) => {
        const req = indexedDB.open(MEDIA_DB, 1);
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains(MEDIA_STORE))
            req.result.createObjectStore(MEDIA_STORE);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return mediaDb;
  }

  function readBlob(key) {
    return openMedia()
      .then(
        (db) =>
          new Promise((resolve, reject) => {
            const req = db
              .transaction(MEDIA_STORE, "readonly")
              .objectStore(MEDIA_STORE)
              .get(key);
            req.onsuccess = () => resolve(req.result ? req.result : null);
            req.onerror = () => reject(req.error);
          }),
      )
      .catch(() => null);
  }

  // Если blob пустой, запись удаляется
  function writeBlob(key, blob) {
    return openMedia()
      .then(
        (db) =>
          new Promise((resolve, reject) => {
            const tx = db.transaction(MEDIA_STORE, "readwrite");
            if (blob) tx.objectStore(MEDIA_STORE).put(blob, key);
            else tx.objectStore(MEDIA_STORE).delete(key);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error);
          }),
      )
      .catch(() => {});
  }

  // "avatar:abc" -> "abc". Без двоеточия ключ и есть id
  function idOf(key) {
    const text = String(key);
    const at = text.indexOf(":");
    return at === -1 ? text : text.slice(at + 1);
  }

  function urlFor(id, blob) {
    if (!urlCache[id]) urlCache[id] = URL.createObjectURL(blob);
    return urlCache[id];
  }

  // Файл с сервера. Возвращает Blob или null, если файла нет или нет доступа
  function fetchFromServer(id) {
    const headers = {};
    if (getToken()) headers.Authorization = "Bearer " + getToken();
    return fetch("/api/media/" + encodeURIComponent(id), { headers: headers })
      .then((res) => (res.ok ? res.blob() : null))
      .catch(() => null);
  }

  // Ссылка для показа: сначала кеш браузера, потом сервер
  function mediaUrl(key) {
    const id = idOf(key);
    if (!id) return Promise.resolve(null);
    if (urlCache[id]) return Promise.resolve(urlCache[id]);
    return readBlob(key)
      .then((blob) => (blob ? blob : readBlob(id)))
      .then((blob) => {
        if (blob) return urlFor(id, blob);
        return fetchFromServer(id).then((fresh) => {
          if (!fresh) return null;
          writeBlob(id, fresh);
          return urlFor(id, fresh);
        });
      });
  }

  // Первое фото аккаунта или картинка бота
  function photoUrl(person) {
    if (!person) return Promise.resolve(null);
    if (person.avatarUrl) return Promise.resolve(person.avatarUrl);
    const ids = person.avatarIds ? person.avatarIds : [];
    return ids.length ? mediaUrl("avatar:" + ids[0]) : Promise.resolve(null);
  }

  function mimeOf(blob, name) {
    if (blob.type) return blob.type;
    const ext = name ? String(name).split(".").pop().toLowerCase() : "";
    return Object.prototype.hasOwnProperty.call(EXT_TYPES, ext)
      ? EXT_TYPES[ext]
      : "application/octet-stream";
  }

  // Загрузка на сервер. wantedId нужен только при переносе старых файлов: id сохраняется
  function uploadMedia(blob, name, wantedId) {
    const query = wantedId ? "?id=" + encodeURIComponent(wantedId) : "";
    return fetch("/api/media" + query, {
      method: "POST",
      headers: {
        "Content-Type": mimeOf(blob, name),
        Authorization: "Bearer " + getToken(),
      },
      body: blob,
    })
      .catch(() => {
        throw new Error(
          "Не удалось загрузить файл. Проверьте связь и размер файла",
        );
      })
      .then((res) =>
        res.json().then((data) => {
          if (!res.ok || !data.ok)
            throw new Error(
              data.error ? data.error : "Не удалось загрузить файл",
            );
          writeBlob(data.id, blob);
          return data.id;
        }),
      );
  }

  // Удаление с сервера и из кеша. Если сети нет, локальная копия всё равно удаляется
  function removeMedia(id) {
    writeBlob(id, null);
    if (urlCache[id]) {
      URL.revokeObjectURL(urlCache[id]);
      delete urlCache[id];
    }
    return fetch("/api/media/" + encodeURIComponent(id), {
      method: "DELETE",
      headers: { Authorization: "Bearer " + getToken() },
    })
      .then((res) => res.ok)
      .catch(() => false);
  }

  // Однократный перенос старых файлов из IndexedDB на сервер. Запускается из refresh()
  function migrateLocal(snapshot) {
    if (migrating || !snapshot.me) return;
    migrating = true;
    const me = snapshot.me;
    const jobs = [];
    (me.avatarIds || []).forEach((id) => jobs.push(["avatar:" + id, id]));
    (me.music || []).forEach((t) => jobs.push(["track:" + t.id, t.id]));
    snapshot.convs.forEach((c) => {
      if (c.ownerId !== me.id) return;
      if (c.avatarId) jobs.push(["conv-avatar:" + c.avatarId, c.avatarId]);
      if (c.bannerId) jobs.push(["conv-banner:" + c.bannerId, c.bannerId]);
    });
    jobs.reduce(
      (chain, job) =>
        chain
          .then(() => readBlob(job[0]))
          .then((blob) =>
            blob
              ? uploadMedia(blob, "", job[1]).then(() =>
                  writeBlob(job[0], null),
                )
              : null,
          )
          .catch(() => {}),
      Promise.resolve(),
    );
  }

  // Для profile.js и groups.js
  window.NovaMedia = {
    upload: (blob, name) => uploadMedia(blob, name, ""),
    remove: (id) => removeMedia(id),
  };

  // ---------- Публичный API для остальных файлов ----------
  window.NovaDB = {
    BOT_ID: BOT_ID,
    BOT: BOT,
    SECURITY_ID: SECURITY_ID,
    isSystem: isSystem,
    systemChat: systemChat,
    state: () => state,
    api: api,
    refresh: refresh,
    setToken: setToken,
    clearToken: clearToken,
    patchMe: patchMe,
    setMe: setMe,
    userById: userById,
    findByUsername: findByUsername,
    searchUsers: searchUsers,
    isBlocked: isBlocked,
    setBlocked: setBlocked,
    get: get,
    visibleFor: visibleFor,
    ensureBotChat: ensureBotChat,
    privateWith: privateWith,
    createChannel: createChannel,
    setSubscribed: setSubscribed,
    send: send,
    editMessage: editMessage,
    deleteMessage: deleteMessage,
    pinMessage: pinMessage,
    clearHistory: clearHistory,
    deleteChat: deleteChat,
    react: react,
    toggleLike: toggleLike,
    reactionList: reactionList,
    markRead: markRead,
    photoUrl: photoUrl,
    mediaUrl: mediaUrl,
    onChange: (fn) => listeners.push(fn),
  };
})();
