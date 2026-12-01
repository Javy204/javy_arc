/* ============================================================
   JAVY — měření návštěvnosti (GoatCounter: anonymní, bez cookies, bez osobních údajů)
   Načítá se jen když je v administraci (Pokročilé → Statistiky) vyplněn kód GoatCounteru;
   bez něj se neodesílá nic. Tohle jen posílá události: kolik lidí otevřelo který shoot,
   která fotka se prohlížela, které části webu se dočetli, kdo kliknul na kontakt.
   Vlastní návštěvy se nepočítají: jednou otevři web s ?skipgc (uloží se do prohlížeče).
   ============================================================ */
(() => {
  "use strict";
  const seen = new Set();
  const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  function count(path, title, once) {
    if (once) { if (seen.has(path)) return; seen.add(path); }
    try { const gc = window.goatcounter; if (gc && gc.count) gc.count({ path, title: title || path, event: true }); } catch (e) {}
  }
  window.javyTrack = count;
  window.javyTrackName = norm;
  if (/[?&]skipgc\b/.test(location.search)) { try { localStorage.setItem("skipgc", "t"); } catch (e) {} }

  // dočtené části webu (jednou za návštěvu)
  const root = document.getElementById("journey");
  if (root && "IntersectionObserver" in window) {
    const io = new IntersectionObserver((es) => {
      es.forEach((e) => { if (e.isIntersecting) { const n = e.target.dataset.name; if (n) count("/section/" + norm(n), "Section: " + n, true); } });
    }, { root, threshold: 0.35 });
    document.querySelectorAll(".scene[data-name]").forEach((s) => io.observe(s));
  }

  // kliky na kontakty
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest(".contact-list a, a[href^='mailto:']");
    if (!a) return;
    const label = a.parentElement && a.parentElement.querySelector("span") ? a.parentElement.querySelector("span").textContent : a.textContent;
    count("/contact/" + norm(label), "Contact click: " + label.trim());
  }, true);

  // FOTOMAT: první vytištěný proužek
  let polls = 0;
  const t = setInterval(() => {
    if (++polls > 600) { clearInterval(t); return; }
    try { const f = window.__fotomat; if (f && f.stav && f.stav.kusu > 0) { count("/fotomat/photo-taken", "FOTOMAT: photo taken", true); clearInterval(t); } } catch (e) {}
  }, 3000);
})();
