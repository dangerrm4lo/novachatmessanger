// ============================================================
//  NovaChat: набор иконок (icons.js).
//  Все иконки приложения в одном стиле: сетка 24×24, линия 1.8
//  (толщину задаёт style.css), скругления на концах и углах.
//  Файл подключается последним: он удаляет спрайты, которые добавили
//  другие файлы, и ставит один общий. Поэтому у каждой иконки
//  одно начертание во всём приложении.
// ============================================================

(() => {
  const ICONS = {
    // Навигация
    menu: '<path d="M4 7h16M4 12h16M4 17h16" />',
    search: '<circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.3-4.3" />',
    back: '<path d="M19 12H5M11 6l-6 6 6 6" />',
    more: '<circle cx="12" cy="5" r="1.7" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none" /><circle cx="12" cy="19" r="1.7" fill="currentColor" stroke="none" />',
    x: '<path d="M6 6l12 12M18 6L6 18" />',
    "chevron-down": '<path d="M6 9l6 6 6-6" />',
    "chevron-right": '<path d="M9 6l6 6-6 6" />',
    qr: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" /><path d="M13.5 13.5h2v2h-2zM17.5 13.5h3M13.5 17.5v3M17.5 17.5h3v3" />',

    // Чат и переписка
    phone:
      '<path d="M21.5 16.4v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2.2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z" />',
    stats: '<path d="M4 20V11M10 20V5M16 20v-7M2 20h20" />',
    megaphone:
      '<path d="M3 10v4a1 1 0 0 0 1 1h3l5 4V5L7 9H4a1 1 0 0 0-1 1z" /><path d="M16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12" />',
    pin: '<path d="M12 17v5M5 17h14l-2-7V4h1V2H6v2h1v6z" />',
    comment:
      '<path d="M21 11.5a8.4 8.4 0 0 1-12.3 7.4L3 21l2.1-5.6A8.5 8.5 0 1 1 21 11.5z" />',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />',
    heart:
      '<path d="M12 20.5s-7.5-4.6-9.3-9.2C1.6 8.4 3.5 5 7 5c2 0 3.6 1.1 5 2.9C13.4 6.1 15 5 17 5c3.5 0 5.4 3.4 4.3 6.3-1.8 4.6-9.3 9.2-9.3 9.2z" />',
    forward: '<path d="M14 5l7 7-7 7M21 12H9a6 6 0 0 0-6 6v1" />',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5" />',
    checks:
      '<path d="M1.5 12.5L6 17l9-9" /><path d="M7 12.5L11.5 17 21 7.5" />',
    smile:
      '<circle cx="12" cy="12" r="9.5" /><path d="M8.5 14.2s1.4 2.3 3.5 2.3 3.5-2.3 3.5-2.3M9 9.5h.01M15 9.5h.01" />',
    clip: '<path d="M21 11.5l-8.6 8.6a5.5 5.5 0 0 1-7.8-7.8l8.6-8.6a3.7 3.7 0 0 1 5.2 5.2l-8.5 8.5a1.8 1.8 0 0 1-2.6-2.6l7.8-7.8" />',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />',
    send: '<path d="M22 2L11 13M22 2l-7 20-4-9-9-4z" />',

    // Уведомления, тема, медиа
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.7 21a2 2 0 0 1-3.4 0" />',
    "bell-off":
      '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0M3 3l18 18" />',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />',
    sun: '<circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />',
    play: '<path d="M7 4.5v15l12-7.5z" />',
    pause:
      '<rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none" /><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none" />',
    music:
      '<path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />',
    palette:
      '<path d="M12 3a9 9 0 0 0 0 18c1.1 0 1.7-.8 1.7-1.6 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.7-1.6 1.6-1.6H17a4 4 0 0 0 4-4c0-4.4-4-7.6-9-7.6z" /><circle cx="7.5" cy="11" r="1" /><circle cx="10" cy="7" r="1" /><circle cx="15" cy="7.5" r="1" />',
    // Профиль и действия
    user: '<circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8" />',
    camera:
      '<path d="M4 7h3l2-3h6l2 3h3v13H4z" /><circle cx="12" cy="13" r="4" />',
    plus: '<path d="M12 5v14M5 12h14" />',
    trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15" />',
    pencil: '<path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />',
    edit: '<circle cx="12" cy="12" r="9.5" /><path d="M7.8 12.3l2.9 2.9 5.6-5.8" />',
    gear: '<circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" />',
    logout:
      '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />',
    verified:
      '<circle cx="12" cy="12" r="10" fill="currentColor" stroke="none" /><path d="M7.5 12.4l3 3 6-6.2" stroke="#fff" />',
    "verified-on":
      '<circle cx="12" cy="12" r="10" fill="#ffffff" stroke="none" /><path d="M7.5 12.4l3 3 6-6.2" stroke="#1f8f7b" />',
    "rep-flag": '<path d="M5 21V4M5 4h11l-2 4 2 4H5" />',

    // Действия в меню сообщений и чатов
    "act-ban":
      '<circle cx="12" cy="12" r="9" /><path d="M5.6 5.6l12.8 12.8" />',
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

    // Группы и каналы
    "g-users":
      '<circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 2.9-6.5 6.5-6.5s6.5 2.9 6.5 6.5" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20c0-3-1.9-5.4-4.5-6.2" />',
    "g-admin":
      '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" /><path d="M8.5 12l2.5 2.5 4.5-4.5" />',
    "g-remove":
      '<circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 2.9-6.5 6.5-6.5s6.5 2.9 6.5 6.5" /><path d="M15 9h6" />',
    "g-plus":
      '<circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 2.9-6.5 6.5-6.5s6.5 2.9 6.5 6.5" /><path d="M19 8v6M16 11h6" />',
    "g-link":
      '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />',
    "g-clock": '<circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />',
    "g-globe":
      '<circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3z" />',
    "g-info": '<circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" />',

    // Настройки
    lock: '<rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" />',
    data: '<path d="M21 12a9 9 0 1 1-9-9v9z" /><path d="M15 3.5A9 9 0 0 1 20.5 9H15z" />',
    folder:
      '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />',
    laptop:
      '<rect x="4" y="5" width="16" height="11" rx="2" /><path d="M2 19h20" />',
    battery:
      '<rect x="3" y="7" width="16" height="10" rx="2" /><path d="M21 10.5v3" />',
    globe:
      '<circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3z" />',
    star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />',
    gift: '<rect x="3" y="8" width="18" height="4" rx="1" /><path d="M5 12v9h14v-9M12 8v13" /><path d="M12 8c-1.5-3-5-3.5-5-1.5S10.5 8 12 8zM12 8c1.5-3 5-3.5 5-1.5S13.5 8 12 8z" />',
    help: '<circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5h.01" />',
    bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z" />',
    shield:
      '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" /><path d="M8.5 12l2.5 2.5 4.5-4.5" />',
    ask: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.4A8 8 0 1 1 21 12z" /><path d="M8.5 12h.01M12 12h.01M15.5 12h.01" />',
    speaker:
      '<path d="M4 9h4l5-4v14l-5-4H4z" /><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" />',
    sliders:
      '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h10M18 18h2" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="16" cy="18" r="2" />',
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
    "cs-text": '<path d="M4 7V5h16v2M12 5v14M9 19h6" />',
    "cs-enter":
      '<path d="M20 4v7a4 4 0 0 1-4 4H4" /><path d="M9 10l-5 5 5 5" />',
  };

  // Удаляем спрайты других файлов и ставим один общий
  document.querySelectorAll("svg.sprite").forEach((node) => node.remove());
  const symbols = Object.keys(ICONS)
    .map(
      (name) =>
        '<symbol id="i-' +
        name +
        '" viewBox="0 0 24 24">' +
        ICONS[name] +
        "</symbol>",
    )
    .join("");
  document.body.insertAdjacentHTML(
    "afterbegin",
    '<svg class="sprite" aria-hidden="true">' + symbols + "</svg>",
  );
})();
