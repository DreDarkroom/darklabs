// Pomodoro timer. Works in a browser or offline from the file. Settings and today's stats are saved on this device.
(() => {
  const $ = (id) => document.getElementById(id);
  const KEY = "dd-pomodoro";
  const defaults = { focus: 25, short: 5, long: 15, every: 4, auto: false, sound: true, notify: false, keep: false };
  let s = Object.assign({}, defaults);
  let stats = { day: "", focus: 0, mins: 0 };
  let phase = "focus", session = 1, total = 0, left = 0, running = false, endAt = 0, tick = null, wake = null;

  // ---- storage (guarded: storage can be blocked) ----
  try { s = Object.assign(s, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (e) { /* defaults */ }
  try { stats = Object.assign(stats, JSON.parse(localStorage.getItem(KEY + "-stats") || "{}")); } catch (e) { /* defaults */ }
  const today = () => new Date().toISOString().slice(0, 10);
  if (stats.day !== today()) stats = { day: today(), focus: 0, mins: 0 };
  const saveSettings = () => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* blocked */ } };
  const saveStats = () => { try { localStorage.setItem(KEY + "-stats", JSON.stringify(stats)); } catch (e) { /* blocked */ } };

  // ---- display ----
  const fmt = (sec) => String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0");
  const CIRC = 2 * Math.PI * 88;
  function paint() {
    $("time").textContent = fmt(left);
    const frac = total ? left / total : 1;
    $("ring").style.strokeDashoffset = String(CIRC * (1 - frac));
    $("phase").textContent = phase === "focus" ? "Focus" : phase === "short" ? "Short break" : "Long break";
    $("phase").classList.toggle("break", phase !== "focus");
    $("ring").classList.toggle("break", phase !== "focus");
    $("cycle").textContent = "Session " + session + " of " + s.every;
    $("startBtn").textContent = running ? "Pause" : (left < total ? "Resume" : "Start");
    $("statFocus").textContent = stats.focus;
    $("statMins").textContent = stats.mins;
    document.title = (running ? fmt(left) + " · " : "") + "Pomodoro";
  }
  const say = (t) => { $("note").textContent = t; };

  // ---- phases ----
  function lengthOf(p) { return (p === "focus" ? s.focus : p === "short" ? s.short : s.long) * 60; }
  function setPhase(p) { phase = p; total = left = lengthOf(p); running = false; paint(); }

  function beep() {
    if (!s.sound) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      const c = new AC();
      [0, 0.25, 0.5].forEach((d) => {
        const o = c.createOscillator(), g = c.createGain();
        o.frequency.value = 880; g.gain.value = 0.08;
        o.connect(g); g.connect(c.destination);
        o.start(c.currentTime + d); o.stop(c.currentTime + d + 0.14);
      });
    } catch (e) { /* no audio: silent */ }
  }
  function notify(text) {
    if (!s.notify || !("Notification" in window)) return;
    if (Notification.permission === "granted") new Notification("Pomodoro", { body: text });
  }
  function vibrate() { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); }

  function finish() {
    clearInterval(tick); tick = null; running = false;
    beep(); vibrate();
    if (phase === "focus") {
      stats.focus += 1; stats.mins += s.focus; saveStats();
      const longNext = session % s.every === 0;
      const next = longNext ? "long" : "short";
      say(longNext ? "Focus done. Time for a long break." : "Focus done. Time for a short break.");
      notify("Focus done. Take a break.");
      session = longNext ? 1 : session + 1;
      setPhase(next);
    } else {
      say("Break over. Back to focus.");
      notify("Break over. Back to focus.");
      setPhase("focus");
    }
    if (s.auto) start();
  }

  // ---- clock: uses the end time, so it stays right when the tab is in the background ----
  function start() {
    if (running) return;
    running = true;
    endAt = Date.now() + left * 1000;
    keepAwake(true);
    tick = setInterval(() => {
      left = Math.max(0, Math.round((endAt - Date.now()) / 1000));
      if (left === 0) finish(); else paint();
    }, 250);
    say(phase === "focus" ? "Focus on: " + ($("task").value || "your task") : "Breathe. Step away.");
    paint();
  }
  function pause() {
    if (!running) return;
    clearInterval(tick); tick = null; running = false;
    keepAwake(false);
    paint();
  }
  function reset() { pause(); setPhase(phase); say("Reset."); }
  function skip() {
    pause();
    if (phase === "focus") { session = (session % s.every === 0) ? 1 : session + 1; setPhase(session === 1 ? "long" : "short"); }
    else setPhase("focus");
    say("Skipped.");
  }

  async function keepAwake(on) {
    if (!s.keep || !("wakeLock" in navigator)) return;
    try {
      if (on && !wake) wake = await navigator.wakeLock.request("screen");
      if (!on && wake) { await wake.release(); wake = null; }
    } catch (e) { /* not allowed right now */ }
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && running) { left = Math.max(0, Math.round((endAt - Date.now()) / 1000)); paint(); } });

  // ---- settings ----
  function readSettings() {
    s.focus = clampN($("setFocus").value, 1, 120, defaults.focus);
    s.short = clampN($("setShort").value, 1, 60, defaults.short);
    s.long = clampN($("setLong").value, 1, 90, defaults.long);
    s.every = clampN($("setEvery").value, 2, 10, defaults.every);
    s.auto = $("setAuto").checked; s.sound = $("setSound").checked; s.notify = $("setNotify").checked; s.keep = $("setKeep").checked;
    saveSettings();
    if (!running) setPhase(phase);
  }
  const clampN = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
  function fillSettings() {
    $("setFocus").value = s.focus; $("setShort").value = s.short; $("setLong").value = s.long; $("setEvery").value = s.every;
    $("setAuto").checked = s.auto; $("setSound").checked = s.sound; $("setNotify").checked = s.notify; $("setKeep").checked = s.keep;
  }
  ["setFocus", "setShort", "setLong", "setEvery", "setAuto", "setSound", "setNotify", "setKeep"].forEach((id) => $(id).addEventListener("change", readSettings));
  $("settingsBtn").addEventListener("click", () => {
    const open = $("settings").hidden;
    $("settings").hidden = !open;
    $("settingsBtn").setAttribute("aria-expanded", String(open));
  });
  $("clearStats").addEventListener("click", () => { stats = { day: today(), focus: 0, mins: 0 }; saveStats(); paint(); say("Today's stats cleared."); });
  $("setNotify").addEventListener("change", () => { if (s.notify && "Notification" in window && Notification.permission === "default") Notification.requestPermission(); });

  // ---- buttons and keys ----
  $("startBtn").addEventListener("click", () => (running ? pause() : start()));
  $("resetBtn").addEventListener("click", reset);
  $("skipBtn").addEventListener("click", skip);
  document.addEventListener("keydown", (e) => {
    if (e.target.matches && e.target.matches("input, textarea")) { if (e.key === "Escape") e.target.blur(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === " ") { e.preventDefault(); running ? pause() : start(); }
    else if (e.key === "r" || e.key === "R") reset();
    else if (e.key === "s" || e.key === "S") skip();
    else if (e.key === "t" || e.key === "T") { e.preventDefault(); $("task").focus(); }
  });
  $("task").value = "";

  fillSettings();
  setPhase("focus");
  paint();
})();
