// ============================================================
//  NovaChat: профиль в стиле Telegram.
//  Фото и музыка лежат в IndexedDB (там нет лимита localStorage),
//  в аккаунте хранятся только их id. Фото можно добавлять без
//  ограничения, листать тапом и удалять. Протягивание вниз
//  растягивает фото на всю ширину. QR-код с выбором фона.
//  Работает вместе с auth.js (NovaAuth) и app.js (NovaChats).
// ============================================================

(() => {
  const NovaAuth = window.NovaAuth;
  const NovaChats = window.NovaChats;
  if (!NovaAuth || !NovaChats) return;

  const MAX_TRACK_BYTES = 5 * 1024 * 1024;
  const AVATAR_SIZE = 720;
  const HERO_SIZE = 180; // диаметр круга в обычном виде, px
  const PULL_LIMIT = 140; // сколько px протянуть, чтобы фото растянулось
  const USERNAME_RE = /^[a-z][a-z0-9_]{4,31}$/;
  const SVG_NS = "http://www.w3.org/2000/svg";
  const MONTHS = [
    "янв.",
    "фев.",
    "мар.",
    "апр.",
    "мая",
    "июн.",
    "июл.",
    "авг.",
    "сен.",
    "окт.",
    "ноя.",
    "дек.",
  ];
  const QR_BACKGROUNDS = [
    {
      id: "sea",
      css: "linear-gradient(160deg, #4fc3f7, #1e88e5 55%, #0d47a1)",
    },
    {
      id: "sunset",
      css: "linear-gradient(160deg, #ffb74d, #ef6c00 50%, #8e24aa)",
    },
    {
      id: "mint",
      css: "linear-gradient(160deg, #a5d6a7, #00897b 60%, #004d40)",
    },
    {
      id: "night",
      css: "linear-gradient(160deg, #37474f, #17212b 60%, #000000)",
    },
    {
      id: "rose",
      css: "linear-gradient(160deg, #f48fb1, #c2185b 60%, #4a148c)",
    },
  ];

  const $ = (id) => document.getElementById(id);

  // ---------- Элементы страницы ----------
  const menu = $("menu");
  const menuName = $("menuName");
  const menuContact = $("menuContact");
  const logoutBtn = $("logoutBtn");
  const themeBtn = $("themeBtn");

  const profileScreen = $("profileScreen");
  const pScroll = $("pScroll");
  const pPhoto = $("pPhoto");
  const pInitials = $("pInitials");
  const pProgress = $("pProgress");
  const pPrev = $("pPrev");
  const pNext = $("pNext");
  const pName = $("pName");
  const pPhotoBtn = $("pPhotoBtn");
  const pEditBtn = $("pEditBtn");
  const pSettingsBtn = $("pSettingsBtn");
  const avatarInput = $("avatarInput");
  const profileError = $("profileError");
  const pMusicPill = $("pMusicPill");
  const pMusicTitle = $("pMusicTitle");
  const pInfo = $("pInfo");
  const trackList = $("trackList");
  const musicError = $("musicError");
  const trackInput = $("trackInput");
  const channelInfo = $("channelInfo");
  const channelName = $("channelName");
  const channelAbout = $("channelAbout");
  const openChannelBtn = $("openChannelBtn");
  const channelForm = $("channelForm");
  const channelNameInput = $("channelNameInput");
  const channelAboutInput = $("channelAboutInput");
  const channelError = $("channelError");
  const mplayer = $("mplayer");
  const mpToggle = $("mpToggle");
  const mpTitle = $("mpTitle");
  const mpFill = $("mpFill");
  const mpClose = $("mpClose");
  const sheetOverlay = $("sheetOverlay");
  const sheetTitle = $("sheetTitle");
  const sheetList = $("sheetList");
  const sheetCancel = $("sheetCancel");
  const editOverlay = $("editOverlay");
  const editForm = $("editForm");
  const editName = $("editName");
  const editUsername = $("editUsername");
  const editBio = $("editBio");
  const editBirthday = $("editBirthday");
  const editError = $("editError");
  const editCancel = $("editCancel");
  const qrScreen = $("qrScreen");
  const qrImage = $("qrImage");
  const qrNote = $("qrNote");
  const qrHandle = $("qrHandle");
  const qrClose = $("qrClose");
  const qrBgBtn = $("qrBgBtn");
  const qrShareBtn = $("qrShareBtn");

  // ---------- Состояние ----------
  let avatarIndex = 0; // какое фото показано (0 = самое новое)
  let photoToken = 0; // защита от устаревших загрузок фото
  let pullStartY = null; // где начали тянуть (null = не тянем)
  let pulling = false; // тянем сейчас
  let pullProgress = 0; // 0..1, насколько растянуто
  let currentTrackId = null; // какой трек загружен в плеер
  const audio = new Audio();
  const urlCache = new Map(); // ключ IndexedDB -> object URL

  // ---------- Помощники ----------
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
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

  function showError(node, text) {
    node.textContent = text;
    node.classList.remove("hidden");
  }

  function clearError(node) {
    node.textContent = "";
    node.classList.add("hidden");
  }

  const makeId = () =>
    Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const pad = (n) => String(n).padStart(2, "0");
  const currentUser = () => NovaAuth.currentUser();

  function initials(name) {
    return name
      .split(" ")
      .slice(0, 2)
      .map((w) => w[0])
      .join("")
      .toUpperCase();
  }

  // Русские окончания: plural(14, ["год", "года", "лет"])
  function plural(n, forms) {
    const m100 = n % 100;
    const m10 = n % 10;
    if (m100 > 10 && m100 < 20) return forms[2];
    if (m10 === 1) return forms[0];
    if (m10 >= 2 && m10 <= 4) return forms[1];
    return forms[2];
  }

  function todayIso() {
    const d = new Date();
    return (
      d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate())
    );
  }

  // "2012-01-04" -> "04 янв. 2012 (14 лет)"
  function formatBirthday(iso) {
    const parts = iso.split("-").map(Number);
    const y = parts[0];
    const m = parts[1];
    const d = parts[2];
    const now = new Date();
    let age = now.getFullYear() - y;
    const beforeBirthday =
      now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d);
    if (beforeBirthday) age -= 1;
    return (
      pad(d) +
      " " +
      MONTHS[m - 1] +
      " " +
      y +
      " (" +
      age +
      " " +
      plural(age, ["год", "года", "лет"]) +
      ")"
    );
  }

  // ---------- Хранилище медиа (IndexedDB) ----------
  const DB_NAME = "novachat-media";
  const STORE = "blobs";
  let dbPromise = null;

  function openDb() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return dbPromise;
  }

  function runTx(mode, action) {
    return openDb().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(STORE, mode);
          const req = action(tx.objectStore(STORE));
          tx.oncomplete = () => resolve(req ? req.result : undefined);
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        }),
    );
  }

  const putBlob = (key, blob) => runTx("readwrite", (s) => s.put(blob, key));
  const deleteBlob = (key) => runTx("readwrite", (s) => s.delete(key));

  const avatarKey = (id) => "avatar:" + id;
  const trackKey = (id) => "track:" + id;

  // Ссылка на файл для показа: кеш и сервер (см. db.js)
  function mediaUrl(key) {
    return NovaDB.mediaUrl(key);
  }

  // Удаляет файл с сервера и из кеша этого браузера
  function dropMedia(key) {
    const id = key.slice(key.indexOf(":") + 1);
    return NovaMedia.remove(id).then(() => deleteBlob(key));
  }

  // Сжимает фото до квадрата size x size и возвращает JPEG-файл
  function resizeImage(file, size) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const side = Math.min(img.width, img.height);
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        canvas
          .getContext("2d")
          .drawImage(
            img,
            (img.width - side) / 2,
            (img.height - side) / 2,
            side,
            side,
            0,
            0,
            size,
            size,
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

  // Старые версии хранили фото и музыку прямо в аккаунте (base64).
  // Переносим их в IndexedDB, чтобы освободить localStorage.
  async function migrateLegacy(user) {
    const patch = {};

    if (typeof user.avatar === "string" && user.avatar.indexOf("data:") === 0) {
      const id = makeId();
      const blob = await (await fetch(user.avatar)).blob();
      await putBlob(avatarKey(id), blob);
      patch.avatarIds = [id].concat(user.avatarIds || []);
      patch.avatar = null;
    }

    if (
      Array.isArray(user.music) &&
      user.music.some((t) => typeof t.src === "string")
    ) {
      const music = [];
      for (const t of user.music) {
        if (typeof t.src === "string") {
          const blob = await (await fetch(t.src)).blob();
          await putBlob(trackKey(t.id), blob);
          music.push({ id: t.id, title: t.title });
        } else {
          music.push(t);
        }
      }
      patch.music = music;
    }

    return Object.keys(patch).length ? NovaAuth.updateCurrentUser(patch) : user;
  }

  // ---------- Протягивание фото ----------
  function setPull(k) {
    pullProgress = k;
    pPhoto.style.width =
      HERO_SIZE + (pScroll.clientWidth - HERO_SIZE) * k + "px";
    pPhoto.style.borderRadius = 50 * (1 - k) + "%";
    pPhoto.style.marginTop = 64 * (1 - k) + "px";
  }

  function onPullStart(e) {
    const canPull =
      pScroll.scrollTop <= 0 && !pPhoto.classList.contains("expanded");
    pullStartY = canPull ? e.touches[0].clientY : null;
    pulling = false;
  }

  function onPullMove(e) {
    if (pullStartY === null) return;
    const dy = e.touches[0].clientY - pullStartY;
    if (!pulling && dy <= 0) return;
    pulling = true;
    pPhoto.classList.add("dragging");
    setPull(Math.min(Math.max(dy, 0) / PULL_LIMIT, 1));
  }

  // Отпустили палец: растягиваем, если протянули больше половины
  function endPull() {
    pullStartY = null;
    if (pulling) {
      pulling = false;
      pPhoto.classList.remove("dragging");
      pPhoto.style.width = "";
      pPhoto.style.borderRadius = "";
      pPhoto.style.marginTop = "";
      pPhoto.classList.toggle("expanded", pullProgress >= 0.5);
    }
    pullProgress = 0;
  }

  // ---------- Фото: отрисовка и листание ----------
  async function renderPhoto(user) {
    const ids = user.avatarIds || [];
    const id = ids[avatarIndex];
    const token = ++photoToken;

    pPhoto.classList.toggle("no-photo", !id);
    pInitials.textContent = id ? "" : initials(user.name);
    if (!id) {
      pPhoto.style.backgroundImage = "";
      return;
    }

    const url = await mediaUrl(avatarKey(id));
    if (token !== photoToken) return; // пока грузили, открыли другое фото
    pPhoto.style.backgroundImage = url ? 'url("' + url + '")' : "";
  }

  // Полоски только при двух и более фото. Показываются через CSS, когда фото развёрнуто
  function renderProgress(count) {
    pProgress.classList.toggle("hidden", count < 2);
    const bars = [];
    for (let i = 0; i < count; i += 1)
      bars.push(el("span", i <= avatarIndex ? "on" : ""));
    pProgress.replaceChildren(...bars);
  }

  function stepPhoto(delta) {
    const user = currentUser();
    const count = ((user && user.avatarIds) || []).length;
    const next = avatarIndex + delta;
    if (next < 0 || next >= count) return;
    avatarIndex = next;
    refresh();
  }

  async function addAvatar(file) {
    clearError(profileError);
    if (!file.type.startsWith("image/"))
      return showError(profileError, "Выберите изображение");
    const blob = await resizeImage(file, AVATAR_SIZE);
    const id = await NovaMedia.upload(blob);
    const user = currentUser();
    avatarIndex = 0;
    NovaAuth.updateCurrentUser({
      avatarIds: [id].concat(user.avatarIds || []),
    });
    refresh();
  }

  async function deleteCurrentAvatar() {
    const user = currentUser();
    const ids = user.avatarIds || [];
    const id = ids[avatarIndex];
    if (!id || !confirm("Удалить это фото?")) return;
    try {
      await dropMedia(avatarKey(id));
      const left = ids.filter((x) => x !== id);
      avatarIndex = Math.min(avatarIndex, Math.max(0, left.length - 1));
      NovaAuth.updateCurrentUser({ avatarIds: left });
      refresh();
    } catch (err) {
      showError(profileError, "Не удалось удалить фото");
    }
  }

  // ---------- Информация и музыка ----------
  function infoRow(value, label) {
    const row = el("div", "prow");
    row.append(el("div", "prow-value", value), el("div", "prow-label", label));
    return row;
  }

  function renderInfo(user) {
    const rows = [
      infoRow(
        user.contact.value,
        user.contact.type === "phone" ? "Телефон" : "Email",
      ),
      infoRow(user.bio || "Не указано", "О себе"),
      infoRow(
        user.username ? "@" + user.username : "Не задано",
        "Имя пользователя",
      ),
    ];
    if (user.birthday)
      rows.push(infoRow(formatBirthday(user.birthday), "День рождения"));
    pInfo.replaceChildren(...rows);
  }

  function renderMusicPill(user) {
    const first = (user.music || [])[0];
    pMusicPill.classList.toggle("hidden", !first);
    pMusicTitle.textContent = first ? first.title : "";
  }

  function buildTrack(track) {
    const li = el("li", "track");

    const playing = track.id === currentTrackId && !audio.paused;
    const play = el("button", "track-play");
    play.type = "button";
    play.title = playing ? "Пауза" : "Играть";
    play.append(
      icon(playing ? "pause" : "play", playing ? "icon" : "icon solid"),
    );
    play.addEventListener("click", () => playTrack(track));

    const titleEl = el("span", "track-title", track.title);

    const del = el("button", "icon-btn");
    del.type = "button";
    del.title = "Удалить трек";
    del.append(icon("trash"));
    del.addEventListener("click", () => removeTrack(track.id));

    li.append(play, titleEl, del);
    return li;
  }

  function renderTracks(user) {
    const tracks = user.music || [];
    if (tracks.length === 0) {
      trackList.replaceChildren(el("li", "empty-note", "Пока нет треков"));
      return;
    }
    trackList.replaceChildren(...tracks.map(buildTrack));
  }

  function redrawTracks() {
    const user = currentUser();
    if (user) renderTracks(user);
  }

  async function playTrack(track) {
    clearError(musicError);
    if (currentTrackId !== track.id) {
      // Если ссылка уже в кеше, звук стартует сразу (важно для iPhone)
      const url =
        urlCache.get(trackKey(track.id)) ||
        (await mediaUrl(trackKey(track.id)));
      if (!url)
        return showError(
          musicError,
          "Трек не найден в памяти браузера. Загрузите его заново",
        );
      audio.src = url;
      currentTrackId = track.id;
      mpTitle.textContent = track.title;
      mpFill.style.width = "0%";
    }
    mplayer.classList.remove("hidden");
    if (audio.paused) audio.play().catch(() => {});
    else audio.pause();
  }

  function stopPlayer() {
    audio.pause();
    currentTrackId = null;
    mplayer.classList.add("hidden");
  }

  function syncPlayer() {
    const playing = !audio.paused && !audio.ended;
    mpToggle.replaceChildren(
      icon(playing ? "pause" : "play", playing ? "icon" : "icon solid"),
    );
    mpToggle.title = playing ? "Пауза" : "Играть";
    redrawTracks();
  }

  async function addTrack(file) {
    clearError(musicError);
    const isAudio =
      file.type.startsWith("audio/") || /\.(mp3|ogg|wav|m4a)$/i.test(file.name);
    if (!isAudio)
      return showError(musicError, "Выберите аудио: mp3, ogg, wav или m4a");
    if (file.size > MAX_TRACK_BYTES)
      return showError(musicError, "Файл больше 5 МБ. Выберите трек короче");

    const id = await NovaMedia.upload(file, file.name);
    const title = file.name.replace(/\.[^.]+$/, "").slice(0, 60);
    const user = currentUser();
    NovaAuth.updateCurrentUser({
      music: (user.music || []).concat([{ id: id, title: title }]),
    });
    refresh();
  }

  async function removeTrack(trackId) {
    clearError(musicError);
    try {
      await dropMedia(trackKey(trackId));
      if (currentTrackId === trackId) stopPlayer();
      const user = currentUser();
      NovaAuth.updateCurrentUser({
        music: (user.music || []).filter((t) => t.id !== trackId),
      });
      refresh();
    } catch (err) {
      showError(musicError, "Не удалось удалить трек");
    }
  }

  // ---------- Канал и меню ----------
  function renderChannel(user) {
    const has = Boolean(user.channel);
    channelInfo.classList.toggle("hidden", !has);
    channelForm.classList.toggle("hidden", has);
    if (has) {
      channelName.textContent = user.channel.name;
      channelAbout.textContent = user.channel.about || "Без описания";
    }
  }

  function syncMenu(user) {
    menuName.textContent = user.name;
    menuContact.textContent = user.username
      ? "@" + user.username
      : user.contact.value;
  }

  // Перерисовка всего экрана по данным аккаунта
  function refresh() {
    const user = currentUser();
    if (!user) return;

    const ids = user.avatarIds || [];
    if (avatarIndex >= ids.length) avatarIndex = Math.max(0, ids.length - 1);

    // Прогрев ссылок на треки: тогда play() вызывается сразу по клику
    (user.music || []).forEach((t) => {
      mediaUrl(trackKey(t.id)).catch(() => {});
    });

    pName.replaceChildren(el("span", "", user.name));
    if (user.verified) pName.append(icon("verified", "icon verified"));
    renderPhoto(user).catch(() =>
      showError(profileError, "Не удалось открыть фото"),
    );
    renderProgress(ids.length);
    renderInfo(user);
    renderMusicPill(user);
    renderTracks(user);
    renderChannel(user);
    syncMenu(user);
  }

  // ---------- Нижние меню ----------
  function openSheet(title, items) {
    sheetTitle.textContent = title;
    sheetList.replaceChildren(
      ...items.map((item) => {
        const btn = el(
          "button",
          item.danger ? "sheet-item danger" : "sheet-item",
        );
        btn.type = "button";
        btn.append(icon(item.icon, "icon small"), el("span", "", item.label));
        btn.addEventListener("click", () => {
          closeSheet();
          item.run();
        });
        return btn;
      }),
    );
    sheetOverlay.classList.remove("hidden");
  }

  function closeSheet() {
    sheetOverlay.classList.add("hidden");
  }

  function openMoreMenu() {
    const user = currentUser();
    if (!user) return;
    const items = [];
    if ((user.avatarIds || []).length > 0) {
      items.push({
        label: "Удалить это фото",
        icon: "trash",
        danger: true,
        run: deleteCurrentAvatar,
      });
    }
    items.push({
      label: "Выйти из аккаунта",
      icon: "logout",
      danger: true,
      run: () => logoutBtn.click(),
    });
    openSheet("Профиль", items);
  }

  function openSettings() {
    openSheet("Настройки", [
      { label: "Сменить тему", icon: "sun", run: () => themeBtn.click() },
      {
        label: "Выйти из аккаунта",
        icon: "logout",
        danger: true,
        run: () => logoutBtn.click(),
      },
    ]);
  }

  // ---------- Редактирование ----------
  function openEdit() {
    const user = currentUser();
    if (!user) return;
    editName.value = user.name || "";
    editUsername.value = user.username || "";
    editBio.value = user.bio || "";
    editBirthday.value = user.birthday || "";
    clearError(editError);
    editOverlay.classList.remove("hidden");
    editName.focus();
  }

  function closeEdit() {
    editOverlay.classList.add("hidden");
  }

  function onEditSubmit(e) {
    e.preventDefault();
    clearError(editError);

    const name = editName.value.trim();
    const username = editUsername.value.trim().replace(/^@/, "").toLowerCase();
    const bio = editBio.value.trim();
    const birthday = editBirthday.value;

    if (name.length < 2)
      return showError(editError, "Имя: не короче 2 символов");
    if (username && !USERNAME_RE.test(username)) {
      return showError(
        editError,
        "Имя пользователя: латиница, цифры и _, от 5 до 32 символов, начинается с буквы",
      );
    }
    if (birthday && birthday > todayIso())
      return showError(editError, "Дата рождения не может быть в будущем");

    try {
      NovaAuth.updateCurrentUser({
        name: name,
        username: username || null,
        bio: bio,
        birthday: birthday || null,
      });
      closeEdit();
      refresh();
    } catch (err) {
      showError(editError, err.message);
    }
  }

  // ---------- Канал ----------
  function onChannelSubmit(e) {
    e.preventDefault();
    clearError(channelError);

    const name = channelNameInput.value.trim();
    const about = channelAboutInput.value.trim();
    if (name.length < 3)
      return showError(channelError, "Название канала: не короче 3 символов");

    const channel = { id: "ch-" + makeId(), name: name, about: about };
    try {
      NovaChats.addChannel(channel);
      NovaAuth.updateCurrentUser({ channel: channel });
      refresh();
    } catch (err) {
      showError(channelError, err.message || "Не удалось создать канал");
    }
  }

  function onOpenChannel() {
    const user = currentUser();
    if (!user || !user.channel) return;
    closeProfile();
    NovaChats.open(user.channel.id);
  }

  // ---------- QR-код ----------
  function applyQrBackground(user) {
    const preset =
      QR_BACKGROUNDS.find((p) => p.id === user.qrBg) || QR_BACKGROUNDS[0];
    qrScreen.style.background = preset.css;
  }

  function showNote(text) {
    qrNote.textContent = text;
    qrNote.classList.remove("hidden");
  }

  // Библиотека qrcode-generator подключается в index.html с CDN
  function buildQr(text) {
    if (typeof qrcode !== "function") return "";
    const qr = qrcode(0, "M");
    qr.addData(text);
    qr.make();
    return qr.createDataURL(6, 0);
  }

  function openQr() {
    const user = currentUser();
    if (!user) return;
    menu.classList.add("hidden");
    applyQrBackground(user);

    if (!user.username) {
      qrImage.classList.add("hidden");
      qrHandle.textContent = "";
      showNote("Укажите @username в профиле, и здесь появится QR-код");
    } else {
      const src = buildQr("novachat:@" + user.username);
      qrHandle.textContent = "@" + user.username.toUpperCase();
      qrImage.classList.toggle("hidden", !src);
      if (src) {
        qrImage.src = src;
        qrNote.classList.add("hidden");
      } else {
        showNote(
          "QR-библиотека не загрузилась. Проверьте интернет и обновите страницу",
        );
      }
    }
    qrScreen.classList.remove("hidden");
  }

  function onQrBackground() {
    const user = currentUser();
    if (!user) return;
    const i = QR_BACKGROUNDS.findIndex((p) => p.id === user.qrBg);
    const next = QR_BACKGROUNDS[((i < 0 ? 0 : i) + 1) % QR_BACKGROUNDS.length];
    NovaAuth.updateCurrentUser({ qrBg: next.id });
    applyQrBackground(currentUser());
  }

  async function onQrCopy() {
    const user = currentUser();
    if (!user || !user.username) return;
    const label = qrShareBtn.querySelector("span");
    try {
      await navigator.clipboard.writeText("@" + user.username);
      label.textContent = "Скопировано";
    } catch (err) {
      label.textContent = "Не вышло";
    }
    setTimeout(() => {
      label.textContent = "Копировать";
    }, 1500);
  }

  // ---------- Открыть и закрыть ----------
  async function openProfile() {
    const user = currentUser();
    if (!user) return;
    menu.classList.add("hidden");
    try {
      await migrateLegacy(user);
    } catch (err) {
      showError(profileError, "Не удалось перенести старые фото и музыку");
    }
    avatarIndex = 0;
    pScroll.scrollTop = 0;
    refresh();
    profileScreen.classList.remove("hidden");
  }

  function closeProfile() {
    profileScreen.classList.add("hidden");
    qrScreen.classList.add("hidden");
    closeSheet();
    closeEdit();
  }

  // ---------- Обработчики событий ----------
  function onAvatarChange(e) {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    addAvatar(file).catch((err) =>
      showError(profileError, err.message || "Не удалось добавить фото"),
    );
  }

  function onTrackChange(e) {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    addTrack(file).catch(() =>
      showError(musicError, "Не удалось сохранить трек"),
    );
  }

  function onMusicPill() {
    const user = currentUser();
    const first = user && (user.music || [])[0];
    if (first) playTrack(first);
  }

  function onPhotoClick(e) {
    if (e.target.closest(".pzone, .pprogress")) return;
    pPhoto.classList.toggle("expanded");
  }

  function bindEvents() {
    $("openProfileBtn").addEventListener("click", openProfile);
    $("profileCloseBtn").addEventListener("click", closeProfile);
    $("qrOpenBtn").addEventListener("click", openQr);
    $("profileMoreBtn").addEventListener("click", openMoreMenu);
    pSettingsBtn.addEventListener("click", openSettings);
    pEditBtn.addEventListener("click", openEdit);
    pPhotoBtn.addEventListener("click", () => avatarInput.click());
    avatarInput.addEventListener("change", onAvatarChange);
    trackInput.addEventListener("change", onTrackChange);
    pMusicPill.addEventListener("click", onMusicPill);

    pPrev.addEventListener("click", (e) => {
      e.stopPropagation();
      stepPhoto(-1);
    });
    pNext.addEventListener("click", (e) => {
      e.stopPropagation();
      stepPhoto(1);
    });
    pPhoto.addEventListener("click", onPhotoClick);

    pScroll.addEventListener("touchstart", onPullStart, { passive: true });
    pScroll.addEventListener("touchmove", onPullMove, { passive: true });
    pScroll.addEventListener("touchend", endPull);
    pScroll.addEventListener("touchcancel", endPull);
    pScroll.addEventListener("scroll", () => {
      if (pScroll.scrollTop > 40) pPhoto.classList.remove("expanded");
    });

    audio.addEventListener("play", syncPlayer);
    audio.addEventListener("pause", syncPlayer);
    audio.addEventListener("ended", syncPlayer);
    audio.addEventListener("timeupdate", () => {
      const pct = audio.duration
        ? (audio.currentTime / audio.duration) * 100
        : 0;
      mpFill.style.width = pct.toFixed(2) + "%";
    });
    mpToggle.addEventListener("click", () => {
      if (audio.paused) audio.play().catch(() => {});
      else audio.pause();
    });
    mpClose.addEventListener("click", () => {
      stopPlayer();
      redrawTracks();
    });

    channelForm.addEventListener("submit", onChannelSubmit);
    openChannelBtn.addEventListener("click", onOpenChannel);

    editForm.addEventListener("submit", onEditSubmit);
    editCancel.addEventListener("click", closeEdit);
    editOverlay.addEventListener("click", (e) => {
      if (e.target === editOverlay) closeEdit();
    });

    sheetCancel.addEventListener("click", closeSheet);
    sheetOverlay.addEventListener("click", (e) => {
      if (e.target === sheetOverlay) closeSheet();
    });
    qrClose.addEventListener("click", () => qrScreen.classList.add("hidden"));
    qrBgBtn.addEventListener("click", onQrBackground);
    qrShareBtn.addEventListener("click", onQrCopy);
  }

  bindEvents();
})();
