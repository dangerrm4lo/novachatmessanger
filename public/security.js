// ============================================================
//  NovaChat: экран «Устройства» (security.js).
//  Все места, где открыт аккаунт: устройство, IP, время входа и
//  последней активности. Незнакомый сеанс можно завершить отдельно
//  или все остальные сразу. Текущий сеанс отсюда не завершается:
//  для этого есть «Выйти». Данные: /api/security/sessions.
// ============================================================

(() => {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const app = document.getElementById("app");
  let screen = null;

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function icon(name, cls) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", cls ? cls : "icon");
    svg.setAttribute("aria-hidden", "true");
    const use = document.createElementNS(SVG_NS, "use");
    use.setAttribute("href", "#i-" + name);
    svg.append(use);
    return svg;
  }

  function formatDate(ts) {
    return new Date(ts).toLocaleString("ru-RU", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function fail(err) {
    NovaChats.flash(err && err.message ? err.message : "Ошибка");
  }

  // Закрывает экран и возвращает настройки
  function close() {
    if (screen) screen.remove();
    screen = null;
    const settings = document.querySelector(".settings");
    if (settings) settings.classList.remove("hidden");
  }

  function sessionRow(s, _reload) {
    const row = el("div", "srow dev-row");
    const tile = el("span", "stile");
    tile.style.setProperty("--tile", s.current ? "#4cc26b" : "#2fb3c4");
    tile.append(icon("laptop"));

    const text = el("span", "stext");
    const title = el("span", "stitle", s.label);
    if (s.current) title.append(el("span", "dev-badge", "этот сеанс"));
    text.append(title);
    text.append(el("span", "ssub", "IP " + (s.ip ? s.ip : "неизвестен")));
    text.append(
      el(
        "span",
        "ssub",
        "вход " +
        formatDate(s.createdAt) +
        ", активность " +
        formatDate(s.lastSeen),
      ),
    );
    row.append(tile, text);

    if (!s.current) {
      const end = el("button", "dev-end", "Завершить");
      end.type = "button";
      end.addEventListener("click", () => {
        if (!window.confirm("Завершить сеанс: " + s.label + "?")) return;
        NovaDB.api(
          "POST",
          "/api/security/sessions/" + encodeURIComponent(s.id) + "/end",
          {},
        )
          .then(() => {
            NovaChats.flash("Сеанс завершён");
            fill(body());
          })
          .catch(fail);
      });
      row.append(end);
    }
    return row;
  }

  // Контейнер экрана, в который выводим список. Нужен, чтобы перерисовывать после действий
  function body() {
    return screen ? screen.querySelector(".settings-body") : null;
  }

  function fill(target) {
    if (!target) return;
    target.replaceChildren(el("p", "dev-note", "Загружаем..."));
    NovaDB.api("GET", "/api/security/sessions")
      .then((data) => {
        const nodes = [
          el(
            "p",
            "dev-note",
            "Здесь все места, где открыт ваш аккаунт. Если видите незнакомый вход, завершите его и напишите в поддержку.",
          ),
        ];
        const list = el("div", "sgroup");
        data.sessions.forEach((s) =>
          list.append(sessionRow(s, () => fill(body()))),
        );
        nodes.push(list);

        if (data.sessions.length > 1) {
          const all = el(
            "button",
            "primary-btn dev-all",
            "Завершить все остальные сеансы",
          );
          all.type = "button";
          all.addEventListener("click", () => {
            if (!window.confirm("Завершить все сеансы, кроме этого?")) return;
            NovaDB.api("POST", "/api/security/end-others", {})
              .then((res) => {
                NovaChats.flash("Завершено сеансов: " + res.removed);
                fill(body());
              })
              .catch(fail);
          });
          nodes.push(all);
        }
        target.replaceChildren(...nodes);
      })
      .catch((err) =>
        target.replaceChildren(el("p", "form-error", err.message)),
      );
  }

  function openDevices() {
    if (screen) screen.remove();
    const settings = document.querySelector(".settings");
    if (settings) settings.classList.add("hidden");

    screen = el("section", "pscreen dev-screen");
    const head = el("header", "settings-head");
    const back = el("button", "ptop-btn");
    back.type = "button";
    back.title = "Назад";
    back.append(icon("back"));
    back.addEventListener("click", close);
    head.append(back, el("h2", "", "Устройства"));

    const content = el("div", "settings-body");
    screen.append(head, content);
    app.append(screen);
    fill(content);
  }

  window.NovaSecurity = { openDevices: openDevices };
})();
