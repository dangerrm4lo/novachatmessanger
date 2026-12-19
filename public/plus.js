// ============================================================
//  NovaChat+: экран подписки с объёмным логотипом (public/plus.js).
//  Логотип берётся из public/nova-logo.png. Граница между зелёным и фоном
//  превращается в контур, контур выдавливается в объём и скругляется,
//  поэтому модель повторяет логотип без отдельного 3D файла.
//  Библиотека three.js грузится с cdnjs только при открытии экрана.
//  Пока она грузится, показывается плоский логотип. Без WebGL, при
//  уменьшении движения или при ошибке остаётся плоский логотип.
//  Статус берётся из состояния пользователя: me.plus = { active, until }.
//  Оплаты пока нет, оформить подписку нельзя.
// ============================================================

(() => {
  const THREE_SRC =
    "https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js";
  const LOGO_SRC = "/nova-logo.png";
  const LOGO_SIZE = 320; // до этого размера уменьшаем картинку перед обводкой контура
  const GREEN = { r: 20, g: 214, b: 166 };
  const SVG_NS = "http://www.w3.org/2000/svg";
  const CALM = window.matchMedia("(prefers-reduced-motion: reduce)");

  const FEATURES = [
    {
      icon: "star",
      tile: "#8e6cf0",
      title: "Свой статус",
      text: "Короткая фраза возле ника в профиле и в переписке.",
    },
    {
      icon: "palette",
      tile: "#f5a33b",
      title: "Баннер в профиле",
      text: "Широкая картинка над аватаром. Вы выбираете её сами.",
    },
    {
      icon: "heart",
      tile: "#ef5b5b",
      title: "Три реакции",
      text: "На сообщение можно ответить сразу тремя эмодзи. Без NovaChat+ доступна одна.",
    },
    {
      icon: "smile",
      tile: "#4cc26b",
      title: "Свои эмодзи",
      text: "Загрузите картинки в формате PNG и используйте их в реакциях.",
    },
  ];

  let screen = null;
  let stopStar = () => {};
  let threeLoading = null;
  let logoLoading = null;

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

  // Библиотека грузится один раз. Если загрузка не вышла, попытка повторится при следующем открытии
  function loadThree() {
    if (window.THREE) return Promise.resolve(window.THREE);
    if (!threeLoading) {
      threeLoading = new Promise((resolve) => {
        const script = document.createElement("script");
        script.src = THREE_SRC;
        script.onload = () => resolve(window.THREE || null);
        script.onerror = () => {
          threeLoading = null;
          resolve(null);
        };
        document.head.append(script);
      });
    }
    return threeLoading;
  }

  // Проверка, что WebGL доступен
  function webglReady() {
    try {
      const probe = document.createElement("canvas");
      return Boolean(
        probe.getContext("webgl") || probe.getContext("experimental-webgl"),
      );
    } catch (err) {
      return false;
    }
  }

  // Картинка логотипа превращается в маску: 1 там, где зелёный, 0 там, где фон
  function loadLogo() {
    if (!logoLoading) {
      logoLoading = new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          const scale =
            LOGO_SIZE / Math.max(img.naturalWidth, img.naturalHeight);
          const w = Math.max(1, Math.round(img.naturalWidth * scale));
          const h = Math.max(1, Math.round(img.naturalHeight * scale));
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const g = canvas.getContext("2d", { willReadFrequently: true });
          g.drawImage(img, 0, 0, w, h);
          const data = g.getImageData(0, 0, w, h).data;
          const mask = new Uint8Array(w * h);
          for (let i = 0; i < w * h; i += 1) {
            const r = data[i * 4];
            const a = data[i * 4 + 3];
            mask[i] = a > 128 && r < 160 ? 1 : 0;
          }
          resolve({ mask: mask, w: w, h: h });
        };
        img.onerror = () => {
          logoLoading = null;
          reject(new Error("Не удалось загрузить логотип"));
        };
        img.src = LOGO_SRC;
      });
    }
    return logoLoading;
  }

  // Плоский логотип из маски: зелёная фигура на прозрачном фоне
  function flatLogo(logo) {
    const canvas = document.createElement("canvas");
    canvas.width = logo.w;
    canvas.height = logo.h;
    const g = canvas.getContext("2d");
    const picture = g.createImageData(logo.w, logo.h);
    for (let i = 0; i < logo.mask.length; i += 1) {
      if (logo.mask[i] !== 1) continue;
      picture.data[i * 4] = GREEN.r;
      picture.data[i * 4 + 1] = GREEN.g;
      picture.data[i * 4 + 2] = GREEN.b;
      picture.data[i * 4 + 3] = 255;
    }
    g.putImageData(picture, 0, 0);
    const img = el("img", "plus-static");
    img.alt = "";
    img.src = canvas.toDataURL("image/png");
    return img;
  }

  // Берём каждую step-ю точку контура: меньше точек, быстрее построение
  function thin(points, step) {
    return points.filter((_, i) => i % step === 0);
  }

  // Сглаживание замкнутого контура (Chaikin): углы срезаются, линии становятся ровными
  function chaikin(points, rounds) {
    let pts = points;
    for (let r = 0; r < rounds; r += 1) {
      const out = [];
      for (let i = 0; i < pts.length; i += 1) {
        const p = pts[i];
        const q = pts[(i + 1) % pts.length];
        out.push([0.75 * p[0] + 0.25 * q[0], 0.75 * p[1] + 0.25 * q[1]]);
        out.push([0.25 * p[0] + 0.75 * q[0], 0.25 * p[1] + 0.75 * q[1]]);
      }
      pts = out;
    }
    return pts;
  }

  // Площадь со знаком: по знаку видно, внешний это контур или дырка
  function area(points) {
    let sum = 0;
    for (let i = 0; i < points.length; i += 1) {
      const p = points[i];
      const q = points[(i + 1) % points.length];
      sum += p[0] * q[1] - q[0] * p[1];
    }
    return sum / 2;
  }

  // Точка внутри многоугольника: правило чётности пересечений с лучом
  function inside(point, poly) {
    let hit = false;
    let j = poly.length - 1;
    for (let i = 0; i < poly.length; i += 1) {
      const xi = poly[i][0];
      const yi = poly[i][1];
      const xj = poly[j][0];
      const yj = poly[j][1];
      const crosses = yi > point[1] !== yj > point[1];
      if (crosses && point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi)
        hit = !hit;
      j = i;
    }
    return hit;
  }

  // Границы между зелёным и фоном: замкнутые цепочки точек по углам пикселей
  function traceLoops(mask, w, h) {
    const at = (x, y) =>
      x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;
    const edges = [];
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        if (!at(x, y)) continue;
        if (!at(x, y - 1)) edges.push([x, y, x + 1, y]);
        if (!at(x + 1, y)) edges.push([x + 1, y, x + 1, y + 1]);
        if (!at(x, y + 1)) edges.push([x + 1, y + 1, x, y + 1]);
        if (!at(x - 1, y)) edges.push([x, y + 1, x, y]);
      }
    }

    const from = new Map();
    edges.forEach((edge, index) => {
      const key = edge[0] + "," + edge[1];
      if (!from.has(key)) from.set(key, []);
      from.get(key).push(index);
    });

    const used = new Uint8Array(edges.length);
    const loops = [];
    for (let start = 0; start < edges.length; start += 1) {
      if (used[start]) continue;
      const loop = [];
      let current = start;
      while (current !== -1) {
        used[current] = 1;
        const edge = edges[current];
        loop.push([edge[0], edge[1]]);
        const options = from.get(edge[2] + "," + edge[3]) || [];
        const next = options.find((index) => !used[index]);
        current = next === undefined ? -1 : next;
      }
      if (loop.length > 3) loops.push(loop);
    }
    return loops;
  }

  // Контуры картинки в фигуры для three.js: внешний контур и дырки внутри него
  function logoShapes(THREE, logo) {
    const scale = 2 / Math.max(logo.w, logo.h);
    const toPoint = (p) => [
      p[0] * scale - (logo.w * scale) / 2,
      -(p[1] * scale - (logo.h * scale) / 2),
    ];
    const parts = traceLoops(logo.mask, logo.w, logo.h)
      .map((loop) => chaikin(thin(loop, 3), 2).map(toPoint))
      .filter((pts) => pts.length >= 3)
      .map((pts) => ({ pts: pts, a: area(pts) }));
    if (parts.length === 0) return [];

    // Самый большой контур задаёт направление: остальные с тем же знаком внешние, с другим знаком дырки
    const largest = parts.reduce((best, item) =>
      Math.abs(item.a) > Math.abs(best.a) ? item : best,
    );
    const sign = Math.sign(largest.a);
    const outers = parts
      .filter((p) => Math.sign(p.a) === sign)
      .map((p) => ({ pts: p.pts, holes: [] }));
    parts
      .filter((p) => Math.sign(p.a) !== sign)
      .forEach((hole) => {
        let target = null;
        outers.forEach((outer) => {
          if (!inside(hole.pts[0], outer.pts)) return;
          if (
            target === null ||
            Math.abs(area(outer.pts)) < Math.abs(area(target.pts))
          )
            target = outer;
        });
        if (target) target.holes.push(hole.pts);
      });

    return outers.map((outer) => {
      const shape = new THREE.Shape(
        outer.pts.map((p) => new THREE.Vector2(p[0], p[1])),
      );
      outer.holes.forEach((pts) => {
        shape.holes.push(
          new THREE.Path(pts.map((p) => new THREE.Vector2(p[0], p[1]))),
        );
      });
      return shape;
    });
  }

  // Студийное окружение для бликов на лаке: светлое небо, тёмный низ, два светлых пятна
  function studioTexture(THREE) {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 256;
    const g = canvas.getContext("2d");
    const sky = g.createLinearGradient(0, 0, 0, 256);
    sky.addColorStop(0, "#f2fffb");
    sky.addColorStop(0.5, "#2bb693");
    sky.addColorStop(1, "#03221b");
    g.fillStyle = sky;
    g.fillRect(0, 0, 512, 256);
    [
      [140, 80, 70],
      [370, 60, 55],
    ].forEach((spot) => {
      const grad = g.createRadialGradient(
        spot[0],
        spot[1],
        0,
        spot[0],
        spot[1],
        spot[2],
      );
      grad.addColorStop(0, "rgba(255, 255, 255, 1)");
      grad.addColorStop(1, "rgba(255, 255, 255, 0)");
      g.fillStyle = grad;
      g.fillRect(0, 0, 512, 256);
    });
    const tex = new THREE.CanvasTexture(canvas);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    return tex;
  }

  // Искра: светящийся центр и четыре луча
  function sparkTexture(THREE) {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const g = canvas.getContext("2d");
    const glow = g.createRadialGradient(32, 32, 0, 32, 32, 30);
    glow.addColorStop(0, "rgba(255, 255, 255, 1)");
    glow.addColorStop(0.3, "rgba(220, 255, 242, 0.85)");
    glow.addColorStop(1, "rgba(160, 240, 210, 0)");
    g.fillStyle = glow;
    g.fillRect(0, 0, 64, 64);
    g.strokeStyle = "rgba(255, 255, 255, 0.9)";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(32, 3);
    g.lineTo(32, 61);
    g.moveTo(3, 32);
    g.lineTo(61, 32);
    g.stroke();
    return new THREE.CanvasTexture(canvas);
  }

  // Мягкое зелёное свечение за логотипом
  function glowTexture(THREE) {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const g = canvas.getContext("2d");
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, "rgba(40, 230, 180, 0.8)");
    grad.addColorStop(0.45, "rgba(20, 170, 130, 0.3)");
    grad.addColorStop(1, "rgba(10, 120, 90, 0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(canvas);
  }

  // Объёмный логотип внутри host. Возвращает функцию остановки
  function mountStar(host, THREE, logo) {
    const shapes = logoShapes(THREE, logo);
    if (shapes.length === 0) throw new Error("Пустой контур логотипа");

    const width = host.clientWidth || 320;
    const height = host.clientHeight || 280;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    host.replaceChildren(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, width / height, 0.1, 100);
    camera.position.set(0, 0, 8.5);

    // Окружение даёт блики на лаке, без него поверхность выглядит плоской
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const envMap = studioTexture(THREE);
    const envTarget = pmrem.fromEquirectangular(envMap);
    scene.environment = envTarget.texture;

    scene.add(new THREE.AmbientLight(0xc8ffef, 0.35));
    const key = new THREE.DirectionalLight(0xffffff, 0.9);
    key.position.set(2.5, 3.5, 5);
    scene.add(key);

    // Фигура логотипа выдавливается в объём: depth задаёт толщину, bevel скругляет края
    const geometry = new THREE.ExtrudeGeometry(shapes, {
      depth: 0.22,
      bevelEnabled: true,
      bevelThickness: 0.09,
      bevelSize: 0.07,
      bevelSegments: 6,
      curveSegments: 1,
    });
    geometry.center();

    // Лаковый зелёный: clearcoat даёт блеск, roughness задаёт мягкость бликов
    const material = new THREE.MeshPhysicalMaterial({
      color: 0x14d6a6,
      emissive: 0x06583f,
      emissiveIntensity: 0.25,
      metalness: 0.05,
      roughness: 0.2,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
    });
    const star = new THREE.Mesh(geometry, material);
    star.scale.setScalar(1.05);
    const holder = new THREE.Group();
    holder.add(star);
    scene.add(holder);

    const glowMap = glowTexture(THREE);
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowMap,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        opacity: 0.5,
      }),
    );
    glow.scale.setScalar(6.5);
    glow.position.z = -1.5;
    scene.add(glow);

    // Искры: точки в объёме вокруг логотипа
    const count = 150;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = (Math.random() - 0.5) * 11;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 7;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 5;
    }
    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const sparkTex = sparkTexture(THREE);
    const sparkMat = new THREE.PointsMaterial({
      map: sparkTex,
      size: 0.32,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sparkles = new THREE.Points(sparkGeo, sparkMat);
    scene.add(sparkles);

    // Наклон следует за пальцем или мышью и плавно возвращается к центру
    const aim = { x: 0, y: 0 };
    const eased = { x: 0, y: 0 };
    function onMove(e) {
      const box = host.getBoundingClientRect();
      aim.x = ((e.clientX - box.left) / box.width) * 2 - 1;
      aim.y = ((e.clientY - box.top) / box.height) * 2 - 1;
    }
    function onLeave() {
      aim.x = 0;
      aim.y = 0;
    }
    host.addEventListener("pointermove", onMove);
    host.addEventListener("pointerleave", onLeave);

    const observer = new ResizeObserver(() => {
      const w = host.clientWidth || width;
      const h = host.clientHeight || height;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    });
    observer.observe(host);

    let frame = 0;
    const started = performance.now();
    function draw(now) {
      const t = (now - started) / 1000;
      eased.x += (aim.x - eased.x) * 0.06;
      eased.y += (aim.y - eased.y) * 0.06;
      holder.position.y = Math.sin(t * 1.2) * 0.12;
      star.rotation.y = Math.sin(t * 0.6) * 0.5 + eased.x * 0.7;
      star.rotation.x = 0.12 + Math.sin(t * 0.5) * 0.06 - eased.y * 0.45;
      star.rotation.z = Math.sin(t * 0.4) * 0.04;
      glow.material.opacity = 0.45 + Math.sin(t * 1.6) * 0.08;
      sparkles.rotation.y = t * 0.05;
      sparkMat.opacity = 0.7 + Math.sin(t * 2.2) * 0.2;
      renderer.render(scene, camera);
      frame = requestAnimationFrame(draw);
    }

    // Когда вкладка скрыта, анимацию останавливаем
    function onVisibility() {
      cancelAnimationFrame(frame);
      if (!document.hidden) frame = requestAnimationFrame(draw);
    }
    document.addEventListener("visibilitychange", onVisibility);
    frame = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", onVisibility);
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerleave", onLeave);
      observer.disconnect();
      geometry.dispose();
      material.dispose();
      glowMap.dispose();
      glow.material.dispose();
      sparkGeo.dispose();
      sparkTex.dispose();
      sparkMat.dispose();
      envTarget.dispose();
      envMap.dispose();
      pmrem.dispose();
      renderer.dispose();
    };
  }

  // Сначала показываем плоский логотип, потом, если можно, заменяем его объёмным
  function startHero(hero) {
    loadLogo()
      .then((logo) => {
        if (!hero.isConnected) return null;
        hero.replaceChildren(flatLogo(logo));
        if (CALM.matches || !webglReady()) return null;
        return loadThree().then((THREE) => {
          if (!THREE || !hero.isConnected) return;
          try {
            stopStar = mountStar(hero, THREE, logo);
          } catch (err) {
            // Ошибка 3D: остаётся плоский логотип
          }
        });
      })
      .catch(() => {
        // Логотип не загрузился: остаётся пустой фон
      });
  }

  function featureCard() {
    const card = el("div", "plus-card");
    FEATURES.forEach((feature) => {
      const row = el("div", "plus-row");
      const tile = el("span", "plus-tile");
      tile.style.setProperty("--tile", feature.tile);
      tile.append(icon(feature.icon));
      const text = el("div", "plus-text");
      text.append(
        el("span", "plus-row-title", feature.title),
        el("span", "plus-row-sub", feature.text),
      );
      row.append(tile, text);
      card.append(row);
    });
    return card;
  }

  // Текст о статусе подписки
  function statusLine(plus) {
    if (!plus.active)
      return "Подписка пока не подключена. Когда появятся тарифы, здесь будет кнопка оформления.";
    if (plus.until === null)
      return "Подписка активна навсегда. Спасибо, что вы с NovaChat.";
    return (
      "Подписка активна до " +
      new Date(plus.until).toLocaleDateString("ru-RU") +
      "."
    );
  }

  // Wordmark: зелёная плашка с надписью Nova+
  function wordmark() {
    const word = el("span", "nova-wordmark");
    word.append("Nova", el("span", "nova-plus", "+"));
    return word;
  }

  function close() {
    stopStar();
    stopStar = () => {};
    if (screen) screen.remove();
    screen = null;
    const settings = document.querySelector(".settings");
    if (settings) settings.classList.remove("hidden");
  }

  function open() {
    stopStar();
    stopStar = () => {};
    if (screen) screen.remove();

    const settings = document.querySelector(".settings");
    if (settings) settings.classList.add("hidden");

    const me = NovaDB.state().me;
    const plus = me && me.plus ? me.plus : { active: false, until: null };

    const back = el("button", "ptop-btn");
    back.type = "button";
    back.title = "Назад";
    back.append(icon("back"));
    back.addEventListener("click", close);
    const head = el("header", "settings-head");
    head.append(back, el("h2", "", "NovaChat+"));

    const hero = el("div", "plus-hero");

    const title = el("h1", "plus-title");
    title.append(wordmark());

    const cta = el(
      "button",
      "plus-cta",
      plus.active ? "Подписка активна" : "Скоро",
    );
    cta.type = "button";
    cta.disabled = true;

    const body = el("div", "settings-body plus-body");
    body.append(
      hero,
      title,
      el("p", "plus-sub", "Возможности для тех, кто хочет больше от NovaChat"),
      featureCard(),
      el("p", "plus-note", statusLine(plus)),
      cta,
    );

    screen = el("section", "plus-screen");
    screen.append(head, body);
    document.getElementById("app").append(screen);
    startHero(hero);
  }

  window.NovaPlus = { open: open, close: close };
})();
