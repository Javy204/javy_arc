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
  const BAKED = /*site:fx*/{"cursor":{"lag":28,"size":32,"style":"dot"},"float":{"amount":22,"kind":"none","react":true,"scroll":60,"speed":13},"glass":{"blur":8,"hud":true,"on":false,"panels":true,"saturate":152,"tint":27,"tone":"light"},"grain":{"amount":53,"move":true},"magnet":{"on":true,"strength":14},"snow":{"amount":45,"floor":true,"gust":47,"on":false,"photos":true,"pile":60,"play":true,"plow":true,"plowAt":70,"react":65,"season":"winter","size":19,"text":true,"tone":"white","ui":true,"wind":33},"text":{"mode":"repel","on":true,"outline":false,"radius":11,"scroll":11,"strength":7,"tail":100,"titles":true,"work":true}}/*/site:fx*/;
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
  // sníh: v sezóně (20. 11. – 15. 3.) nebo pořád; v náhledu v administraci vždy
  function inSeason() {
    const d = new Date(), md = (d.getMonth() + 1) * 100 + d.getDate();
    return md >= 1120 || md <= 315;
  }
  function snowOn() {
    const s = on("snow"); if (!s || !s.on || reduce) return false;
    return preview || s.season === "always" || inSeason();
  }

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
    if (emaMs > 42) { if (++slowFrames > 150 && Q > 0.45) { Q = Q === 1 ? 0.7 : 0.45; slowFrames = 0; emaMs = 16; try { sessionStorage.setItem("javy-fxq", String(Q)); } catch (e) {} snow.requant(); floats.setup(); grain.setup(); } }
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
    if (snow.step(now)) busy = true;
    idleFrames = busy ? 0 : idleFrames + 1;
    if (idleFrames < 30 || floats.alive() || snow.active()) raf = requestAnimationFrame(loop);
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
      if (snowOn() && FX.snow.text) parts.push(".fit", ".wi", ".wh-name-i");          // sníh se usazuje na písmenech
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
      const pr = document.createElement("span");       // nulová sonda: její spodek = základní linka písma (pro sníh)
      pr.className = "fxb"; pr.setAttribute("aria-hidden", "true");
      frag.appendChild(pr);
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
        arr.probe = el.querySelector(".fxb");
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
      const k = 0.07 + (1 - c.tail / 100) * 0.16;          // tuhost pružiny
      const damp = 0.62 + (c.tail / 100) * 0.3;            // tlumení (víc = doznívá déle)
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
    return { setup, teardown, step, groups: () => els };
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
     7) SNÍH — padá, usazuje se na dně, písmenech, fotkách a panelech; dá se s ním hrát
        Vločky jsou částice s hloubkou, větrem a poryvy. Usazený sníh není tisíc částic, ale
        výšková mapa po sloupcích na každé „římse“: celková výška = základ (tvar podkladu) + sníh.
        Podklad písmene se bere ze SKUTEČNÉHO obrysu znaku (vykreslí se na plátno a spočítá se
        horní okraj po sloupcích), takže sníh sedí na koruně O, v rozsedlině V i na špičce A
        a na příkrých stranách se neudrží (sesouvá se podle sklonu, přepadává přes okraje).
        Římsy se každý snímek čtou z DOM → sníh jede se scrollem i s vlnou písmen.
        Myš / prst vločky odfoukne, držení tlačítka hromádky shrabuje, klik vyvolá závan.
     ============================================================ */
  const snow = (() => {
    let cv = null, ctx = null, W = 0, H = 0, dpr = 1, flakes = [], surfaces = [], sprite = null, spriteTone = "";
    let last = 0, frame = 0, pvx = 0, pvy = 0, lpx = -9999, lpy = -9999, gust = 0, target = 0, stormUntil = 0, gen = 0;
    const landed = {};
    let msAvg = 0;
    let plow = null, lastPlowEnd = -1e9, fillAvg = 0;
    const piles = new WeakMap(), floorPile = { p: null };
    const gcache = new Map();
    const gcv = document.createElement("canvas"), gctx = gcv.getContext("2d", { willReadFrequently: true });
    const UI_SEL = ".info-block, .contact-list li, .fm-reveal, .ss, .specs, .fm-bar, .skins";
    const PHOTO_SEL = ".frame, .gtile, .ix-tile, .ix-sub, .wf-ph, .wf-hero, .wh-frame";
    const rnd = (a, b) => a + Math.random() * (b - a);

    function active() { return !!cv; }

    /* ---- obrys znaku: horní okraj po sloupcích (v násobcích velikosti písma) ---- */
    function glyph(family, weight, ch) {
      const key = weight + "|" + family + "|" + ch;
      let g = gcache.get(key); if (g) return g;
      const S = 128, padL = 40, bl = Math.round(S * 1.1), cw = Math.round(S * 1.9), chh = Math.round(S * 1.5);
      gcv.width = cw; gcv.height = chh;
      gctx.clearRect(0, 0, cw, chh); gctx.font = `${weight} ${S}px ${family}`; gctx.textBaseline = "alphabetic"; gctx.fillStyle = "#000";
      gctx.fillText(ch, padL, bl);
      const d = gctx.getImageData(0, 0, cw, chh).data, tops = [];
      let l = -1, r = -1;
      for (let x = 0; x < cw; x++) {
        let y = -1;
        for (let yy = 0; yy < chh; yy++) if (d[(yy * cw + x) * 4 + 3] > 110) { y = yy; break; }
        tops.push(y < 0 ? -1 : (bl - y) / S);
        if (y >= 0) { if (l < 0) l = x; r = x; }
      }
      g = l < 0 ? { empty: true } : { u0: (l - padL) / S, uw: (r - l + 1) / S, tops: Float32Array.from(tops.slice(l, r + 1)), n: r - l + 1 };
      gcache.set(key, g); return g;
    }

    /* ---- římsa s výškovou mapou ---- */
    // base[i] = výška podkladu nad referenční linkou (px), ok[i] = je tu vůbec podklad
    function mkPile(w, cap, cw, base, ok) {
      const n = base ? base.length : Math.max(3, Math.round(w / cw));
      const bm = base ? Math.max(0, ...Array.from(base).filter((v, i) => ok[i])) : 0;
      return { n, cw: w / n, w, cap, h: new Float32Array(n), b: base || new Float32Array(n), ok: ok || new Uint8Array(n).fill(1), bmax: base ? Math.max(0, bm) : 0, g: gen, sig: "" };
    }
    function fitFlat(p, w, cap) {
      p.cap = cap;
      if (p.g !== gen) { p.h.fill(0); p.g = gen; }
      if (Math.abs(p.w - w) < 1.5) return p;
      const q = mkPile(w, cap, p.cw), k = p.n / q.n;
      for (let i = 0; i < q.n; i++) q.h[i] = p.h[Math.min(p.n - 1, Math.floor(i * k))];
      return q;
    }
    const topOf = (p, i) => p.b[i] + p.h[i];
    function relax(p, from, shed) {
      const h = p.h, n = p.n, maxd = p.cw * 0.85;
      for (let pass = 0; pass < 6; pass++) {
        let moved = false;
        for (let i = Math.max(0, from - 4); i < Math.min(n, from + 5); i++) {
          if (!p.ok[i]) { h[i] = 0; continue; }
          if (h[i] > 0 && h[i] < 1.2) {                    // tenký povlak na příkrém podkladu se neudrží
            const sl = Math.max(i > 0 && p.ok[i - 1] ? Math.abs(p.b[i] - p.b[i - 1]) : 0, i < n - 1 && p.ok[i + 1] ? Math.abs(p.b[i] - p.b[i + 1]) : 0);
            if (sl > maxd * 1.15) { const j = (i > 0 && p.ok[i - 1] && (i >= n - 1 || !p.ok[i + 1] || p.b[i - 1] < p.b[i + 1])) ? i - 1 : (i < n - 1 && p.ok[i + 1] ? i + 1 : -1); if (j >= 0) { h[j] += h[i]; } h[i] = 0; moved = true; continue; }
          }
          for (const d of [-1, 1]) {
            const j = i + d;
            if (j < 0 || j >= n || !p.ok[j]) {          // okraj podkladu: přebytek přepadne dolů
              if (h[i] > 0.6 && shed) { const ex = h[i] * 0.35; h[i] -= ex; shed(i, d, ex); moved = true; }
              continue;
            }
            const diff = topOf(p, i) - topOf(p, j);
            if (diff > maxd && h[i] > 0) { const m = Math.min(h[i], (diff - maxd) * 0.5); h[i] -= m; h[j] += m; moved = true; }
          }
          if (h[i] > p.cap) { const ex = h[i] - p.cap; h[i] = p.cap; const j = i + (i > n / 2 ? -1 : 1); if (j >= 0 && j < n && p.ok[j]) h[j] += ex * 0.5; }
        }
        if (!moved) break;
      }
    }
    function addSnow(sf, x, vol) {
      const p = sf.pile, i = clamp(Math.floor((x - sf.x0) / p.cw), 0, p.n - 1), h = p.h;
      if (!p.ok[i]) return;
      const dh = vol / p.cw;
      h[i] += dh * 0.5;
      if (i > 0 && p.ok[i - 1]) h[i - 1] += dh * 0.25; if (i < p.n - 1 && p.ok[i + 1]) h[i + 1] += dh * 0.25;
      relax(p, i, (ci, dir, ex) => spawn(sf.x0 + (ci + 0.5) * p.cw + dir * p.cw, sf.refY - topOf(p, ci), dir * rnd(14, 46), rnd(-6, 20), 0.6));
      for (let k = Math.max(1, i - 3); k < Math.min(p.n - 1, i + 4); k++) if (p.ok[k] && p.ok[k - 1] && p.ok[k + 1]) h[k] = h[k] * 0.7 + (h[k - 1] + h[k + 1]) * 0.15;   // jemné vyhlazení
    }

    /* ---- vločky ---- */
    function newFlake(top) {
      const z = rnd(0.35, 1.5);
      return { x: rnd(-40, W + 40), y: top ? rnd(-H * 0.2, -10) : rnd(-20, H), vx: 0, vy: 40 + 50 * z, z, ph: rnd(0, 6.28), fr: rnd(0.6, 1.6), life: 0, free: false };
    }
    function spawn(x, y, vx, vy, z, ghost) {
      if (flakes.length > target + 140) return;
      flakes.push({ x, y, vx, vy, z: z || rnd(0.5, 1.1), ph: rnd(0, 6.28), fr: rnd(0.6, 1.6), life: 0, free: true, ghost: !!ghost });
    }
    function mkSprite() {
      const tone = FX.snow.tone; if (sprite && spriteTone === tone) return; spriteTone = tone;
      const c = document.createElement("canvas"); c.width = c.height = 48; const g = c.getContext("2d");
      const col = tone === "ink" ? "12,11,9" : tone === "ice" ? "214,232,252" : "255,255,255";
      if (tone !== "ink") {
        const halo = g.createRadialGradient(24, 24, 6, 24, 24, 23);
        halo.addColorStop(0, "rgba(40,55,80,.20)"); halo.addColorStop(1, "rgba(40,55,80,0)");
        g.fillStyle = halo; g.beginPath(); g.arc(24, 24, 23, 0, 6.2832); g.fill();
      }
      const grd = g.createRadialGradient(24, 24, 1, 24, 24, 13);
      grd.addColorStop(0, `rgba(${col},1)`); grd.addColorStop(0.7, `rgba(${col},.97)`); grd.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = grd; g.beginPath(); g.arc(24, 24, 13, 0, 6.2832); g.fill();
      sprite = c;
    }

    /* ---- římsy z DOM ---- */
    function glyphPile(wp, L, gl, fs, sx, sy, cap) {
      const sig = fs.toFixed(1) + "|" + sx.toFixed(3) + "|" + sy.toFixed(3);
      let p = wp.get(L.i);
      const wpx = gl.uw * fs * sx;
      if (p && p.sig === sig && p.g === gen) { p.cap = cap; return p; }
      const n = Math.max(3, Math.round(wpx / 4)), base = new Float32Array(n), ok = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        const a = Math.floor(i * gl.n / n), z = Math.max(a + 1, Math.floor((i + 1) * gl.n / n));
        let m = -1; for (let k = a; k < z && k < gl.n; k++) if (gl.tops[k] > m) m = gl.tops[k];
        if (m >= 0) { base[i] = m * fs * sy; ok[i] = 1; }
      }
      // příkré sloupce (nad ~45°) sníh neudrží: nejsou „podklad“, sníh se odsune na plošší místa
      const steep = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        const sl = Math.max(i > 0 && ok[i - 1] ? Math.abs(base[i] - base[i - 1]) : 0, i < n - 1 && ok[i + 1] ? Math.abs(base[i] - base[i + 1]) : 0);
        if (sl > 4.2) steep[i] = 1;
      }
      for (let i = 0; i < n; i++) if (steep[i]) ok[i] = 0;
      const q = mkPile(wpx, cap, 4, base, ok); q.sig = sig;
      if (p && p.g === gen && p.n) for (let i = 0; i < q.n; i++) q.h[i] = q.ok[i] ? p.h[Math.min(p.n - 1, Math.floor(i * p.n / q.n))] : 0;   // převzít sníh po změně velikosti
      wp.set(L.i, q); return q;
    }
    function collect(now) {
      surfaces = [];
      const tick = Math.floor(now / 160);                // viditelnost se ověřuje podle času, ne podle snímků (stejné i na pomalém zařízení)
      const sn = FX.snow, pk = sn.pile / 60;
      const vis = (el, x, y) => { const h = document.elementFromPoint(x, y); return !!(h && (h === el || el.contains(h) || (h.contains(el) && h !== document.body && h !== html))); };
      if (sn.floor) {
        const cap = 8 + sn.pile * 0.62;
        floorPile.p = floorPile.p ? fitFlat(floorPile.p, W, cap) : mkPile(W, cap, 5);
        surfaces.push({ pile: floorPile.p, x0: 0, x1: W, refY: H, kind: "floor" });
      }
      if (sn.text) {
        for (const [el, arr] of text.groups()) {
          if (!arr.length || !arr.probe) continue;
          const er = el.getBoundingClientRect();
          if (er.bottom < -50 || er.top > H + 50 || er.width < 4) continue;
          if (el.__fxVT !== tick) { el.__fxVT = tick; el.__fxVis = vis(el, er.left + er.width / 2, Math.min(H - 2, Math.max(2, er.top + er.height / 2))); }
          if (!el.__fxVis) continue;
          const cs = getComputedStyle(el), fs = arr[0].fs;
          const sy = el.offsetHeight ? er.height / el.offsetHeight : 1, sx = el.offsetWidth ? er.width / el.offsetWidth : 1;
          const base = arr.probe.getBoundingClientRect().bottom;
          let wp = piles.get(el); if (!wp) { wp = new Map(); piles.set(el, wp); }
          for (const L of arr) {
            const ch = (L.sp.textContent || "").toUpperCase(); if (ch.length !== 1 || ch === " ") continue;
            const r = L.sp.getBoundingClientRect(); if (r.right < 0 || r.left > W) continue;
            const gl = glyph(cs.fontFamily, cs.fontWeight, ch); if (gl.empty) continue;
            const refY = base + L.oy;
            if (refY < -20 || refY - gl.tops.reduce((a, b) => Math.max(a, b), 0) * fs * sy > H + 20) continue;
            const x0 = r.left + gl.u0 * fs * sx;
            const cap = clamp(fs * 0.05 * pk, 3, 42);
            surfaces.push({ pile: glyphPile(wp, L, gl, fs, sx, sy, cap), x0, x1: x0 + gl.uw * fs * sx, refY, kind: "text" });
          }
        }
      }
      const edge = (sel, kind, capK) => {
        document.querySelectorAll(sel).forEach((el) => {
          const r = el.getBoundingClientRect();
          if (r.width < 24 || r.bottom < 0 || r.top > H || r.top < -2) return;
          if (kind === "ui" && el.classList.contains("ss") && el.hidden) return;
          if (el.__fxVisT !== tick) { el.__fxVisT = tick; el.__fxVis = vis(el, r.left + r.width / 2, Math.min(H - 2, r.top + 4)); }
          if (!el.__fxVis) return;
          let wp = piles.get(el); if (!wp) { wp = new Map(); piles.set(el, wp); }
          const w = r.width - 6, cap = clamp(capK * pk * 5 + 2, 2, 22);
          let p = wp.get("t"); p = p ? fitFlat(p, w, cap) : mkPile(w, cap, 5); wp.set("t", p);
          surfaces.push({ pile: p, x0: r.left + 3, x1: r.right - 3, refY: r.top, kind });
        });
      };
      if (sn.photos) edge(PHOTO_SEL, "photo", 1.2);
      if (sn.ui) edge(UI_SEL, "ui", 1);
    }

    /* ---- setup / teardown ---- */
    const coarse = !fine;                                   // telefon / tablet: lehčí kreslení
    function size() {
      dpr = (coarse || Q < 1) ? 1 : Math.min(devicePixelRatio || 1, 1.5);
      const vv = window.visualViewport;
      W = Math.round(vv ? vv.width : innerWidth); H = Math.round(vv ? vv.height : innerHeight);   // viditelná plocha (iOS: bez adresní lišty)
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      cv.style.width = W + "px"; cv.style.height = H + "px";   // ne 100vh: na iPhonu je vyšší než viditelná plocha a sníh by se natáhl
    }
    const targetN = () => Math.round(FX.snow.amount * 4.2 * clamp((W * H) / (1440 * 900), 0.4, 1.4) * (coarse ? 0.75 : 1) * Q);
    function setup() {
      teardown();
      if (!snowOn()) return;
      cv = document.createElement("canvas"); cv.className = "fx-snow"; cv.setAttribute("aria-hidden", "true");
      document.body.appendChild(cv); ctx = cv.getContext("2d"); size(); mkSprite();
      target = targetN();
      flakes = []; for (let i = 0; i < target; i++) flakes.push(newFlake(false));
      last = 0; wake();
    }
    function teardown() { if (cv) { cv.remove(); cv = null; ctx = null; } flakes = []; surfaces = []; floorPile.p = null; plow = null; }
    const onSize = () => { if (cv) { size(); target = targetN(); } };
    const requant = onSize;
    window.addEventListener("resize", onSize);
    if (window.visualViewport) window.visualViewport.addEventListener("resize", onSize);

    /* ---- hraní: závan ---- */
    const puff = (x, y) => {
      const n = Math.round(10 + FX.snow.react * 0.25);
      for (let i = 0; i < n; i++) { const a = rnd(0, 6.283), v = rnd(60, 240) * (0.5 + FX.snow.react / 100); spawn(x, y, Math.cos(a) * v, Math.sin(a) * v - 60, rnd(0.5, 1.2)); }
      wake();
    };
    let tap = null;
    window.addEventListener("pointerdown", (e) => {
      if (!cv || !FX.snow.play) return;
      if (e.pointerType === "touch") tap = { t: performance.now(), x: e.clientX, y: e.clientY }; else puff(e.clientX, e.clientY);
    }, { passive: true });
    window.addEventListener("pointerup", (e) => {          // prst: závan jen při klepnutí, ne když stránku posouváš
      if (tap && cv && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 12 && performance.now() - tap.t < 300) puff(tap.x, tap.y);
      tap = null;
    }, { passive: true });
    window.addEventListener("pointercancel", () => { tap = null; }, { passive: true });


    /* ---- SNĚŽNÝ PLUH: když je dno naplněné, přijede a odhrne sníh pryč ---- */
    function startPlow() {
      const s = clamp(W / 1100, 0.55, 1.15), len = 210 * s;
      const dir = (plow && plow.dir) ? -plow.dir : (Math.random() < 0.5 ? 1 : -1);
      plow = { dir, s, len, x: dir > 0 ? -len : W + len, v: clamp(W / 5.6, 190, 420), carry: 0, t: 0, tip: dir > 0 ? -len : W + len };
    }
    function plowStep(dt, now) {
      const sn = FX.snow, fp = floorPile.p;
      if (!plow) {
        if (!sn.plow || !fp || !sn.floor) return;
        if (frame % 8 === 0) { let sum = 0; for (let i = 0; i < fp.n; i++) sum += fp.h[i]; fillAvg = sum / (fp.n * Math.max(1, fp.cap)); }
        if (fillAvg >= sn.plowAt / 100 && now - lastPlowEnd > 25000) startPlow();
        return;
      }
      const pl = plow, s = pl.s, d = pl.dir;
      pl.t += dt;
      pl.x += d * pl.v * dt;
      const tip = pl.x + d * pl.len * 0.62, tail = pl.x - d * pl.len * 0.55;
      const bladeH = Math.max((fp ? fp.cap : 40) + 12, 58 * s);
      pl.tip = tip; pl.bladeH = bladeH;
      // odhrnout sníh ze sloupců pod nákladním autem (pluh je sváží před čepel)
      if (fp) {
        const i0 = clamp(Math.floor((Math.min(tip, tail)) / fp.cw), 0, fp.n - 1), i1 = clamp(Math.ceil((Math.max(tip, tail)) / fp.cw), 0, fp.n - 1);
        for (let i = i0; i <= i1; i++) {
          if (fp.h[i] > 0.05) { pl.carry += fp.h[i] * fp.cw; fp.h[i] = 0; }
        }
      }
      // před čepelí roste valec; co se nevejde, odlétá
      const maxCarry = bladeH * bladeH * 1.1;
      if (pl.carry > maxCarry) {
        const ex = pl.carry - maxCarry; pl.carry = maxCarry;
        const n = Math.min(14, Math.ceil(ex / 12));
        for (let k = 0; k < n; k++) spawn(tip + d * rnd(0, 26), H - bladeH * rnd(0.3, 1), d * (pl.v * rnd(0.5, 1.1) + rnd(30, 130)), -rnd(70, 230), rnd(0.5, 1.1), true);
      }
      if (Math.random() < 0.55) spawn(tip + d * rnd(4, 18), H - bladeH * rnd(0.2, 0.9), d * (pl.v * rnd(0.6, 1) + rnd(0, 80)), -rnd(40, 150), rnd(0.5, 1), true);   // vířící poprašek
      // konec: pluh odjel mimo obrazovku → zbytek se vysype a začíná klid
      if ((d > 0 && tail > W + 60) || (d < 0 && tail < -60)) {
        const n = Math.min(40, Math.round(pl.carry / 14));
        for (let k = 0; k < n; k++) spawn(d > 0 ? W - 4 : 4, H - rnd(4, bladeH), d * rnd(60, 220), -rnd(40, 200), rnd(0.5, 1.1), true);
        lastPlowEnd = now; plow = null; fillAvg = 0;
      }
    }
    function drawPlow() {
      if (!plow) return;
      const pl = plow, s = pl.s, d = pl.dir, tone = FX.snow.tone;
      const body = tone === "ink" ? "#f3f1ea" : "#0c0b09", ink = tone === "ink" ? "#0c0b09" : "#f3f1ea";
      const snowFill = tone === "ink" ? "#0c0b09" : tone === "ice" ? "#e4eefb" : "#ffffff";
      const bh = (pl.bladeH || 60 * s) / s;                    // výška čepele v „jednotkách vozidla“
      // valec sněhu před čepelí
      const mh = Math.min(pl.bladeH * 0.98, Math.sqrt(pl.carry) * 1.05);
      if (mh > 2) {
        ctx.save(); ctx.translate(pl.tip, H); ctx.scale(d, 1);
        ctx.beginPath(); ctx.moveTo(0, 2); ctx.lineTo(0, -mh * 0.85);
        ctx.quadraticCurveTo(mh * 0.35, -mh * 1.08, mh * 0.9, -mh * 0.55); ctx.quadraticCurveTo(mh * 1.5, -mh * 0.18, mh * 1.9, 2); ctx.closePath();
        ctx.fillStyle = snowFill; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = "rgba(40,55,80,.34)"; ctx.stroke(); ctx.restore();
      }
      ctx.save(); ctx.translate(pl.x, H); ctx.scale(d * s, s); ctx.lineJoin = "round";
      const halo = (fn) => { ctx.lineWidth = 3; ctx.strokeStyle = "rgba(255,255,255,.65)"; ctx.stroke(); };
      // korba (sypač)
      ctx.beginPath(); ctx.moveTo(-100, -33); ctx.lineTo(-100, -60); ctx.lineTo(-64, -60); ctx.lineTo(-52, -70); ctx.lineTo(4, -70); ctx.lineTo(4, -33); ctx.closePath();
      ctx.fillStyle = body; ctx.fill(); halo();
      ctx.beginPath(); ctx.moveTo(-96, -57); ctx.lineTo(-62, -57); ctx.moveTo(-96, -48); ctx.lineTo(0, -48); ctx.strokeStyle = ink; ctx.globalAlpha = 0.5; ctx.lineWidth = 1.2; ctx.stroke(); ctx.globalAlpha = 1;
      // kabina
      ctx.beginPath(); ctx.moveTo(8, -33); ctx.lineTo(8, -78); ctx.lineTo(54, -78); ctx.lineTo(76, -52); ctx.lineTo(82, -33); ctx.closePath();
      ctx.fillStyle = body; ctx.fill(); halo();
      ctx.beginPath(); ctx.moveTo(18, -72); ctx.lineTo(18, -52); ctx.lineTo(66, -52); ctx.lineTo(51, -72); ctx.closePath(); ctx.fillStyle = ink; ctx.globalAlpha = 0.85; ctx.fill(); ctx.globalAlpha = 1;
      // podvozek
      ctx.fillStyle = body; ctx.fillRect(-100, -34, 186, 9);
      // rám čepele + čepel
      ctx.beginPath(); ctx.moveTo(80, -30); ctx.lineTo(104, -22); ctx.lineTo(104, -14); ctx.lineTo(80, -22); ctx.closePath(); ctx.fillStyle = body; ctx.fill();
      ctx.beginPath(); ctx.moveTo(100, 1); ctx.lineTo(126, -2); ctx.lineTo(132, -bh); ctx.lineTo(106, -bh + 8); ctx.closePath();
      ctx.fillStyle = ink; ctx.fill(); ctx.lineWidth = 2.4; ctx.strokeStyle = body; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(110, -6); ctx.lineTo(113, -bh + 14); ctx.strokeStyle = body; ctx.globalAlpha = 0.35; ctx.lineWidth = 1.4; ctx.stroke(); ctx.globalAlpha = 1;
      // kola
      for (const wx of [-62, -26, 48]) {
        ctx.beginPath(); ctx.arc(wx, -17, 17, 0, 6.2832); ctx.fillStyle = body; ctx.fill(); halo();
        ctx.beginPath(); ctx.arc(wx, -17, 7, 0, 6.2832); ctx.fillStyle = ink; ctx.fill();
        ctx.save(); ctx.translate(wx, -17); ctx.rotate(pl.t * pl.v * d / 17 / s * 0.9); ctx.strokeStyle = body; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(-7, 0); ctx.lineTo(7, 0); ctx.moveTo(0, -7); ctx.lineTo(0, 7); ctx.stroke(); ctx.restore();
      }
      // maják: jediná barva, jantarová; bliká
      const on = Math.floor(pl.t * 5) % 2 === 0;
      ctx.fillStyle = on ? "#ffb000" : "#6b4a00"; ctx.fillRect(24, -86, 22, 8);
      if (on) { const g = ctx.createRadialGradient(35, -84, 2, 35, -84, 38); g.addColorStop(0, "rgba(255,176,0,.75)"); g.addColorStop(1, "rgba(255,176,0,0)"); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(35, -84, 38, 0, 6.2832); ctx.fill(); }
      // světlo
      ctx.fillStyle = "#fff4c2"; ctx.fillRect(78, -48, 6, 8);
      ctx.restore();
    }

    function step(now) {
      if (!cv) return false;
      const t0 = performance.now();
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016; last = now; frame++;
      const sn = FX.snow, t = now * 0.001, k60 = dt * 60;
      if ((!coarse && Q === 1) || frame % (Q < 0.5 ? 3 : 2) === 0) collect(now);   // na telefonu / slabším zařízení čti DOM jen občas
      const baseWind = sn.wind * 0.9;
      const storm = now < stormUntil ? 1 + Math.min(1, (stormUntil - now) / 1500) * 3 : 0;
      gust = Math.sin(t * 0.37) * Math.sin(t * 0.13 + 1.3) * sn.gust * 2.4 + Math.sin(t * 1.9) * sn.gust * 0.35 + storm * (60 + Math.sin(t * 2.3) * 35);
      const wind = baseWind + gust;
      const react = sn.react / 100, R = 70 + react * 120;
      if (P.inside) {
        const rawx = lpx > -9000 ? P.x - lpx : 0, rawy = lpy > -9000 ? P.y - lpy : 0;
        pvx = lerp(pvx, rawx, 0.35); pvy = lerp(pvy, rawy, 0.35); lpx = P.x; lpy = P.y;
      } else { pvx *= 0.8; pvy *= 0.8; lpx = lpy = -9999; }
      const pspeed = Math.hypot(pvx, pvy);
      // pásy 64 px pro rychlé hledání kolizí
      const bins = new Map();
      for (const sf of surfaces) {
        const p = sf.pile, lo = Math.floor((sf.refY - p.bmax - p.cap - 4) / 64), hi = Math.floor((sf.refY + 4) / 64);
        for (let b = lo; b <= hi; b++) { let a = bins.get(b); if (!a) bins.set(b, a = []); a.push(sf); }
      }
      const pk = sn.pile / 60, sizeK = 0.5 + sn.size / 100;
      for (let i = flakes.length - 1; i >= 0; i--) {
        const f = flakes[i];
        f.life += dt;
        const fall = (38 + 60 * f.z) * (0.8 + sn.amount / 250);
        const tvx = wind * f.z * 0.55 + Math.sin(t * f.fr + f.ph) * (16 + 14 * f.z), tvy = fall + Math.cos(t * f.fr * 0.8 + f.ph) * 8 - sv * 3.2;
        if (!f.ghost) { f.vx += (tvx - f.vx) * 0.035 * k60; f.vy += (tvy - f.vy) * 0.035 * k60; }
        if (P.inside && react > 0) {
          const dx = f.x - P.x, dy = f.y - P.y, d2 = dx * dx + dy * dy;
          if (d2 < R * R) {
            const d = Math.sqrt(d2) || 1, fo = Math.pow(1 - d / R, 2) * react;
            f.vx += (pvx * 26 + (dx / d) * 220) * fo * 0.12 * k60; f.vy += (pvy * 26 + (dy / d) * 220) * fo * 0.12 * k60;
          }
        }
        const py = f.y;
        f.x += f.vx * dt; f.y += f.vy * dt;
        if (f.ghost) { f.vy += 160 * dt; if (f.life > 1.5) flakes.splice(i, 1); continue; }   // rozprášený sníh od pluhu: nic nesype, jen odletí a vyblednou
        if (f.vy > 0 && sn.pile > 0) {
          const y0 = py, y1 = f.y; let best = null, by = Infinity;
          for (let b = Math.floor(Math.min(y0, y1) / 64); b <= Math.floor(Math.max(y0, y1) / 64) + 1; b++) {
            const a = bins.get(b); if (!a) continue;
            for (const sf of a) {
              if (f.x < sf.x0 || f.x >= sf.x1) continue;
              const p = sf.pile, ci = clamp(Math.floor((f.x - sf.x0) / p.cw), 0, p.n - 1);
              if (!p.ok[ci] || p.h[ci] >= p.cap * 0.97) continue;      // plná římsa sníh nepojme → propustí ho níž
              const ey = sf.refY - topOf(p, ci);
              if (y0 <= ey + 0.5 && y1 >= ey - 0.5 && ey < by) { by = ey; best = sf; }
            }
          }
          if (best) {
            const r = (1.2 + f.z * 1.4) * sizeK;
            landed[best.kind] = (landed[best.kind] || 0) + 1;
            addSnow(best, f.x, Math.PI * r * r * 2.4 * (0.5 + pk * 0.7) * (best.kind === "floor" ? 2.2 : 1));
            if (flakes.length > target) flakes.splice(i, 1); else Object.assign(f, newFlake(true));
            continue;
          }
        }
        if (f.y > H + 12 || f.x < -80 || f.x > W + 80) {
          if (flakes.length > target) { flakes.splice(i, 1); continue; }
          Object.assign(f, newFlake(true));
          if (wind > 40 && Math.random() < 0.5) f.x = rnd(-80, W * 0.3);
        }
      }
      while (flakes.length < target) flakes.push(newFlake(true));
      // shrabování: držení tlačítka (nebo rychlé tažení) rozhrabe hromádky
      if (P.inside && sn.play && (P.down || pspeed > 14) && sn.pile > 0) {
        const power = (P.down ? 1 : 0.35) * react, rad = 34 + react * 60;
        let made = 0;
        for (const sf of surfaces) {
          const p = sf.pile; if (sf.refY - p.bmax - p.cap - rad > P.y || sf.refY + rad < P.y) continue;
          const i0 = Math.max(0, Math.floor((P.x - rad - sf.x0) / p.cw)), i1 = Math.min(p.n - 1, Math.ceil((P.x + rad - sf.x0) / p.cw));
          for (let i = i0; i <= i1; i++) {
            const cx = sf.x0 + (i + 0.5) * p.cw, d = Math.abs(cx - P.x); if (d > rad || p.h[i] < 0.4 || !p.ok[i]) continue;
            const take = Math.min(p.h[i], p.h[i] * 0.35 * power + 0.2 * power) * (1 - d / rad);
            p.h[i] -= take;
            if (made < 14 && Math.random() < take * 0.6) { made++; spawn(cx, sf.refY - topOf(p, i), pvx * 18 + rnd(-40, 40), pvy * 12 - rnd(20, 90), rnd(0.5, 1)); }
          }
        }
      }
      plowStep(dt, now);
      draw();
      msAvg = msAvg * 0.96 + (performance.now() - t0) * 0.04;
      return true;
    }

    function draw() {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const tone = FX.snow.tone;
      const fill = tone === "ink" ? "#0c0b09" : tone === "ice" ? "#e4eefb" : "#ffffff";
      const edgeC = tone === "ink" ? "rgba(0,0,0,0)" : "rgba(40,55,80,.34)";
      ctx.fillStyle = fill; ctx.lineWidth = 1; ctx.strokeStyle = edgeC;
      for (const sf of surfaces) {
        const p = sf.pile, n = p.n, h = p.h, b = p.b, ok = p.ok, ref = sf.refY, cw = p.cw, x0 = sf.x0;
        if (ref < -40 || ref - p.bmax > H + 40 && sf.kind !== "floor") continue;
        let any = false; for (let i = 0; i < n; i++) if (h[i] > 0.5) { any = true; break; }
        if (!any) continue;
        const fp = new Path2D(), ep = new Path2D();
        let i = 0;
        while (i < n) {
          if (!ok[i] || h[i] < 0.45) { i++; continue; }
          let j = i; while (j < n && ok[j] && h[j] >= 0.45) j++;
          fp.moveTo(x0 + i * cw, ref - b[i] + 1);
          ep.moveTo(x0 + i * cw, ref - b[i]);
          for (let k = i; k < j; k++) { const yy = ref - b[k] - h[k]; fp.lineTo(x0 + (k + 0.5) * cw, yy); ep.lineTo(x0 + (k + 0.5) * cw, yy); }
          fp.lineTo(x0 + j * cw, ref - b[j - 1] + 1);
          ep.lineTo(x0 + j * cw, ref - b[j - 1]);
          for (let k = j - 1; k >= i; k--) fp.lineTo(x0 + (k + 0.5) * cw, ref - b[k] + 1);
          fp.closePath();
          i = j;
        }
        ctx.fill(fp); ctx.stroke(ep);                  // obrys jen po horním okraji, ne podél písmene
      }
      drawPlow();
      const sk = 0.5 + FX.snow.size / 100;
      for (const f of flakes) {
        const r = (1.4 + f.z * 2.1) * sk;
        ctx.globalAlpha = clamp(0.45 + f.z * 0.4, 0.4, 1) * (f.ghost ? clamp(1.5 - f.life, 0, 1) : 1); ctx.drawImage(sprite, f.x - r * 1.6, f.y - r * 1.6, r * 3.2, r * 3.2);
      }
      ctx.globalAlpha = 1;
    }
    const storm = () => { stormUntil = performance.now() + 6500; for (let i = 0; i < Math.min(120, target); i++) spawn(rnd(-60, W), rnd(-H * 0.2, H * 0.6), rnd(60, 160), rnd(20, 90), rnd(0.5, 1.2)); wake(); };
    const clearAll = () => { gen++; wake(); };
    const plowNow = () => { if (!plow) startPlow(); wake(); };
    const debugFill = (v) => { if (floorPile.p) floorPile.p.h.fill(v); };
    return { setup, teardown, step, active, storm, clearAll, plowNow, debugFill, requant: () => requant(), dbg: () => ({ ms: +msAvg.toFixed(2), Q, plow: !!plow, fill: +fillAvg.toFixed(2), landed, flakes: flakes.length, target, surfaces: surfaces.length, floor: floorPile.p ? Array.from(floorPile.p.h).reduce((a, b) => a + b, 0) : -1, kinds: surfaces.reduce((m, s) => (m[s.kind] = (m[s.kind] || 0) + 1, m), {}), withSnow: surfaces.filter((s) => s.pile.h.some((v) => v > 0.25)).length }) };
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
    text.setup(); cursor.setup(); glass(); grain.setup(); floats.setup(); snow.setup(); magnet.release();
    wake();
  }
  const boot = () => apply(BAKED, GEAR);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
  // názvy shootů ve WORK vznikají až po načtení manifestu — zachytí je MutationObserver; pro jistotu ještě jednou
  window.addEventListener("load", () => setTimeout(() => { text.setup(); wake(); }, 600));

  window.__fx = { apply, get: () => FX, snow: () => snow.dbg(), cmd: (c) => { if (c === "storm") snow.storm(); else if (c === "clear") snow.clearAll(); else if (c === "plow") snow.plowNow(); else if (c === "fill") snow.debugFill(38); } };
  if (preview) {
    html.classList.add("fx-preview");
    window.addEventListener("message", (e) => {
      if (e.origin !== location.origin || !e.data || e.data.type !== "javy-fx") return;
      apply(e.data.fx, e.data.gear);
    });
    window.addEventListener("message", (e) => {
      if (e.origin === location.origin && e.data && e.data.type === "javy-fx-cmd") window.__fx.cmd(e.data.cmd);
    });
    try { parent.postMessage({ type: "javy-fx-ready" }, location.origin); } catch (er) {}
  }
})();
