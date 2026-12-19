// ============================================================
//  NovaChat: страница жалоб /novachatreport (public/report.js).
//  Жалоба без входа: на кого или что, причина, подробности и контакт.
//  Отправляется на /api/reports/web. Причины берутся из списка в report.html.
//  Скрипт внешний: инлайн-скрипты запрещены правилами CSP.
//  Страница всегда светлая, поэтому theme.js здесь не подключён.
// ============================================================

(() => {
  const HINTS = {
    user: { label: "@username пользователя", placeholder: "@username" },
    conv: { label: "Название канала или группы", placeholder: "Название" },
    other: { label: "Что именно: ссылка, название или описание", placeholder: "Например: ссылка на сообщение" },
  };

  const $ = (id) => document.getElementById(id);
  let kind = "user";

  // Email или телефон: та же проверка, что на сервере
  function validContact(text) {
    if (text.indexOf("@") !== -1) return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text);
    return text.replace(/\D/g, "").length >= 10;
  }

  function showError(text) {
    $("error").textContent = text;
    $("error").classList.remove("hidden");
  }

  function hideError() {
    $("error").classList.add("hidden");
  }

  function setKind(next) {
    kind = next;
    document.querySelectorAll("[data-type]").forEach((b) => b.classList.toggle("active", b.dataset.type === next));
    $("targetLabel").textContent = HINTS[next].label;
    $("target").placeholder = HINTS[next].placeholder;
    hideError();
  }

  async function send(e) {
    e.preventDefault();
    hideError();
    const target = $("target").value.trim();
    const reason = $("reason").value;
    const details = $("details").value.trim();
    const contact = $("contact").value.trim();

    if (target.length < 2) {
      showError("Укажите, на кого или что жалуетесь");
      return;
    }
    if (!reason) {
      showError("Выберите причину жалобы");
      return;
    }
    if (details.length < 20) {
      showError("Опишите ситуацию подробнее: от 20 символов");
      return;
    }
    if (!validContact(contact)) {
      showError("Укажите email или телефон, чтобы мы могли ответить");
      return;
    }
    if (!$("confirm").checked) {
      showError("Подтвердите, что информация в жалобе верна");
      return;
    }

    const btn = $("submit");
    btn.disabled = true;
    try {
      const res = await fetch("/api/reports/web", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetType: kind,
          target: target,
          reason: reason,
          details: details,
          contact: contact,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ? data.error : "Не удалось отправить жалобу");
      $("repPage").classList.add("is-done");
    } catch (err) {
      showError(err.message);
      btn.disabled = false;
    }
  }

  document.querySelectorAll("[data-type]").forEach((b) => {
    b.addEventListener("click", () => setKind(b.dataset.type));
  });
  $("form").addEventListener("submit", send);
  setKind("user");
})();