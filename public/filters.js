// ============================================================
//  NovaChat: фильтры списка чатов (public/filters.js).
//  Кнопки «Все», «Непрочитанные», «Личные», «Группы», «Каналы»
//  скрывают строки списка, которые не подходят.
//  Вид чата берётся из NovaDB.get(id) по атрибуту data-id строки.
//  Непрочитанные определяются по бейджу счётчика: он выводится
//  только при непрочитанных сообщениях, поэтому отдельных данных не нужно.
//  Пересчёт идёт при нажатии и при каждом изменении списка.
// ============================================================

(() => {
  const list = document.getElementById("chatList");
  const bar = document.getElementById("chatFilters");
  if (!list || !bar) return;

  // Какие виды чата подходят под фильтр. null значит «все»
  const KINDS = {
    all: null,
    unread: null,
    private: ["private"],
    group: ["group"],
    channel: ["channel"],
  };
  let current = "all";

  // Подходит ли строка списка под текущий фильтр
  function fits(row, conv) {
    if (current === "unread") return row.querySelector(".item-right .badge") !== null;
    if (!conv) return true;
    const allowed = KINDS[current];
    return allowed === null || allowed.indexOf(conv.kind) !== -1;
  }

  function apply() {
    list.querySelectorAll("[data-id]").forEach((row) => {
      const conv = NovaDB.get(row.dataset.id);
      row.classList.toggle("filter-off", !fits(row, conv));
    });
  }

  bar.addEventListener("click", (e) => {
    const chip = e.target.closest(".chat-chip");
    if (!chip || !bar.contains(chip)) return;
    current = chip.dataset.filter;
    bar.querySelectorAll(".chat-chip").forEach((item) => item.classList.toggle("active", item === chip));
    apply();
  });

  // При каждом изменении списка (новое сообщение, прочитанный чат) фильтр применяется снова
  new MutationObserver(apply).observe(list, { childList: true, subtree: true });
  apply();
})();