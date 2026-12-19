const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
let child = null;
let base = "";
let dataDir = "";
// Всё, что сервер пишет в консоль. Нужно, чтобы при ошибке 500 видеть её причину
let serverLog = "";

// Свободный порт, чтобы не мешать обычному серверу
function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const port = probe.address().port;
      probe.close(() => resolve(port));
    });
  });
}

// Запускает server.js в отдельной базе и ждёт строку о старте
function startServer(port) {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, ["server.js"], {
      cwd: ROOT,
      env: Object.assign({}, process.env, {
        PORT: String(port),
        DATA_DIR: dataDir,
        DEMO_CODES: "on",
        BOT_TOKEN: "",
        TRUST_PROXY: "off",
        SUPPORT_EMAIL: "",
        GMAIL_APP_PASSWORD: "",
        FOUNDER_USERNAME: "",
        ADMIN_KEY: "",
      }),
      stdio: ["ignore", "pipe", "pipe"],
    });

    let started = false;
    const timer = setTimeout(() => {
      reject(new Error("Сервер не запустился за 15 секунд:\n" + serverLog));
    }, 15000);

    const onData = (chunk) => {
      serverLog += chunk.toString();
      if (!started && serverLog.indexOf("запущен") !== -1) {
        started = true;
        clearTimeout(timer);
        resolve(proc);
      }
    };
    proc.stdout.on("data", onData);
    proc.stderr.on("data", onData);
    proc.on("exit", (code) => {
      clearTimeout(timer);
      if (!started)
        reject(
          new Error("Сервер остановился с кодом " + code + ":\n" + serverLog),
        );
    });
  });
}

// Один запрос к серверу. При ошибке 500 тест падает с текстом из журнала сервера
async function api(method, url, body, token) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = "Bearer " + token;
  const res = await fetch(base + url, {
    method: method,
    headers: headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (res.status >= 500)
    throw new Error(
      "Ошибка сервера " + res.status + ":\n" + serverLog.slice(-3000),
    );
  return { status: res.status, data: data };
}

// Полная регистрация: запрос кода и подтверждение. Возвращает токен входа
async function register(name, contact, password) {
  const start = await api("POST", "/api/auth/register-start", {
    name: name,
    contact: contact,
    password: password,
    terms: true,
  });
  assert.equal(start.status, 200);
  const confirm = await api("POST", "/api/auth/register-confirm", {
    contact: contact,
    code: start.data.demoCode,
  });
  assert.equal(confirm.status, 200);
  return confirm.data.token;
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "novachat-srv-"));
  const port = await freePort();
  base = "http://127.0.0.1:" + port;
  child = await startServer(port);
});

after(async () => {
  if (child && child.exitCode === null) {
    const stopped = new Promise((resolve) => child.once("exit", resolve));
    child.kill("SIGTERM");
    await stopped;
  }
  if (dataDir) {
    try {
      fs.rmSync(dataDir, { recursive: true, force: true });
    } catch (err) {
      // Файлы базы могут быть ещё открыты: системная очистка временной папки справится сама
    }
  }
});

test("registration without the terms checkbox is rejected", async () => {
  const res = await api("POST", "/api/auth/register-start", {
    name: "Тест",
    contact: "terms@example.com",
    password: "secret123",
    terms: false,
  });
  assert.equal(res.status, 400);
  assert.match(res.data.error, /Примите/);
});

test("a wrong registration code is rejected", async () => {
  await api("POST", "/api/auth/register-start", {
    name: "Код",
    contact: "code@example.com",
    password: "secret123",
    terms: true,
  });
  const res = await api("POST", "/api/auth/register-confirm", {
    contact: "code@example.com",
    code: "000000",
  });
  assert.equal(res.status, 400);
});

test("registration with the code creates a working session", async () => {
  const token = await register("Анна", "anna@example.com", "secret123");
  const state = await api("GET", "/api/state", undefined, token);
  assert.equal(state.status, 200);
  assert.equal(state.data.me.contact.value, "anna@example.com");
});

test("five wrong passwords lock the login for this contact", async () => {
  await register("Макс", "max@example.com", "secret123");
  for (let i = 0; i < 5; i += 1) {
    const res = await api("POST", "/api/auth/login", {
      contact: "max@example.com",
      password: "wrong-pass",
    });
    assert.equal(res.status, 401);
  }
  const locked = await api("POST", "/api/auth/login", {
    contact: "max@example.com",
    password: "secret123",
  });
  assert.equal(locked.status, 429);
});

test("account deletion needs the password and removes the account", async () => {
  const token = await register("Лена", "lena@example.com", "secret123");

  const bad = await api(
    "POST",
    "/api/me/delete",
    { password: "wrong-pass" },
    token,
  );
  assert.equal(bad.status, 401);

  const ok = await api(
    "POST",
    "/api/me/delete",
    { password: "secret123" },
    token,
  );
  assert.equal(ok.status, 200);

  const after = await api("GET", "/api/state", undefined, token);
  assert.equal(after.status, 401);

  const login = await api("POST", "/api/auth/login", {
    contact: "lena@example.com",
    password: "secret123",
  });
  assert.equal(login.status, 404);
});

test("uploaded media needs a login and only the owner can delete it", async () => {
  const owner = await register("Олег", "oleg@example.com", "secret123");
  const other = await register("Ира", "ira@example.com", "secret123");
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

  const up = await fetch(base + "/api/media", {
    method: "POST",
    headers: { "Content-Type": "image/jpeg", Authorization: "Bearer " + owner },
    body: bytes,
  });
  assert.ok(up.status < 500, "Ошибка сервера:\n" + serverLog.slice(-3000));
  assert.equal(up.status, 200);
  const upData = await up.json();
  assert.ok(upData.id);

  const anon = await fetch(base + "/api/media/" + upData.id);
  assert.equal(anon.status, 401);

  const read = await fetch(base + "/api/media/" + upData.id, {
    headers: { Authorization: "Bearer " + other },
  });
  assert.equal(read.status, 200);
  assert.equal(read.headers.get("content-type"), "image/jpeg");
  assert.deepEqual(Buffer.from(await read.arrayBuffer()), bytes);

  const denied = await fetch(base + "/api/media/" + upData.id, {
    method: "DELETE",
    headers: { Authorization: "Bearer " + other },
  });
  assert.equal(denied.status, 403);

  const gone = await fetch(base + "/api/media/" + upData.id, {
    method: "DELETE",
    headers: { Authorization: "Bearer " + owner },
  });
  assert.equal(gone.status, 200);
});

test("reports: in-app reports need a login and a user cannot report himself", async () => {
  const anna = await register(
    "Анна Отчёт",
    "rep-anna@example.com",
    "secret123",
  );
  const noLogin = await api("POST", "/api/reports", {
    targetType: "user",
    userId: "x",
    reason: "spam",
    details: "",
  });
  assert.equal(noLogin.status, 401);

  const state = await api("GET", "/api/state", undefined, anna);
  const self = await api(
    "POST",
    "/api/reports",
    {
      targetType: "user",
      userId: state.data.me.id,
      reason: "spam",
      details: "",
    },
    anna,
  );
  assert.equal(self.status, 400);
});

test("reports: a user can report another user once, web reports need a contact", async () => {
  const rita = await register("Рита", "rita-rep@example.com", "secret123");
  const gleb = await register("Глеб", "gleb-rep@example.com", "secret123");
  const gState = await api("GET", "/api/state", undefined, gleb);

  const first = await api(
    "POST",
    "/api/reports",
    {
      targetType: "user",
      userId: gState.data.me.id,
      reason: "spam",
      details: "",
    },
    rita,
  );
  assert.equal(first.status, 200);

  const again = await api(
    "POST",
    "/api/reports",
    {
      targetType: "user",
      userId: gState.data.me.id,
      reason: "spam",
      details: "",
    },
    rita,
  );
  assert.equal(again.status, 409);

  const noContact = await api("POST", "/api/reports/web", {
    targetType: "other",
    target: "Какой-то канал",
    reason: "spam",
    details: "Описание достаточно длинное для проверки",
    contact: "",
  });
  assert.equal(noContact.status, 400);

  const ok = await api("POST", "/api/reports/web", {
    targetType: "user",
    target: "@nobody_here",
    reason: "fraud",
    details: "Просит коды входа в личных сообщениях",
    contact: "rita-rep@example.com",
  });
  assert.equal(ok.status, 200);
});

test("a login from a new device leaves a message from the security service", async () => {
  await register("Сеня", "senya-sec@example.com", "secret123");
  const login = await fetch(base + "/api/auth/login", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/120.0",
    },
    body: JSON.stringify({
      contact: "senya-sec@example.com",
      password: "secret123",
    }),
  });
  assert.equal(login.status, 200);
  const { token } = await login.json();

  const state = await api("GET", "/api/state", undefined, token);
  const chat = state.data.convs.find((c) => c.id.indexOf("sec-") === 0);
  assert.ok(chat, "чат службы безопасности не найден");
  assert.ok(
    chat.messages.some((m) => m.text.indexOf("нового устройства") !== -1),
  );
});
