/* ============================================================
   JAVY — FX: vizuální efekty webu
   Vlna v nadpisech, kurzory, mražené sklo, poletující prvky, zrno, magnetická tlačítka.
   Nastavuje se v administraci (záložka Vzhled); výchozí nastavení vypéká build.py
   do konstant BAKED a GEAR níže (značky site:fx a site:gear) — ručně je neupravuj.
   V administraci běží stránka v náhledu s ?fxp=1 a dostává nastavení zprávou — bez znovunačtení.
   Žádná knihovna navíc, nic se nestahuje; při "reduce motion" se pohybové efekty vypnou.
   ============================================================ */
(() => {
  "use strict";
  const BAKED = /*site:fx*/{"cursor":{"lag":28,"size":32,"style":"dot"},"float":{"amount":22,"kind":"none","react":true,"scroll":60,"speed":13},"glass":{"blur":8,"hud":true,"on":false,"panels":true,"saturate":152,"tint":27,"tone":"light"},"grain":{"amount":53,"move":true},"magnet":{"on":true,"strength":14},"text":{"mode":"repel","on":true,"outline":false,"radius":11,"scroll":11,"strength":7,"tail":100,"titles":true,"work":true}}/*/site:fx*/;
  const GEAR = /*site:gear*/["SONY A7 IV","LEICA M3","FUJIFILM X-T20"]/*/site:gear*/;
  const html = document.documentElement;
  const preview = /[?&]fxp=1/.test(location.search);
  const fine = matchMedia("(hover:hover) and (pointer:fine)").matches;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches && !preview;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  let FX = BAKED, gear = GEAR;
  /* adaptivní kvalita: když se web seká, efekty se samy odlehčí (1 → .7 → .45). Pamatuje se po dobu návštěvy. */
  let Q = 1, emaMs = 16, slowFrames = 0, lastFrameT = 0;
  try { const q = parseFloat(sessionStorage.getItem("javy-fxq")); if (q === 0.7 || q === 0.45) Q = q; } catch (e) {}
  const on = (sec) => FX && FX[sec];

  /* ---- sdílený stav ukazatele a scrollu ---- */
  const P = { x: -9999, y: -9999, px: -9999, py: -9999, speed: 0, inside: false, down: false, target: null };
  let sv = 0;                       // vyhlazená rychlost scrollu (px / snímek)
  let scrollDelta = 0;              // nasbíraný posun od posledního snímku
  const lastTop = new WeakMap();

  document.addEventListener("scroll", (e) => {
    const t = e.target === document ? document.scrollingElement : e.target;
    if (!t || t.scrollTop === undefined) return;
    const prev = lastTop.get(t);
    lastTop.set(t, t.scrollTop);
    if (prev !== undefined) scrollDelta += t.scrollTop - prev;
    wake();
  }, { capture: true, passive: true });

  const onMove = (x, y, pt) => {
    P.px = P.x; P.py = P.y; P.x = x; P.y = y; P.inside = true;
    if (P.px > -9000) P.speed = Math.min(60, Math.hypot(x - P.px, y - P.py));
    if (pt) P.target = pt;
    wake();
  };
  window.addEventListener("pointermove", (e) => onMove(e.clientX, e.clientY, e.target), { passive: true });
  window.addEventListener("touchmove", (e) => { const t = e.touches[0]; if (t) onMove(t.clientX, t.clientY, e.target); }, { passive: true });
  window.addEventListener("pointerdown", (e) => { P.down = true; onMove(e.clientX, e.clientY, e.target); }, { passive: true });
  window.addEventListener("pointerup", (e) => { P.down = false; if (e.pointerType === "touch") P.inside = false; wake(); }, { passive: true });
  window.addEventListener("pointercancel", () => { P.down = false; P.inside = false; }, { passive: true });
  window.addEventListener("touchend", () => { P.down = false; P.inside = false; }, { passive: true });
  document.addEventListener("mouseleave", () => { P.inside = false; wake(); });
  window.addEventListener("blur", () => { P.inside = false; });

  /* ---- jediná smyčka: spí, když se nic neděje ---- */
  let raf = 0, idleFrames = 0;
  function wake() { idleFrames = 0; if (!raf) raf = requestAnimationFrame(loop); }
  function governor(now) {
    if (preview) return;
    const d = lastFrameT ? now - lastFrameT : 16; lastFrameT = now;
    if (d > 250 || document.hidden) return;                          // přepnutá karta apod. se nepočítá
    emaMs = emaMs * 0.92 + d * 0.08;                                   // odlehčí se jen pod ~24 fps (30 fps v úsporném režimu telefonu je v pořádku)
    if (emaMs > 42) { if (++slowFrames > 150 && Q > 0.45) { Q = Q === 1 ? 0.7 : 0.45; slowFrames = 0; emaMs = 16; try { sessionStorage.setItem("javy-fxq", String(Q)); } catch (e) {} floats.setup(); grain.setup(); } }
    else if (slowFrames > 0) slowFrames--;
  }
  function loop(now) {
    raf = 0;
    governor(now);
    sv = lerp(sv, scrollDelta, 0.25); scrollDelta *= 0.4;
    P.speed *= 0.9;
    let busy = Math.abs(sv) > 0.15 || P.speed > 0.3;
    if (text.step(now)) busy = true;
    if (cursor.step(now)) busy = true;
    if (floats.step(now)) busy = true;
    if (magnet.step()) busy = true;
    idleFrames = busy ? 0 : idleFrames + 1;
    if (idleFrames < 30 || floats.alive()) raf = requestAnimationFrame(loop);
  }

  /* ============================================================
     1) TEXT — písmena nadpisů se vlní kolem ukazatele a při scrollu
        Jen posun (top/left na inline spanech) → kerning i fit-to-width zůstanou stejné.
     ============================================================ */
  const text = (() => {
    let letters = [], els = new Map(), mo = null, t0 = 0;
    const waveOn = () => !!(on("text") && FX.text.on) && !reduce;
    const SEL = () => {
      const parts = [];
      if (waveOn()) { if (FX.text.titles) parts.push(".fit"); if (FX.text.work) parts.push(".wi", ".wh-name-i"); }
      return [...new Set(parts)].join(",");
    };

    function split(el) {
      if (el.dataset.fxs === "1") return;
      if (el.children.length || !el.textContent.trim()) return;
      const s = el.textContent;
      el.setAttribute("aria-label", s);
      el.dataset.fxs = "1";
      el.textContent = "";
      const frag = document.createDocumentFragment();
      for (const ch of s) {
        if (ch === " ") { frag.appendChild(document.createTextNode(" ")); continue; }
        const sp = document.createElement("span");
        sp.className = "fxc"; sp.setAttribute("aria-hidden", "true"); sp.textContent = ch;
        frag.appendChild(sp);
      }
      el.appendChild(frag);
    }
    function unsplit(el) {
      if (el.dataset.fxs !== "1") return;
      el.textContent = el.getAttribute("aria-label") || el.textContent;
      el.removeAttribute("data-fxs");
    }
    function collect() {
      letters = []; els.clear();
      document.querySelectorAll("[data-fxs='1']").forEach((el) => {
        const fs = parseFloat(getComputedStyle(el).fontSize) || 100;
        const arr = [...el.querySelectorAll(".fxc")].map((sp, i) => ({ sp, i, ox: 0, oy: 0, vx: 0, vy: 0, fs, el, outlined: false }));
        els.set(el, arr); letters.push(...arr);
      });
    }
    function setup() {
      teardown();
      html.classList.toggle("fx-text", waveOn());
      const sel = SEL(); if (!sel) return;
      document.querySelectorAll(sel).forEach(split);
      collect();
      mo = new MutationObserver((muts) => {
        let dirty = false;
        for (const m of muts) {
          const t = m.target;
          if (t.nodeType === 1 && t.matches && t.matches(sel) && t.dataset.fxs !== "1") { split(t); dirty = true; }
          m.addedNodes.forEach((n) => { if (n.nodeType === 1) { if (n.matches(sel) && n.dataset.fxs !== "1") { split(n); dirty = true; } n.querySelectorAll && n.querySelectorAll(sel).forEach((e) => { split(e); dirty = true; }); } });
        }
        if (dirty) { collect(); wake(); }
      });
      mo.observe(document.body, { childList: true, subtree: true });
    }
    function teardown() {
      if (mo) { mo.disconnect(); mo = null; }
      document.querySelectorAll("[data-fxs='1']").forEach(unsplit);
      letters = []; els.clear();
      html.classList.remove("fx-text");
    }

    let lastMoving = false;
    function step(now) {
      if (!letters.length || !waveOn()) return false;
      if (!lastMoving && P.speed < 0.3 && Math.abs(sv) < 0.05) return false;   // nic se neděje → nečti layout
      const c = FX.text;
      const R = (c.radius / 100) * innerWidth;
      const strength = c.strength / 100;
      const scrollK = c.scroll / 100;
      // pružina těsně nad kritickým tlumením (dvojitý reálný pól): doznívání (tail) určuje jen jak POMALU se písmena
      // vracejí (d = zbývající rychlost za snímek), nikdy nezakmitává. Dřív při vysokém tail písmena „zvonila“
      // a velký nadpis se chvěl. Kritické k = (1 − √d)² / d.
      const damp = 0.5 + 0.3 * (c.tail / 100);
      const sq = Math.sqrt(damp), k = 0.9 * (1 - sq) * (1 - sq) / damp;
      const env = clamp(P.speed / 14, 0, 1);               // vlna žije, jen když se hýbeš
      const t = now * 0.001;
      let moving = false;
      // 1) čtení (jedna dávka layoutu)
      const reads = [];
      for (const [el, arr] of els) {
        const r = el.getBoundingClientRect();
        if (r.bottom < -200 || r.top > innerHeight + 200) { reads.push(null); continue; }
        reads.push(arr.map((L) => { const b = L.sp.getBoundingClientRect(); return [b.left + b.width / 2 - L.ox, b.top + b.height / 2 - L.oy]; }));
      }
      // 2) výpočet + zápis
      let ei = 0;
      for (const [el, arr] of els) {
        const pos = reads[ei++];
        if (!pos) { arr.forEach((L) => { if (L.ox || L.oy) { L.ox = L.oy = L.vx = L.vy = 0; L.sp.style.top = L.sp.style.left = ""; } }); continue; }
        const amp = arr[0] ? arr[0].fs * 0.24 * strength : 0;
        for (let i = 0; i < arr.length; i++) {
          const L = arr[i], [cx, cy] = pos[i];
          let tx = 0, ty = 0;
          if (P.inside) {
            const dx = cx - P.x, dy = cy - P.y, d = Math.hypot(dx, dy);
            const f = d < R ? Math.pow(1 - d / R, 2) : 0;
            if (f > 0) {
              if (c.mode === "wave") ty = amp * f * Math.sin(d * 0.022 - t * 9) * (0.25 + env * 0.95);
              else if (c.mode === "lift") ty = -amp * f * 0.9;
              else { const n = d || 1; tx = (dx / n) * amp * f * 0.9; ty = (dy / n) * amp * f * 0.55; }
            }
            if (c.outline) {
              const o = f > 0.42;
              if (o !== L.outlined) { L.outlined = o; if (o) L.sp.style.setProperty("--fxi", getComputedStyle(L.el).color); L.sp.classList.toggle("fxo", o); }
            }
          } else if (L.outlined) { L.outlined = false; L.sp.classList.remove("fxo"); }
          if (scrollK > 0 && Math.abs(sv) > 0.05) {
            const a = clamp(sv / 28, -1, 1);
            ty += Math.sin(cx * 0.009 - t * 7 + i * 0.4) * Math.abs(a) * scrollK * L.fs * 0.16 + a * scrollK * L.fs * 0.05 * Math.cos(cx * 0.004);
          }
          L.vx = (L.vx + (tx - L.ox) * k) * damp; L.vy = (L.vy + (ty - L.oy) * k) * damp;
          L.ox += L.vx; L.oy += L.vy;
          if (Math.abs(L.ox) < 0.05 && Math.abs(L.vx) < 0.05 && Math.abs(tx) < 0.05) { L.ox = 0; L.vx = 0; }
          if (Math.abs(L.oy) < 0.05 && Math.abs(L.vy) < 0.05 && Math.abs(ty) < 0.05) { L.oy = 0; L.vy = 0; }
          if (L.ox || L.oy) moving = true;
          L.sp.style.left = L.ox ? L.ox.toFixed(2) + "px" : "";
          L.sp.style.top = L.oy ? L.oy.toFixed(2) + "px" : "";
        }
      }
      lastMoving = moving;
      return moving || (P.inside && P.speed > 0.3);
    }
    return { setup, teardown, step };
  })();

  /* ============================================================
     2) KURZOR — dot / ring / cross / finder (hledáček) / blend / label
     ============================================================ */
  const cursor = (() => {
    let el = null, x = -100, y = -100, vis = 0, state = "";
    const INTERACTIVE = "a,button,[role=button],input,select,textarea,label,[data-cursor],.wi,.frame,.gtile,.ss-w,.wf-ph,.wf-hero,.knob,.coin,.dots button,.pcord";
    const LABELS = [[".frame,.gtile,.wf-ph,.wf-hero", "VIEW"], [".wi,.ss-w", "OPEN"], [".knob,.pcord", "PULL"], [".coin", "DROP"]];
    const parts = {
      dot: "<i class='a'></i>", ring: "<i class='a'></i><i class='b'></i>", cross: "<i class='a'></i><i class='b'></i>",
      finder: "<i class='c1'></i><i class='c2'></i><i class='c3'></i><i class='c4'></i><i class='b'></i><b class='t'>AF</b>",
      blend: "<i class='a'></i>", label: "<i class='a'></i><b class='t'></b>",
    };
    function setup() {
      teardown();
      const s = on("cursor") ? FX.cursor.style : "system";
      if (s === "system" || !fine || reduce) return;
      el = document.createElement("div");
      el.className = "fx-cur"; el.dataset.s = s; el.setAttribute("aria-hidden", "true");
      el.style.setProperty("--s", FX.cursor.size + "px");
      el.innerHTML = parts[s] || parts.dot;
      document.body.appendChild(el);
      html.classList.add("fx-cur-on");
      el.style.opacity = P.inside ? 1 : 0;
      x = P.x > -9000 ? P.x : -100; y = P.y > -9000 ? P.y : -100;
    }
    function teardown() { if (el) { el.remove(); el = null; } html.classList.remove("fx-cur-on"); }
    function labelFor(t) {
      if (!t || !t.closest) return "";
      const d = t.closest("[data-cursor]"); if (d) return d.dataset.cursor;
      for (const [sel, txt] of LABELS) if (t.closest(sel)) return txt;
      return "";
    }
    function step() {
      if (!el) return false;
      const lag = clamp(FX.cursor.lag / 100, 0, 0.93);
      const f = 1 - lag * 0.9;
      const dx = P.x - x, dy = P.y - y;
      x += dx * f; y += dy * f;
      const t = P.target;
      const hov = !!(t && t.closest && t.closest(INTERACTIVE));
      const st = (hov ? "hov " : "") + (P.down ? "down" : "");
      if (st !== state) { state = st; el.className = "fx-cur " + st; }
      if (FX.cursor.style === "label" || FX.cursor.style === "finder") {
        const tt = el.querySelector(".t"); const lb = labelFor(t) || (FX.cursor.style === "finder" ? "AF" : "");
        if (tt && tt.textContent !== lb) tt.textContent = lb;
      }
      el.style.opacity = P.inside ? 1 : 0;
      el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`;
      return Math.abs(dx) + Math.abs(dy) > 0.2;
    }
    return { setup, teardown, step };
  })();

  /* ============================================================
     3) SKLO — jen třídy a proměnné, vzhled je v fx.css
     ============================================================ */
  function glass() {
    const g = on("glass") && FX.glass.on;
    html.classList.toggle("fx-glass", !!g);
    html.classList.toggle("fx-glass-hud", !!(g && FX.glass.hud));
    html.classList.toggle("fx-glass-panels", !!(g && FX.glass.panels));
    html.classList.toggle("fx-glass-light", !!(g && FX.glass.tone === "light"));
    if (g) {
      html.style.setProperty("--g-blur", FX.glass.blur + "px");
      html.style.setProperty("--g-a", (FX.glass.tint / 100).toFixed(2));
      html.style.setProperty("--g-sat", (FX.glass.saturate / 100).toFixed(2));
    }
  }

  /* ============================================================
     4) ZRNO
     ============================================================ */
  const grain = (() => {
    let el = null;
    function setup() {
      const g = on("grain") ? FX.grain : null;
      if (!g || g.amount <= 0 || Q <= 0.45) { if (el) { el.remove(); el = null; } return; }
      if (!el) { el = document.createElement("div"); el.className = "fx-grain"; el.setAttribute("aria-hidden", "true"); document.body.appendChild(el); }
      el.style.opacity = (g.amount / 100 * 0.32).toFixed(3);
      el.classList.toggle("move", !!g.move && !reduce);
    }
    return { setup };
  })();

  /* ============================================================
     5) POLETUJÍCÍ PRVKY — ℗, mířidla, štítky foťáků, AF rámečky, prach
        Plují pomalu, scroll je rozfouká podle hloubky, před kurzorem couvají.
     ============================================================ */
  const floats = (() => {
    let box = null, items = [], last = 0;
    const EXIF = ["1/250 · F2.8 · ISO 400", "1/125 · F4 · ISO 800", "1/500 · F1.8 · ISO 200", "1/60 · F2 · ISO 1600", "1/1000 · F5.6 · ISO 100", "1/30 · F1.4 · ISO 3200"];
    const KINDS = ["marks", "crosses", "gear", "frames"];
    const rnd = (a, b) => a + Math.random() * (b - a);
    const pick = (arr) => arr[(Math.random() * arr.length) | 0];

    function make(kind) {
      const it = { kind, z: rnd(0.35, 1.5), x: rnd(0, innerWidth), y: rnd(0, innerHeight), vx: rnd(-1, 1), vy: rnd(-1, 1), rot: rnd(-25, 25), spin: rnd(-0.08, 0.08), age: rnd(0, 6), life: rnd(5, 10), ox: 0, oy: 0 };
      const e = document.createElement("span");
      e.className = "fxf " + kind;
      const s = 0.6 + it.z * 0.7;
      if (kind === "marks") { e.textContent = "℗"; e.style.fontSize = Math.round(18 * s * 1.6) + "px"; }
      else if (kind === "crosses") { e.style.width = e.style.height = Math.round(14 * s * 1.4) + "px"; }
      else if (kind === "gear") {
        e.textContent = gear.length ? pick(gear) : pick(["SONY A7 IV", "LEICA M3", "FUJIFILM X-T20"]);
        e.style.fontSize = Math.round(9 + it.z * 2.5) + "px";
        if (Math.random() < 0.35) e.classList.add("v");
      } else if (kind === "frames") {
        e.style.width = Math.round(46 * s * 1.5) + "px"; e.style.height = Math.round(34 * s * 1.5) + "px";
        const cap = document.createElement("em"); cap.textContent = pick(EXIF); e.appendChild(cap);
      } else if (kind === "dust") { const d = Math.max(1.5, 2.6 * it.z); e.style.width = e.style.height = d + "px"; }
      it.el = e; box.appendChild(e);
      return it;
    }
    function setup() {
      teardown();
      const f = on("float") ? FX.float : null;
      if (!f || f.kind === "none" || reduce) return;
      box = document.createElement("div");
      box.className = "fx-float"; box.setAttribute("aria-hidden", "true");
      document.body.appendChild(box);
      const n = Math.max(1, Math.round(f.amount * Math.min(1, innerWidth / 1100 + 0.28) * Q));   // na telefonu míň kusů
      for (let i = 0; i < n; i++) items.push(make(f.kind === "mix" ? pick(KINDS) : f.kind));
      last = 0; wake();
    }
    function teardown() { if (box) { box.remove(); box = null; } items = []; }
    const alive = () => items.length > 0;

    function step(now) {
      if (!box) return false;
      const f = FX.float, dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016; last = now;
      const speed = f.speed / 100, scrollK = f.scroll / 100;
      const stage = document.getElementById("stage"), light = document.getElementById("light");
      const hide = (stage && !stage.hidden) || (light && !light.hidden);
      box.style.opacity = hide ? 0 : 1;
      const W = innerWidth, H = innerHeight;
      for (const it of items) {
        it.age += dt;
        it.x += it.vx * 40 * speed * it.z * dt;                                    // px / s
        it.y += it.vy * 40 * speed * it.z * dt - sv * it.z * scrollK * 1.1;      // scroll je rozfouká podle hloubky
        it.rot += it.spin * speed * dt * 60;
        if (f.react && P.inside) {
          const dx = it.x + it.ox - P.x, dy = it.y + it.oy - P.y, d = Math.hypot(dx, dy), R = 170;
          if (d < R) { const n = (1 - d / R) * 3.2 * it.z; it.ox += (dx / (d || 1)) * n; it.oy += (dy / (d || 1)) * n; }
        }
        it.ox *= 0.94; it.oy *= 0.94;
        const m = 80;
        if (it.x < -m) it.x = W + m; else if (it.x > W + m) it.x = -m;
        if (it.y < -m) it.y = H + m; else if (it.y > H + m) it.y = -m;
        let o = 1;
        if (it.kind === "frames") {                  // AF rámeček: naskočí, zaostří, zmizí
          const p = it.age / it.life;
          if (p > 1) { it.age = 0; it.x = rnd(W * 0.08, W * 0.92); it.y = rnd(H * 0.12, H * 0.88); it.life = rnd(4, 8); const c = it.el.querySelector("em"); if (c) c.textContent = pick(EXIF); }
          o = p < 0.12 ? p / 0.12 : p > 0.82 ? (1 - p) / 0.18 : 1;
          it.el.classList.toggle("lock", p > 0.3 && p < 0.85);
        }
        const stretch = 1 + Math.min(0.45, Math.abs(sv) * 0.02 * it.z * scrollK);
        const fade = it.kind === "dust" ? 0.8 : it.kind === "gear" ? 0.75 : 0.9;
        it.el.style.opacity = (o * fade).toFixed(2);
        it.el.style.transform = `translate3d(${(it.x + it.ox).toFixed(1)}px,${(it.y + it.oy).toFixed(1)}px,0) rotate(${it.rot.toFixed(1)}deg) scale(1,${stretch.toFixed(3)})`;
      }
      return true;
    }
    return { setup, teardown, step, alive };
  })();


  /* ============================================================
     6) MAGNET — tlačítka a odkazy se jemně natáhnou ke kurzoru
     ============================================================ */
  const magnet = (() => {
    const SEL = "a.link, .back, .browse-toggle button, .contact-list a, .dots button, .ss-grip";
    let active = new Map();
    function step() {
      if (!(on("magnet") && FX.magnet.on) || !fine || reduce) { release(); return false; }
      if (P.speed < 0.3 && !active.size) return false;
      const k = FX.magnet.strength / 100;
      let moving = false;
      document.querySelectorAll(SEL).forEach((e) => {
        const r = e.getBoundingClientRect();
        if (!r.width || r.bottom < 0 || r.top > innerHeight) return;
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2, dx = P.x - cx, dy = P.y - cy, d = Math.hypot(dx, dy);
        const reach = Math.max(70, r.width * 0.9);
        const cur = active.get(e) || [0, 0];
        let tx = 0, ty = 0;
        if (P.inside && d < reach) { const f = 1 - d / reach; tx = dx * f * 0.45 * k * 1.6; ty = dy * f * 0.45 * k * 1.6; }
        const nx = lerp(cur[0], tx, 0.18), ny = lerp(cur[1], ty, 0.18);
        if (Math.abs(nx) < 0.05 && Math.abs(ny) < 0.05 && !tx && !ty) { if (cur[0] || cur[1]) { e.style.translate = ""; active.delete(e); } return; }
        active.set(e, [nx, ny]); e.style.translate = `${nx.toFixed(1)}px ${ny.toFixed(1)}px`; moving = true;
      });
      return moving;
    }
    function release() { active.forEach((_, e) => { e.style.translate = ""; }); active.clear(); }
    return { step, release };
  })();

  /* ---- sestavení ---- */
  function apply(cfg, g) {
    FX = cfg && typeof cfg === "object" ? cfg : {};
    if (Array.isArray(g)) gear = g.filter((s) => typeof s === "string").slice(0, 8).map((s) => s.slice(0, 40));
    text.setup(); cursor.setup(); glass(); grain.setup(); floats.setup(); magnet.release();
    wake();
  }
  const boot = () => apply(BAKED, GEAR);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
  // názvy shootů ve WORK vznikají až po načtení manifestu — zachytí je MutationObserver; pro jistotu ještě jednou
  window.addEventListener("load", () => setTimeout(() => { text.setup(); wake(); }, 600));

  window.__fx = { apply, get: () => FX };
  if (preview) {
    html.classList.add("fx-preview");
    window.addEventListener("message", (e) => {
      if (e.origin !== location.origin || !e.data || e.data.type !== "javy-fx") return;
      apply(e.data.fx, e.data.gear);
    });
    try { parent.postMessage({ type: "javy-fx-ready" }, location.origin); } catch (er) {}
  }
})();
