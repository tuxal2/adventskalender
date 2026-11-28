"use strict";

/*
 * Musik für den Adventskalender.
 *
 * - Eingebaute Lieder: gemeinfreie Weihnachtsmelodien, live im Browser als
 *   Spieluhr per WebAudio synthetisiert (keine Audiodateien, keine Rechtefragen).
 * - Eigene Musik: Dateien aus <daten>/music/, abgespielt per <audio>.
 *
 * Notenformat: "Ton:Dauer" mit Dauer in Schlägen, "R" = Pause.
 */
window.XmasMusic = (() => {
  const SONGS = [
    {
      title: "Stille Nacht",
      bpm: 132, // Achtel (6/8)
      notes: `
        G4:1.5 A4:.5 G4:1 E4:3   G4:1.5 A4:.5 G4:1 E4:3
        D5:2 D5:1 B4:3           C5:2 C5:1 G4:3
        A4:2 A4:1 C5:1.5 B4:.5 A4:1   G4:1.5 A4:.5 G4:1 E4:3
        A4:2 A4:1 C5:1.5 B4:.5 A4:1   G4:1.5 A4:.5 G4:1 E4:3
        D5:2 D5:1 F5:1.5 D5:.5 B4:1   C5:3 E5:3
        C5:1 G4:1 E4:1 G4:1.5 F4:.5 D4:1   C4:6`,
    },
    {
      title: "Jingle Bells",
      bpm: 190,
      notes: `
        E4:1 E4:1 E4:2  E4:1 E4:1 E4:2  E4:1 G4:1 C4:1.5 D4:.5  E4:4
        F4:1 F4:1 F4:1.5 F4:.5  F4:1 E4:1 E4:1 E4:.5 E4:.5  E4:1 D4:1 D4:1 E4:1  D4:2 G4:2
        E4:1 E4:1 E4:2  E4:1 E4:1 E4:2  E4:1 G4:1 C4:1.5 D4:.5  E4:4
        F4:1 F4:1 F4:1.5 F4:.5  F4:1 E4:1 E4:1 E4:.5 E4:.5  G4:1 G4:1 F4:1 D4:1  C4:4`,
    },
    {
      title: "Morgen kommt der Weihnachtsmann",
      bpm: 132,
      notes: `
        C4:1 C4:1 G4:1 G4:1 A4:1 A4:1 G4:2   F4:1 F4:1 E4:1 E4:1 D4:1 D4:1 C4:2
        G4:1 G4:1 F4:1 F4:1 E4:1 E4:1 D4:2   G4:1 G4:1 F4:1 F4:1 E4:1 E4:1 D4:2
        C4:1 C4:1 G4:1 G4:1 A4:1 A4:1 G4:2   F4:1 F4:1 E4:1 E4:1 D4:1 D4:1 C4:2`,
    },
    {
      title: "Deck the Halls",
      bpm: 168,
      notes: `
        G4:1.5 F4:.5 E4:1 D4:1  C4:1 D4:1 E4:1 C4:1  D4:.5 E4:.5 F4:.5 D4:.5 E4:1.5 D4:.5  C4:1 B3:1 C4:2
        G4:1.5 F4:.5 E4:1 D4:1  C4:1 D4:1 E4:1 C4:1  D4:.5 E4:.5 F4:.5 D4:.5 E4:1.5 D4:.5  C4:1 B3:1 C4:2
        D4:1.5 E4:.5 F4:1 D4:1  E4:1.5 F4:.5 G4:1 D4:1  E4:.5 F#4:.5 G4:1 A4:.5 B4:.5 C5:1  B4:1 A4:1 G4:2
        G4:1.5 F4:.5 E4:1 D4:1  C4:1 D4:1 E4:1 C4:1  A4:.5 A4:.5 A4:.5 A4:.5 G4:1.5 F4:.5  E4:1 D4:1 C4:2`,
    },
    {
      title: "We Wish You a Merry Christmas",
      bpm: 170,
      notes: `
        D4:1
        G4:1 G4:.5 A4:.5 G4:.5 F#4:.5  E4:1 C4:1 E4:1
        A4:1 A4:.5 B4:.5 A4:.5 G4:.5   F#4:1 D4:1 D4:1
        B4:1 B4:.5 C5:.5 B4:.5 A4:.5   G4:1 E4:1 D4:.5 D4:.5
        E4:1 A4:1 F#4:1  G4:3`,
    },
  ];

  const NOTE_IDX = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

  function freq(name, transpose) {
    const m = /^([A-G])(#|b)?(\d)$/.exec(name);
    if (!m) return null;
    let midi = 12 * (Number(m[3]) + 1) + NOTE_IDX[m[1]];
    if (m[2] === "#") midi++;
    if (m[2] === "b") midi--;
    midi += transpose;
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function parse(song) {
    return song.notes.trim().split(/\s+/).map((tok) => {
      const [n, d] = tok.split(":");
      return { f: n === "R" ? null : freq(n, 12), beats: Number(d) };
    });
  }

  // ---------- Spieluhr-Synthesizer ----------
  function findSong(title) {
    const t = String(title || "").trim().toLowerCase();
    return SONGS.findIndex((s) => s.title.toLowerCase() === t);
  }

  // opts.song: nur dieses eine Lied (in Schleife) – für Musik zu einer Tür
  function createBuiltinPlayer(opts = {}) {
    const fixed = opts.song != null ? findSong(opts.song) : -1;
    if (opts.song != null && fixed < 0) throw new Error(`Unbekanntes Lied: ${opts.song}`);
    let ctx, master, wet;
    let songIdx = fixed >= 0 ? fixed : Math.floor(Math.random() * SONGS.length);
    let notes = [], pos = 0, nextTime = 0, timer = null;
    let playing = false;
    const listeners = new Set();

    function ensureCtx() {
      if (ctx) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0;
      master.connect(ctx.destination);

      // einfacher Hall aus gefiltertem Rauschen
      const len = Math.floor(ctx.sampleRate * 2.2);
      const ir = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = ir.getChannelData(ch);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
      }
      const conv = ctx.createConvolver();
      conv.buffer = ir;
      wet = ctx.createGain();
      wet.gain.value = 0.35;
      wet.connect(conv).connect(master);
    }

    function bell(f, t, dur) {
      const out = ctx.createGain();
      out.connect(master);
      out.connect(wet);
      const decay = Math.max(0.9, dur * 1.8);
      out.gain.setValueAtTime(0.0001, t);
      out.gain.exponentialRampToValueAtTime(0.32, t + 0.006);
      out.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      // Grundton + leicht verstimmte Obertöne → Spieluhr/Glocke
      for (const [mul, g] of [[1, 1], [2.0, 0.28], [3.01, 0.1], [4.2, 0.05]]) {
        const o = ctx.createOscillator();
        const og = ctx.createGain();
        o.type = "sine";
        o.frequency.value = f * mul;
        og.gain.value = g;
        o.connect(og).connect(out);
        o.start(t);
        o.stop(t + decay + 0.05);
      }
    }

    function loadSong(i) {
      songIdx = (i + SONGS.length) % SONGS.length;
      notes = parse(SONGS[songIdx]);
      pos = 0;
      listeners.forEach((fn) => fn(SONGS[songIdx].title));
    }

    function schedule() {
      const song = SONGS[songIdx];
      const spb = 60 / song.bpm;
      while (nextTime < ctx.currentTime + 0.25) {
        if (pos >= notes.length) {
          // Pause zwischen den Liedern, dann nächstes
          nextTime += 2.5;
          loadSong(fixed >= 0 ? fixed : songIdx + 1);
          continue;
        }
        const n = notes[pos++];
        const dur = n.beats * spb;
        if (n.f) bell(n.f, nextTime, dur);
        nextTime += dur;
      }
    }

    return {
      kind: "builtin",
      get playing() { return playing; },
      get title() { return SONGS[songIdx].title; },
      onTrack(fn) { listeners.add(fn); },
      async start() {
        ensureCtx();
        await ctx.resume();
        if (!notes.length) loadSong(songIdx);
        master.gain.cancelScheduledValues(ctx.currentTime);
        master.gain.setTargetAtTime(0.55, ctx.currentTime, 0.15);
        nextTime = Math.max(nextTime, ctx.currentTime + 0.1);
        clearInterval(timer);
        timer = setInterval(schedule, 60);
        schedule();
        playing = true;
      },
      stop() {
        if (!ctx) return;
        playing = false;
        clearInterval(timer);
        master.gain.setTargetAtTime(0, ctx.currentTime, 0.12);
        setTimeout(() => { if (!playing) ctx.suspend(); }, 600);
      },
      next() {
        if (!ctx) { loadSong(songIdx + 1); return; }
        loadSong(songIdx + 1);
        nextTime = ctx.currentTime + 0.3;
      },
      dispose() {
        playing = false;
        clearInterval(timer);
        if (!ctx) return;
        master.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
        const c = ctx;
        setTimeout(() => c.close().catch(() => {}), 400);
      },
    };
  }

  // ---------- eigene Audiodateien ----------
  function createFilePlayer(tracks) {
    const audio = new Audio();
    audio.preload = "none";
    audio.volume = 0.6;
    let idx = 0;
    let playing = false;
    const listeners = new Set();

    const load = (i) => {
      idx = (i + tracks.length) % tracks.length;
      audio.src = tracks[idx].url;
      listeners.forEach((fn) => fn(tracks[idx].title));
    };
    audio.addEventListener("ended", () => { load(idx + 1); if (playing) audio.play().catch(() => {}); });
    audio.addEventListener("error", () => { if (playing && tracks.length > 1) { load(idx + 1); audio.play().catch(() => {}); } });

    return {
      kind: "custom",
      get playing() { return playing; },
      get title() { return tracks[idx].title; },
      onTrack(fn) { listeners.add(fn); },
      async start() {
        if (!audio.src) load(0);
        await audio.play();
        playing = true;
      },
      stop() { playing = false; audio.pause(); },
      dispose() { playing = false; audio.pause(); audio.removeAttribute("src"); audio.load(); },
      next() { load(idx + 1); if (playing) audio.play().catch(() => {}); },
    };
  }

  return { SONGS, findSong, createBuiltinPlayer, createFilePlayer };
})();
