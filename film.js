/* ============================================================
   JAVY — STUDIO (v5 — POSTER)
   Squished Arial fit-to-width, scroll cesta (pinned+overlap),
   WORK = natáhlý index + reveal -> filmový pás.
   ============================================================ */

const $ = (s) => document.querySelector(s);
const journey = $("#journey");
const dotsNav = $("#dots");
const crumb = $("#crumb");
const counter = $("#counter");
const back = $("#back");
const stage = $("#stage");
const viewport = $("#viewport");
const reel = $("#reel");
const strip = $("#strip");
const stripBg = $("#stripBg");
const gridBrowse = $("#gridBrowse");
const browseToggle = $("#browseToggle");
let browseMode = "strip";
try { browseMode = localStorage.getItem("javy-browsemode") || "strip"; } catch (er) {}
const groupEl = $("#group");
const groupList = $("#groupList");
const groupReveal = $("#groupReveal");
const gLayers = [$("#gRevA"), $("#gRevB")];
let gLayer = 0, gAccum = 0;
const workIndex = $("#workIndex");
const workReveal = $("#workReveal");
const wrLayers = [$("#wrA"), $("#wrB")];
let wrIdx = 0;
const wpRow = $("#wpRow");
const workH = $("#workH");
const whTrack = $("#whTrack");
const workFilm = $("#workFilm");
let wfActs = [], vHint = null;
let whEls = [], whDist = 0, whTargetX = 0, whCurX = 0, whActive = -1;
let whMeta = [], whBase = 0;   // předpočítané středy panelů (ať se v každém snímku nečte layout)
/* dojezd nezávislý na Hz: `base` je krok při 60 FPS, tady se přepočítá na
   skutečný delta čas — na 120Hz displeji pak animace neběží dvakrát rychleji */
function ease(base, dt) { return 1 - Math.pow(1 - base, dt / 16.667); }

/* ============================================================
   PRUŽINOVÁ FYZIKA (Apple, WWDC 2018 "Designing Fluid Interfaces")
   Vlastní implementace — web bez bundleru, takže se sem knihovna typu
   Motion/Framer nedá přirozeně zapojit skriptem přes CDN a napojit na
   tenhle rAF loop; princip je ale stejný, jen psaný na dvě desítky
   řádků: Apple místo hmotnosti/tuhosti/tlumení nabízí dva srozumitelné
   parametry — `damping` (0–1, 1 = bez přeběhnutí) a `response`
   (kolik sekund pružina potřebuje na dojetí). Pružina je z podstaty
   přerušitelná: kdykoli jí lze změnit cíl i rychlost a pokračuje
   plynule odtud, kde právě je — ne od nuly.
   ============================================================ */
function makeSpring(damping, response) {
  const s = { x: 0, v: 0, target: 0, k: 0, c: 0 };
  s.configure = (d, r) => {
    const omega = (2 * Math.PI) / Math.max(0.01, r);
    s.k = omega * omega;              // tuhost (hmotnost = 1)
    s.c = 2 * d * omega;              // tlumení
  };
  s.step = (dt) => {
    const dtS = Math.min(0.032, dt / 1000);   // pojistka proti skoku po přepnutí tabu
    const a = -s.k * (s.x - s.target) - s.c * s.v;
    s.v += a * dtS; s.x += s.v * dtS;
    return s.x;
  };
  s.configure(damping, response);
  return s;
}
/* Kam by švihnutí doklouzalo samo, kdyby nic nebrzdilo — Applin přesný
   vzorec z ukázkového kódu k WWDC talku (ne učebnicové v²/2a). */
function projectMomentum(velocityPxPerSec, decelerationRate) {
  const rate = decelerationRate || 0.998;
  return (velocityPxPerSec / 1000) * rate / (1 - rate);
}
/* Měkká hranice: čím dál za okraj, tím větší odpor — misto tvrdého
   stopu, který "působí zamrzle" (WWDC terminologie), se to dál hejbe,
   jen čím dál míň. */
function rubberband(overshoot, dimension, constant) {
  const k = constant || 0.55;
  return (overshoot * dimension * k) / (dimension + k * Math.abs(overshoot));
}
const sWork = $("#sWork");
const workMeta = $("#workMeta");
const light = $("#light");
const lightImg = $("#lightImg");
const lightId = $("#lightId");
const lightClose = $("#lightClose");

const pad2 = (n) => String(n).padStart(2, "0");
const clampN = (x, a, b) => Math.max(a, Math.min(b, x));

let SETS = [];
let wiEls = [], wiSlots = [], workActive = -1;
let workMode = localStorage.getItem("javy-workmode3") || "C";   // "A" film/overlap · "B" film/magazín · "C" horizontální pás (výchozí)
let SCENES = [], SCENE_NAMES = [], SCENE_INNER = [], SCENE_PARS = [];
let ITEMS = [], FRAMES = [], centers = [];
let targetX = 0, currentX = 0, minX = 0, maxX = 0;
const stripSpring = makeSpring(1, .4);   // Applin hodnoty pro "Move / reposition" (PiP okno)
let vw = window.innerWidth || document.documentElement.clientWidth;
let lightIndex = -1;

/* ---- data ---- */
async function loadData() {
  try {
    const data = await (await fetch("photos/manifest.json", { cache: "no-store" })).json();
    SETS = (data.sets || []).map((s) => {
      if (s.shoots) {
        return { ...s, isGroup: true, shoots: s.shoots.map((sh) => ({ ...sh, credit: s.credit || "", count: (sh.images || []).length })) };
      }
      return { ...s, images: s.images || [], count: (s.images || []).length };
    });
  } catch (e) { console.warn("manifest failed to load", e); SETS = []; }
}

/* ---- přednačtení fotek ----
   preview = obrázek, který se ukáže hned (reveal ve WORK / ve skupině).
   Musí odpovídat indexu v setWorkActive / setGroupActive: min(2, len-1). */
/* střední velikost fotky (1280 px WebP z build.py) — na pás, pozadí a náhledy; plná velikost jen v lightboxu */
const medOf = (u) => (u ? u.replace(/^photos\//, "photos/_m/").replace(/\.[a-z0-9]+$/i, ".webp") : u);
document.addEventListener("error", (e) => {                 // chybí-li střední verze, vezmi plnou (jednou)
  const t = e.target;
  if (t && t.tagName === "IMG" && t.src.includes("/photos/_m/") && !t.dataset.fb) {
    t.dataset.fb = "1"; t.src = t.src.replace("/photos/_m/", "/photos/").replace(/\.webp(\?.*)?$/, ".jpg");
  }
}, true);
function previewURL(imgs) { return imgs && imgs.length ? imgs[Math.min(2, imgs.length - 1)] : null; }
// náhled: cover zvolený v build.py (manifest), jinak fallback na 3. fotku
function coverOf(obj) { return (obj && obj.cover) || previewURL(obj && obj.images) || null; }

function collectPreviewURLs() {
  const out = [];
  SETS.forEach((s) => {
    if (s.isGroup) { const g = coverOf(s); if (g) out.push(g); s.shoots.forEach((sh) => { const u = coverOf(sh); if (u) out.push(u); }); }
    else { const u = coverOf(s); if (u) out.push(u); }
  });
  return [...new Set(out)].map(medOf);
}

function collectAllURLs() {
  const out = [];
  SETS.forEach((s) => {
    if (s.isGroup) s.shoots.forEach((sh) => (sh.images || []).forEach((u) => out.push(u)));
    else (s.images || []).forEach((u) => out.push(u));
  });
  return [...new Set(out)];
}

// přednačte pole URL, hlásí průběh; resolvne po dojetí (nebo po timeoutu)
function preloadImages(urls, onProgress, maxMs) {
  return new Promise((resolve) => {
    const total = urls.length;
    if (!total) { onProgress && onProgress(1, 0); resolve(); return; }
    let loaded = 0, finished = false;
    const finish = () => { if (finished) return; finished = true; resolve(); };
    const done = () => { loaded++; onProgress && onProgress(loaded, total); if (loaded >= total) finish(); };
    urls.forEach((u) => { const img = new Image(); img.onload = done; img.onerror = done; img.src = u; });
    if (maxMs) setTimeout(finish, maxMs);   // pojistka: nikdy nezasekni loader
  });
}

// na pozadí (po loaderu) dohraje zbytek fotek po dávkách, ať se neucpe síť
function warmInBackground(urls, batch) {
  let i = 0; const n = batch || 6;
  const next = () => {
    if (i >= urls.length) return;
    const slice = urls.slice(i, i + n); i += n;
    let left = slice.length;
    slice.forEach((u) => { const img = new Image(); img.onload = img.onerror = () => { if (--left === 0) setTimeout(next, 120); }; img.src = u; });
  };
  next();
}

// přichystej prvních pár fotek alba (najetí myší / otevření) — ne celé portfolio
const warmed = new Set();
function warmSet(set, n) {
  if (!set || warmed.has(set)) return; warmed.add(set);
  const urls = (set.isGroup ? (set.shoots || []).flatMap((sh) => sh.images || []) : (set.images || [])).slice(0, n || 8);
  warmInBackground(urls.map(medOf), 3);
}

/* ---- fit-to-width (squished/stretched přes šířku) ---- */
function fitText() {
  document.querySelectorAll(".fit, .wi, .wh-name-i, .wf-name-i, .ix-name-i").forEach((el) => {
    const parent = el.parentElement;
    const pw = parent.clientWidth;
    const tw = el.scrollWidth;     // layout šířka (transform ji neovlivní)
    if (tw > 0 && pw > 0) el.style.transform = `scaleX(${(pw / tw).toFixed(4)})`;
  });
}

/* ---- WORK: scrollovatelný index + sticky reveal ---- */
// telefon = jiný layout WORKu (fotky v přirozeném poměru, míň náhledů) — jedno místo pravdy
const PHONE_Q = window.matchMedia("(max-width: 720px)");
const isPhone = () => PHONE_Q.matches;
/* ============================================================
   LAYOUTY BĚHU FOTEK POD HEREM (přepínač L)
   „pics" = kolik fotek celkem (1. je hero), zbytek se skládá pod něj.
   Kolážové layouty se NEOŘEZÁVAJÍ: velikost se počítá z poměru stran
   (viz sizeCollagePh), překryv dělá záporný horní okraj a scroll je
   zase rozjíždí od sebe (rychlost `sp`), zaostřená fotka jde navrch.
   w = zlomek šířky sloupce (odtud se velikost počítá — jinak portréty
   vyjdou úzké), maxH = strop výšky ve zlomku okna, ov = překryv ve zlomku
   okna, x = 0 vlevo … 1 vpravo v rámci volného místa, sp = rychlost odjezdu.
   ============================================================ */
const LAYOUTS = {
  S: {                       // klidný sloupec, žádný překryv (původní chování)
    name: "SLOUPEC", kind: "column", pics: { phone: 2, desk: 5 },
  },
  K: {                       // koláž: fotky bloudí do stran a nesymetricky se překrývají
    name: "COLLAGE", kind: "collage", pics: { phone: 4, desk: 5 },
    ph: (rnd, k, phone) => ({
      w:    (phone ? 0.62 : 0.34) + rnd(0) * (phone ? 0.26 : 0.20),
      maxH: phone ? 0.60 : 0.86,
      // bloudění místo střídání krajů: sousední fotky jsou blízko sebe → reálně se překryjí
      x:    0.5 + 0.5 * Math.sin(k * 2.3 + rnd(1) * 6.28),
      ov:   k === 0 ? 0 : (phone ? 0.06 : 0.20) + rnd(2) * (phone ? 0.08 : 0.16),
      sp:   (k % 2 ? 1 : -1) * ((phone ? 14 : 22) + rnd(3) * (phone ? 12 : 20)),
    }),
  },
  /* INDEX — hlavní směr (syntéza referencí, co se Stepanovi líbí):
     · calvinpausania.com → tmavá plocha, velký vzduch, jednotné neořezané dlaždice
     · bus.group          → jeden projekt = jeden pás přes celou šířku, jméno u něj pořád
     · wvh.global         → pevné rozostřené pozadí, které se mění podle aktivního projektu
     Rytmus je dvoudobý (sudý akt = dlaždice vpravo, lichý vlevo), takže z toho
     jde přečíst pravidlo. Jméno leží PŘES fotku (mix-blend difference) — ten
     překryv s názvy projektů je to, co ze současné verze funguje. */
  B: {
    name: "INDEX", kind: "index", pics: { phone: 3, desk: 4 },
    /* hlavní fotka nese obrazovku (84 % výšky), dvě doprovodné drží shluk
       pohromadě, aby kolem nezůstávala mrtvá plocha. Vše ve zlomcích okna
       / šířky sloupce; velikost se počítá z poměru stran, takže bez ořezu. */
    tile: {
      main: { h: { phone: 0.62, desk: 0.84 }, maxW: { phone: 0.94, desk: 0.62 } },
      sub:  { h: { phone: 0.26, desk: 0.40 }, maxW: { phone: 0.44, desk: 0.17 } },
      /* fotka NALEŽATO by při stejné šířce vyšla nízká a nad ní by zůstalo
         prázdno — dostane proto víc šířky a jen jednu doprovodnou.
         Kompozici tak určuje orientace snímku, ne náhoda. */
      wide: { main: { maxW: { phone: 0.98, desk: 0.84 } }, sub: { maxW: { phone: 0.4, desk: 0.15 } } },
    },
  },
  /* MŘÍŽKA — pozice fotky NEplyne z náhody, ale z pevného sazebního rytmu:
     12sloupcová osnova (na telefonu 6) a opakující se sekvence šesti slotů.
     Překryv je jen na určených švech (záporný okraj u slotů 2 a 5), takže je
     záměrný a pokaždé stejný. Na šířku slotu má vliv orientace fotky:
     naležato dostane o 2 sloupce víc, nastojato o 1 míň — logika z obsahu.
     Pohyb: fotka se odkrývá setřením (clip-path) + sloupce jedou různě rychle. */
  G: {
    name: "GRID", kind: "grid", pics: { phone: 5, desk: 7 },
    slots: [
      { c: 1,  n: 7, ov:  0.00, sp: -16 },
      { c: 8,  n: 5, ov: -0.10, sp:  26 },   // ov < 0 = odsazení dolů (vzduch)
      { c: 4,  n: 7, ov:  0.07, sp: -22 },   // ov > 0 = překryv na švu
      { c: 1,  n: 5, ov:  0.02, sp:  18 },
      { c: 7,  n: 6, ov: -0.08, sp: -26 },
      { c: 3,  n: 7, ov:  0.06, sp:  20 },
    ],
  },
  /* KONTAKT — světelný stůl: hustá kontaktní kopie (masonry sloupce, žádný
     ořez) a přes ni „lupa" ve středu obrazovky. Co projede středem, to se
     zvětší, vybarví a jde navrch — takže je aktivní fotka vždycky celá vidět
     a zbytek drží plochu jako archiv. Pohyb dělá scroll, ne náhoda. */
  C: {
    name: "KONTAKT", kind: "sheet", pics: { phone: 13, desk: 25 },
    lens: { band: 0.17, scale: 0.42 },   // band = půlka výšky lupy (zlomek okna), scale = max zvětšení
  },
  /* ARCHIV — podle lokasasmita.com/work:
     páteří stránky je sloupec OBŘÍCH ČÍSEL (01…10), vedle nich sloupec malých
     náhledů, a vpravo STÁLÁ legenda všech projektů (aktivní se rozsvítí) +
     velký živý náhled, který se překlápí podle toho, kde jsi. */
  R: { name: "ARCHIV", kind: "archive", pics: { phone: 5, desk: 7 } },
  /* MAKRO — podle ghuynguyen.vercel.app:
     černo, drobná typografie po rozích (souřadnice, závorkové popisky),
     obří číslo shootu vzadu, jméno po písmenech, opakující se textový pás
     a hlavně: fotka najíždí jako EXTRÉMNÍ MAKRO a scrollem se odzoomuje. */
  M: { name: "MAKRO", kind: "macro", pics: { phone: 3, desk: 4 },
       zoom: { phone: 2.2, desk: 3.1 } },
};
const LAYOUT_ORDER = ["B", "S", "K"];   // G a C zůstávají v kódu, ale mimo cyklus (jen přes ?wl=)
/* ============================================================
   VERZE PORTFOLIA — co přepíná beta menu vlevo dole (a ?v=v3 v URL).
   Verze = kombinace režimu WORKu (A film / C vodorovný pás) a layoutu.
   Nic se nemaže: staré návrhy zůstávají dostupné pro srovnání.
   ============================================================ */
const VERSIONS = [
  { id: "v1", name: "INDEX",  mode: "A", layout: "B", note: "dark gallery, name over the photo" },
  { id: "v2", name: "ARCHIV", mode: "A", layout: "R", note: "numbered index + live preview" },
  { id: "v3", name: "MAKRO",  mode: "A", layout: "M", note: "black, macro zoom-out, text bands" },
  { id: "v4", name: "FILM",   mode: "A", layout: "S", note: "original vertical film" },
  { id: "v5", name: "COLLAGE",  mode: "A", layout: "K", note: "overlapping collage" },
  { id: "v6", name: "GRID", mode: "A", layout: "G", note: "12-column grid" },
  { id: "v7", name: "KONTAKT",mode: "A", layout: "C", note: "contact sheet with loupe" },
  { id: "v8", name: "STRIP",    mode: "C", layout: "S", note: "horizontal album strip (oldest)" },
];
function versionOf(mode, layout) {
  const v = VERSIONS.find((x) => x.mode === mode && x.layout === layout);
  return v ? v.id : "";
}
const URLQ = new URLSearchParams(location.search);
const URLV = VERSIONS.find((v) => v.id === URLQ.get("v"));
let wfLayout = URLV ? URLV.layout
             : LAYOUTS[new URLSearchParams(location.search).get("wl")] ? new URLSearchParams(location.search).get("wl")
             : (LAYOUTS[localStorage.getItem("javy-wflayout3")] ? localStorage.getItem("javy-wflayout3") : "S");
if (URLV) workMode = URLV.mode;   // ?v=… přebíjí i uložený režim WORKu
// stabilní pseudonáhoda: stejný akt + stejná fotka = vždy stejné rozložení (nepřeskakuje mezi rendery)
function seeded(a, k) {
  return (s) => { const x = Math.sin((a + 1) * 12.9898 + (k + 1) * 78.233 + (s + 1) * 37.719) * 43758.5453; return x - Math.floor(x); };
}
// fotky setu (u skupiny ber první shoot) + rovnoměrný výběr n snímků napříč shootem
function imagesOf(set) { return set.images || (set.shoots && set.shoots[0] && set.shoots[0].images) || []; }
function sampleImages(imgs, n) {
  if (imgs.length <= n) return imgs.slice();
  const out = [];
  for (let i = 0; i < n; i++) out.push(imgs[Math.round((i * (imgs.length - 1)) / (n - 1))]);
  return out;
}

function renderWorkIndex() {
  workIndex.innerHTML = ""; wiEls = []; wiSlots = [];
  SETS.forEach((set, i) => {
    const slot = document.createElement("div"); slot.className = "wi-slot";
    const w = document.createElement("div"); w.className = "wi"; w.textContent = set.title; w.dataset.i = i;
    w.addEventListener("mouseenter", () => setWorkActive(i));
    w.addEventListener("click", () => openShoot(i));
    slot.appendChild(w);
    // náhledy se sem kdysi vešly, ale .work-list je v CSS natrvalo display:none
    // → stahovalo se 55 fotek pro rozložení, které nikdo nikdy neuvidí
    workIndex.appendChild(slot); wiEls.push(w); wiSlots.push(slot);
  });
  workMeta.textContent = `${SETS.length} SETS · ${SETS.reduce((n, s) => n + (s.count || imagesOf(s).length), 0)} SHOTS`;
  renderWorkH();
  layoutWork();
}
/* ---- WORK vodorovně: alba jako panely, svislý scroll je posouvá do strany ---- */
function renderWorkH() {
  whTrack.innerHTML = ""; whEls = [];
  SETS.forEach((set, i) => {
    const imgs = imagesOf(set);
    const it = document.createElement("div"); it.className = "wh-item";
    const shots = set.count || imgs.length;
    it.innerHTML =
      `<div class="wh-frame"><img class="wh-ph" alt="" decoding="async" src="${medOf(coverOf(set) || imgs[0] || "")}"></div>` +
      `<div class="wh-name"><span class="wh-name-i">${set.title}</span></div>` +
      `<div class="wh-meta"><span>${pad2(i + 1)} / ${pad2(SETS.length)}</span><span>${shots} SHOTS${set.isGroup ? " · GROUP" : ""}</span></div>`;
    it.addEventListener("click", () => openShoot(i));
    it.addEventListener("pointerenter", () => warmSet(set), { once: true });
    whTrack.appendChild(it); whEls.push(it);
    // šířka panelu = poměr stran fotky × výška → fotka celá, nic oříznutého
    const img = it.querySelector(".wh-ph");
    const applyW = () => { sizeWhItem(it, img); layoutWork(); fitText(); };
    img.addEventListener("load", applyW);
    if (img.complete && img.naturalWidth) applyW();
  });
}
/* výška fotky v pásu = jediný zdroj pravdy je CSS proměnná --stripF
   (desktop .66, telefon míň) — dřív byla hodnota na dvou místech a rozjížděla se */
function stripF() {
  const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--stripF"));
  return (isFinite(v) && v > 0) ? v : 0.66;
}
function sizeWhItem(it, img) {
  const vh = window.innerHeight || 860, vw = window.innerWidth || 1280;
  const a = (img.naturalWidth && img.naturalHeight) ? img.naturalWidth / img.naturalHeight : 0.72;
  let h = stripF() * vh;
  const maxW = 0.92 * vw;          // fotka naležato se nesmí vejít mimo obrazovku (na telefonu byla širší)
  if (h * a > maxW) h = maxW / a;
  it.style.width = Math.round(h * a) + "px";
  img.style.height = Math.round(h) + "px";   // výška inline, ať `cover` nikdy neořízne
}
function layoutWork() {
  if (workMode !== "C") { sWork.style.height = "auto"; return; }   // film módy: výška z obsahu
  // svislá dráha = kolik je potřeba nascrollovat, aby pás projel celý do strany
  const vw = window.innerWidth || 1280;
  whEls.forEach((it) => sizeWhItem(it, it.querySelector(".wh-ph")));   // přepočet šířek (i po resize)
  // okraje tak, aby první i poslední panel mohly dojet přesně na střed
  if (whEls.length) {
    whTrack.style.paddingLeft = Math.max(0, vw / 2 - whEls[0].offsetWidth / 2) + "px";
    whTrack.style.paddingRight = Math.max(0, vw / 2 - whEls[whEls.length - 1].offsetWidth / 2) + "px";
  }
  whDist = Math.max(0, whTrack.scrollWidth - vw);
  sWork.style.height = (window.innerHeight + whDist) + "px";
  cacheWhMeta();
  paintStrip();
}
// mapuje pozici sekce ve svislém scrollu na posun pásu do strany (1:1, bez driftu)
function updateWorkH(vh) {
  if (!whEls.length) return;
  const r = sWork.getBoundingClientRect();
  const p = whDist > 0 ? clampN(-r.top / whDist, 0, 1) : 0;
  whTargetX = -p * whDist;
}
// středy panelů se změří jednou po přeskládání, ne v každém snímku
function cacheWhMeta() {
  if (!whEls.length) { whMeta = []; return; }
  whBase = whTrack.getBoundingClientRect().left - whCurX;
  whMeta = whEls.map((el) => ({ el, frame: el.firstElementChild, c: el.offsetLeft + el.offsetWidth / 2 }));
}
/* jeden průchod: hloubka panelů + určení aktivního. Čte se jen z cache,
   takže se v animaci nevynucuje přepočet layoutu (to dělalo sekání na mobilu). */
function paintStrip() {
  if (!whMeta.length) return;
  const cx = (window.innerWidth || 1280) / 2;
  let best = -1, bd = Infinity;
  for (let i = 0; i < whMeta.length; i++) {
    const m = whMeta[i];
    const center = whBase + whCurX + m.c;
    const d = Math.abs(center - cx);
    if (d < bd) { bd = d; best = i; }
    const n = clampN((center - cx) / cx, -1.4, 1.4);
    const t = Math.min(Math.abs(n), 1);
    const e = t * t * (3 - 2 * t);                     // smoothstep – měkký náběh
    if (m.frame) m.frame.style.transform = `scale(${(1.10 - e * 0.28).toFixed(3)})`;
  }
  if (best >= 0 && best !== whActive) {
    whActive = best;
    for (let i = 0; i < whMeta.length; i++) whMeta[i].el.classList.toggle("active", i === best);
    const pinned = sWork.getBoundingClientRect().top <= 1;
    if (pinned && stage.hidden && groupEl.hidden) crumb.textContent = `WORK / ${SETS[best].title.toUpperCase()}`;
  }
}
// aktivní = panel nejblíž středu obrazovky (počítá se i během dojíždění)
function updateWhActive() {
  const cx = (window.innerWidth || 1280) / 2;
  let best = -1, bd = Infinity;
  whEls.forEach((el, k) => {
    const b = el.getBoundingClientRect();
    const d = Math.abs(b.left + b.width / 2 - cx);
    if (d < bd) { bd = d; best = k; }
  });
  if (best >= 0 && best !== whActive) {
    whActive = best;
    whEls.forEach((el, k) => el.classList.toggle("active", k === best));
    // crumb přepiš jen když je WORK reálně na obraze (připnutý nahoře), ne na intru
    const pinned = sWork.getBoundingClientRect().top <= 1;
    if (pinned && stage.hidden && groupEl.hidden) crumb.textContent = `WORK / ${SETS[best].title.toUpperCase()}`;
  }
}
// hloubka: panel u středu velký, ke krajům menší; fotka uvnitř rámu parallaxuje
function applyPanelDepth() {
  const cx = (window.innerWidth || 1280) / 2;
  whEls.forEach((el) => {
    const b = el.getBoundingClientRect();
    const d = clampN((b.left + b.width / 2 - cx) / cx, -1.4, 1.4);  // -1 vlevo … +1 vpravo
    const t = Math.min(Math.abs(d), 1);
    const e = t * t * (3 - 2 * t);                    // smoothstep – měkký náběh
    const frame = el.firstElementChild;               // .wh-frame: střed velký (1.14), kraje malé (0.82)
    if (frame) frame.style.transform = `scale(${(1.10 - e * 0.28).toFixed(3)})`;   // menší zvětšení, ať se vyšší fotka vejde
  });
}
function stepWorkH(dt) {
  if (workMode !== "C" || !whEls.length) return;
  if (whCurX === whTargetX) { if (whActive < 0) paintStrip(); return; }
  whCurX += (whTargetX - whCurX) * ease(0.16, dt);
  if (Math.abs(whTargetX - whCurX) < 0.2) whCurX = whTargetX;
  whTrack.style.transform = `translate3d(${whCurX.toFixed(2)}px,0,0)`;
  paintStrip();
}
const arCache = {};
let revealAR = 0;   // poměr stran (š/v) aktivní fotky; 0 = zatím neznámé → panuj svisle
// plynulý doběh náhledové fotky (setrvačnost místo lineárního 1:1 sledování scrollu)
let revealTargetP = 0.5, revealCurP = 0.5, revealAxisY = true, revealSnap = true;
const REVEAL_EASE = 0.035;   // menší = větší odpor/pomalejší doběh
function setRevealImage(url) {
  if (!url) { revealAR = 0; return; }
  if (arCache[url]) { revealAR = arCache[url]; return; }
  revealAR = 0;
  const im = new Image();
  im.onload = () => { if (im.naturalHeight) { arCache[url] = im.naturalWidth / im.naturalHeight; revealAR = arCache[url]; } };
  im.src = url;
}
function setWorkActive(i) {
  if (i === workActive) return;
  workActive = i;
  const set = SETS[i];
  const cover = coverOf(set) || coverOf(set.shoots && set.shoots[0]) || "";
  setRevealImage(medOf(cover));
  // crossfade: novou fotku dej na druhou vrstvu a prolni (žádný tvrdý blik)
  wrIdx = 1 - wrIdx;
  const topL = wrLayers[wrIdx], otherL = wrLayers[1 - wrIdx];
  topL.style.backgroundImage = `url("${medOf(cover)}")`;
  topL.classList.add("on"); otherL.classList.remove("on");
  workReveal.classList.add("on");
  revealSnap = true;   // pozici nové vrstvy nastav rovnou (fade ji odhalí až pak)
  wiEls.forEach((w, k) => w.classList.toggle("active", k === i));
  if (stage.hidden) crumb.textContent = `WORK / ${set.title.toUpperCase()}`;
}
// spočítej CÍLOVOU pozici projetí; samotný pohyb dojíždí plynule v step() (setrvačnost)
function panReveal(wr, vh) {
  let pitch = wr.height * 2;
  if (wiEls.length > 1) {
    const a = wiEls[0].getBoundingClientRect(), b = wiEls[1].getBoundingClientRect();
    const pp = Math.abs(b.top - a.top);
    if (pp > 4) pitch = pp;
  }
  const offset = (wr.top + wr.height / 2) - vh / 2;   // + pod středem, − nad středem
  let p = 0.5 - offset / pitch;                        // vstup zdola → 0 (vršek), střed → .5, odchod nahoru → 1 (spodek)
  p = Math.max(0, Math.min(1, p));
  revealTargetP = 0.08 + 0.84 * p;                     // mírně zúžený rozsah = klidnější, nenaráží na kraj
  const cr = workReveal.getBoundingClientRect();
  const contAR = cr.height ? cr.width / cr.height : 1;
  revealAxisY = !revealAR || revealAR < contAR;         // fotka užší než rám → přebývá výška → svisle
}
/* ============================================================
   WORK — SCROLL FILM (přepínač V)
   Každý shoot = akt ve svislém scrollu: hero full-bleed + jméno přes,
   pak editorial běh fotek. Parallax (typ vs obraz jinou rychlostí) + reveal.
   ============================================================ */
let wfPhone = null;    // pro jakou šířku je film aktuálně vyrenderovaný
let cPhs = [];         // koláž: {el, img, act, w, maxH, x, ov, sp}
let gActs = [];        // mřížka po aktech: {act, items:[{el, img, slot}]}
let sActs = [];        // kontaktní kopie po aktech: {act, items:[el]}
let ixActs = [], ixBackLayers = [], ixBackI = -1, ixActive = -1, ixRail = [];   // INDEX
let arActs = [], arNames = [], arPrevLayers = [], arPrevI = -1, arActive = -1;   // ARCHIV
let mkActs = [];   // MAKRO
let wfBuilt = false;          // filmové rozložení je za beta přepínačem — stavíme ho až je potřeba
function renderWorkFilm() {
  wfBuilt = true;
  if (!workFilm) return;
  wfPhone = isPhone();
  const L = LAYOUTS[wfLayout] || LAYOUTS.K;
  workFilm.innerHTML = ""; wfActs = []; cPhs = []; gActs = []; sActs = []; ixActs = []; ixBackLayers = [];
  arActs = []; arNames = []; arPrevLayers = []; mkActs = []; ixRail = [];
  SETS.forEach((set, i) => {
    const imgs = imagesOf(set);
    const pics = sampleImages(imgs, wfPhone ? L.pics.phone : L.pics.desk);
    const hero = pics[0] || coverOf(set) || "";
    const r = pics.slice(1);
    const shots = set.count || imgs.length;
    const act = document.createElement("section"); act.className = "act";
    let run = "";
    if (L.kind === "collage") {
      run = r.map((src, k) => `<div class="wf-ph cph" style="z-index:${k + 1}"><img alt="" decoding="async" src="${src}"></div>`).join("");
    } else if (L.kind === "grid") {
      run = r.map((src, k) => {
        const sl = L.slots[k % L.slots.length];
        return `<div class="wf-ph gph" style="grid-column:${sl.c} / span ${sl.n}"><img alt="" decoding="async" loading="lazy" src="${src}"></div>`;
      }).join("");
    } else if (L.kind === "sheet") {
      run = r.map((src) => `<div class="wf-ph sph"><img alt="" decoding="async" loading="lazy" src="${src}"></div>`).join("");
    } else if (L.kind === "archive") {
      run =
        `<div class="ar-row">` +
          `<div class="ar-head"><div class="ar-num">${pad2(i + 1)}</div><div class="ar-title">${set.title}</div></div>` +
          `<div class="ar-thumbs">` +
            r.map((src) => `<figure class="wf-ph ar-th"><img alt="" decoding="async" loading="lazy" src="${src}"></figure>`).join("") +
          `</div>` +
        `</div>`;
    } else if (L.kind === "macro") {
      const chars = [...set.title.toUpperCase()].map((ch, k) =>
        `<span style="transition-delay:${k * 34}ms">${ch === " " ? "&nbsp;" : ch}</span>`).join("");
      run =
        `<div class="mk-stage">` +
          `<div class="mk-num">${pad2(i + 1)}</div>` +
          `<div class="wf-ph mk-frame"><img alt="" decoding="async" src="${r[0] || hero}"></div>` +
          `<div class="mk-name">${chars}</div>` +
          `<div class="mk-corner mk-tl">(SHOOT ${pad2(i + 1)})</div>` +
          `<div class="mk-corner mk-tr">(${shots} SHOTS)</div>` +
          `<div class="mk-corner mk-bl">50°05'11" N</div>` +
          `<div class="mk-corner mk-bc">PRAHA · JAVY STUDIO</div>` +
          `<div class="mk-corner mk-br">14°25'17" E</div>` +
        `</div>` +
        `<div class="mk-ribbon"><span>${(" " + set.title.toUpperCase() + " ·").repeat(12)}</span></div>`;
    } else if (L.kind === "index") {
      run =
        `<div class="ix-row">` +
          `<div class="ix-cluster">` +
            `<div class="wf-ph ix-tile"><img alt="" decoding="async" src="${r[0] || hero}"></div>` +
            (r[1] ? `<div class="wf-ph ix-sub ix-sub-a"><img alt="" decoding="async" loading="lazy" src="${r[1]}"></div>` : "") +
            (r[2] ? `<div class="wf-ph ix-sub ix-sub-b"><img alt="" decoding="async" loading="lazy" src="${r[2]}"></div>` : "") +
            `<div class="ix-name"><span class="ix-name-i">${set.title}</span></div>` +
          `</div>` +
          `<div class="ix-meta-line"><span>${pad2(i + 1)} / ${pad2(SETS.length)}</span><span>${shots} SHOTS</span><span>OPEN ↗</span></div>` +
        `</div>`;
    } else {
      if (r[0]) run += `<div class="wf-ph wf-solo reveal"><img alt="" decoding="async" src="${r[0]}"></div>`;
      if (r[1] || r[2]) run += `<div class="wf-row">${r[1] ? `<div class="wf-ph reveal"><img alt="" decoding="async" src="${r[1]}"></div>` : ""}${r[2] ? `<div class="wf-ph reveal"><img alt="" decoding="async" src="${r[2]}"></div>` : ""}</div>`;
      if (r[3]) run += `<div class="wf-ph wf-tail reveal"><img alt="" decoding="async" src="${r[3]}"></div>`;
    }
    const runCls = L.kind === "collage" ? " collage" : L.kind === "grid" ? " grid12" : L.kind === "sheet" ? " sheet"
                 : L.kind === "index" ? " index" : L.kind === "archive" ? " archive" : L.kind === "macro" ? " macro" : "";
    if (L.kind === "index") act.classList.add("ix", i % 2 ? "ix-l" : "ix-r");   // dvoudobý rytmus, ne náhoda
    if (L.kind === "archive") act.classList.add("ar");
    if (L.kind === "macro") act.classList.add("mk");
    const bare = L.kind === "index" || L.kind === "archive" || L.kind === "macro";
    act.innerHTML =
      (bare ? "" : `<figure class="wf-hero reveal"><img alt="" decoding="async" src="${hero}"><figcaption class="wf-name"><span class="wf-name-i">${set.title}</span></figcaption></figure>`) +
      `<div class="wf-run${runCls}">${run}</div>` +
      (L.kind === "macro" || L.kind === "index" ? "" :
        `<div class="wf-meta${bare ? "" : " reveal"}">${pad2(i + 1)} / ${pad2(SETS.length)} · ${shots} SHOTS${set.isGroup ? " · GROUP" : ""} · OPEN ↗</div>`);
    act.querySelectorAll(".wf-hero, .wf-ph, .wf-meta").forEach((el) => el.addEventListener("click", () => openShoot(i)));
    workFilm.appendChild(act); wfActs.push(act);

    if (L.kind === "collage") {
      act.querySelectorAll(".cph").forEach((el, k) => {
        const rec = Object.assign({ el, img: el.querySelector("img"), act }, L.ph(seeded(i, k), k, wfPhone));
        cPhs.push(rec);
        const apply = () => sizeCollagePh(rec);
        rec.img.addEventListener("load", apply);
        if (rec.img.complete && rec.img.naturalWidth) apply();
      });
    } else if (L.kind === "grid") {
      const items = [];
      act.querySelectorAll(".gph").forEach((el, k) => {
        const rec = { el, img: el.querySelector("img"), slot: L.slots[k % L.slots.length] };
        items.push(rec);
        const apply = () => sizeGridPh(rec);
        rec.img.addEventListener("load", apply);
        if (rec.img.complete && rec.img.naturalWidth) apply();
      });
      gActs.push({ act, items });
    } else if (L.kind === "sheet") {
      sActs.push({ act, items: [...act.querySelectorAll(".sph")] });
    } else if (L.kind === "index") {
      const tiles = [...act.querySelectorAll(".ix-tile, .ix-sub")].map((el) => ({
        el, img: el.querySelector("img"), main: el.classList.contains("ix-tile"),
      }));
      const rec = { act, tiles, back: hero };
      tiles.forEach((t) => {
        const apply = () => sizeIndexAct(rec);
        t.img.addEventListener("load", apply);
        if (t.img.complete && t.img.naturalWidth) apply();
      });
      ixActs.push(rec);
    } else if (L.kind === "archive") {
      arActs.push({ act, title: set.title, cover: coverOf(set) || hero, meta: `${shots} SHOTS`,
                    thumbs: [...act.querySelectorAll(".ar-th")] });
    } else if (L.kind === "macro") {
      mkActs.push({ act, frame: act.querySelector(".mk-frame"), name: act.querySelector(".mk-name"),
                    ribbon: act.querySelector(".mk-ribbon span") });
    }
  });
  if (L.kind === "archive") {
    // stálá legenda + velký živý náhled (lokasasmita.com/work)
    const side = document.createElement("aside"); side.className = "ar-side";
    // náhled vedle úzkého sloupce s legendou (dřív byly pod sebou a mezi
    // náhledy vlevo a panelem zůstávalo ~500 px prázdna)
    side.innerHTML =
      `<div class="ar-prev"><img class="ar-prev-l" alt="" decoding="async"><img class="ar-prev-l" alt="" decoding="async"></div>` +
      `<div class="ar-col">` +
        `<ol class="ar-legend">${arActs.map((a, k) => `<li data-k="${k}">${a.title}</li>`).join("")}</ol>` +
        `<div class="ar-note"></div>` +
      `</div>`;
    workFilm.insertBefore(side, workFilm.firstChild);
    arNames = [...side.querySelectorAll(".ar-legend li")];
    arPrevLayers = [...side.querySelectorAll(".ar-prev-l")];
    arPrevI = -1; arActive = -1;
    // najetí na náhled = velký náhled ukáže právě tuhle fotku (jako u reference)
    arActs.forEach((a) => a.thumbs.forEach((t) => {
      t.addEventListener("mouseenter", () => { const im = t.querySelector("img"); if (im) showArchivePreview(im.currentSrc || im.src); });
    }));
  }
  if (L.kind === "index") {
    // páteř sekce: tenká lišta čísel vlevo, aktivní se rozsvítí.
    // (Rozostřené pozadí je pryč — dělalo z plochy tmavou díru.)
    const rail = document.createElement("div"); rail.className = "ix-rail";
    rail.innerHTML = ixActs.map((a, k) => `<button data-k="${k}">${pad2(k + 1)}</button>`).join("");
    workFilm.insertBefore(rail, workFilm.firstChild);
    ixRail = [...rail.querySelectorAll("button")];
    ixRail.forEach((b, k) => b.addEventListener("click", () => {
      const t = ixActs[k].act.getBoundingClientRect().top + journey.scrollTop - 20;
      journey.scrollTo({ top: t, behavior: "smooth" });
    }));
    ixActive = -1;
  }
}
/* dlaždice indexu: neořezaná, velikost z poměru stran (šířka sloupce vs strop výšky) */
/* celý akt se počítá najednou, aby doprovodné fotky věděly, jestli je
   hlavní naležato (jiná kompozice) */
function sizeIndexAct(rec) {
  const L = LAYOUTS[wfLayout]; if (!L || !L.tile) return;
  const cluster = rec.act.querySelector(".ix-cluster"); if (!cluster) return;
  const cs = getComputedStyle(cluster);
  const cw = cluster.clientWidth - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0);
  const vh = window.innerHeight || 860, phone = isPhone();
  if (cw <= 0) return;
  const arOf = (im) => (im.naturalWidth && im.naturalHeight) ? im.naturalWidth / im.naturalHeight : 0.72;
  const mainRec = rec.tiles.find((t) => t.main);
  const wide = mainRec ? arOf(mainRec.img) > 1.1 : false;
  rec.act.classList.toggle("ix-wide", wide);
  rec.tiles.forEach((t) => {
    const base = t.main ? L.tile.main : L.tile.sub;
    const over = wide ? (t.main ? L.tile.wide.main : L.tile.wide.sub) : null;
    const ar = arOf(t.img);
    let h = (phone ? base.h.phone : base.h.desk) * vh;
    const mw = over ? over.maxW : base.maxW;
    const maxW = (phone ? mw.phone : mw.desk) * cw;
    if (h * ar > maxW) h = maxW / ar;            // nevejde se do šířky → zmenši, nikdy neořízni
    t.el.style.width = Math.round(h * ar) + "px";
    t.el.style.height = Math.round(h) + "px";
  });
}
function sizeIndex() { ixActs.forEach(sizeIndexAct); }
/* mřížka: šev (překryv/vzduch) ve zlomku okna + šířka slotu podle orientace fotky */
function sizeGridPh(rec) {
  const vh = window.innerHeight || 860, cols = isPhone() ? 6 : 12;
  const im = rec.img, sl = rec.slot;
  const ar = (im.naturalWidth && im.naturalHeight) ? im.naturalWidth / im.naturalHeight : 0.72;
  let n = isPhone() ? Math.max(3, Math.round(sl.n / 2)) : sl.n;
  let c = isPhone() ? Math.max(1, Math.round((sl.c + 1) / 2)) : sl.c;
  n += ar > 1.15 ? 2 : ar < 0.8 ? -1 : 0;                  // naležato širší, nastojato užší
  n = Math.max(2, Math.min(n, cols));
  if (c + n - 1 > cols) c = Math.max(1, cols - n + 1);
  rec.el.style.gridColumn = `${c} / span ${n}`;
  rec.el.style.marginTop = Math.round(-sl.ov * vh) + "px";
}
function sizeGrid() { gActs.forEach((g) => g.items.forEach(sizeGridPh)); }
/* velikost kolážové fotky: nikdy neořezávat — z poměru stran dopočítej šířku,
   a když se nevejde do sloupce, zmenši výšku (ne ořízni). */
function sizeCollagePh(rec) {
  const par = rec.el.parentElement; if (!par) return;
  // POZOR: clientWidth je včetně paddingu, ale margin-left se počítá od obsahové
  // hrany — bez odečtení paddingu fotky přetečou vpravo a telefon jde do stran.
  const cs = getComputedStyle(par);
  const cw = par.clientWidth - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0);
  const vh = window.innerHeight || 860;
  if (cw <= 0) return;
  const im = rec.img;
  const ar = (im.naturalWidth && im.naturalHeight) ? im.naturalWidth / im.naturalHeight : 0.72;
  let w = rec.w * cw;                       // velikost se řídí šířkou sloupce…
  if (w / ar > rec.maxH * vh) w = rec.maxH * vh * ar;   // …a strop výšky hlídá, ať se vejde do okna
  rec.el.style.width = Math.round(w) + "px";
  rec.el.style.marginLeft = Math.round(rec.x * Math.max(0, cw - w)) + "px";
  rec.el.style.marginTop = rec.ov ? Math.round(-rec.ov * vh) + "px" : "0px";
}
function sizeCollage() { cPhs.forEach(sizeCollagePh); sizeGrid(); sizeIndex(); }
// reveal při vstupu do obrazu + parallax (typ a obraz jedou různou rychlostí)
function updateFilm(vh) {
  if (!workFilm || !wfActs.length) return;
  workFilm.querySelectorAll(".reveal").forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.top < vh * 0.82 && r.bottom > vh * 0.05) el.classList.add("in");
  });
  const phone = isPhone();
  workFilm.querySelectorAll(".wf-hero").forEach((h) => {
    const r = h.getBoundingClientRect();
    const prog = (r.top + r.height / 2 - vh / 2) / vh;   // -1 … +1
    const img = h.querySelector("img"); if (img) img.style.transform = phone ? "" : `translateY(${(prog * -7).toFixed(1)}%)`;
    const name = h.querySelector(".wf-name"); if (name) name.style.transform = `translateY(${(prog * (phone ? -18 : -46)).toFixed(0)}px)`;
  });
  updateCollage(vh);
  updateGrid(vh);
  updateSheet(vh);
  updateIndex(vh);
  updateArchive(vh);
  updateMacro(vh);
}
/* ARCHIV: aktivní = akt nejblíž středu; legenda ho rozsvítí a velký náhled se
   na něj překlopí (crossfade dvou vrstev, ať to neblikne) */
function showArchivePreview(src) {
  if (!arPrevLayers.length || !src) return;
  const next = (arPrevI + 1) % arPrevLayers.length;
  if (arPrevLayers[next].dataset.src === src) return;
  arPrevLayers[next].src = src;
  arPrevLayers[next].dataset.src = src;
  arPrevLayers[next].classList.add("on");
  if (arPrevI >= 0) arPrevLayers[arPrevI].classList.remove("on");
  arPrevI = next;
}
function updateArchive(vh) {
  if (!arActs.length) return;
  let best = -1, bd = Infinity;
  arActs.forEach((a, i) => {
    const r = a.act.getBoundingClientRect();
    if (r.bottom < 0 || r.top > vh) return;
    const d = Math.abs(r.top + r.height / 2 - vh / 2);
    if (d < bd) { bd = d; best = i; }
    a.thumbs.forEach((t, k) => {
      const tr = t.getBoundingClientRect();
      if (tr.top < vh * 0.9 && tr.bottom > 0) t.classList.add("in");
    });
  });
  if (best < 0 || best === arActive) return;
  arActive = best;
  arNames.forEach((n, k) => n.classList.toggle("on", k === best));
  const note = document.querySelector(".ar-note");
  if (note) note.textContent = `${pad2(best + 1)} / ${pad2(arActs.length)} · ${arActs[best].meta}`;
  showArchivePreview(arActs[best].cover);
}
/* MAKRO: fotka přijíždí jako extrémní výřez a scrollem se odzoomuje do celku,
   jméno naskakuje po písmenech, textový pás jede proti pohybu */
function updateMacro(vh) {
  const L = LAYOUTS[wfLayout];
  if (!mkActs.length || !L || L.kind !== "macro") return;
  const zf = isPhone() ? L.zoom.phone : L.zoom.desk;
  for (const a of mkActs) {
    const r = a.act.getBoundingClientRect();
    if (r.bottom < -vh * 0.3 || r.top > vh * 1.3) continue;
    const prog = (r.top + r.height / 2 - vh / 2) / vh;     // +1 pod obrazem … -1 nad
    const img = a.frame && a.frame.firstElementChild;
    if (img) {
      const sc = prog > 0 ? 1 + Math.min(prog, 1) * zf : 1 + prog * 0.06;
      img.style.transform = `scale(${sc.toFixed(3)})`;
    }
    if (a.name) a.name.classList.toggle("on", Math.abs(prog) < 0.42);
    if (a.ribbon) a.ribbon.style.transform = `translateX(${(-prog * 280).toFixed(0)}px)`;
  }
}
/* INDEX: aktivní projekt = ten nejblíž středu obrazovky. Jeho jméno se vyplní
   (z obrysu do plné), dlaždice se nadzvedne a rozostřené pozadí se na něj
   překlopí crossfadem. Dlaždice mezitím jemně parallaxují. */
function updateIndex(vh) {
  if (!ixActs.length) return;
  let best = -1, bd = Infinity;
  ixActs.forEach((a, i) => {
    const r = a.act.getBoundingClientRect();
    if (r.bottom < -vh * 0.4 || r.top > vh * 1.4) { a.act.classList.remove("on"); return; }
    const prog = (r.top + r.height / 2 - vh / 2) / vh;
    a.tiles.forEach((t, k) => { t.el.style.transform = `translateY(${(prog * (k ? 34 : -18)).toFixed(1)}px)`; });
    const d = Math.abs(prog);
    if (d < bd) { bd = d; best = i; }
  });
  if (best < 0 || bd > 0.62) return;
  ixActs.forEach((a, i) => a.act.classList.toggle("on", i === best));
  if (best === ixActive) return;
  ixActive = best;
  ixRail.forEach((b, k) => b.classList.toggle("on", k === best));
}
/* mřížka: setření (clip-path) při vstupu + sloupce jedou různou rychlostí */
function updateGrid(vh) {
  for (const g of gActs) {
    const ar = g.act.getBoundingClientRect();
    if (ar.bottom < -vh * 0.3 || ar.top > vh * 1.3) continue;
    for (const rec of g.items) {
      const r = rec.el.getBoundingClientRect();
      if (r.top < vh * 0.92 && r.bottom > 0) rec.el.classList.add("gin");
      const prog = (r.top + r.height / 2 - vh / 2) / vh;
      rec.el.style.transform = `translateY(${(prog * rec.slot.sp).toFixed(1)}px)`;
    }
  }
}
/* kontaktní kopie: „lupa" ve středu obrazovky — co jí projede, zvětší se,
   vybarví a jde navrch; tím je aktivní fotka vždycky celá vidět */
function updateSheet(vh) {
  const L = LAYOUTS[wfLayout];
  if (!L || L.kind !== "sheet") return;
  const band = L.lens.band * vh, mid = vh / 2;
  let best = null, bd = Infinity;
  for (const sh of sActs) {
    const ar = sh.act.getBoundingClientRect();
    if (ar.bottom < -vh * 0.3 || ar.top > vh * 1.3) {
      for (const el of sh.items) if (el.style.transform) { el.style.transform = ""; el.classList.remove("lit"); }
      continue;
    }
    for (const el of sh.items) {
      const r = el.getBoundingClientRect();
      const d = Math.abs(r.top + r.height / 2 - mid);
      if (d > band) { el.style.transform = ""; el.classList.remove("lit"); continue; }
      const t = 1 - d / band, e = t * t * (3 - 2 * t);      // smoothstep = měkký náběh lupy
      el.style.transform = `scale(${(1 + e * L.lens.scale).toFixed(3)})`;
      el.style.zIndex = String(10 + Math.round(e * 20));
      if (d < bd) { bd = d; best = el; }
    }
  }
  for (const sh of sActs) for (const el of sh.items) el.classList.toggle("lit", el === best);
}
/* koláž: fotky se při scrollu rozjíždějí od sebe (různá rychlost) a ta,
   která je nejblíž středu obrazovky, jde navrch — takže je vždycky celá vidět */
function updateCollage(vh) {
  if (!cPhs.length) return;
  let best = null, bd = Infinity;
  for (const rec of cPhs) {
    const r = rec.el.getBoundingClientRect();
    if (r.bottom < -vh * 0.5 || r.top > vh * 1.5) { rec.el.classList.remove("front", "near"); continue; }
    const prog = (r.top + r.height / 2 - vh / 2) / vh;          // -1 … +1
    rec.el.style.transform = `translateY(${(prog * rec.sp).toFixed(1)}px)`;
    const d = Math.abs(prog);
    rec.el.classList.toggle("near", d < 0.75);
    if (d < bd) { bd = d; best = rec; }
  }
  for (const rec of cPhs) rec.el.classList.toggle("front", rec === best && bd < 0.75);
}
function applyWorkMode() {
  const film = workMode === "A" || workMode === "B";
  if (film && !wfBuilt) renderWorkFilm();      // dostav rozložení, na které se právě přepíná
  document.body.classList.toggle("wf-film", film);
  document.body.classList.toggle("ixpaper", film && wfLayout === "B");  // INDEX = papír jako zbytek webu
  document.body.classList.toggle("mkdark", film && wfLayout === "M");   // MAKRO = úplná čerň
  document.body.classList.toggle("arlight", film && wfLayout === "R");  // ARCHIV = papír
  document.body.classList.toggle("wf-A", workMode === "A");
  document.body.classList.toggle("wf-B", workMode === "B");
  if (film) { sWork.style.height = "auto"; }
  else { layoutWork(); }
  syncBetaMenu();
  fitText();
  requestAnimationFrame ? setTimeout(() => { fitText(); updateJourney(); }, 30) : updateJourney();
}
/* ============================================================
   BETA MENU — nenápadný přepínač verzí vlevo dole.
   Zavřené = jen malý štítek „BETA"; klik/ťuk rozbalí seznam verzí.
   Volba se pamatuje (localStorage) a jde předat i URL (?v=v3).
   ============================================================ */
function betaOn() { return document.body.classList.contains("beta-on"); }
function toggleBeta() {
  document.body.classList.toggle("beta-on");
  const p = document.getElementById("betaPanel");
  if (p && !betaOn()) { p.hidden = true; document.getElementById("beta").classList.remove("open"); }
}
function buildBetaMenu() {
  if (document.getElementById("beta")) return;
  if (new URLSearchParams(location.search).has("beta")) document.body.classList.add("beta-on");
  // trojklik/trojťuk na nápis JAVY v HUD = zapnout/vypnout přepínač (funguje i na telefonu).
  // POZOR: značka ℗ je obsazená — trojklik na ni otevírá bránu do Project Archivu (arc.js).
  const sys = document.querySelector(".hud .sys");
  if (sys) {
    let n = 0, t0 = 0;
    sys.style.cursor = "default";
    sys.addEventListener("click", () => {
      const now = Date.now();
      n = (now - t0 < 700) ? n + 1 : 1; t0 = now;
      if (n >= 3) { n = 0; toggleBeta(); }
    });
  }
  const el = document.createElement("div"); el.className = "beta"; el.id = "beta";
  el.innerHTML =
    `<button class="beta-tag" id="betaTag" aria-expanded="false">BETA <span class="beta-cur" id="betaCur"></span></button>` +
    `<div class="beta-panel" id="betaPanel" hidden>` +
      `<div class="beta-head">PORTFOLIO VERSIONS</div>` +
      `<a class="beta-item beta-link" href="studio/"><b>STUDIO ↗</b><span>new subpage — complete redesign</span></a>` +
      `<div class="beta-head">OLDER VERSIONS OF THIS PAGE</div>` +
      VERSIONS.map((v) => `<button class="beta-item" data-v="${v.id}"><b>${v.name}</b><span>${v.note}</span></button>`).join("") +
      `<div class="beta-foot">L = next layout · V = WORK mode</div>` +
    `</div>`;
  document.body.appendChild(el);
  const tag = el.querySelector("#betaTag"), panel = el.querySelector("#betaPanel");
  tag.addEventListener("click", () => {
    const open = panel.hidden;
    panel.hidden = !open; tag.setAttribute("aria-expanded", String(open));
    el.classList.toggle("open", open);
  });
  el.querySelectorAll(".beta-item").forEach((b) => b.addEventListener("click", () => {
    applyVersion(b.dataset.v); panel.hidden = true; el.classList.remove("open"); tag.setAttribute("aria-expanded", "false");
  }));
  syncBetaMenu();
}
function syncBetaMenu() {
  const cur = versionOf(workMode, wfLayout);
  const curEl = document.getElementById("betaCur");
  const v = VERSIONS.find((x) => x.id === cur);
  if (curEl) curEl.textContent = v ? `· ${v.name}` : "";
  document.querySelectorAll(".beta-item").forEach((b) => b.classList.toggle("on", b.dataset.v === cur));
}
function applyVersion(id) {
  const v = VERSIONS.find((x) => x.id === id); if (!v) return;
  workMode = v.mode; wfLayout = v.layout;
  localStorage.setItem("javy-workmode3", workMode);
  localStorage.setItem("javy-wflayout3", wfLayout);
  renderWorkFilm();
  applyWorkMode();
  const j = journey; if (j) j.scrollTop = Math.max(0, sWork.offsetTop - window.innerHeight * 0.2);
  setTimeout(() => { sizeCollage(); updateJourney(); }, 60);
}
function cycleWorkLayout() {
  const i = LAYOUT_ORDER.indexOf(wfLayout);
  wfLayout = LAYOUT_ORDER[(i + 1) % LAYOUT_ORDER.length];
  localStorage.setItem("javy-wflayout3", wfLayout);
  renderWorkFilm();
  applyWorkMode();
  setTimeout(() => { sizeCollage(); updateFilm(window.innerHeight); }, 40);
}
function cycleWorkMode() {
  workMode = workMode === "A" ? "B" : workMode === "B" ? "C" : "A";
  localStorage.setItem("javy-workmode3", workMode);
  applyWorkMode();
}

// plynulý doběh pozice náhledu (volá se každý tick z step()) — už NEPOUŽITO (nahrazeno filmem)
function stepReveal() {
  return;
  if (journey.hidden || !stage.hidden || !groupEl.hidden) return;
  if (!workReveal.classList.contains("on")) return;
  if (revealSnap) { revealCurP = revealTargetP; revealSnap = false; }
  else revealCurP += (revealTargetP - revealCurP) * REVEAL_EASE;
  const pos = (revealCurP * 100).toFixed(2) + "%";
  wrLayers[wrIdx].style.backgroundPosition = revealAxisY ? `50% ${pos}` : `${pos} 50%`;
}
function updateWorkFocus(vh) {
  const r = sWork.getBoundingClientRect();
  if (r.bottom < vh * 0.15 || r.top > vh * 0.85) return;   // WORK mimo obraz
  let best = -1, bd = Infinity, bestRect = null;
  wiEls.forEach((w, k) => {
    const wr = w.getBoundingClientRect();
    const d = Math.abs((wr.top + wr.height / 2) - vh / 2);
    if (d < bd) { bd = d; best = k; bestRect = wr; }
  });
  if (best >= 0) setWorkActive(best);
}

/* ---- dots ---- */
/* Kam scéna doopravdy patří ve scrollu. POZOR: .scene jsou sticky, takže
   scene.offsetTop vrací pozici, na které zrovna visí, ne tu v layoutu —
   proto se to sčítá z výšek. (Dřív se skákalo na i × výška okna, jenže
   WORK je vysoký přes pět obrazovek, takže tečky mířily úplně jinam.) */
function sceneTop(i) {
  let t = 0;
  for (let k = 0; k < i && k < SCENES.length; k++) t += SCENES[k].offsetHeight;
  return t;
}
function buildDots() {
  SCENES = [...journey.querySelectorAll(".scene")];
  SCENE_NAMES = SCENES.map((s) => s.dataset.name);
  // uzly si zapamatuj — querySelectorAll při každém scrollu byl zbytečný
  SCENE_INNER = SCENES.map((s) => s.querySelector(".scene-inner"));
  SCENE_PARS = SCENES.map((s) => [...s.querySelectorAll(".par")].map((el) => ({
    el, rise: +(el.dataset.rise || 0), exit: +(el.dataset.exit || (+(el.dataset.rise || 0)) * 1.4),
  })));
  dotsNav.innerHTML = "";
  SCENES.forEach((s, i) => {
    const b = document.createElement("button");
    b.dataset.label = s.dataset.name;
    b.addEventListener("click", () => journey.scrollTo({ top: sceneTop(i), behavior: "smooth" }));
    dotsNav.appendChild(b);
  });
}

/* ---- scroll parallax + zoom-cover ---- */
function updateJourney() {
  const vh = journey.clientHeight || 1;
  const rects = SCENES.map((s) => s.getBoundingClientRect());
  let centerIdx = 0;
  for (let i = 0; i < SCENES.length; i++) {
    const scene = SCENES[i];
    const r = rects[i];
    const enterP = i === 0 ? 1 : clampN(1 - r.top / vh, 0, 1);
    const coverP = (i < SCENES.length - 1) ? clampN(1 - rects[i + 1].top / vh, 0, 1) : 0;
    const inner = SCENE_INNER[i];
    if (inner) {
      inner.style.transform = `scale(${(1 - coverP * 0.07).toFixed(4)}) translateY(${(-coverP * 30).toFixed(1)}px)`;
      inner.style.opacity = ((0.32 + 0.68 * enterP) * (1 - coverP * 0.6)).toFixed(3);
    }
    const pars = SCENE_PARS[i] || [];
    for (let k = 0; k < pars.length; k++) {
      const pr = pars[k];
      pr.el.style.transform = `translate3d(0, ${((1 - enterP) * pr.rise - coverP * pr.exit).toFixed(1)}px, 0)`;
    }
    if (r.top <= vh / 2 && r.bottom >= vh / 2) centerIdx = i;
  }
  [...dotsNav.children].forEach((d, i) => d.classList.toggle("on", i === centerIdx));
  if (stage.hidden && SCENES[centerIdx] && SCENES[centerIdx].id !== "sWork")
    crumb.textContent = (SCENE_NAMES[centerIdx] || "35mm").toUpperCase();
  if (workMode === "C") updateWorkH(vh); else updateFilm(vh);
}

/* ---- WORK -> pás ---- */
let currentGroup = null;
let viaDrum = false;      // přišel jsem do shootu z bubnu (ALL)? pak se zpět vrací do něj
let shootIdx = 0;         // který shoot skupiny je právě otevřený
let currentSet = null;   // aktuálně otevřený shoot — ať to ví i applyBrowseMode() při přepnutí
let coverEls = [], gFocus = -1, zoomOutAccum = 0;
let drum = null, itemEls = [], gTargetAngle = 0, gCurrentAngle = 0, gSnapT = 0;
const STEP = 52, DRUMR = "42vh";

function openShoot(idx) {
  const set = SETS[idx];
  if (set.isGroup) {          // skupina: rovnou nejnovější shoot, ostatní jsou v liště dole
    currentGroup = set; viaDrum = false; shootIdx = 0;
    buildStrip(set.shoots[0]); enterStrip();
    return;
  }
  currentGroup = null; viaDrum = false;
  buildStrip(set); enterStrip();
}
function enterStrip() {
  journey.hidden = true; dotsNav.hidden = true; groupEl.hidden = true;
  stage.hidden = false; back.hidden = false; browseToggle.hidden = false;
  applyBrowseMode();
  measure();
  const startX = clamp(vw / 2 - (centers[0] || 0));
  currentX = startX - 720; targetX = startX;
  stripSpring.configure(1, .5); stripSpring.x = currentX; stripSpring.v = 0;   // pružina musí startovat odsud, ne odkud skončila minule
  magnetPending = false; if (snapTimer) { clearTimeout(snapTimer); snapTimer = null; }
  reel.classList.remove("unrolling"); void reel.offsetWidth; reel.classList.add("unrolling");
  setTimeout(() => { measure(); targetX = clamp(vw / 2 - (centers[0] || 0)); }, 140);
  renderShootBar();
}

/* ---- VÝSUVNÝ PANEL "OLDER SHOOTS" ----
   Dole je jen úchyt, popisek a přehled náhledů starších shootů. Chytneš ho a potáhneš
   nahoru — panel jde plynule za prstem přes obrazovku a odkryje mozaiku ostatních
   shootů rozdělenou po letech (žádné rozklikávání, vše je hned vidět; dál se listuje
   svislým scrollem). Pustíš-li ho, doletí do nejbližší polohy podle rychlosti švihnutí.
   Zavře se tažením dolů (i scrollem nahoru na začátku seznamu), klepnutím mimo, Esc,
   nebo výběrem shootu. Nic z toho se nedotýká scrollování pásu/mřížky/WORKu. */
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
function fmtDate(d) {
  if (!d) return "";
  const [y, m, day] = d.split("-");
  return (day ? `${+day} ` : "") + (MONTHS[+m - 1] || m) + " " + y;
}
const ssDim = document.createElement("div"); ssDim.className = "ss-dim";
const sheet = document.createElement("div"); sheet.className = "ss"; sheet.hidden = true;
sheet.setAttribute("role", "region"); sheet.setAttribute("aria-label", "Older shoots");
stage.append(ssDim, sheet);
let ssMax = 0, ssY = 0, ssOpen = false, ssDrag = null, ssSwitchT = 0;
let ssFit = () => {}, ssFitAfter = () => {};
function ssMeasure() { const h = sheet.querySelector(".ss-head"); ssMax = Math.max(0, sheet.offsetHeight - (h ? h.offsetHeight : 46)); }
function ssApply(animate) {
  sheet.style.transition = animate ? "transform .6s cubic-bezier(.16,1,.3,1)" : "none";
  sheet.style.transform = `translate3d(0,${ssY.toFixed(1)}px,0)`;
  const p = ssMax ? 1 - Math.min(1, Math.max(0, ssY / ssMax)) : 0;
  sheet.style.setProperty("--p", p.toFixed(3));              // z toho si dlaždice berou vjezd (stagger)
  ssDim.style.transition = animate ? "opacity .5s ease" : "none";
  ssDim.style.opacity = p.toFixed(3);
  ssDim.style.pointerEvents = p > 0.02 ? "auto" : "none";
  sheet.classList.toggle("open", ssOpen);
}
function ssGo(open, animate = true) { ssOpen = open; ssMeasure(); ssY = open ? 0 : ssMax; ssApply(animate); if (open) ssFitAfter(); }
ssDim.addEventListener("click", () => ssGo(false));
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && ssOpen && !sheet.hidden) { e.stopPropagation(); ssGo(false); }
}, true);
window.addEventListener("resize", () => { if (!sheet.hidden) { ssGo(ssOpen, false); ssFitAfter(); } });

/* tažení — společné pro úchyt (pointer) i seznam na začátku (touch) */
function ssStart(x, y) { ssDrag = { x, y0: y, startY: ssY, active: false, pts: [{ t: performance.now(), y }] }; }
function ssActivate(y) { const d = ssDrag; d.active = true; d.y0 = y; d.startY = ssY; ssMeasure(); sheet.classList.add("drag"); }
function ssPos(y) {
  const d = ssDrag; let v = d.startY + (y - d.y0);
  if (v < 0) v *= 0.25;                                      // za horním krajem povoluje (rubberband)
  if (v > ssMax) v = ssMax + (v - ssMax) * 0.25;
  ssY = v; ssApply(false);
  const now = performance.now();
  d.pts.push({ t: now, y });
  while (d.pts.length > 2 && d.pts[0].t < now - 120) d.pts.shift();
}
function ssRelease() {
  const d = ssDrag; ssDrag = null;
  if (!d || !d.active) return;
  sheet.classList.remove("drag");
  // rychlost jen z posledních ~120 ms PŘED puštěním — když prst chvíli stál, je 0 (žádný falešný švih)
  const now = performance.now();
  const rec = d.pts.filter((q) => now - q.t <= 120);
  const v = rec.length > 1 ? (rec[rec.length - 1].y - rec[0].y) / Math.max(1, rec[rec.length - 1].t - rec[0].t) : 0;   // px/ms, záporné = nahoru
  ssGo(Math.abs(v) > 0.35 ? v < 0 : ssY < ssMax / 2, true);
}

function mkEl(tag, cls, text) { const el = document.createElement(tag); if (cls) el.className = cls; if (text != null) el.textContent = text; return el; }
function coverImg(sh, full) {
  const img = document.createElement("img");
  img.alt = ""; img.loading = "lazy"; img.decoding = "async"; img.draggable = false;
  const cv = coverOf(sh) || (sh.images || [])[0] || "";
  // dlaždice v rozbaleném panelu = plné rozlišení (náhled 720 px by na větších dlaždicích byl rozmazaný);
  // malé náhledy v úchytu stačí WebP. lazy = plné fotky se stáhnou až při rozbalení panelu.
  img.src = cv ? (full ? medOf(cv) : thumbOf(cv)) : "";
  if (!full) img.addEventListener("error", function onErr() { img.removeEventListener("error", onErr); if (cv) img.src = cv; });
  return img;
}
function renderShootBar() {
  const shoots = currentGroup && currentGroup.shoots;
  if (!shoots || shoots.length < 2) { sheet.hidden = true; ssDim.style.opacity = 0; ssDim.style.pointerEvents = "none"; stage.classList.remove("has-shoots"); return; }
  const others = shoots.map((sh, i) => ({ sh, i })).filter((o) => o.i !== shootIdx);
  sheet.innerHTML = "";

  // — úchyt: pilulka + popisek + náhledy (vše na očích, i když je panel zavřený)
  const head = mkEl("div", "ss-head");
  const grip = mkEl("button", "ss-grip"); grip.type = "button";
  grip.setAttribute("aria-label", "Older shoots — pull up");
  grip.addEventListener("click", () => ssGo(!ssOpen));
  const peek = mkEl("span", "ss-peek");
  const stack = mkEl("span", "ss-stack");
  others.slice(0, 4).forEach((o) => stack.appendChild(coverImg(o.sh)));
  const lbl = mkEl("span", "ss-lbl");
  lbl.append(mkEl("b", "", shootIdx === 0 ? "OLDER SHOOTS" : "OTHER SHOOTS"), mkEl("i", "", String(others.length)));
  peek.append(stack, lbl, mkEl("span", "ss-arrow", "↑"));
  grip.append(mkEl("span", "ss-pill"), peek);
  head.appendChild(grip);

  // — obsah: mini WORK — obří natažená jména, ohnisková fotka se za nimi odkryje
  const bgA = mkEl("div", "ss-bg"), bgB = mkEl("div", "ss-bg");
  const body = mkEl("div", "ss-body");
  body.appendChild(mkEl("div", "ss-top", `${currentGroup.title} — ${shoots.length} shoots`));
  const items = [];
  let lastYear = null, n = 0;
  others.forEach((o) => {
    const y = o.sh.date ? o.sh.date.slice(0, 4) : "EARLIER";
    if (y !== lastYear) { body.appendChild(mkEl("div", "ss-yr2", y)); lastYear = y; }
    const w = mkEl("button", "ss-w"); w.type = "button";
    w.style.setProperty("--i", Math.min(n++, 8));
    const meta = mkEl("span", "ss-meta");
    meta.append(mkEl("span", "", (o.i === 0 && o.sh.date ? "NEWEST · " : "") + (fmtDate(o.sh.date) || "UNDATED")), mkEl("span", "", `${pad2(o.sh.count)} PHOTOS`));
    const name = mkEl("span", "ss-name", o.sh.title);
    w.append(meta, name);
    w.addEventListener("click", () => switchShoot(o.i));
    w.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") ssFocus(items.indexOf(rec)); });
    const rec = { el: w, name, sh: o.sh };
    items.push(rec);
    body.appendChild(w);
  });
  // fit-to-width jako ve WORKu: každé jméno se natáhne/stlačí na šířku obsahu
  ssFit = () => {
    const W = body.clientWidth - parseFloat(getComputedStyle(body).paddingLeft) - parseFloat(getComputedStyle(body).paddingRight);
    items.forEach((it) => {
      it.name.style.transform = "none";
      const tw = it.name.offsetWidth;
      if (tw > 0 && W > 0) it.name.style.transform = `scaleX(${Math.max(0.3, Math.min(2.4, W / tw)).toFixed(3)})`;
    });
  };
  let focusI = -1, layer = 0;
  const bgs = [bgA, bgB];
  function ssFocus(i) {
    if (i < 0 || i === focusI || !items[i]) return;
    focusI = i;
    items.forEach((it, k) => it.el.classList.toggle("on", k === i));
    layer = 1 - layer;
    const sh = items[i].sh, cv = coverOf(sh) || (sh.images || [])[0] || "";
    bgs[layer].style.backgroundImage = cv ? `url("${medOf(cv)}")` : "";   // plné rozlišení, ať přes celou plochu není rozmazané
    bgs[layer].classList.add("on"); bgs[1 - layer].classList.remove("on");
  }
  const onScroll = () => {
    const mid = body.getBoundingClientRect().top + body.clientHeight * 0.45;
    let best = 0, bd = Infinity;
    items.forEach((it, k) => { const r = it.el.getBoundingClientRect(); const d = Math.abs(r.top + r.height / 2 - mid); if (d < bd) { bd = d; best = k; } });
    ssFocus(best);
  };
  body.addEventListener("scroll", onScroll, { passive: true });
  ssFitAfter = () => { ssFit(); onScroll(); };
  sheet.append(bgA, bgB, head, body);
  sheet.hidden = false; stage.classList.add("has-shoots");
  ssMeasure(); ssY = ssOpen ? 0 : ssMax; ssApply(false);
  ssFocus(0); ssFitAfter();
  setTimeout(ssFitAfter, 400);                                 // po načtení písma

  // úchyt: svislý pohyb bere panel
  head.addEventListener("pointerdown", (e) => { if (e.button > 0) return; ssStart(e.clientX, e.clientY); ssDrag.x = e.clientX; ssDrag.id = e.pointerId; ssDrag.ox = e.clientX; ssDrag.oy = e.clientY; });
  head.addEventListener("pointermove", (e) => {
    const d = ssDrag; if (!d || e.pointerId !== d.id) return;
    if (!d.active) {
      const dy = e.clientY - d.oy, dx = e.clientX - d.ox;
      if (Math.abs(dy) < 6 || Math.abs(dy) < Math.abs(dx)) return;
      ssActivate(e.clientY);
      try { head.setPointerCapture(e.pointerId); } catch (er) {}
    }
    ssPos(e.clientY);
  });
  head.addEventListener("pointerup", ssRelease);
  head.addEventListener("pointercancel", ssRelease);

  // seznam: tah/scroll dolů na jeho začátku panel zavře (dalším gestem, bez tlačítka)
  body.addEventListener("touchstart", (e) => { if (ssOpen && body.scrollTop <= 0 && e.touches.length === 1) ssStart(e.touches[0].clientX, e.touches[0].clientY); }, { passive: true });
  body.addEventListener("touchmove", (e) => {
    const d = ssDrag; if (!d) return;
    const y = e.touches[0].clientY;
    if (!d.active) { if (body.scrollTop <= 0 && y - d.y0 > 8) ssActivate(y); else return; }
    e.preventDefault(); ssPos(y);
  }, { passive: false });
  body.addEventListener("touchend", ssRelease);
  body.addEventListener("touchcancel", ssRelease);
  let wAcc = 0;
  body.addEventListener("wheel", (e) => {
    if (body.scrollTop <= 0 && e.deltaY < 0) { wAcc += -e.deltaY; if (wAcc > 140) { wAcc = 0; ssGo(false); } } else wAcc = 0;
  }, { passive: true });
}
function switchShoot(i) {
  if (!currentGroup || !currentGroup.shoots[i]) return;
  ssGo(false, true);                                         // nejdřív se panel hezky zasune…
  if (i === shootIdx) return;
  clearTimeout(ssSwitchT);
  ssSwitchT = setTimeout(() => {                             // …a až pak se pod ním vymění shoot
    shootIdx = i;
    buildStrip(currentGroup.shoots[i]); enterStrip();
    gridBrowse.scrollTop = 0;
  }, 300);
}
const crumbOf = (set) => (currentGroup && currentGroup.shoots.includes(set) ? `${currentGroup.title} / ${set.title}` : set.title).toUpperCase();
function backFromStrip() {
  stage.hidden = true; browseToggle.hidden = true; sheet.hidden = true; ssOpen = false; ssDim.style.opacity = 0; ssDim.style.pointerEvents = "none";
  if (currentGroup && viaDrum) openGroup(currentGroup);
  else { currentGroup = null; viaDrum = false; journey.hidden = false; dotsNav.hidden = false; back.hidden = true; updateJourney(); }
}

/* ---- GROUP: výběr shootů = velká slova + reveal (jako WORK) ---- */
function openGroup(set) {
  currentGroup = set;
  journey.hidden = true; dotsNav.hidden = true; stage.hidden = true;
  groupEl.hidden = false; back.hidden = false;
  renderGroupIndex(set.shoots);
  gFocus = -1; gCurrentAngle = 0; gTargetAngle = 0;
  gGo(0);
}
function renderGroupIndex(shoots) {
  groupList.innerHTML = ""; coverEls = []; itemEls = [];
  drum = document.createElement("div");
  drum.className = "drum";
  shoots.forEach((sh, i) => {
    const item = document.createElement("div");
    item.className = "drum-item";
    const w = document.createElement("div");
    w.className = "dw";
    w.textContent = sh.title;
    item.appendChild(w);
    item.addEventListener("click", () => (i === gFocus ? coverZoom(i) : gGo(i)));
    drum.appendChild(item);
    itemEls.push(item);
    coverEls.push(w);
  });
  groupList.appendChild(drum);
  positionDrum();
}
// rozmístí slova po plášti válce (další shoot je vždy níž, „přijede" zdola)
function positionDrum() {
  itemEls.forEach((it, i) => {
    it.style.transform = `translate(-50%, -50%) rotateX(${-i * STEP}deg) translateZ(${DRUMR})`;
  });
}
// otoč buben na daný shoot
function gGo(i) {
  i = Math.max(0, Math.min(coverEls.length - 1, i));
  gTargetAngle = i * STEP;
  setGroupActive(i);
}
function gMove(d) { gGo(gFocus + d); }
function setGroupActive(i) {
  if (!currentGroup || i < 0 || i === gFocus) return;
  gFocus = i;
  const sh = currentGroup.shoots[i];
  // crossfade fotky za textem
  gLayer = 1 - gLayer;
  const top = gLayers[gLayer], other = gLayers[1 - gLayer];
  top.style.backgroundImage = `url("${medOf(coverOf(sh) || "")}")`;
  top.classList.add("on");
  other.classList.remove("on");
  itemEls.forEach((it, k) => it.classList.toggle("active", k === i));
  crumb.textContent = `${currentGroup.title.toUpperCase()} / ${sh.title.toUpperCase()}`;
  counter.textContent = `${pad2(i + 1)} / ${pad2(coverEls.length)}`;
}
// plynulé otáčení válce + hloubka (mizení, rozostření, zmenšení dozadu)
function stepDrum(dt) {
  if (!itemEls.length || !drum) return;
  gCurrentAngle += (gTargetAngle - gCurrentAngle) * ease(0.12, dt);
  drum.style.transform = `rotateX(${gCurrentAngle.toFixed(2)}deg)`;
  itemEls.forEach((it, i) => {
    const c = Math.cos((gCurrentAngle - i * STEP) * Math.PI / 180);
    const cl = Math.max(0, c);
    it.style.opacity = (cl * cl).toFixed(3);
    it.style.filter = `blur(${((1 - cl) * 2.4).toFixed(2)}px)`;
    it.firstChild.style.transform = `scale(${(0.8 + 0.2 * cl).toFixed(3)})`;
  });
  // fotku/crumb přepni podle nejbližšího shootu (i během plynulého scrollu)
  const near = Math.max(0, Math.min(coverEls.length - 1, Math.round(gCurrentAngle / STEP)));
  if (near !== gFocus) setGroupActive(near);
}
function coverZoom(i) {
  if (i < 0 || !currentGroup) return;
  viaDrum = true; shootIdx = i;
  buildStrip(currentGroup.shoots[i]);
  enterStrip();
}
function backFromGroup() {
  groupEl.hidden = true; journey.hidden = false; dotsNav.hidden = false; back.hidden = true; currentGroup = null; updateJourney();
}
// scroll (nahoru/dolů i do strany) přepíná mezi shooty s crossfade
groupEl.addEventListener("wheel", (e) => {
  if (groupEl.hidden) return;
  e.preventDefault();
  const d = (Math.abs(e.deltaY) >= Math.abs(e.deltaX)) ? e.deltaY : e.deltaX;
  const maxA = (coverEls.length - 1) * STEP;
  gTargetAngle = Math.max(0, Math.min(maxA, gTargetAngle + d * 0.32));
  // po zastavení scrollu dojeď na nejbližší shoot
  clearTimeout(gSnapT);
  gSnapT = setTimeout(() => {
    const i = Math.max(0, Math.min(coverEls.length - 1, Math.round(gTargetAngle / STEP)));
    gTargetAngle = i * STEP;
  }, 130);
}, { passive: false });

/* Buben se na dotyku ovládá jen ťukáním na jednotlivé shooty — svislý tah
   je tu volný a slouží stejně jako všude jinde: stáhni to dolů a jsi zpátky
   ve WORKu (na telefonu by nikdo neměl muset trefit šipku zpět). */
(function swipeToDismissGroup() {
  let down = false, sy = 0, dyLast = 0, moved = false;
  groupEl.addEventListener("pointerdown", (e) => {
    if (groupEl.hidden) return;
    down = true; moved = false; sy = e.clientY; dyLast = 0;
  });
  groupEl.addEventListener("pointermove", (e) => {
    if (!down) return;
    const dy = e.clientY - sy;
    if (!moved && dy > 8) moved = true;
    if (!moved) return;
    dyLast = dy;
    const t = Math.min(1, dy / 340);
    groupList.style.cssText = `transition:none; transform:translateY(${dy}px); opacity:${(1 - t * .6).toFixed(3)};`;
  });
  function end() {
    if (!down) return;
    down = false;
    if (moved && dyLast > 130) { groupList.style.cssText = ""; backFromGroup(); return; }
    if (moved) {
      groupList.style.cssText = "transition: transform .32s cubic-bezier(.2,.8,.3,1), opacity .32s ease;";
      requestAnimationFrame(() => (groupList.style.cssText += "transform:none; opacity:1;"));
      setTimeout(() => (groupList.style.cssText = ""), 340);
    }
  }
  groupEl.addEventListener("pointerup", end);
  groupEl.addEventListener("pointercancel", end);
})();

back.addEventListener("click", () => {
  if (!light.hidden) { closeLightTo(currentOriginEl()); return; }
  if (!stage.hidden) { backFromStrip(); return; }
  if (!groupEl.hidden) { backFromGroup(); return; }
});

/* ---- build strip ---- */
function buildStrip(set) {
  currentSet = set;
  if (window.javyTrack) { const g = currentGroup && currentGroup.shoots && currentGroup.shoots.includes(set) ? currentGroup : null; window.javyTrack(`/shoot/${g ? window.javyTrackName(g.title) + "/" : ""}${window.javyTrackName(set.title)}`, `Shoot: ${g ? g.title + " — " : ""}${set.title}`, true); }
  strip.innerHTML = ""; ITEMS = []; FRAMES = [];
  stripBg.textContent = set.title;   // parallax název za fotkami
  // pevně, ne z step()'s "nejbližší fotka" — v mřížce se totiž step() vůbec nespouští
  crumb.textContent = crumbOf(set);
  counter.textContent = `${pad2(set.count)} PHOTOS`;
  for (let i = 0; i < set.count; i++) {
    const f = document.createElement("div");
    f.className = "frame"; f.style.minWidth = "26vh";
    f.innerHTML = `<img decoding="async" ${i < 10 ? "" : 'loading="lazy"'} src="${medOf(set.images[i])}" alt="${set.title} ${pad2(i + 1)}" /><span class="num">${pad2(i + 1)}</span><span class="dot"></span>`;
    strip.appendChild(f);
    const item = { type: "frame", set, i, full: set.images[i], el: f, global: i + 1, total: set.count };
    ITEMS.push(item); FRAMES.push(item);
    const fi = FRAMES.length - 1;
    f.addEventListener("click", () => { if (!dragMoved) openLight(fi, f); });
    f.querySelector("img").addEventListener("load", scheduleMeasure);
  }
  buildGrid(set);
}
/* ============================================================
   MŘÍŽKA — druhý způsob procházení téhož shootu (přepínač v HUD).
   Sdílí ITEMS/FRAMES z buildStrip(), jen navíc vlastní dlaždici
   pro každou fotku — přirozený svislý scroll místo vodorovné pásky,
   žádná fyzika navíc (to už prohlížeč umí sám, zadarmo).
   ============================================================ */
/* malý WebP náhled (generuje build.py do photos/_thumbs/); když chybí, onerror vrátí plnou fotku */
function thumbOf(url) { return url.replace(/^photos\//, "photos/_thumbs/").replace(/\.[a-z0-9]+$/i, ".webp"); }
/* v mřížce na velké obrazovce (dlaždice > 700 fyzických px) střední velikost, na telefonu stačí malý náhled */
function gridSrc(u) {
  const px = (innerWidth <= 720 ? 0.45 : 0.43) * innerWidth * (window.devicePixelRatio || 1);
  return px > 700 ? medOf(u) : thumbOf(u);
}
function buildGrid(set) {
  const inner = document.createElement("div");
  inner.className = "gtiles";
  FRAMES.forEach((item, fi) => {
    const t = document.createElement("figure");
    t.className = "gtile";
    t.innerHTML = `<img decoding="async" loading="lazy" src="${gridSrc(item.full)}" alt="${set.title} ${pad2(item.i + 1)}">`;
    t.firstChild.addEventListener("error", function onErr(e) { e.target.removeEventListener("error", onErr); e.target.src = item.full; });
    t.addEventListener("click", () => openLight(fi, t));
    inner.appendChild(t);
    item.gridEl = t;
  });
  gridBrowse.innerHTML = ""; gridBrowse.appendChild(inner);
}
function applyBrowseMode() {
  const grid = browseMode === "grid";
  viewport.hidden = grid; gridBrowse.hidden = !grid;
  browseToggle.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.mode === browseMode));
  if (currentSet) {
    // v pásu si "· SCROLL →" a "NN/NN" dopočítá step() sám podle polohy;
    // v mřížce step() vůbec neběží, takže hlášku vrátíme na klidový stav
    crumb.textContent = crumbOf(currentSet);
    counter.textContent = `${pad2(currentSet.count)} PHOTOS`;
  }
  if (!grid) setTimeout(measure, 0);   // pás si po návratu musí přeměřit středy fotek
}
browseToggle.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-mode]"); if (!b) return;
  browseMode = b.dataset.mode;
  try { localStorage.setItem("javy-browsemode", browseMode); } catch (er) {}
  applyBrowseMode();
});
let measureQueued = false;
function scheduleMeasure() { if (measureQueued) return; measureQueued = true; setTimeout(() => { measureQueued = false; measure(); }, 30); }
function measure() {
  vw = window.innerWidth || document.documentElement.clientWidth;
  centers = ITEMS.map((it) => it.el.offsetLeft + it.el.offsetWidth / 2);
  maxX = vw / 2 - (centers[0] || 0);
  minX = vw / 2 - (centers[centers.length - 1] || 0);
  if (minX > maxX) minX = maxX;
  targetX = clamp(targetX); currentX = clamp(currentX);
}
function clamp(x) { return Math.max(minX, Math.min(maxX, x)); }

/* jemný snap na nejbližší snímek po zastavení. Pro kolečko (spojitý proud
   drobných kroků bez jediného okamžiku "puštění") dává smysl debounce —
   360 ms ticha od posledního kroku. Po švihnutí prstem ale ŠVIHNUTÍ MÁ
   DOJET SAMO: s Applinou projekcí umí let trvat přes sekundu, a pevných
   360 ms by ho uřízlo v polovině letu a strhlo na nejbližší fotku hned
   po startu — přesně to, co dřív dělalo "rychlé sjetí jede jen o jednu
   fotku". Po švihnutí se místo časovače čeká, až pružina SKUTEČNĚ dojede
   (viz step()), a teprve pak přijde jemné doštelování. */
let snapTimer = null;
function scheduleSnap() { if (snapTimer) clearTimeout(snapTimer); snapTimer = setTimeout(snapToNearest, 360); }
let magnetPending = false;
function armMagnetSnap() { if (snapTimer) { clearTimeout(snapTimer); snapTimer = null; } magnetPending = true; }
function snapToNearest() {
  if (stage.hidden || !ITEMS.length || dragging) return;
  const screenC = vw / 2 - currentX;
  let best = -1, bd = Infinity;
  for (let k = 0; k < centers.length; k++) { const d = Math.abs(centers[k] - screenC); if (d < bd) { bd = d; best = k; } }
  if (best >= 0) { stripSpring.configure(1, .4); targetX = clamp(vw / 2 - centers[best]); }
}

/* ---- strip input ---- */
viewport.addEventListener("wheel", (e) => {
  if (stage.hidden) return;
  e.preventDefault();
  let d = e.deltaY, dx = e.deltaX;
  if (e.deltaMode === 1) { d *= 16; dx *= 16; } else if (e.deltaMode === 2) { d *= window.innerHeight; }
  // ve skupině: scroll nahoru na začátku pásu = zoom zpět na přehled
  if (currentGroup && viaDrum && targetX >= maxX - 1 && d < 0) {
    zoomOutAccum += -d;
    if (zoomOutAccum > 140) { zoomOutAccum = 0; backFromStrip(); }
    return;
  }
  zoomOutAccum = 0;
  targetX = clamp(targetX - (d + dx) * 1.15);
  scheduleSnap();
}, { passive: false });
/* Přímá manipulace (WWDC "touch and content should move together"): během
   tahu se pás lepí na prst 1:1, žádné dobíhání přes ease — za krajem jen
   povoluje čím dál míň (rubberband), místo aby tvrdě narazil. Rychlost
   švihnutí se počítá z OKÉNKA posledních ~120 ms pohybu, ne z jednoho
   posledního pointermove — na mobilu touchmove chodí nepravidelně (často
   řidčeji než mousemove na desktopu), takže poslední událost před puštěním
   prstu měla často jen drobný posun, i když samotné švihnutí bylo rychlé.
   Po puštění dostane pružina tuhle skutečnou rychlost a Applin vzorec
   spočítá, kam by švihnutí doklouzalo samo — ne kam ho odhadem hodí
   fixní násobek. */
let dragging = false, dragStartX = 0, dragStartTarget = 0, dragMoved = false, velSamples = [];
function withGive(x) {                      // 1:1 v mezích, za hranou postupně tuhne
  if (x > maxX) return maxX + rubberband(x - maxX, vw || 1, .55);
  if (x < minX) return minX - rubberband(minX - x, vw || 1, .55);
  return x;
}
/* Na telefonu by nikdy nemělo být jediné cesty ven jen kliknutí na šipku
   zpět — svislý tah dolů (osa, kterou vodorovné listování fotek stejně
   nepoužívá) proužek pustí a vrátí tě, odkud jsi přišel: do WORKu, nebo
   zpátky do bubnu skupiny, pokud jsi přišel odtud (řeší to backFromStrip). */
let dragStartY = 0, dragAxis = null;   // null dokud se nerozhodne, "x" | "dismiss"
const DISMISS_TH = 130;
viewport.addEventListener("pointerdown", (e) => {
  if (stage.hidden) return;
  dragging = true; dragMoved = false; dragAxis = null;
  dragStartX = e.clientX; dragStartY = e.clientY; dragStartTarget = targetX;
  velSamples = [{ t: performance.now(), x: e.clientX }];
  try { viewport.setPointerCapture(e.pointerId); } catch (er) {}
});
viewport.addEventListener("pointermove", (e) => {
  if (!dragging) return;
  const dx = e.clientX - dragStartX, dy = e.clientY - dragStartY;
  if (!dragAxis) {
    if (Math.hypot(dx, dy) < 6) return;
    dragAxis = (dy > 0 && Math.abs(dy) > Math.abs(dx) * 1.15) ? "dismiss" : "x";
  }
  dragMoved = true;                            // ať to bylo tažení do strany nebo dolů — nikdy ne klik
  if (dragAxis === "dismiss") {
    const t = Math.min(1, dy / 340);
    viewport.style.cssText = `transition:none; transform:translateY(${dy}px) scale(${(1 - t * .1).toFixed(3)}); opacity:${(1 - t * .55).toFixed(3)};`;
    return;
  }
  const raw = withGive(dragStartTarget + dx);
  targetX = raw; currentX = raw;             // žádné zpoždění za prstem — spring nastupuje až při puštění
  const now = performance.now();
  velSamples.push({ t: now, x: e.clientX });
  while (velSamples.length > 2 && now - velSamples[0].t > 120) velSamples.shift();
});
function endDrag(e) {
  if (!dragging) return;
  dragging = false;
  if (dragAxis === "dismiss") {
    const dy = e ? e.clientY - dragStartY : 0;
    if (dy > DISMISS_TH) { viewport.style.cssText = ""; backFromStrip(); return; }
    viewport.style.cssText = "transition: transform .32s cubic-bezier(.2,.8,.3,1), opacity .32s ease;";
    requestAnimationFrame(() => (viewport.style.cssText += "transform:none; opacity:1;"));
    setTimeout(() => (viewport.style.cssText = ""), 340);
    return;
  }
  const now = performance.now();
  const recent = velSamples.filter((sp) => now - sp.t < 140);
  let velPxPerSec = 0;
  if (recent.length >= 2) {
    const first = recent[0], last = recent[recent.length - 1];
    const dt = Math.max(1, last.t - first.t);
    velPxPerSec = ((last.x - first.x) / dt) * 1000;
  }
  stripSpring.x = currentX; stripSpring.v = velPxPerSec;   // předání rychlosti — žádný šev mezi tahem a animací
  if (currentX > maxX || currentX < minX) {
    // pustil za hranou — nikam to neletí, jen se to elasticky vrátí na okraj
    stripSpring.configure(.78, .32);
    targetX = clamp(currentX);
  } else {
    const projected = currentX + projectMomentum(velPxPerSec);
    stripSpring.configure(1, .4);            // Applin "Move / reposition"
    targetX = clamp(projected);
  }
  window.__lastDrag = { velPxPerSec, minX, maxX, currentX, targetX };   // ladicí přístup (kalibrace momentum/rubberbandu bez skutečného čekání na hodiny)
  armMagnetSnap();
}
viewport.addEventListener("pointerup", endDrag);
viewport.addEventListener("pointercancel", endDrag);

document.addEventListener("keydown", (e) => {
  const devKeys = light.hidden && stage.hidden && groupEl.hidden;
  if ((e.key === "b" || e.key === "B") && devKeys) { toggleBeta(); return; }
  if ((e.key === "v" || e.key === "V") && devKeys && betaOn()) { cycleWorkMode(); return; }
  if ((e.key === "l" || e.key === "L") && devKeys && betaOn()) { cycleWorkLayout(); return; }
  if (!light.hidden) { if (e.key === "Escape") closeLightTo(currentOriginEl()); else if (e.key === "ArrowRight") stepLight(1); else if (e.key === "ArrowLeft") stepLight(-1); return; }
  if (!groupEl.hidden) {
    if (e.key === "Escape") backFromGroup();
    else if (e.key === "ArrowRight") gMove(1);
    else if (e.key === "ArrowLeft") gMove(-1);
    else if (e.key === "ArrowDown" || e.key === "Enter") coverZoom(gFocus);
    return;
  }
  if (!stage.hidden) {
    const sp = Math.min(window.innerWidth * 0.5, 520);
    if (e.key === "Escape") backFromStrip();
    else if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); targetX = clamp(targetX - sp); }
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); targetX = clamp(targetX + sp); }
  }
});

/* ---- strip render loop ---- */
let curNearest = -1;
function step(dt) {
  stepWorkH(dt);
  if (!groupEl.hidden) { stepDrum(dt); return; }
  if (stage.hidden || !ITEMS.length || browseMode === "grid") return;   // mřížka scrolluje nativně, tohle nepočítá nic navíc
  vw = window.innerWidth || document.documentElement.clientWidth;
  if (!dragging) {                                  // při tahu currentX řídí přímo prst (1:1), sem se nesahá
    stripSpring.target = targetX;
    currentX = stripSpring.step(dt);
    if (Math.abs(targetX - currentX) < .05 && Math.abs(stripSpring.v) < 2) {
      currentX = targetX; stripSpring.x = targetX; stripSpring.v = 0;
      if (magnetPending) { magnetPending = false; snapToNearest(); }   // doštelovat až po SKUTEČNÉM dojetí letu
    }
  }
  reel.style.transform = `translate3d(${currentX}px,0,0)`;
  stripBg.style.transform = `translate(${(currentX * 0.4).toFixed(1)}px, -50%)`;   // type-parallax (pomaleji)
  const screenC = vw / 2 - currentX;
  let nearest = -1, nd = Infinity;
  for (let k = 0; k < ITEMS.length; k++) {
    const dist = Math.abs(centers[k] - screenC);
    if (dist < nd) { nd = dist; nearest = k; }
    if (dist < vw * 0.9) {
      const norm = Math.min(dist / (vw * 0.55), 1);
      ITEMS[k].el.style.transform = `translateY(${norm * 22}px) scale(${1 - norm * 0.16})`;
      ITEMS[k].el.style.opacity = (1 - norm * 0.55).toFixed(3);
    }
  }
  if (nearest !== curNearest && nearest >= 0) {
    curNearest = nearest;
    ITEMS.forEach((it) => it.el.classList.remove("focus"));
    const it = ITEMS[nearest];
    it.el.classList.add("focus");
    clearTimeout(hiTimer); hiTimer = setTimeout(() => upgradeHi(it), 380);   // plné rozlišení jen u fotky, u které se zastavíš
    crumb.textContent = `${crumbOf(it.set)} · SCROLL →`;
    counter.textContent = it.type === "frame" ? `${pad2(it.global)} / ${pad2(it.total)}` : `— ${it.set.type} —`;
  }
}

/* Fotka uprostřed pásu se po chvíli vymění za PLNÉ rozlišení originálu (boční fotky zůstávají ve střední velikosti).
   Přepne se až po načtení, takže se nic neblikne. */
let hiTimer = 0;
function upgradeHi(it) {
  if (!it || it.type !== "frame" || it.hi) return;
  it.hi = true;
  const el = it.el.querySelector("img"); if (!el || !el.src.includes("/photos/_m/")) return;
  const im = new Image(); im.decoding = "async";
  im.onload = () => { if (el.isConnected) el.src = it.full; };
  im.src = it.full;
}

/* ============================================================
   LIGHTBOX — teď s "FLIP": fotka vyroste přesně z dlaždice, na
   kterou jsi klikl (pás nebo mřížka, podle aktivního režimu), a při
   zavření se do stejné dlaždice zase vrátí. Vodorovný tah = další/
   předchozí fotka (stejný pocit jako WORK pás, jen na jednu fotku).
   Svislý tah = pryč, ať dolů, ať nahoru — beze stopy po křížku.
   ============================================================ */
function openLight(fi, originEl) { lightIndex = fi; paintLight(); light.hidden = false; flipFrom(originEl || currentOriginEl()); }
function paintLight() { const it = FRAMES[lightIndex]; if (window.javyTrack) { const g = currentGroup && currentGroup.shoots && currentGroup.shoots.includes(it.set) ? currentGroup : null; const file = decodeURIComponent(String(it.full).split("/").pop()).replace(/\.[^.]+$/, ""); window.javyTrack(`/photo/${g ? window.javyTrackName(g.title) + "/" : ""}${window.javyTrackName(it.set.title)}/${file}`, `Photo: ${g ? g.title + " — " : ""}${it.set.title} · ${file}`, true); } lightImg.src = it.full; [lightIndex + 1, lightIndex - 1].forEach((k) => { const n = FRAMES[k]; if (n) { const p = new Image(); p.src = n.full; } });   // sousední fotky v plné kvalitě se přichystají předem
  const cr = (it.set.credit || "").toUpperCase(); lightId.textContent = `${it.set.title.toUpperCase()} · ${pad2(it.i + 1)}/${pad2(it.set.count)}${cr ? " · " + cr : ""}`; }
function stepLight(d) { lightIndex = (lightIndex + d + FRAMES.length) % FRAMES.length; paintLight(); }
function currentOriginEl() { const it = FRAMES[lightIndex]; return it ? (browseMode === "grid" ? it.gridEl : it.el) : null; }
function closeLight() { light.hidden = true; lightImg.style.cssText = ""; light.style.background = ""; light.style.transition = ""; }
function closeLightTo(el) {
  if (!el) { closeLight(); return; }
  const to = el.getBoundingClientRect(), from = lightImg.getBoundingClientRect();
  const sx = to.width / from.width, sy = to.height / from.height;
  const dx = (to.left + to.width / 2) - (from.left + from.width / 2);
  const dy = (to.top + to.height / 2) - (from.top + from.height / 2);
  lightImg.style.transition = "transform .34s cubic-bezier(.3,0,.4,1), opacity .3s ease";
  lightImg.style.transform = `translate(${dx}px,${dy}px) scale(${sx},${sy})`;
  lightImg.style.opacity = "0";
  light.style.transition = "background .34s ease"; light.style.background = "rgba(10,9,8,0)";
  setTimeout(closeLight, 340);
}
// FLIP (First-Last-Invert-Play): začni přesně na místě a velikosti dlaždice,
// pak to nech doletět do plného zobrazení — vstup a výstup stejnou cestou.
function flipFrom(el) {
  if (!el) return;
  const from = el.getBoundingClientRect();
  // getBoundingClientRect() si layout vynutí samo, žádný rAF navíc netřeba;
  // mezi počáteční (obrácenou) a cílovou transformací stačí vynutit reflow
  // čtením layoutové vlastnosti (stejný trik jako .reel.unrolling jinde v
  // souboru) — spolehlivější než dvojitý rAF a funguje i na skryté kartě.
  const to = lightImg.getBoundingClientRect();
  if (!to.width || !to.height) return;
  const sx = from.width / to.width, sy = from.height / to.height;
  const dx = (from.left + from.width / 2) - (to.left + to.width / 2);
  const dy = (from.top + from.height / 2) - (to.top + to.height / 2);
  lightImg.style.transition = "none";
  lightImg.style.transform = `translate(${dx}px,${dy}px) scale(${sx},${sy})`;
  lightImg.style.opacity = ".5";
  void lightImg.offsetWidth;
  lightImg.style.transition = "transform .42s cubic-bezier(.2,.85,.25,1), opacity .3s ease";
  lightImg.style.transform = "none"; lightImg.style.opacity = "1";
}
lightClose.addEventListener("click", () => closeLightTo(currentOriginEl()));
lightImg.addEventListener("click", () => stepLight(1));

/* Jeden gestový router pro obě osy — stejný princip jako u FOTOMAT pásky:
   směr se uzamkne na začátku tahu (~6px), takže vodorovné listování
   fotek se nikdy neplete se svislým odchodem. Na telefonu tak nikdo
   nemusí trefit křížek: vytáhni fotku pryč a zavře se, přesně tam,
   odkud vznikla. */
(function lightGestures() {
  let down = false, axis = null, sx = 0, sy = 0, dx = 0, dy = 0;
  const V_THRESH = 110, H_THRESH = 70;
  lightImg.addEventListener("pointerdown", (e) => {
    down = true; axis = null; sx = e.clientX; sy = e.clientY; dx = 0; dy = 0;
    try { lightImg.setPointerCapture(e.pointerId); } catch (er) {}
  });
  lightImg.addEventListener("pointermove", (e) => {
    if (!down) return;
    dx = e.clientX - sx; dy = e.clientY - sy;
    if (!axis) {
      if (Math.hypot(dx, dy) < 6) return;
      axis = Math.abs(dy) > Math.abs(dx) * 1.15 ? "v" : "h";
    }
    if (axis === "v") {
      const t = Math.min(1, Math.abs(dy) / 320);
      lightImg.style.cssText = `transition:none; transform:translateY(${dy}px) scale(${(1 - t * .16).toFixed(3)});`;
      light.style.background = `rgba(10,9,8,${(.97 * (1 - t * .75)).toFixed(3)})`;
    } else {
      lightImg.style.cssText = `transition:none; transform:translateX(${dx}px);`;
    }
  });
  function end() {
    if (!down) return; down = false;
    if (axis === "v") {
      if (Math.abs(dy) > V_THRESH) { closeLightTo(currentOriginEl()); return; }
      // cssText bez transform = spadne zpátky na none, transition to odanimuje
      // (transform tu už byl vykreslený z reálného tahu, žádný rAF netřeba)
      lightImg.style.cssText = "transition: transform .3s cubic-bezier(.2,.8,.3,1);";
      light.style.background = "";
    } else if (axis === "h") {
      if (Math.abs(dx) > H_THRESH) {
        const w = window.innerWidth || 800, sign = Math.sign(dx), dir = sign < 0 ? 1 : -1;
        lightImg.style.cssText = `transition: transform .24s ease-in, opacity .24s ease-in; transform:translateX(${sign * (w + 100)}px);`;
        setTimeout(() => {
          stepLight(dir);
          // tady se OBĚ hodnoty mění v tomtéž tiku (žádný mezikrok jako u tahu) —
          // nový obrázek se musí nejdřív reálně vykreslit mimo obraz, jinak by
          // prohlížeč přechod přeskočil; void .offsetWidth vynutí reflow místo rAF
          lightImg.style.cssText = `transition:none; transform:translateX(${-sign * (w + 100) * .5}px); opacity:0;`;
          void lightImg.offsetWidth;
          lightImg.style.cssText = "transition: transform .32s cubic-bezier(.2,.8,.3,1), opacity .28s ease;";
          lightImg.style.transform = "none"; lightImg.style.opacity = "1";
        }, 240);
      } else {
        lightImg.style.cssText = "transition: transform .3s cubic-bezier(.2,.8,.3,1);";
      }
    }
  }
  lightImg.addEventListener("pointerup", end);
  lightImg.addEventListener("pointercancel", end);
})();

/* ---- loader: ultra minimal (progress linka) ---- */
function initLoader() {
  const loader = $("#loader"), fill = $("#barFill"), pct = $("#loadPct");
  if (!loader) return { set() {}, finish() {} };
  let shown = 0, target = 0, done = false, hidden = false, tick = null;
  function render() { fill.style.width = shown.toFixed(1) + "%"; if (pct) pct.textContent = String(Math.floor(shown)).padStart(3, "0"); }
  function hide() {
    if (hidden) return; hidden = true; if (tick) clearInterval(tick);
    setTimeout(() => { loader.classList.add("done"); setTimeout(() => loader.remove(), 480); }, 140);
  }
  tick = setInterval(() => {
    // zobrazený progres plynule dojíždí ke skutečnému (target)
    shown += (Math.max(shown, target) - shown) * 0.14;
    if (shown > 99.4 && done) shown = 100;
    render();
    if (done && shown >= 100) hide();
  }, 30);
  render();
  const api = {
    set(p) { target = Math.max(target, Math.min(99, p)); },      // reálný průběh (0–99)
    finish() { if (done) return; done = true; target = 100; },   // hotovo → dojed na 100
  };
  loader.addEventListener("click", () => api.finish());
  document.addEventListener("keydown", (e) => { if (!done && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); api.finish(); } });
  return api;
}

/* ---- animační smyčka ----
   rAF jede na obnovovací frekvenci displeje (120 Hz na ProMotion telefonech),
   krok se počítá z delta času, takže rychlost je všude stejná.
   Když rAF neběží (headless náhled), naskočí po 400 ms setInterval. */
let loopStarted = false, rafSeen = false, lastT = 0;
function startLoop() {
  if (loopStarted) return; loopStarted = true;
  const frame = (t) => {
    const dt = lastT ? Math.min(64, t - lastT) : 16.667;
    lastT = t; rafSeen = true;
    step(dt);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  setTimeout(() => {
    if (rafSeen) return;
    let prev = performance.now();
    setInterval(() => { const n = performance.now(); const dt = Math.min(64, n - prev); prev = n; step(dt); }, 16);
  }, 400);
}

/* ---- go ---- */
const loader = initLoader();
journey.addEventListener("scroll", updateJourney, { passive: true });
window.addEventListener("resize", () => { if (wfPhone !== null && wfPhone !== isPhone()) renderWorkFilm(); sizeCollage(); updateFilm(window.innerHeight); fitText(); layoutWork(); if (!groupEl.hidden) positionDrum(); else if (!stage.hidden) measure(); else updateJourney(); });
(async () => {
  loader.set(4);
  await loadData();                       // manifest
  loader.set(12);
  renderWorkIndex();
  if (workMode !== "C") renderWorkFilm();   // v PÁSu se filmové rozložení vůbec nestaví
  buildDots();
  // dočasný přepínač variant WORK (na porovnání) — klávesa V
  buildBetaMenu();
  applyWorkMode();
  fitText();
  updateJourney();
  setTimeout(fitText, 120);   // po dosednutí fontů
  startLoop();

  // využij čas loaderu: přednačti VŠECHNY preview fotky (progres = reálný postup)
  const previews = collectPreviewURLs();
  await preloadImages(previews, (n, total) => loader.set(12 + (total ? (n / total) * 88 : 88)), 9000);
  loader.finish();

  // POZOR: tady se dřív na pozadí stahovalo VŠECH 666 fotek (~190 MB). Prohlížeč
  // pak celé minuty dekódoval obrázky, které nikdo neviděl, a web se u toho sekal.
  // Teď se fotky shootu natáhnou až při otevření (buildStrip + loading="lazy")
  // a při najetí na panel se v tichosti přichystá jen jeho začátek.
})();

/* ---- SKRYTÝ VSTUP DO SPRÁVY: napiš "admin" (nebo trojklik na patičku) ----
   Správa běží jen lokálně na počítači, kde je spuštěná (sprava-webu.command),
   takže tohle jen otevře http://127.0.0.1:8765/. Návštěvníkům nic neukáže —
   když správa neběží, zobrazí se jim prohlížečová chyba spojení. */
(function () {
  const ADMIN_URL = "http://127.0.0.1:8765/";
  let buf = "", tip = null, tipT = 0;
  function openAdmin() {
    if (!tip) { tip = document.createElement("div"); tip.className = "admin-tip"; document.body.appendChild(tip); }
    tip.textContent = "OPENING ADMIN · runs only on the computer where sprava-webu.command is started";
    tip.classList.add("on"); clearTimeout(tipT); tipT = setTimeout(() => tip.classList.remove("on"), 4200);
    window.open(ADMIN_URL, "_blank", "noopener");
  }
  document.addEventListener("keydown", (e) => {
    const t = e.target;
    if (e.metaKey || e.ctrlKey || e.altKey || (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) || (t && t.isContentEditable)) return;
    if (e.key.length !== 1) return;
    buf = (buf + e.key.toLowerCase()).slice(-5);
    if (buf === "admin") { buf = ""; openAdmin(); }
  });
  const foot = document.querySelector("[data-site='footer']");
  if (foot) foot.addEventListener("click", (e) => { if (e.detail === 3) openAdmin(); });
})();
