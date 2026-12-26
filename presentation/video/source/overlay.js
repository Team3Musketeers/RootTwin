// Video overlay drawn into the page while recording: captions, a visible cursor, title / results / end cards.
(() => {
  document.getElementById("rec-ov")?.remove();
  const css = `
  #rec-ov { position: fixed; inset: 0; z-index: 2147483000; pointer-events: none; font-family: "Barlow", system-ui, sans-serif; color: #e9ecef; }
  #rec-ov .cond { font-family: "Barlow Semi Condensed", "Barlow", sans-serif; }
  #rec-ov .layer { position: absolute; inset: 0; opacity: 0; transition: opacity .7s ease; }
  #rec-ov .layer.on { opacity: 1; }
  #rec-ov .fade { position: absolute; inset: 0; background: #0d0f12; opacity: 0; }
  /* caption */
  #rec-ov .cap { position: absolute; left: 50%; bottom: 82px; transform: translate(-50%, 10px); max-width: 1220px; width: max-content;
    display: flex; align-items: stretch; gap: 0; background: rgba(21,24,29,.93); border: 1px solid rgba(255,255,255,.12);
    border-radius: 6px; box-shadow: 0 10px 30px rgba(0,0,0,.45); opacity: 0; transition: opacity .35s ease, transform .35s ease; }
  #rec-ov .cap.on { opacity: 1; transform: translate(-50%, 0); }
  #rec-ov .cap .chap { display: flex; align-items: center; padding: 0 20px; font-size: 22px; font-weight: 600; color: #f5c400;
    border-right: 1px solid rgba(255,255,255,.12); white-space: nowrap; }
  #rec-ov .cap .txt { padding: 14px 24px 15px; font-size: 28px; line-height: 37px; font-weight: 500; max-width: 1000px; text-wrap: balance; }
  /* brand */
  #rec-ov .mark { display: flex; align-items: center; gap: 26px; }
  #rec-ov .mark .word { font-family: "Barlow Semi Condensed", "Barlow", sans-serif; font-weight: 600; letter-spacing: .005em; line-height: 1; }
  #rec-ov .mark .word span { color: #a0a8b5; }
  /* title card */
  #rec-ov .title { background: linear-gradient(90deg, rgba(13,15,18,.94) 0%, rgba(13,15,18,.82) 38%, rgba(13,15,18,.25) 68%, rgba(13,15,18,0) 85%); }
  #rec-ov .title .box { position: absolute; left: 128px; top: 50%; transform: translateY(-50%); width: 900px; }
  #rec-ov .title .word { font-size: 132px; }
  #rec-ov .title .tag { margin-top: 44px; font-size: 50px; line-height: 60px; font-weight: 500; max-width: 820px; }
  #rec-ov .title .sub { margin-top: 26px; font-size: 30px; line-height: 40px; color: #a0a8b5; max-width: 760px; }
  #rec-ov .title .team { margin-top: 64px; font-size: 24px; color: #808999; }
  /* results card */
  #rec-ov .stats { background: rgba(13,15,18,.72); backdrop-filter: blur(7px); }
  #rec-ov .stats .box { position: absolute; left: 50%; top: 47%; transform: translate(-50%, -50%); width: 1520px; }
  #rec-ov .stats h2 { margin: 0 0 56px; font-size: 40px; font-weight: 500; color: #a0a8b5; }
  #rec-ov .stats .row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 64px; }
  #rec-ov .stats .k { border-top: 4px solid #f5c400; padding-top: 30px; }
  #rec-ov .stats .n { font-family: "Barlow Semi Condensed", "Barlow", sans-serif; font-size: 150px; line-height: 1; font-weight: 600; font-variant-numeric: tabular-nums; }
  #rec-ov .stats .n small { font-size: 72px; font-weight: 500; margin-left: 10px; color: #e9ecef; }
  #rec-ov .stats .l { margin-top: 22px; font-size: 32px; line-height: 42px; color: #c3c9d2; max-width: 440px; }
  #rec-ov .stats .foot { margin-top: 64px; font-size: 28px; line-height: 38px; color: #a0a8b5; }
  #rec-ov .stats .k { opacity: 0; transform: translateY(18px); transition: opacity .6s ease, transform .6s ease; }
  #rec-ov .stats.on .k { opacity: 1; transform: none; }
  #rec-ov .stats.on .k:nth-child(2) { transition-delay: .5s; }
  #rec-ov .stats.on .k:nth-child(3) { transition-delay: 1s; }
  /* end card */
  #rec-ov .outro { background: rgba(13,15,18,.86); backdrop-filter: blur(5px); }
  #rec-ov .outro .box { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -54%); text-align: center; width: 1400px; }
  #rec-ov .outro .mark { justify-content: center; }
  #rec-ov .outro .word { font-size: 120px; }
  #rec-ov .outro .tag { margin-top: 44px; font-size: 48px; line-height: 60px; font-weight: 500; }
  #rec-ov .outro .team { margin-top: 70px; font-size: 28px; color: #a0a8b5; }
  /* cursor */
  #rec-ov .cur { position: absolute; left: 0; top: 0; width: 30px; height: 30px; opacity: 0; transition: opacity .3s ease; filter: drop-shadow(0 3px 6px rgba(0,0,0,.55)); }
  #rec-ov .cur.on { opacity: 1; }
  #rec-ov .rip { position: absolute; width: 54px; height: 54px; margin: -27px 0 0 -27px; border-radius: 50%; border: 3px solid #f5c400;
    animation: recrip .5s ease-out forwards; }
  @keyframes recrip { from { transform: scale(.3); opacity: .95; } to { transform: scale(1.5); opacity: 0; } }`;
  const tile = (s) => `<svg width="${s}" height="${s}" viewBox="0 0 18 18" aria-hidden="true"><defs><clipPath id="rec-clip-${s}"><rect width="18" height="18" rx="3"/></clipPath></defs>
    <g clip-path="url(#rec-clip-${s})"><rect width="18" height="18" fill="#f5c400"/><path d="M-2 14 L4 20 M-2 6 L12 20 M4 0 L20 16 M12 0 L20 8" stroke="#15181d" stroke-width="2.6"/></g></svg>`;
  const ov = document.createElement("div");
  ov.id = "rec-ov";
  ov.innerHTML = `<style>${css}</style>
    <div class="layer title"><div class="box">
      <div class="mark">${tile(112)}<div class="word">Root<span>Twin</span></div></div>
      <div class="tag">Voir la panne venir, la comprendre, la réparer en sécurité.</div>
      <div class="sub">Le jumeau numérique 3D d'une ligne de production, avec une IA de maintenance.</div>
      <div class="team">Team3Musketeers, hackathon Capgemini 2026</div>
    </div></div>
    <div class="layer stats"><div class="box">
      <h2>Mesuré sur des données que les modèles n'avaient jamais vues</h2>
      <div class="row">
        <div class="k"><div class="n">97<small>%</small></div><div class="l">des pannes bloquantes signalées avant l'arrêt</div></div>
        <div class="k"><div class="n">29<small>min</small></div><div class="l">d'avance médiane pour planifier l'intervention</div></div>
        <div class="k"><div class="n">0,98</div><div class="l">fausse alarme par machine et par jour (objectif : 1 au plus)</div></div>
      </div>
      <div class="foot">La bonne cause racine est trouvée 87 fois sur 100, contre 41 avec une règle simple.</div>
    </div></div>
    <div class="layer outro"><div class="box">
      <div class="mark">${tile(104)}<div class="word">Root<span>Twin</span></div></div>
      <div class="tag">Voir la panne venir, la comprendre, la réparer en sécurité.</div>
      <div class="team">Team3Musketeers, hackathon Capgemini 2026. Merci.</div>
    </div></div>
    <div class="cap"><div class="chap cond"></div><div class="txt"></div></div>
    <svg class="cur" viewBox="0 0 30 30"><path d="M5 3 L5 25 L10.5 19.6 L14.4 28 L18.2 26.3 L14.4 18 L22 18 Z" fill="#fff" stroke="#15181d" stroke-width="1.6" stroke-linejoin="round"/></svg>
    <div class="fade"></div>`;
  document.body.appendChild(ov);
  const $ = (s) => ov.querySelector(s);
  const findEl = (text, exact) => {
    const els = [...document.querySelectorAll("button, summary, [role=tab], label")].filter((e) => e.offsetParent && !e.closest("#rec-ov"));
    return els.find((e) => (exact ? e.textContent.trim() === text : e.textContent.trim().includes(text)) || e.getAttribute("aria-label") === text || e.title === text);
  };
  window.__ov = {
    layer(name, on) { $("." + name).classList.toggle("on", !!on); return name; },
    caption(chap, text) {
      const c = $(".cap");
      if (!text) { c.classList.remove("on"); return "hide"; }
      c.querySelector(".chap").textContent = chap || "";
      c.querySelector(".chap").style.display = chap ? "" : "none";
      c.querySelector(".txt").textContent = text;
      c.classList.add("on");
      return "show";
    },
    fade(v, sec) { const f = $(".fade"); f.style.transition = `opacity ${sec}s ease`; f.style.opacity = String(v); return v; },
    cursor(x, y) { $(".cur").style.transform = `translate(${x - 5}px, ${y - 3}px)`; return 1; },
    cursorShow(on) { $(".cur").classList.toggle("cur", true); $(".cur").classList.toggle("on", !!on); return on; },
    ripple(x, y) { const r = document.createElement("div"); r.className = "rip"; r.style.left = x + "px"; r.style.top = y + "px"; ov.appendChild(r); setTimeout(() => r.remove(), 700); return 1; },
    rect(text, exact) { const e = findEl(text, exact); if (!e) return null; e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; },
  };
  return "overlay ok";
})()
