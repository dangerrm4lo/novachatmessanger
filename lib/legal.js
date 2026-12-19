// ============================================================
//  NovaChat: юридические страницы (lib/legal.js).
//  Превращает PRIVACY.md и TERMS.md из корня проекта в HTML.
//  Поддерживается только то, что используется в документах:
//  заголовки #, ##, ###, списки «- », **жирный», ссылки [текст](адрес).
//  Весь текст экранируется, поэтому HTML внутри документа не выполнится.
// ============================================================

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Строка: сначала экранируем, потом превращаем ** и ссылки в теги
function inline(text) {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(
      /\[([^\]]+)\]\((https?:\/\/[^)\s]+|mailto:[^)\s]+|\/[^)\s]+)\)/g,
      '<a href="$2">$1</a>',
    );
}

function renderMarkdown(md) {
  const out = [];
  let para = [];
  let listOpen = false;

  function flushPara() {
    if (para.length) {
      out.push("<p>" + inline(para.join(" ")) + "</p>");
      para = [];
    }
  }

  function closeList() {
    if (listOpen) {
      out.push("</ul>");
      listOpen = false;
    }
  }

  String(md)
    .split("\n")
    .forEach((raw) => {
      const line = raw.trim();

      if (line === "") {
        flushPara();
        closeList();
        return;
      }

      const heading = line.match(/^(#{1,3})\s+(.*)$/);
      if (heading) {
        flushPara();
        closeList();
        const tag = "h" + heading[1].length;
        out.push("<" + tag + ">" + inline(heading[2]) + "</" + tag + ">");
        return;
      }

      if (line.indexOf("- ") === 0) {
        flushPara();
        if (!listOpen) {
          out.push("<ul>");
          listOpen = true;
        }
        out.push("<li>" + inline(line.slice(2)) + "</li>");
        return;
      }

      closeList();
      para.push(line);
    });

  flushPara();
  closeList();
  return out.join("\n");
}

// Полная HTML-страница с простым оформлением в тёмной теме
function pageHtml(title, body) {
  return [
    "<!DOCTYPE html>",
    '<html lang="ru">',
    "<head>",
    '<meta charset="UTF-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    "<title>" + escapeHtml(title) + ", NovaChat</title>",
    "<style>",
    "body{margin:0;background:#17212b;color:#e6eaf0;font:16px/1.6 system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif}",
    "main{max-width:760px;margin:0 auto;padding:32px 20px 64px}",
    "h1{font-size:26px;margin:0 0 16px}",
    "h2{font-size:19px;margin:32px 0 10px;color:#6ab3f3}",
    "h3{font-size:16px;margin:20px 0 8px}",
    "a{color:#6ab3f3}",
    "li{margin:4px 0}",
    "</style>",
    "</head>",
    "<body><main>",
    body,
    "</main></body>",
    "</html>",
  ].join("\n");
}

module.exports = { renderMarkdown: renderMarkdown, pageHtml: pageHtml };
