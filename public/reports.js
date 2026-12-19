// ============================================================
//  NovaChat: жалобы из приложения (public/reports.js).
//  Окно «Пожаловаться»: пользователь, канал или группа, сообщение.
//  Жалоба уходит на /api/reports. Тот, на кого жалуются, не узнаёт,
//  кто её отправил. Открывается через window.NovaReports.open(цель):
//    { type: "user", userId, name }
//    { type: "conv", convId, name }
//    { type: "message", convId, msgId, text }
//  Файл должен лежать в папке public/.
// ============================================================

(() => {
  const REASONS = [
    ["spam", "Спам или реклама"],
    ["abuse", "Оскорбления или угрозы"],
    ["fraud", "Мошенничество, просьба кодов или денег"],
    ["impersonation", "Выдаёт себя за другого человека"],
    ["violence", "Призывы к насилию или самоповреждению"],
    ["illegal", "Незаконный контент"],
    ["child", "Материалы с участием детей"],
    ["other", "Другое"],
  ];

  // Значок флажка. Если icons.js подключён, он заменит этот символ общим набором
  if (!document.getElementById("i-rep-flag")) {
    document.body.insertAdjacentHTML(
      "afterbegin",
      '<svg class="sprite" aria-hidden="true"><symbol id="i-rep-flag" viewBox="0 0 24 24">' +
        '<path d="M5 21V4M5 4h11l-2 4 2 4H5" /></symbol></svg>',
    );
  }

  let overlay = null;

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function close() {
    if (overlay) overlay.remove();
    overlay = null;
  }

  function titleOf(target) {
    if (target.type === "user") return "Пользователь: " + target.name;
    if (target.type === "conv") return "Чат: " + target.name;
    return "Сообщение";
  }

  function clip(text) {
    const value = String(text || "");
    return value.length > 200 ? value.slice(0, 200) + "…" : value;
  }

  // Тело запроса для сервера в зависимости от цели
  function bodyFor(target, reason, details) {
    const out = { reason: reason, details: details };
    if (target.type === "user") {
      out.targetType = "user";
      out.userId = target.userId;
    } else if (target.type === "conv") {
      out.targetType = "conv";
      out.convId = target.convId;
    } else {
      out.targetType = "message";
      out.convId = target.convId;
      out.msgId = target.msgId;
    }
    return out;
  }

  function open(target) {
    if (!NovaDB.state().me) return;
    close();

    overlay = el("div", "overlay center");
    const form = el("form", "modal rep-modal");
    form.noValidate = true;
    form.append(
      el("h2", "", "Пожаловаться"),
      el("p", "rep-target", titleOf(target)),
    );
    if (target.type === "message")
      form.append(el("blockquote", "rep-quote", clip(target.text)));
    form.append(
      el(
        "p",
        "rep-note",
        "Жалоба уходит модераторам. Тот, на кого вы жалуетесь, не узнает, кто её отправил.",
      ),
    );

    const error = el("p", "form-error hidden");
    const say = (text) => {
      error.textContent = text;
      error.classList.remove("hidden");
    };

    const reasonsBox = el("div", "rep-reasons");
    const buttons = [];
    let chosen = null;
    REASONS.forEach((pair) => {
      const btn = el("button", "rep-reason", pair[1]);
      btn.type = "button";
      btn.addEventListener("click", () => {
        chosen = pair[0];
        buttons.forEach((b) => b.classList.toggle("on", b === btn));
        error.classList.add("hidden");
      });
      buttons.push(btn);
      reasonsBox.append(btn);
    });

    const area = el("textarea", "rep-details");
    area.rows = 3;
    area.maxLength = 1000;
    area.placeholder = "Подробности: для причины «Другое» обязательно";

    const row = el("div", "btn-row");
    const cancel = el("button", "ghost-btn", "Отмена");
    cancel.type = "button";
    const submit = el("button", "primary-btn", "Отправить");
    submit.type = "submit";
    row.append(cancel, submit);
    form.append(reasonsBox, area, error, row);
    cancel.addEventListener("click", close);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) close();
    });

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const details = area.value.trim();
      if (!chosen) {
        say("Выберите причину");
        return;
      }
      if (chosen === "other" && details.length < 10) {
        say("Опишите причину подробнее: от 10 символов");
        return;
      }
      submit.disabled = true;
      NovaDB.api("POST", "/api/reports", bodyFor(target, chosen, details))
        .then(() => {
          close();
          NovaChats.flash("Жалоба отправлена. Спасибо");
        })
        .catch((err) => {
          say(err.message);
          submit.disabled = false;
        });
    });

    overlay.append(form);
    document.getElementById("app").append(overlay);
  }

  window.NovaReports = { open: open };
})();
