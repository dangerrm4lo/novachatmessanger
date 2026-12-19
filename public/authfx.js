// ============================================================
//  NovaChat: подсветка полей входа и регистрации (authfx.js).
//  Верно заполненное поле обводится зелёным, неверное красным.
//  Формат проверяем здесь. Ответы сервера (неверный пароль,
//  аккаунт не найден, неверный код) тоже подсвечивают поле красным,
//  пока пользователь его не изменит.
//  Подключается после auth.js. Логику auth.js не меняет.
// ============================================================

(() => {
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const OK = "is-valid";
  const BAD = "is-invalid";
  const SERVER = "1";

  function emailOk(text) {
    return EMAIL_RE.test(text.trim().toLowerCase());
  }

  function phoneOk(text) {
    const digits = text.replace(/\D/g, "");
    return (
      text.indexOf("@") === -1 && digits.length >= 10 && digits.length <= 15
    );
  }

  function contactOk(text) {
    return text.indexOf("@") !== -1 ? emailOk(text) : phoneOk(text);
  }

  // Правила формата. Пароль входа проверяет только сервер, поэтому здесь достаточно, что он введён
  const RULES = {
    loginContact: (input) => contactOk(input.value),
    loginPassword: (input) => input.value.length > 0,
    regName: (input) => input.value.trim().length >= 2,
    regContact: (input) =>
      input.type === "email" ? emailOk(input.value) : phoneOk(input.value),
    regPassword: (input) => input.value.length >= 8,
    codeInput: (input) => /^[0-9]{6}$/.test(input.value.trim()),
  };

  // Какие поля проверяются при отправке каждой формы
  const FORMS = {
    loginForm: ["loginContact", "loginPassword"],
    registerForm: ["regName", "regContact", "regPassword"],
    codeForm: ["codeInput"],
  };

  // Текст ошибки (русский или английский) -> поле, которое нужно подсветить
  const ERRORS = [
    ["loginError", /Неверный пароль|Wrong password/, "loginPassword"],
    ["loginError", /Аккаунт не найден|Account not found/, "loginContact"],
    [
      "loginError",
      /корректный email или телефон|valid email or phone/,
      "loginContact",
    ],
    ["loginError", /Введите пароль|Enter a password/, "loginPassword"],
    ["regError", /уже зарегистрирован|already registered/, "regContact"],
    [
      "regError",
      /Введите корректный email|Введите номер телефона|Enter a valid email|Enter a phone/,
      "regContact",
    ],
    ["regError", /Введите имя|Enter a name/, "regName"],
    ["regError", /Пароль должен быть|at least 8/, "regPassword"],
    [
      "codeError",
      /Неверный код|Wrong code|Введите 6 цифр|Enter 6 digits/,
      "codeInput",
    ],
  ];

  const $ = (id) => document.getElementById(id);

  function paint(input, state) {
    input.classList.toggle(OK, state === "ok");
    input.classList.toggle(BAD, state === "bad");
  }

  function clearOne(input) {
    delete input.dataset.server;
    paint(input, "");
  }

  // Во время набора: зелёный при верном вводе, красный только если уже был красным
  function onInput(id) {
    const input = $(id);
    if (input.dataset.server === SERVER) delete input.dataset.server;
    if (RULES[id](input)) paint(input, "ok");
    else if (input.classList.contains(BAD)) paint(input, "bad");
    else paint(input, "");
  }

  // Уход из поля: сразу зелёный или красный
  function onBlur(id) {
    const input = $(id);
    if (input.dataset.server === SERVER) return;
    paint(input, RULES[id](input) ? "ok" : "bad");
  }

  // Нажатие кнопки: проверяем все поля формы, кроме тех, где ответ сервера ещё в силе
  function onSubmit(formId) {
    FORMS[formId].forEach((id) => {
      const input = $(id);
      if (input.dataset.server === SERVER) return;
      paint(input, RULES[id](input) ? "ok" : "bad");
    });
  }

  function resetAll() {
    Object.keys(RULES).forEach((id) => clearOne($(id)));
  }

  function resetContact() {
    clearOne($("regContact"));
  }

  // Следим за текстом ошибок: когда сервер или auth.js пишет ошибку, подсвечиваем поле
  function watchErrors() {
    ["loginError", "regError", "codeError"].forEach((errId) => {
      const node = $(errId);
      if (!node) return;
      const check = () => {
        if (node.classList.contains("hidden")) return;
        const text = node.textContent;
        const hit = ERRORS.find((row) => row[0] === errId && row[1].test(text));
        if (!hit) return;
        const input = $(hit[2]);
        if (!input) return;
        input.dataset.server = SERVER;
        paint(input, "bad");
      };
      const watcher = new MutationObserver(check);
      watcher.observe(node, {
        childList: true,
        characterData: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["class"],
      });
    });
  }

  Object.keys(RULES).forEach((id) => {
    const input = $(id);
    if (!input) return;
    input.addEventListener("input", () => onInput(id));
    input.addEventListener("blur", () => onBlur(id));
  });

  Object.keys(FORMS).forEach((formId) => {
    const form = $(formId);
    if (form) form.addEventListener("submit", () => onSubmit(formId));
  });

  document
    .querySelectorAll("[data-mode]")
    .forEach((btn) => btn.addEventListener("click", resetAll));
  document
    .querySelectorAll("[data-kind]")
    .forEach((btn) => btn.addEventListener("click", resetContact));

  watchErrors();
})();
