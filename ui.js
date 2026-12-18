// Menus, controls, saved best scores and the main loop.
(function () {
  const OC = window.OC, G = OC.G, A = OC.audio;
  const $ = function (id) { return document.getElementById(id); };
  const fmt = function (n) { return Math.round(n).toLocaleString("en-US"); };
  const NAMES = ["Player 1", "Player 2"];
  const store = { best: {}, won: {}, teamBest: {}, teamWon: {}, game: "solo", muted: false };
  try { Object.assign(store, JSON.parse(localStorage.getItem("orange-chase-v1") || "{}")); } catch (e) {}
  if (["solo", "coop", "versus"].indexOf(store.game) < 0) store.game = "solo";
  const save = function () { try { localStorage.setItem("orange-chase-v1", JSON.stringify(store)); } catch (e) {} };
  let touch = false;
  try { OC.reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches; touch = matchMedia("(pointer: coarse)").matches; } catch (e) {}
  OC.touch = touch;

  const canvas = $("game"), keys = {};
  const newJoy = function () { return { on: false, id: null, ox: 0, oy: 0, x: 0, y: 0 }; };
  G.joys = [newJoy(), newJoy()];
  let resumeMode = "play", shown = "";

  // keep the screen awake during a round, where the browser allows it
  let wake = null;
  function stayAwake(on) {
    try {
      if (on && !wake && navigator.wakeLock) navigator.wakeLock.request("screen").then(function (w) { wake = w; w.addEventListener("release", function () { wake = null; }); }).catch(function () {});
      else if (!on && wake) { wake.release().catch(function () {}); wake = null; }
    } catch (e) {}
  }

  // ---- players picker ---------------------------------------------------------------------
  function setGame(g) {
    if (g !== store.game) G.tally = [0, 0];
    store.game = g; save();
    document.querySelectorAll(".mode").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.game === g)); });
    modeTip(); buildMenu();
  }

  function modeTip() {
    const tip = $("modeTip"), g = store.game;
    if (g === "solo") { tip.hidden = true; return; }
    const p = function (side) { return '<span class="p' + (side + 1) + 'c">' + NAMES[side] + "</span>"; };
    const ctl = touch
      ? "Turn the phone sideways and share it. " + p(0) + " drags on the left half of the screen, " + p(1) + " on the right half, and each has a button in their corner."
      : p(0) + ": <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> to move, <kbd>Space</kbd> to dash. " + p(1) + ": arrow keys to move, <kbd>Enter</kbd> to dash.";
    let what;
    if (g === "coop") {
      what = "<b>Team Up.</b> The orange chases whoever is closest. If it bites one of you, the other runs over and tags them back in. You win together if either of you is still running at 60 seconds.";
    } else {
      what = "<b>You vs Me.</b> " + p(1 - G.orangeSide) + " is the stickman and " + p(G.orangeSide) + " steers the orange, whose dash is a lunge. The stickman wins by lasting 60 seconds, the orange by biting first.";
      if (G.tally[0] + G.tally[1]) what += " Wins so far: Player 1 " + G.tally[0] + ", Player 2 " + G.tally[1] + ".";
    }
    tip.innerHTML = what + "<br>" + ctl; tip.hidden = false;
  }

  function buildMenu() {
    const box = $("levels"), g = store.game; box.textContent = "";
    OC.LEVELS.forEach(function (L, i) {
      const b = document.createElement("button"); b.className = "lvl"; b.id = "lvl-" + L.id;
      const c = document.createElement("canvas"); c.width = c.height = 128; OC.draw.thumb(c, L);
      const d = document.createElement("div");
      const nm = document.createElement("div"); nm.className = "nm"; nm.textContent = L.name + " ";
      const df = document.createElement("span"); df.className = "df"; df.textContent = L.diff; nm.appendChild(df);
      const bl = document.createElement("div"); bl.className = "bl"; bl.textContent = L.blurb;
      d.appendChild(nm); d.appendChild(bl);
      if (g !== "versus") {
        const best = g === "coop" ? store.teamBest[L.id] : store.best[L.id], won = g === "coop" ? store.teamWon[L.id] : store.won[L.id];
        const bs = document.createElement("div"); bs.className = "bs" + (won ? " done" : "");
        bs.textContent = best ? (g === "coop" ? "Team best " : "Best ") + fmt(best) + (won ? "  ·  Survived" : "  ·  Not survived yet") : g === "coop" ? "Not played as a team yet" : "Not played yet";
        d.appendChild(bs);
      }
      b.appendChild(c); b.appendChild(d);
      b.addEventListener("click", function () { start(i); });
      const peek = function () { if (G.mode === "menu" && G.levelIdx !== i) OC.setup(i, true); };
      b.addEventListener("pointerenter", peek); b.addEventListener("focus", peek);
      box.appendChild(b);
    });
  }

  function playing(on) {
    const two = on && G.game !== "solo";
    $("hud").hidden = !on; $("btnPause").hidden = !on; $("timebar").hidden = !on;
    $("brand").classList.toggle("playing", on);
    const d1 = $("btnDash"), d2 = $("btnDash2");
    d1.hidden = !(on && touch); d2.hidden = !(two && touch);
    const word = function (side) { const c = OC.controlOf(side); return c && c.kind === "lunge" ? "Lunge" : "Dash"; };
    if (two) { d1.className = "dash p2"; d1.textContent = word(1); d2.className = "dash left p1"; d2.textContent = word(0); }
    else { d1.className = "dash"; d1.textContent = "Dash"; }
    const l1 = $("hudScoreLbl"), l2 = $("hudBestLbl");
    if (G.game === "coop") { l1.innerHTML = '<span class="p1c">P1</span> score'; l2.innerHTML = '<span class="p2c">P2</span> score'; }
    else if (G.game === "versus") { l1.innerHTML = '<span class="p1c">P1</span> wins'; l2.innerHTML = '<span class="p2c">P2</span> wins'; }
    else { l1.textContent = "Score"; l2.textContent = "Best"; }
  }

  function start(i) {
    A.unlock(); A.setMuted(store.muted); A.stopMusic(); A.play("click");
    stayAwake(true);
    OC.setup(i, false, store.game); G.mode = "countdown"; G.count = 3.7;
    G.joys.forEach(function (j) { j.on = false; j.id = null; j.x = j.y = 0; });
    $("menu").hidden = true; $("end").hidden = true; $("pause").hidden = true; playing(true); shown = "";
    if (G.game === "solo") $("hudBest").textContent = fmt(store.best[G.level.id] || 0);
    canvas.focus && canvas.focus();
  }
  OC.start = start;

  function toMenu() {
    stayAwake(false);
    A.stopMusic(); OC.setup(G.levelIdx || 0, true); G.mode = "menu";
    $("end").hidden = true; $("pause").hidden = true; $("menu").hidden = false; playing(false); modeTip(); buildMenu();
  }

  function pause(on) {
    if (on && (G.mode === "play" || G.mode === "countdown")) { resumeMode = G.mode; G.mode = "paused"; A.stopMusic(); $("pause").hidden = false; $("btnResume").focus(); }
    else if (!on && G.mode === "paused") { stayAwake(true); G.mode = resumeMode; $("pause").hidden = true; if (resumeMode === "play") A.startMusic(G.level.music); }
  }

  // ---- results ----------------------------------------------------------------------------
  function row(label, value, total, color) {
    const d = document.createElement("div"); if (total) d.className = "total";
    const a = document.createElement("span"), b = document.createElement("span");
    if (color) { const dot = document.createElement("i"); dot.className = "dot"; dot.style.background = color; a.appendChild(dot); }
    a.appendChild(document.createTextNode(label)); b.textContent = typeof value === "number" ? fmt(Math.floor(value)) : value;
    d.appendChild(a); d.appendChild(b); $("endRows").appendChild(d);
  }
  const plural = function (n, one, many) { return n + " " + (n === 1 ? one : many); };

  OC.onEnd = function (won) {
    const L = G.level, t = $("endTitle"), rec = $("endRecord"), next = $("btnNext"), retry = $("btnRetry");
    stayAwake(false); $("endRows").textContent = ""; rec.hidden = true; t.style.color = "";
    const hasNext = won && G.levelIdx < OC.LEVELS.length - 1;
    next.textContent = "Next park"; next.hidden = !hasNext; retry.classList.toggle("alt", hasNext);
    retry.textContent = won ? "Run again" : "Try again";

    if (G.game === "solo") {
      const s = G.player.sc, total = OC.total(), old = store.best[L.id] || 0, isBest = total > old;
      if (isBest) store.best[L.id] = total;
      if (won) store.won[L.id] = true;
      save();
      t.textContent = won ? "You made it!" : "Chomped!"; t.className = won ? "win" : "lose";
      $("endSub").textContent = won
        ? "Sixty seconds in " + L.name + " and not a single tooth mark."
        : "The orange caught you after " + G.t.toFixed(1) + " seconds. Only " + (OC.ROUND - G.t).toFixed(1) + " more to go.";
      row("Survived " + G.t.toFixed(1) + " s", s.survive); row("Stars × " + s.starCount, s.stars); row("Close calls × " + s.closeCount, s.close);
      if (won) row("Survival bonus", s.bonus);
      row("Score", total, true);
      rec.hidden = !isBest; rec.textContent = "New best for " + L.name + (old ? " (was " + fmt(old) + ")" : "");
      $("hudBest").textContent = fmt(store.best[L.id] || 0);
    } else if (G.game === "coop") {
      const total = OC.total(), old = store.teamBest[L.id] || 0, isBest = total > old, standing = OC.alive();
      if (isBest) store.teamBest[L.id] = total;
      if (won) store.teamWon[L.id] = true;
      save();
      t.textContent = won ? (standing.length > 1 ? "You both made it!" : "You made it!") : "Chomped!"; t.className = won ? "win" : "lose";
      $("endSub").textContent = won
        ? (standing.length > 1 ? "Sixty seconds in " + L.name + " and nobody got eaten." : NAMES[standing[0].side] + " held on to the very end in " + L.name + ".")
        : "The orange got both of you after " + G.t.toFixed(1) + " seconds.";
      G.players.forEach(function (p) {
        const s = p.sc, bits = [plural(s.starCount, "star", "stars")];
        if (s.rescueCount) bits.push(plural(s.rescueCount, "rescue", "rescues"));
        if (s.closeCount) bits.push(plural(s.closeCount, "close call", "close calls"));
        row(NAMES[p.side] + " · " + bits.join(", "), OC.playerTotal(p), false, p.color);
      });
      row("Team score", total, true);
      rec.hidden = !isBest; rec.textContent = "New team best for " + L.name + (old ? " (was " + fmt(old) + ")" : "");
    } else {
      const runner = G.players[0].side, winner = won ? runner : G.orangeSide;
      t.textContent = NAMES[winner] + " wins!"; t.className = "win"; t.style.color = OC.PLAYER_COLORS[winner];
      $("endSub").textContent = won
        ? "The stickman lasted all 60 seconds in " + L.name + "."
        : "The orange caught the stickman after " + G.t.toFixed(1) + " seconds.";
      [0, 1].forEach(function (side) { row(NAMES[side] + (side === runner ? " · stickman" : " · orange"), plural(G.tally[side], "win", "wins"), false, OC.PLAYER_COLORS[side]); });
      next.textContent = "Swap sides"; next.hidden = false; retry.classList.add("alt"); retry.textContent = "Rematch";
    }
    $("btnPause").hidden = true; $("btnDash").hidden = true; $("btnDash2").hidden = true; $("end").hidden = false;
    (next.hidden ? retry : next).focus();
  };

  // ---- controls ---------------------------------------------------------------------------
  // one player: arrows or WASD, Space or Shift to dash. Two players: WASD + Space for Player 1, arrows + Enter for Player 2.
  const MOVE = { ArrowLeft: 1, ArrowRight: 1, ArrowUp: 1, ArrowDown: 1, KeyW: 1, KeyA: 1, KeyS: 1, KeyD: 1, Space: 1, Enter: 1, NumpadEnter: 1, Slash: 1, Period: 1 };
  const P1_DASH = { Space: 1, ShiftLeft: 1, KeyF: 1, KeyE: 1, KeyQ: 1 };
  const P2_DASH = { Enter: 1, NumpadEnter: 1, ShiftRight: 1, Slash: 1, Period: 1, Numpad0: 1, ControlRight: 1 };
  window.addEventListener("keydown", function (e) {
    const inGame = G.mode === "play" || G.mode === "countdown";
    if (inGame && MOVE[e.code]) e.preventDefault();
    if (e.repeat) return;
    keys[e.code] = true;
    if (inGame) {
      if (G.game === "solo") { if (e.code === "Space" || e.code === "ShiftLeft" || e.code === "ShiftRight") G.inputs[0].dash = true; }
      else { if (P1_DASH[e.code]) G.inputs[0].dash = true; if (P2_DASH[e.code]) G.inputs[1].dash = true; }
    }
    if (e.code === "KeyP" || e.code === "Escape") pause(G.mode !== "paused");
  });
  window.addEventListener("keyup", function (e) { keys[e.code] = false; });
  window.addEventListener("blur", function () { for (const k in keys) keys[k] = false; G.joys.forEach(function (j) { j.on = false; j.id = null; }); });
  document.addEventListener("visibilitychange", function () { if (document.hidden) pause(true); });

  // touch: drag to steer. With two players each person steers on their own half of the screen.
  canvas.addEventListener("pointerdown", function (e) {
    if (G.mode !== "play" && G.mode !== "countdown") return;
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const side = G.game === "solo" ? 0 : x < r.width / 2 ? 0 : 1, j = G.joys[side];
    if (j.on && e.pointerId !== j.id) { G.inputs[side].dash = true; return; }
    j.on = true; j.id = e.pointerId; j.ox = x; j.oy = y; j.x = j.y = 0;
    try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
    e.preventDefault();
  });
  canvas.addEventListener("pointermove", function (e) {
    const j = G.joys.filter(function (q) { return q.on && q.id === e.pointerId; })[0]; if (!j) return;
    const r = canvas.getBoundingClientRect(); let dx = e.clientX - r.left - j.ox, dy = e.clientY - r.top - j.oy; const l = Math.hypot(dx, dy);
    if (l > 46) { j.ox += dx * (1 - 46 / l); j.oy += dy * (1 - 46 / l); dx *= 46 / l; dy *= 46 / l; }
    j.x = l < 8 ? 0 : dx / 46; j.y = l < 8 ? 0 : dy / 46;
  });
  const lift = function (e) { G.joys.forEach(function (j) { if (j.id === e.pointerId) { j.on = false; j.id = null; j.x = j.y = 0; } }); };
  canvas.addEventListener("pointerup", lift); canvas.addEventListener("pointercancel", lift);
  canvas.addEventListener("contextmenu", function (e) { e.preventDefault(); });
  $("btnDash").addEventListener("pointerdown", function (e) { e.preventDefault(); if (G.mode === "play") G.inputs[G.game === "solo" ? 0 : 1].dash = true; });
  $("btnDash2").addEventListener("pointerdown", function (e) { e.preventDefault(); if (G.mode === "play") G.inputs[0].dash = true; });

  function readInput() {
    if (G.mode === "menu") return;
    const k = function (c) { return keys[c] ? 1 : 0; };
    const set = function (side, kx, ky) {
      const inp = G.inputs[side], j = G.joys[side];
      if (kx || ky) { inp.x = kx; inp.y = ky; } else { inp.x = j.on ? j.x : 0; inp.y = j.on ? j.y : 0; }
    };
    if (G.game === "solo") set(0, Math.max(k("ArrowRight"), k("KeyD")) - Math.max(k("ArrowLeft"), k("KeyA")), Math.max(k("ArrowDown"), k("KeyS")) - Math.max(k("ArrowUp"), k("KeyW")));
    else { set(0, k("KeyD") - k("KeyA"), k("KeyS") - k("KeyW")); set(1, k("ArrowRight") - k("ArrowLeft"), k("ArrowDown") - k("ArrowUp")); }
  }

  // ---- buttons ----------------------------------------------------------------------------
  const sound = function () { const b = $("btnSound"); b.textContent = store.muted ? "Sound: off" : "Sound: on"; b.setAttribute("aria-pressed", String(!store.muted)); };
  $("btnSound").addEventListener("click", function () { store.muted = !store.muted; A.unlock(); A.setMuted(store.muted); save(); sound(); A.play("click"); });
  document.querySelectorAll(".mode").forEach(function (b) { b.addEventListener("click", function () { A.unlock(); A.setMuted(store.muted); A.play("click"); setGame(b.dataset.game); }); });
  $("btnPause").addEventListener("click", function () { pause(G.mode !== "paused"); });
  $("btnResume").addEventListener("click", function () { pause(false); });
  $("btnQuit").addEventListener("click", toMenu);
  $("btnMenu").addEventListener("click", toMenu);
  $("btnRetry").addEventListener("click", function () { start(G.levelIdx); });
  $("btnNext").addEventListener("click", function () {
    if (G.game === "versus") { G.orangeSide = 1 - G.orangeSide; start(G.levelIdx); }
    else start(Math.min(OC.LEVELS.length - 1, G.levelIdx + 1));
  });

  // ---- loop -------------------------------------------------------------------------------
  let last = 0;
  function frame(now) {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now;
    if (G.mode !== "paused") { readInput(); const n = dt > 0.02 ? 2 : 1; for (let i = 0; i < n; i++) OC.update(dt / n); }
    OC.render(G.mode === "paused" ? 0 : dt);
    if (G.mode !== "menu") {
      const left = Math.max(0, OC.ROUND - G.t);
      let a, b = null;
      if (G.game === "coop") { a = fmt(OC.playerTotal(G.players[0])); b = fmt(OC.playerTotal(G.players[1])); }
      else if (G.game === "versus") { a = String(G.tally[0]); b = String(G.tally[1]); }
      else a = fmt(OC.total());
      const txt = left.toFixed(1) + "|" + a + "|" + b;
      if (txt !== shown) {
        shown = txt; $("hudTime").textContent = left.toFixed(1); $("hudScore").textContent = a; if (b !== null) $("hudBest").textContent = b;
        $("timeFill").style.width = (G.t / OC.ROUND * 100).toFixed(2) + "%"; $("chipTime").classList.toggle("hot", left <= 10 && G.mode === "play");
      }
      if (G.game === "solo") $("btnDash").disabled = G.player.dashCd > 0;
      else { const c1 = OC.controlOf(1), c0 = OC.controlOf(0); $("btnDash").disabled = !(c1 && c1.ready); $("btnDash2").disabled = !(c0 && c0.ready); }
    }
    requestAnimationFrame(frame);
  }

  function boot() {
    OC.initRender(canvas); OC.resize();
    if (window.ResizeObserver) new ResizeObserver(function () { OC.resize(); }).observe($("stage")); else window.addEventListener("resize", OC.resize);
    A.setMuted(store.muted); sound();
    OC.setup(0, true); G.mode = "menu"; setGame(store.game); playing(false);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(buildMenu).catch(function () {});
    requestAnimationFrame(function (t) { last = t; frame(t); });
  }
  const hot = window.claude && window.claude.hot;
  if (hot && hot.ready) hot.ready(boot); else boot();
})();
