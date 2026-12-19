// ============================================================
//  NovaChat: простой лимит попыток в памяти.
//  Не больше max попыток за windowMs на один ключ (IP или контакт).
//  Счётчик начинается с первой попытки и сбрасывается по истечении окна.
//  При перезапуске сервера счётчики обнуляются.
// ============================================================

class Limiter {
  constructor(max, windowMs) {
    this.max = max;
    this.windowMs = windowMs;
    this.hits = new Map();

    // Раз в 10 минут убираем устаревшие записи, чтобы память не росла
    const timer = setInterval(() => this.prune(), 10 * 60 * 1000);
    timer.unref();
  }

  // Запись по ключу, если окно ещё не закрылось
  entry(key) {
    const found = this.hits.get(key);
    if (!found) return null;
    if (Date.now() - found.start >= this.windowMs) {
      this.hits.delete(key);
      return null;
    }
    return found;
  }

  // Сколько миллисекунд осталось до снятия блокировки. 0 означает, что попытка разрешена
  blockedFor(key) {
    const found = this.entry(key);
    if (!found || found.count < this.max) return 0;
    return found.start + this.windowMs - Date.now();
  }

  // Учитывает попытку
  hit(key) {
    const found = this.entry(key);
    if (found) {
      found.count += 1;
    } else {
      this.hits.set(key, { start: Date.now(), count: 1 });
    }
  }

  // Сбрасывает счётчик, например после успешного входа
  reset(key) {
    this.hits.delete(key);
  }

  prune() {
    const now = Date.now();
    for (const [key, found] of this.hits) {
      if (now - found.start >= this.windowMs) this.hits.delete(key);
    }
  }
}

module.exports = { Limiter: Limiter };
