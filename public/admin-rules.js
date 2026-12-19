// ============================================================
//  NovaControl: выбор правила (admin-rules.js).
//  window.NovaRules.ask({ title, days, ruleOptional }) открывает окно:
//  правило из списка (по пунктам и артикулам), текст правила, срок
//  (если days: true) и комментарий. Возвращает Promise:
//  { rule: "NC1.3[5]", comment: "...", days: 0 } или null при отмене.
//  ruleOptional: true, можно выбрать «нарушения нет», rule будет пустым.
//  Срочные правила ведут к блокировке навсегда: срок выставляется сам.
//  Список берётся с /api/rules, вход для этого не нужен.
// ============================================================

(() => {
  const DAY_OPTIONS = [
    { value: 1, label: "на 1 день" },
    { value: 7, label: "на 7 дней" },
    { value: 30, label: "на 30 дней" },
    { value: 0, label: "навсегда" },
  ];

  let cache = null;

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // Список правил один раз за открытие страницы
  function loadRules() {
    if (cache) return Promise.resolve(cache);
    return fetch("/api/rules")
      .then((res) => res.json())
      .then((data) => {
        if (!data.ok) throw new Error("Не удалось загрузить правила");
        cache = data.rules;
        return cache;
      });
  }

  // Один группирующий блок на артикул, например «1.3, Защита несовершеннолетних»
  function fillRules(select, list, ruleOptional) {
    const first = el(
      "option",
      "",
      ruleOptional ? "Нарушения нет, правило не нужно" : "Выберите правило",
    );
    first.value = "";
    select.append(first);
    const groups = new Map();
    list.forEach((r) => {
      if (!groups.has(r.articleNo)) {
        const group = el("optgroup");
        group.label = r.articleNo + ", " + r.article;
        groups.set(r.articleNo, group);
        select.append(group);
      }
      const opt = el("option", "", r.code + ", " + r.title);
      opt.value = r.code;
      groups.get(r.articleNo).append(opt);
    });
  }

  function ask(options) {
    const opts = options ? options : {};
    const ruleOptional = opts.ruleOptional === true;

    return loadRules().then(
      (list) =>
        new Promise((resolve) => {
          const byCode = new Map(list.map((r) => [r.code, r]));
          const overlay = el("div", "nrm-overlay");
          const box = el("form", "nrm-box");
          box.noValidate = true;
          box.append(
            el("h2", "", opts.title ? opts.title : "Выберите правило"),
          );

          const ruleField = el("label", "field");
          ruleField.append(el("span", "", "Правило"));
          const select = el("select", "field-input");
          fillRules(select, list, ruleOptional);
          ruleField.append(select);

          const preview = el("p", "nrm-text");
          const urgentNote = el("p", "nrm-note");
          urgentNote.hidden = true;

          const fields = [ruleField, preview, urgentNote];
          let daySelect = null;
          if (opts.days === true) {
            const dayField = el("label", "field");
            dayField.append(el("span", "", "Срок"));
            daySelect = el("select", "field-input");
            DAY_OPTIONS.forEach((d) => {
              const opt = el("option", "", d.label);
              opt.value = String(d.value);
              daySelect.append(opt);
            });
            dayField.append(daySelect);
            fields.push(dayField);
          }

          const commentField = el("label", "field");
          commentField.append(el("span", "", "Комментарий, если нужен"));
          const comment = el("textarea", "nrm-comment");
          comment.rows = 3;
          comment.maxLength = 300;
          commentField.append(comment);
          fields.push(commentField);

          const error = el("p", "msg error");
          error.hidden = true;
          const row = el("div", "mod-btn-row");
          const cancel = el("button", "ghost", "Отмена");
          cancel.type = "button";
          const ok = el("button", "primary", "Подтвердить");
          ok.type = "submit";
          row.append(cancel, ok);
          box.append(...fields, error, row);

          function showError(text) {
            error.textContent = text;
            error.hidden = false;
          }

          // Показываем текст выбранного правила и для срочного отключаем срок
          function update() {
            const rule = byCode.get(select.value);
            preview.textContent = rule ? rule.text : "";
            const urgent = Boolean(rule && rule.urgent);
            urgentNote.textContent = urgent
              ? "Срочное правило: блокировка навсегда."
              : "";
            urgentNote.hidden = !urgent;
            if (daySelect) {
              if (urgent) daySelect.value = "0";
              daySelect.disabled = urgent;
            }
          }

          function close(result) {
            overlay.remove();
            resolve(result);
          }

          select.addEventListener("change", update);
          cancel.addEventListener("click", () => close(null));
          overlay.addEventListener("click", (e) => {
            if (e.target === overlay) close(null);
          });
          box.addEventListener("submit", (e) => {
            e.preventDefault();
            error.hidden = true;
            const rule = select.value;
            const text = comment.value.trim();
            if (!rule && !ruleOptional) {
              showError("Выберите правило из списка");
              return;
            }
            if (!rule && text.length < 3) {
              showError("Напишите решение: от 3 символов, если нарушения нет");
              return;
            }
            close({
              rule: rule,
              comment: text,
              days: daySelect ? Number(daySelect.value) : null,
            });
          });

          overlay.append(box);
          document.body.append(overlay);
          update();
          select.focus();
        }),
    );
  }

  window.NovaRules = { ask: ask };
})();
