"use strict";

(() => {
  const grid = document.getElementById("grid");
  const toastEl = document.getElementById("toast");
  const lightbox = document.getElementById("lightbox");
  const REVEAL_THRESHOLD = 0.65; // ab 65 % freigerubbelt → Tür ganz öffnen
  const BRUSH = 22;             // Pinselradius in CSS-Pixeln

  let storageKey = "adventskalender";
  let opened = new Set();

  // Demo: simuliertes Datum (nur wirksam, wenn der Server im Demo-Modus läuft)
  let simToday = new URLSearchParams(location.search).get("today") || "";
  const qs = () => (simToday ? `?today=${encodeURIComponent(simToday)}` : "");

  // ---------- Speicher (pro Instanz, nur Komfort) ----------
  function loadOpened() {
    try {
      const raw = localStorage.getItem(storageKey);
      opened = new Set(raw ? JSON.parse(raw) : []);
    } catch { opened = new Set(); }
  }
  function saveOpened() {
    try { localStorage.setItem(storageKey, JSON.stringify([...opened])); } catch { /* egal */ }
  }

  // ---------- UI-Helfer ----------
  let toastTimer;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2200);
  }

  function layoutClass(day) {
    if (day === 24) return "big";
    if ([6, 13, 20].includes(day)) return "wide";
    if ([3, 17].includes(day)) return "tall";
    return "";
  }

  function daysUntil(cal, day) {
    const target = new Date(Date.UTC(cal.year, cal.month - 1, day));
    const today = new Date(cal.today + "T00:00:00Z");
    return Math.round((target - today) / 86400000);
  }

  // ---------- Folie zeichnen ----------
  const FOILS = [
    ["#c9302c", "#7a141b"],
    ["#1f6b45", "#0f3d27"],
    ["#23476b", "#13283f"],
    ["#b8892b", "#7d5a16"],
  ];

  function paintFoil(canvas, day) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cw = rect.width, ch = rect.height;

    const [c1, c2] = FOILS[day % FOILS.length];
    const g = ctx.createLinearGradient(0, 0, cw, ch);
    g.addColorStop(0, c1);
    g.addColorStop(1, c2);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, cw, ch);

    // metallischer Glanz
    const shine = ctx.createLinearGradient(0, 0, cw, ch);
    shine.addColorStop(0.0, "rgba(255,255,255,0)");
    shine.addColorStop(0.45, "rgba(255,255,255,.18)");
    shine.addColorStop(0.55, "rgba(255,255,255,0)");
    ctx.fillStyle = shine;
    ctx.fillRect(0, 0, cw, ch);

    // Glitzer
    let seed = day * 9301 + 49297;
    const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    for (let i = 0; i < (cw * ch) / 90; i++) {
      ctx.fillStyle = `rgba(255,255,255,${0.05 + rnd() * 0.18})`;
      ctx.fillRect(rnd() * cw, rnd() * ch, 1.2, 1.2);
    }

    // kleine Sterne
    ctx.fillStyle = "rgba(232,196,106,.55)";
    ctx.font = `${Math.max(10, cw / 12)}px serif`;
    for (let i = 0; i < 5; i++) ctx.fillText("✦", rnd() * cw, rnd() * ch);

    // Rahmen
    ctx.strokeStyle = "rgba(232,196,106,.7)";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.strokeRect(7, 7, cw - 14, ch - 14);
    ctx.setLineDash([]);

    // Zahl
    const size = Math.min(cw, ch) * 0.42;
    ctx.font = `700 ${size}px "Mountains of Christmas", Georgia, serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#7d5a16";
    ctx.fillText(String(day), cw / 2, ch / 2 + 3);
    ctx.fillStyle = "#f3d98c";
    ctx.fillText(String(day), cw / 2, ch / 2);

    ctx.font = `700 ${Math.max(10, size * 0.16)}px Nunito, sans-serif`;
    ctx.fillStyle = "rgba(255,246,227,.75)";
    ctx.fillText("rubbeln!", cw / 2, ch / 2 + size * 0.55);

    return { ctx, dpr };
  }

  // ---------- Rubbeln ----------
  function attachScratch(door, canvas, day, onDone) {
    let ctx, dpr;
    let drawing = false;
    let last = null;
    let strokes = 0;
    let done = false;

    const setup = () => ({ ctx, dpr } = paintFoil(canvas, day));
    // Schrift erst nach dem Laden zeichnen, sonst Fallback-Font auf der Folie
    (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => { if (strokes === 0) setup(); });
    setup();
    // Größe kann sich nach dem ersten Layout ändern → neu zeichnen, solange unberührt
    let lastSize = "";
    new ResizeObserver(([e]) => {
      const size = `${Math.round(e.contentRect.width)}x${Math.round(e.contentRect.height)}`;
      if (size !== lastSize && strokes === 0 && !done) { lastSize = size; setup(); }
    }).observe(canvas);

    const pos = (e) => {
      const r = canvas.getBoundingClientRect();
      // Canvas kann nach Resize anders skaliert sein → auf Canvas-Koordinaten umrechnen
      const sx = canvas.width / dpr / r.width;
      const sy = canvas.height / dpr / r.height;
      return { x: (e.clientX - r.left) * sx, y: (e.clientY - r.top) * sy };
    };

    const scratch = (p) => {
      ctx.globalCompositeOperation = "destination-out";
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.lineWidth = BRUSH * 2;
      ctx.beginPath();
      if (last) ctx.moveTo(last.x, last.y); else ctx.moveTo(p.x - 0.1, p.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      ctx.globalCompositeOperation = "source-over";
      last = p;
      if (++strokes % 6 === 0) check();
    };

    const check = () => {
      if (done) return;
      const { width: w, height: h } = canvas;
      const data = ctx.getImageData(0, 0, w, h).data;
      const step = 4 * 8; // jedes 8. Pixel
      let clear = 0, total = 0;
      for (let i = 3; i < data.length; i += step) {
        total++;
        if (data[i] < 40) clear++;
      }
      if (clear / total >= REVEAL_THRESHOLD) {
        done = true;
        door.classList.add("revealing");
        setTimeout(() => { canvas.remove(); onDone(); }, 600);
      }
    };

    canvas.addEventListener("pointerdown", (e) => {
      if (done) return;
      drawing = true;
      last = null;
      door.classList.add("scratching");
      try { canvas.setPointerCapture(e.pointerId); } catch { /* z. B. synthetische Events */ }
      scratch(pos(e));
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!drawing) return;
      const co = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
      for (const ev of (co.length ? co : [e])) scratch(pos(ev));
    });
    const stop = () => {
      if (!drawing) return;
      drawing = false;
      last = null;
      door.classList.remove("scratching");
      check();
    };
    canvas.addEventListener("pointerup", stop);
    canvas.addEventListener("pointercancel", stop);
  }

  // ---------- Musik zu einer Tür ----------
  // Hintergrundmusik (wird in setupMusic gesetzt) pausiert, solange Türmusik läuft
  let bgPlayer = null, renderBg = () => {};
  let doorPlayer = null, bgWasPlaying = false;
  const lbMusic = document.getElementById("lb-music");
  const lbMusicBtn = document.getElementById("lb-music-toggle");

  function renderDoorMusic() {
    const on = !!doorPlayer && doorPlayer.playing;
    lbMusicBtn.textContent = on ? "⏸" : "▶";
    lbMusicBtn.setAttribute("aria-label", on ? "Musik pausieren" : "Musik abspielen");
  }

  async function startDoorMusic(m) {
    stopDoorMusic(false);
    try {
      doorPlayer = m.type === "file"
        ? XmasMusic.createFilePlayer([{ title: m.title, url: `${m.url}${qs()}` }])
        : XmasMusic.createBuiltinPlayer({ song: m.title });
    } catch (err) {
      console.warn(err);
      lbMusic.hidden = true;
      return;
    }
    if (bgPlayer && bgPlayer.playing) {
      bgWasPlaying = true;
      bgPlayer.stop();
      renderBg();
    }
    document.getElementById("lb-music-title").textContent = `♪ ${m.title}`;
    lbMusic.hidden = false;
    const p = doorPlayer;
    renderDoorMusic();
    try { await p.start(); } catch { /* Autoplay blockiert → ▶ anbieten */ }
    renderDoorMusic();
  }

  function stopDoorMusic(resumeBg = true) {
    if (doorPlayer) { doorPlayer.dispose(); doorPlayer = null; }
    lbMusic.hidden = true;
    if (resumeBg && bgWasPlaying && bgPlayer) {
      bgPlayer.start().then(renderBg, renderBg);
    }
    if (resumeBg) bgWasPlaying = false;
  }

  lbMusicBtn.addEventListener("click", async () => {
    if (!doorPlayer) return;
    if (doorPlayer.playing) doorPlayer.stop();
    else { try { await doorPlayer.start(); } catch { /* egal */ } }
    renderDoorMusic();
  });

  // ---------- Lightbox ----------
  function showDoor(entry, imgSrc) {
    document.getElementById("lb-day").textContent = `${entry.day}. Dezember`;
    document.getElementById("lb-img").src = imgSrc;
    document.getElementById("lb-msg").textContent = entry.message || "";
    lightbox.showModal();
    if (entry.music) startDoorMusic(entry.music);
    else lbMusic.hidden = true;
  }
  lightbox.addEventListener("click", (e) => { if (e.target === lightbox) lightbox.close(); });
  lightbox.addEventListener("close", () => stopDoorMusic());

  // ---------- Kalender aufbauen ----------
  function buildDoor(cal, entry) {
    const door = document.createElement("div");
    door.className = `door ${layoutClass(entry.day)}`;
    door.dataset.day = entry.day;
    if (daysUntil(cal, entry.day) === 0) door.classList.add("today");

    if (!entry.unlocked) {
      door.classList.add("locked");
      door.innerHTML = `<span class="num">${entry.day}</span><span class="lock">🔒</span>`;
      door.setAttribute("aria-label", `Tür ${entry.day}, noch verschlossen`);
      door.addEventListener("click", () => {
        door.classList.remove("shake");
        void door.offsetWidth;
        door.classList.add("shake");
        const d = daysUntil(cal, entry.day);
        toast(d === 1 ? "Morgen ist es so weit! ✨" : `Noch ${d} Tage Geduld 🎄`);
      });
      return door;
    }

    const src = `api/door/${entry.day}${qs()}`;
    const img = document.createElement("img");
    img.className = "photo";
    img.alt = `Bild hinter Tür ${entry.day}`;
    img.draggable = false;
    img.addEventListener("load", () => img.classList.add("loaded"));
    img.src = src;

    const badge = document.createElement("span");
    badge.className = "badge";
    badge.textContent = entry.day;

    door.append(img, badge);

    const markOpened = () => {
      door.classList.add("opened");
      door.setAttribute("role", "button");
      door.setAttribute("tabindex", "0");
      door.setAttribute("aria-label", `Tür ${entry.day} ansehen`);
      const open = () => showDoor(entry, img.currentSrc || src);
      door.addEventListener("click", open);
      door.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
    };

    if (opened.has(entry.day)) {
      markOpened();
    } else {
      const canvas = document.createElement("canvas");
      canvas.className = "foil";
      canvas.setAttribute("aria-label", `Tür ${entry.day} – zum Öffnen freirubbeln`);
      door.append(canvas);
      // erst nach dem Einhängen messen
      requestAnimationFrame(() => attachScratch(door, canvas, entry.day, () => {
        opened.add(entry.day);
        saveOpened();
        markOpened();
        toast(entry.day === 24 ? "Frohe Weihnachten! 🎁" : `Tür ${entry.day} ist offen! ⭐`);
        // Tür mit eigener Musik gleich groß öffnen, damit die Musik startet
        if (entry.music) showDoor(entry, img.currentSrc || src);
      }));
    }
    return door;
  }

  async function init() {
    try {
      const res = await fetch(`api/calendar${qs()}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const cal = await res.json();

      storageKey = `adventskalender:${cal.instance}:${cal.year}`;
      loadOpened();

      document.title = cal.title;
      document.getElementById("title").textContent = cal.title;
      if (cal.demo) setupDemoBar(cal);

      grid.replaceChildren(...cal.days.map((d) => buildDoor(cal, d)));
    } catch (err) {
      const el = document.getElementById("error");
      el.hidden = false;
      el.textContent = `Kalender konnte nicht geladen werden (${err.message}).`;
    }
  }

  // ---------- Demo-Leiste ----------
  const demobar = document.getElementById("demobar");
  const simInput = document.getElementById("simdate");
  let demoBound = false;

  function setSim(value) {
    simToday = value;
    const url = new URL(location.href);
    if (value) url.searchParams.set("today", value); else url.searchParams.delete("today");
    history.replaceState(null, "", url);
    init();
  }

  function setupDemoBar(cal) {
    demobar.hidden = false;
    simInput.value = cal.today;
    simInput.min = `${cal.year}-${String(cal.month - 1 || 12).padStart(2, "0")}-01`;
    simInput.max = `${cal.year}-${String(cal.month).padStart(2, "0")}-31`;
    for (const b of demobar.querySelectorAll("[data-date]")) {
      const target = b.dataset.date ? `${cal.year}-${b.dataset.date}` : "";
      b.classList.toggle("active", target ? target === cal.today : !simToday);
      b.dataset.target = target;
    }
    const open = cal.days.filter((d) => d.unlocked).length;
    const [y, m, d] = cal.today.split("-");
    document.getElementById("subtitle").textContent =
      `Demo: Heute ist der ${+d}.${+m}.${y} – ${open} von 24 Türchen freigegeben.`;
    if (demoBound) return;
    demoBound = true;
    simInput.addEventListener("change", () => setSim(simInput.value));
    demobar.addEventListener("click", (e) => {
      const b = e.target.closest("[data-target]");
      if (b) setSim(b.dataset.target);
    });
  }

  document.getElementById("reset").addEventListener("click", () => {
    if (!confirm("Alle geöffneten Türchen wieder verschließen?")) return;
    opened.clear();
    saveOpened();
    init();
  });

  // ---------- Schnee ----------
  function snow() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const c = document.getElementById("snow");
    const ctx = c.getContext("2d");
    let flakes = [];
    const resize = () => {
      c.width = innerWidth;
      c.height = innerHeight;
      const n = Math.round((innerWidth * innerHeight) / 9000);
      flakes = Array.from({ length: n }, () => ({
        x: Math.random() * c.width,
        y: Math.random() * c.height,
        r: 0.6 + Math.random() * 2.2,
        s: 0.3 + Math.random() * 0.9,
        d: Math.random() * Math.PI * 2,
      }));
    };
    resize();
    addEventListener("resize", resize);
    const tick = () => {
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.fillStyle = "rgba(255,255,255,.8)";
      for (const f of flakes) {
        f.y += f.s;
        f.d += 0.01;
        f.x += Math.sin(f.d) * 0.4;
        if (f.y > c.height + 4) { f.y = -4; f.x = Math.random() * c.width; }
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
      requestAnimationFrame(tick);
    };
    tick();
  }

  // ---------- Musik ----------
  async function setupMusic() {
    let info;
    try {
      info = await fetch("api/music", { cache: "no-store" }).then((r) => r.json());
    } catch { return; }
    if (!info || info.mode === "off" || !window.XmasMusic) return;

    const player = info.mode === "custom" && info.tracks.length
      ? XmasMusic.createFilePlayer(info.tracks)
      : XmasMusic.createBuiltinPlayer();

    const box = document.getElementById("music");
    const btn = document.getElementById("music-toggle");
    const title = document.getElementById("music-title");
    const PREF = "adventskalender:music";
    const pref = (v) => { try { if (v === undefined) return localStorage.getItem(PREF); localStorage.setItem(PREF, v); } catch { return null; } };

    const render = () => {
      box.classList.toggle("on", player.playing);
      btn.setAttribute("aria-pressed", String(player.playing));
      btn.title = player.playing ? "Musik aus" : "Musik an";
      btn.setAttribute("aria-label", btn.title);
      title.textContent = `♪ ${player.title}`;
    };
    player.onTrack(render);
    bgPlayer = player;
    renderBg = render;

    const start = async (silent = false) => {
      try { await player.start(); } catch { if (!silent) toast("Musik konnte nicht gestartet werden"); }
      render();
    };

    btn.addEventListener("click", async () => {
      if (player.playing) { player.stop(); pref("off"); render(); }
      else { pref("on"); await start(); }
    });
    document.getElementById("music-next").addEventListener("click", () => { player.next(); render(); });

    box.hidden = false;
    render();

    // Musik läuft standardmäßig – außer der Besucher hat sie ausgeschaltet.
    // Sofort versuchen; blockiert der Browser Autoplay, startet sie bei der
    // ersten Nutzeraktion (Klick, Tippen, Taste, Rubbeln).
    if (pref() !== "off") {
      const EVENTS = ["pointerdown", "click", "touchend", "keydown"];
      const unbind = () => EVENTS.forEach((t) => removeEventListener(t, kick, true));
      function kick(e) {
        if (e && box.contains(e.target)) return;
        if (player.playing || pref() === "off") { unbind(); return; }
        if (doorPlayer) return; // Türmusik hat Vorrang
        start(true).then(() => {
          if (!player.playing) return;
          unbind();
          // verspätet freigegeben, während Türmusik läuft → warten
          if (doorPlayer) { player.stop(); bgWasPlaying = true; render(); }
        });
      }
      EVENTS.forEach((t) => addEventListener(t, kick, true));
      kick();
    }
  }

  snow();
  init();
  setupMusic();
})();
