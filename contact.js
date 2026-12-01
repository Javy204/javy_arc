/* ============================================================
   JAVY — kontaktní formulář (okno „WRITE TO ME")
   Zobrazuje se jen když je v administraci (Pokročilé → Kontaktní formulář) zadaný
   klíč Turnstile a formulář zapnutý: build pak vloží do seznamu kontaktů tlačítko
   s data-cf-endpoint a data-cf-key. Bez něj tenhle soubor nedělá nic.
   Odesílá na Project Control (POST /v1/contact), zpráva skončí ve Schránce.
   Ochrana proti spamu: Cloudflare Turnstile (neviditelné, ukáže se jen při podezření),
   honeypot a serverový limit. Turnstile se stahuje až po otevření okna.
   ============================================================ */
(() => {
  "use strict";
  const openBtn = document.querySelector("[data-cf-endpoint]");
  if (!openBtn) return;
  const ENDPOINT = openBtn.dataset.cfEndpoint, KEY = openBtn.dataset.cfKey, FALLBACK = "studio@javyarc.com";
  const track = (p, t) => { try { window.javyTrack && window.javyTrack(p, t, true); } catch (e) {} };

  const css = `
  .cf-modal{position:fixed;inset:0;z-index:9998;display:none;align-items:center;justify-content:center;padding:16px;
    background:rgba(6,6,6,.86);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
  .cf-modal.on{display:flex}
  .cf-card{position:relative;width:min(94vw,560px);max-height:94vh;overflow:auto;background:#0c0b09;color:#f3f1ea;border:1px solid #2a2927;
    padding:28px 26px 24px;font-family:Arial,"Helvetica Neue",Helvetica,sans-serif;text-transform:uppercase}
  .cf-x{position:absolute;right:14px;top:12px;background:none;border:0;color:inherit;font:inherit;font-weight:900;font-size:13px;letter-spacing:.14em;cursor:pointer;padding:6px}
  .cf-x:hover{opacity:.6}
  .cf-card h2{margin:0 0 4px;font-size:30px;line-height:1;font-weight:900;letter-spacing:-.01em}
  .cf-card .cf-sub{margin:0 0 20px;font-size:11px;letter-spacing:.12em;opacity:.6;font-weight:700}
  .cf-card label{display:block;margin:0 0 16px}
  .cf-card label>span{display:block;margin-bottom:4px;font-size:11px;letter-spacing:.14em;font-weight:700;opacity:.65}
  .cf-card input,.cf-card textarea{width:100%;background:transparent;color:inherit;border:0;border-bottom:2px solid #f3f1ea;border-radius:0;
    font:700 16px/1.4 Arial,Helvetica,sans-serif;text-transform:none;padding:6px 0 8px;outline:none}
  .cf-card textarea{min-height:120px;resize:vertical;border:2px solid #f3f1ea;padding:10px}
  .cf-card input:focus,.cf-card textarea:focus{border-color:#fff;box-shadow:0 2px 0 #fff}
  .cf-card .cf-err{border-color:#ff6b5e!important}
  .cf-hp{position:absolute!important;left:-9999px!important;width:1px;height:1px;opacity:0}
  .cf-ts{min-height:0;margin:0 0 14px}
  .cf-row{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
  .cf-send{background:#f3f1ea;color:#0c0b09;border:0;padding:13px 22px;font:900 13px Arial,sans-serif;letter-spacing:.16em;text-transform:uppercase;cursor:pointer}
  .cf-send:hover{opacity:.85}
  .cf-send[disabled]{opacity:.45;cursor:default}
  .cf-msg{font-size:11px;letter-spacing:.1em;font-weight:700;line-height:1.5;min-height:1.5em}
  .cf-msg.bad{color:#ff8a80}
  .cf-msg a{color:inherit}
  .cf-ok{padding:10px 0 6px}
  .cf-ok b{display:block;font-size:34px;line-height:1;font-weight:900;margin-bottom:12px}
  .cf-ok p{margin:0 0 6px;font-size:12px;letter-spacing:.1em;line-height:1.6;opacity:.8}
  @media (max-width:640px){.cf-card{padding:24px 18px 20px}.cf-card h2{font-size:26px}}
  `;
  const style = document.createElement("style"); style.textContent = css; document.head.appendChild(style);

  let modal = null, widget = null, token = "", loadingTs = null, lastFocus = null, startT = 0, sent = false;

  function build() {
    modal = document.createElement("div");
    modal.className = "cf-modal"; modal.setAttribute("role", "dialog"); modal.setAttribute("aria-modal", "true"); modal.setAttribute("aria-labelledby", "cfTitle");
    modal.innerHTML = `
      <div class="cf-card">
        <button class="cf-x" type="button" aria-label="Close">CLOSE ✕</button>
        <div class="cf-body">
          <h2 id="cfTitle">WRITE TO ME</h2>
          <p class="cf-sub">I READ EVERYTHING · REPLY USUALLY WITHIN 1–2 DAYS</p>
          <form novalidate>
            <label><span>YOUR NAME</span><input name="name" autocomplete="name" maxlength="120" required></label>
            <label><span>YOUR EMAIL</span><input name="email" type="email" autocomplete="email" maxlength="200" required inputmode="email"></label>
            <label><span>MESSAGE</span><textarea name="message" maxlength="5000" required></textarea></label>
            <label class="cf-hp" aria-hidden="true">WEBSITE<input name="website" tabindex="-1" autocomplete="off"></label>
            <div class="cf-ts"></div>
            <div class="cf-row"><button class="cf-send" type="submit">SEND ↗</button><span class="cf-msg" role="status" aria-live="polite"></span></div>
          </form>
        </div>
      </div>`;
    document.body.appendChild(modal);
    modal.addEventListener("mousedown", (e) => { if (e.target === modal) close(); });
    modal.querySelector(".cf-x").addEventListener("click", close);
    modal.querySelector("form").addEventListener("submit", submit);
    document.addEventListener("keydown", (e) => {
      if (!modal.classList.contains("on")) return;
      if (e.key === "Escape") { e.stopPropagation(); close(); }
      else if (e.key === "Tab") {                                       // jednoduchá past na fokus uvnitř okna
        const f = [...modal.querySelectorAll("button,input,textarea,a[href]")].filter((x) => x.offsetParent && x.tabIndex !== -1);
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    }, true);
  }

  function loadTurnstile() {
    if (window.turnstile) return Promise.resolve();
    if (loadingTs) return loadingTs;
    loadingTs = new Promise((ok, no) => {
      const s = document.createElement("script");
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      s.async = true; s.onload = () => ok(); s.onerror = () => { loadingTs = null; no(new Error("turnstile")); };
      document.head.appendChild(s);
    });
    return loadingTs;
  }
  function renderWidget() {
    const box = modal.querySelector(".cf-ts");
    loadTurnstile().then(() => {
      if (widget !== null) return;
      widget = window.turnstile.render(box, {
        sitekey: KEY, theme: "dark", size: "flexible", appearance: "interaction-only",
        callback: (t) => { token = t; }, "expired-callback": () => { token = ""; }, "error-callback": () => { token = ""; },
      });
    }).catch(() => { setMsg('Anti-spam check could not load. Please email me at <a href="mailto:' + FALLBACK + '">' + FALLBACK + "</a>.", true); });
  }

  function setMsg(html, bad) {
    const m = modal.querySelector(".cf-msg"); m.innerHTML = html || ""; m.classList.toggle("bad", !!bad);
  }
  function mailtoFallback(f) {
    const body = encodeURIComponent((f.message.value || "") + "\n\n" + (f.name.value || ""));
    return "mailto:" + FALLBACK + "?subject=" + encodeURIComponent("Message from javyarc.com") + "&body=" + body;
  }

  function open() {
    if (!modal) build();
    lastFocus = document.activeElement; startT = Date.now();
    modal.classList.add("on"); document.documentElement.style.overflow = "hidden";
    modal.querySelector("[name=name]").focus();
    renderWidget(); track("/contact/form-open", "Contact form opened");
  }
  function close() {
    if (!modal) return;
    modal.classList.remove("on"); document.documentElement.style.overflow = "";
    if (lastFocus && lastFocus.focus) lastFocus.focus();
    if (sent) { modal.remove(); modal = null; sent = false; }          // po odeslání se při dalším otevření postaví čistý formulář
  }

  const ERR = {
    invalid_name: ["name", "Please enter your name."], invalid_email: ["email", "That email doesn't look right."], invalid_message: ["message", "Please write a few words (at least 5 characters)."],
    missing_turnstile: [null, "Please wait a second for the anti-spam check and try again."], turnstile_failed: [null, "Anti-spam check failed. Please try again."],
    rate_limited: [null, "Too many messages from your network. Please try again later."],
  };

  async function submit(e) {
    e.preventDefault();
    const f = e.target, btn = f.querySelector(".cf-send");
    f.querySelectorAll(".cf-err").forEach((x) => x.classList.remove("cf-err"));
    const name = f.name.value.trim(), email = f.email.value.trim(), message = f.message.value.trim();
    const bad = (el, text) => { el.classList.add("cf-err"); el.focus(); setMsg(text, true); };
    if (!name) return bad(f.name, "Please enter your name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad(f.email, "That email doesn't look right.");
    if (message.length < 5) return bad(f.message, "Please write a few words (at least 5 characters).");
    if (!token && widget !== null && window.turnstile) { setMsg("Checking you're human… one moment.", false); await new Promise((r) => setTimeout(r, 1500)); }
    if (!token) { setMsg("Please wait a second for the anti-spam check and press SEND again.", true); return; }
    btn.disabled = true; setMsg("Sending…", false);
    try {
      const r = await fetch(ENDPOINT, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, message, turnstile: token, website: f.website.value, page: location.pathname }),
      });
      let d = {}; try { d = await r.json(); } catch (er) {}
      if (r.ok && d.ok) { success(); return; }
      const m = ERR[d && d.error];
      if (m && m[0] && f[m[0]]) { bad(f[m[0]], m[1]); }
      else if (m) { setMsg(m[1], true); }
      else { setMsg('Could not send right now. <a href="' + mailtoFallback(f) + '">Email me instead</a>.', true); }
      if (d && (d.error === "turnstile_failed" || d.error === "missing_turnstile") && window.turnstile && widget !== null) { token = ""; try { window.turnstile.reset(widget); } catch (er) {} }
    } catch (er) {
      setMsg('No connection. <a href="' + mailtoFallback(f) + '">Email me instead</a>.', true);
    }
    btn.disabled = false;
  }

  function success() {
    modal.querySelector(".cf-body").innerHTML =
      '<div class="cf-ok"><b>SENT ✓</b><p>THANKS — YOUR MESSAGE IS IN MY INBOX.</p><p>I\'LL REPLY TO THE EMAIL YOU GAVE, USUALLY WITHIN 1–2 DAYS.</p></div>' +
      '<div class="cf-row" style="margin-top:18px"><button class="cf-send" type="button" id="cfDone">CLOSE</button></div>';
    modal.querySelector("#cfDone").addEventListener("click", close);
    sent = true; track("/contact/form-sent", "Contact form sent");
    try { if (window.turnstile && widget !== null) window.turnstile.remove(widget); } catch (er) {}
    widget = null; token = "";
  }

  openBtn.addEventListener("click", (e) => { e.preventDefault(); open(); });
})();
