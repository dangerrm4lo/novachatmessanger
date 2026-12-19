// ============================================================
//  NovaChat: значки статуса аккаунта (public/status.js).
//  Замороженный аккаунт: рядом с именем и @username ставится снежинка
//  (snowflake.svg), аватар не меняется. Значки ищутся по тексту на экране
//  и обновляются при каждом изменении страницы.
//  Забаненный аккаунт получает логотип-запрет вместо аватара: это делает
//  сервер (avatarUrl в publicUser), здесь для него ничего не нужно.
//  Сообщения, цитаты и поля ввода не трогаем.
//  Подключается после db.js.
// ============================================================

(() => {
  const ICON_CLASS = "frost-ico";
  const ICON_SRC = "/snowflake.svg";
  const SKIP =
    ".msg-text, .reply-text, .quote, .gpost, .gcomment-text, .track-title, textarea, input, script, style";
  let queued = false;

  // Имена и @username замороженных аккаунтов, включая свой
  function frozenLabels() {
    const state = NovaDB.state ? NovaDB.state() : null;
    if (!state) return [];
    const people = (state.users || []).slice();
    if (state.me) people.push(state.me);
    const labels = [];
    people.forEach((u) => {
      if (u.status !== "frozen") return;
      if (u.name) labels.push(u.name);
      if (u.username) labels.push("@" + u.username);
    });
    return labels;
  }

  function inSkip(node) {
    const host = node.parentElement;
    return Boolean(host && host.closest(SKIP));
  }

  // Убираем снежинки, которые больше не стоят после замороженного имени
  function dropStale(labels) {
    document.querySelectorAll("img." + ICON_CLASS).forEach((img) => {
      const prev = img.previousSibling;
      const text =
        prev && prev.nodeType === Node.TEXT_NODE ? prev.nodeValue.trim() : "";
      if (labels.indexOf(text) === -1) img.remove();
    });
  }

  // Ставим снежинку сразу после текста имени
  function addIcons(labels) {
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
    );
    const hits = [];
    let node = walker.nextNode();
    while (node) {
      const text = node.nodeValue.trim();
      if (text && labels.indexOf(text) !== -1 && !inSkip(node)) hits.push(node);
      node = walker.nextNode();
    }
    hits.forEach((textNode) => {
      const next = textNode.nextSibling;
      if (
        next &&
        next.nodeType === Node.ELEMENT_NODE &&
        next.classList.contains(ICON_CLASS)
      )
        return;
      const img = document.createElement("img");
      img.className = ICON_CLASS;
      img.src = ICON_SRC;
      img.alt = "";
      img.title = "Аккаунт заморожен";
      textNode.parentNode.insertBefore(img, next);
    });
  }

  function refresh() {
    queued = false;
    const labels = frozenLabels();
    dropStale(labels);
    addIcons(labels);
  }

  function schedule() {
    if (queued) return;
    queued = true;
    setTimeout(refresh, 0);
  }

  new MutationObserver(schedule).observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  // Страховка: если состояние изменилось без перерисовки, значок всё равно обновится
  setInterval(schedule, 5000);
  schedule();
})();
