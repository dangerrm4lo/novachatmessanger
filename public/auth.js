// ============================================================
//  NovaChat: вход и регистрация через сервер (auth.js).
//  Три отдельные страницы: приветствие, вход и регистрация.
//  Вход по номеру телефона (по умолчанию) или по email.
//  Регистрация: имя, телефон или email, пароль, согласие и код.
//  Пароль проверяет и хеширует сервер. Браузер хранит только токен
//  входа этой вкладки (см. db.js). После входа вызывает window.startApp
//  из app.js. Открывает window.NovaAuth для profile.js, privacy.js и userview.js.
//  Подсветку полей делает authfx.js по тем же id элементов.
// ============================================================

(() => {
  const USERNAME_RE = /^[a-z][a-z0-9_]{4,31}$/;
  const RESERVED = ["novachat", "admin", "support"];
  const PHONE_START = "+7 ";

  // ---------- Элементы страницы ----------
  const appRoot = document.getElementById("app");
  const authScreen = document.getElementById("authScreen");
  const pages = {
    welcome: document.getElementById("authWelcome"),
    login: document.getElementById("authLogin"),
    register: document.getElementById("authRegister"),
  };
  const startBtn = document.getElementById("startBtn");
  const loginBackBtn = document.getElementById("loginBackBtn");
  const loginMethodBtn = document.getElementById("loginMethodBtn");
  const toRegisterBtn = document.getElementById("toRegisterBtn");
  const toLoginBtn = document.getElementById("toLoginBtn");
  const registerBackBtn = document.getElementById("registerBackBtn");
  const kindButtons = document.querySelectorAll("[data-kind]");

  const loginHint = document.getElementById("loginHint");
  const loginContactLabel = document.getElementById("loginContactLabel");
  const loginForm = document.getElementById("loginForm");
  const loginContact = document.getElementById("loginContact");
  const loginPassword = document.getElementById("loginPassword");
  const loginError = document.getElementById("loginError");

  const registerForm = document.getElementById("registerForm");
  const regName = document.getElementById("regName");
  const regContact = document.getElementById("regContact");
  const regContactLabel = document.getElementById("regContactLabel");
  const regPassword = document.getElementById("regPassword");
  const regTerms = document.getElementById("regTerms");
  const regError = document.getElementById("regError");

  const codeForm = document.getElementById("codeForm");
  const codeHint = document.getElementById("codeHint");
  const codeDemo = document.getElementById("codeDemo");
  const codeInput = document.getElementById("codeInput");
  const codeError = document.getElementById("codeError");
  const codeBackBtn = document.getElementById("codeBackBtn");
  const resendBtn = document.getElementById("resendBtn");

  const menuWrap = document.getElementById("menuWrap");
  const menu = document.getElementById("menu");
  const menuBtn = document.getElementById("menuBtn");
  const menuName = document.getElementById("menuName");
  const menuContact = document.getElementById("menuContact");
  const logoutBtn = document.getElementById("logoutBtn");

  // ---------- Состояние ----------
  let kind = "phone"; // телефон или email при регистрации
  let loginKind = "phone"; // телефон или email при входе
  let pending = null; // данные регистрации до подтверждения кода

  // ---------- Помощники ----------
  function showError(node, text) {
    node.textContent = text;
    node.classList.remove("hidden");
  }

  function clearError(node) {
    node.textContent = "";
    node.classList.add("hidden");
  }

  function clearAllErrors() {
    [loginError, regError, codeError].forEach(clearError);
  }

  // Пока идёт запрос, кнопка неактивна: нельзя отправить дважды
  function setBusy(form, on) {
    const btn = form.querySelector('button[type="submit"]');
    if (btn) btn.disabled = on;
  }

  function todayIso() {
    const d = new Date();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return d.getFullYear() + "-" + month + "-" + day;
  }

  // Выбранный тип (email или телефон) должен совпадать с введённым значением
  function matchesKind(contact) {
    const isEmail = contact.indexOf("@") !== -1;
    return kind === "email" ? isEmail : !isEmail;
  }

  function contactMessage() {
    return kind === "email" ? "Введите корректный email" : "Введите номер телефона";
  }

  // Своя копия аккаунта, которую держит db.js
  function currentUser() {
    return NovaDB.state().me;
  }

  // Что показать в меню: @username, а если его нет, контакт
  function displayContact(user) {
    return user.username ? "@" + user.username : user.contact.value;
  }

  // ---------- Изменение своего аккаунта ----------
  // Проверки здесь же, поэтому ошибка сразу видна в форме профиля
  function checkPatch(patch, me) {
    const out = Object.assign({}, patch);

    if (out.name !== undefined) {
      out.name = String(out.name).trim();
      if (out.name.length < 2) throw new Error("Имя: не короче 2 символов");
    }

    if (out.username !== undefined) {
      const raw = out.username === null ? "" : String(out.username);
      const u = raw.replace(/^@/, "").trim().toLowerCase();
      if (u) {
        if (!USERNAME_RE.test(u)) {
          throw new Error(
            "Имя пользователя: латиница, цифры и _, от 5 до 32 символов, начинается с буквы",
          );
        }
        if (RESERVED.indexOf(u) !== -1) throw new Error("Этот @username зарезервирован");
        const taken = NovaDB.state().users.some((p) => p.username === u && p.id !== me.id);
        if (taken) throw new Error("Этот @username уже занят");
        out.username = u;
      } else {
        out.username = null;
      }
    }

    if (out.birthday && out.birthday > todayIso()) {
      throw new Error("Дата рождения не может быть в будущем");
    }
    return out;
  }

  // Сразу меняет копию в браузере и отправляет изменение на сервер.
  // Если сервер отказал, данные возвращаются к серверным.
  function updateCurrentUser(patch) {
    const me = currentUser();
    if (!me) throw new Error("Сначала войдите в аккаунт");

    const clean = checkPatch(patch, me);
    NovaDB.patchMe(clean);

    NovaDB.api("PATCH", "/api/me", clean)
      .then((serverMe) => NovaDB.setMe(serverMe))
      .catch((err) => {
        NovaDB.refresh().catch(() => { });
        window.alert("Не удалось сохранить: " + err.message);
      });

    return currentUser();
  }

  // ---------- Вход и сессия ----------
  // Сохраняет токен этой вкладки, загружает данные и открывает приложение
  async function startSession(token) {
    NovaDB.setToken(token);
    await NovaDB.refresh();
    const me = currentUser();
    if (!me) throw new Error("Не удалось открыть аккаунт. Попробуйте ещё раз");
    enterApp(me);
  }

  function enterApp(user) {
    menuName.textContent = user.name;
    menuContact.textContent = displayContact(user);
    authScreen.classList.add("hidden");
    appRoot.classList.remove("hidden");
    window.startApp(user); // запускает чаты из app.js
  }

  async function logout() {
    try {
      await NovaDB.api("POST", "/api/auth/logout", {});
    } catch (err) {
      // Сервер недоступен: всё равно выходим из этой вкладки
    }
    NovaDB.clearToken();
    location.reload();
  }

  // ---------- Экраны ----------
  // Показывает одну из трёх страниц: welcome, login или register
  function showPage(name) {
    pending = null;
    clearAllErrors();
    Object.keys(pages).forEach((key) => {
      pages[key].classList.toggle("hidden", key !== name);
    });
    if (name === "login") applyLoginLabels();
    if (name === "register") {
      registerForm.classList.remove("hidden");
      codeForm.classList.add("hidden");
      setKind("phone");
    }
  }

  // Подписи и подсказки входа: телефон или email
  function applyLoginLabels() {
    const isEmail = loginKind === "email";
    loginContact.type = isEmail ? "email" : "tel";
    loginContact.autocomplete = isEmail ? "username" : "tel";
    loginContact.placeholder = isEmail ? "mail@example.com" : "+7 999 123-45-67";
    loginContactLabel.textContent = isEmail ? "Email" : "Номер телефона";
    loginHint.textContent = isEmail ? "Введите email и пароль." : "Введите номер телефона и пароль.";
    loginMethodBtn.textContent = isEmail ? "Войти с помощью телефона" : "Войти с помощью email";
  }

  // Переключение способа входа очищает поле: номер и email нельзя перепутать
  function setLoginKind(next) {
    loginKind = next;
    loginContact.value = next === "phone" ? PHONE_START : "";
    clearError(loginError);
    applyLoginLabels();
  }

  function setKind(next) {
    kind = next;
    clearError(regError);
    kindButtons.forEach((b) => b.classList.toggle("active", b.dataset.kind === next));

    const isEmail = next === "email";
    regContact.value = "";
    regContact.type = isEmail ? "email" : "tel";
    regContact.autocomplete = isEmail ? "email" : "tel";
    regContact.placeholder = isEmail ? "mail@example.com" : "+7 999 123-45-67";
    regContactLabel.textContent = isEmail ? "Email" : "Номер телефона";
  }

  function renderCodeHint() {
    codeHint.textContent = pending.demoCode
      ? "Подтверждение для " + pending.contact
      : "Код отправлен на " + pending.contact;

    if (pending.demoCode) {
      codeDemo.textContent = "Демо-режим: письмо и SMS не отправляются. Ваш код: " + pending.demoCode;
      codeDemo.classList.remove("hidden");
    } else {
      codeDemo.textContent = "";
      codeDemo.classList.add("hidden");
    }
  }

  function showCodeStep() {
    registerForm.classList.add("hidden");
    codeForm.classList.remove("hidden");
    codeInput.value = "";
    clearError(codeError);
    renderCodeHint();
    codeInput.focus();
  }

  // Запрашивает код у сервера. При повторной отправке сервер выдаёт новый
  async function requestCode() {
    const res = await NovaDB.api("POST", "/api/auth/register-start", {
      name: pending.name,
      contact: pending.contact,
      password: pending.password,
      terms: regTerms.checked,
    });
    pending.demoCode = res.demoCode ? res.demoCode : null;
  }

  // ---------- Переходы между страницами ----------
  startBtn.addEventListener("click", () => showPage("login"));
  loginBackBtn.addEventListener("click", () => showPage("welcome"));
  toRegisterBtn.addEventListener("click", () => showPage("register"));
  toLoginBtn.addEventListener("click", () => showPage("login"));
  registerBackBtn.addEventListener("click", () => showPage("login"));
  loginMethodBtn.addEventListener("click", () => setLoginKind(loginKind === "phone" ? "email" : "phone"));

  kindButtons.forEach((btn) => btn.addEventListener("click", () => setKind(btn.dataset.kind)));

  // ---------- Вход ----------
  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearError(loginError);

    const contact = loginContact.value.trim();
    const password = loginPassword.value;
    const digits = contact.replace(/\D/g, "");
    const contactFilled = loginKind === "email" ? contact.indexOf("@") !== -1 : digits.length >= 10;
    if (!contactFilled) {
      showError(loginError, loginKind === "email" ? "Введите email" : "Введите номер телефона");
      return;
    }
    if (password.length === 0) {
      showError(loginError, "Введите пароль");
      return;
    }

    setBusy(loginForm, true);
    try {
      const res = await NovaDB.api("POST", "/api/auth/login", {
        contact: contact,
        password: password,
      });
      await startSession(res.token);
    } catch (err) {
      showError(loginError, err.message);
    } finally {
      setBusy(loginForm, false);
    }
  });

  // ---------- Регистрация, шаг 1: данные ----------
  registerForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearError(regError);

    const name = regName.value.trim();
    const contact = regContact.value.trim();
    const password = regPassword.value;

    if (name.length < 2) {
      showError(regError, "Введите имя: от 2 символов");
      return;
    }
    if (!contact) {
      showError(regError, contactMessage());
      return;
    }
    if (!matchesKind(contact)) {
      showError(regError, contactMessage());
      return;
    }
    if (password.length < 8) {
      showError(regError, "Пароль должен быть не короче 8 символов");
      return;
    }

    pending = { name: name, contact: contact, password: password, demoCode: null };
    setBusy(registerForm, true);
    try {
      await requestCode();
      showCodeStep();
    } catch (err) {
      pending = null;
      showError(regError, err.message);
    } finally {
      setBusy(registerForm, false);
    }
  });

  // ---------- Регистрация, шаг 2: код ----------
  codeForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearError(codeError);
    if (!pending) {
      showError(codeError, "Сначала запросите код");
      return;
    }

    const code = codeInput.value.trim();
    if (code.length !== 6) {
      showError(codeError, "Введите 6 цифр");
      return;
    }

    setBusy(codeForm, true);
    try {
      const res = await NovaDB.api("POST", "/api/auth/register-confirm", {
        contact: pending.contact,
        code: code,
      });
      pending = null;
      await startSession(res.token);
    } catch (err) {
      showError(codeError, err.message);
    } finally {
      setBusy(codeForm, false);
    }
  });

  codeInput.addEventListener("input", () => {
    codeInput.value = codeInput.value.replace(/\D/g, "");
  });

  codeBackBtn.addEventListener("click", () => {
    pending = null;
    codeForm.classList.add("hidden");
    registerForm.classList.remove("hidden");
  });

  resendBtn.addEventListener("click", async () => {
    if (!pending) return;
    clearError(codeError);
    try {
      await requestCode();
      codeInput.value = "";
      renderCodeHint();
    } catch (err) {
      showError(codeError, err.message);
    }
  });

  // Меню ☰ закрывается по клику вне его
  menuBtn.addEventListener("click", () => menu.classList.toggle("hidden"));
  document.addEventListener("click", (e) => {
    if (!menuWrap.contains(e.target)) menu.classList.add("hidden");
  });
  logoutBtn.addEventListener("click", logout);

  // ---------- Публичный API для остальных файлов ----------
  window.NovaAuth = {
    currentUser: currentUser,
    updateCurrentUser: updateCurrentUser,
  };

  // ---------- Запуск ----------
  // Если токен этой вкладки ещё действует, сразу открываем приложение
  async function boot() {
    applyLoginLabels();
    setKind("phone");
    try {
      await NovaDB.refresh();
      const me = currentUser();
      if (me) {
        enterApp(me);
        return;
      }
      showPage("welcome");
    } catch (err) {
      showPage("login");
      showError(loginError, err.message);
    }
  }

  boot();
})();