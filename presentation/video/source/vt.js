// Virtual clock for frame-exact recording, on from the first script: requestAnimationFrame, timers, performance.now,
// Date.now and CSS animations/transitions only advance when the recorder calls __rec.step(ms).
(() => {
  const realRAF = window.requestAnimationFrame.bind(window), realCAF = window.cancelAnimationFrame.bind(window);
  const realST = window.setTimeout.bind(window), realSI = window.setInterval.bind(window), realCT = window.clearTimeout.bind(window);
  const realNow = performance.now.bind(performance), realDate = Date.now;
  const R = { on: true, t: realNow(), t0: realNow(), d0: realDate(), raf: [], timers: new Map(), id: 1e7 };
  window.__rec = R;
  window.requestAnimationFrame = (cb) => { if (!R.on) return realRAF(cb); const i = ++R.id; R.raf.push([i, cb]); return i; };
  window.cancelAnimationFrame = (i) => { const k = R.raf.findIndex((e) => e[0] === i); if (k >= 0) R.raf.splice(k, 1); else realCAF(i); };
  const add = (fn, ms, a, every) => { const i = ++R.id; R.timers.set(i, { at: R.t + Math.max(0, +ms || 0), fn, a, every }); return i; };
  window.setTimeout = (fn, ms, ...a) => (R.on && typeof fn === "function" ? add(fn, ms, a, 0) : realST(fn, ms, ...a));
  window.setInterval = (fn, ms, ...a) => (R.on && typeof fn === "function" ? add(fn, ms, a, Math.max(4, +ms || 0)) : realSI(fn, ms, ...a));
  window.clearTimeout = window.clearInterval = (i) => { if (R.timers.has(i)) R.timers.delete(i); else realCT(i); };
  performance.now = () => (R.on ? R.t : realNow());
  Date.now = () => (R.on ? R.d0 + (R.t - R.t0) : realDate());
  R.start = () => { R.t = R.t0 = realNow(); R.d0 = realDate(); R.on = true; return R.t; };
  R.step = (ms) => {
    R.t += ms;
    for (let guard = 0; guard < 2000; guard++) {                 // due timers, earliest first
      let best = null, bi = 0;
      for (const [i, tm] of R.timers) if (tm.at <= R.t && (!best || tm.at < best.at)) { best = tm; bi = i; }
      if (!best) break;
      if (best.every) best.at += best.every; else R.timers.delete(bi);
      try { best.fn(...best.a); } catch (e) { console.error("vt timer", e); }
    }
    for (const a of document.getAnimations()) {                // CSS animations and transitions follow the clock too
      try {
        if (!a.__vt) { a.__vt = 1; a.pause(); a.currentTime = 0; }
        const end = a.effect ? a.effect.getComputedTiming().endTime : Infinity;
        const next = (a.currentTime || 0) + ms;
        if (next >= end) a.finish(); else a.currentTime = next;
      } catch (e) { /* ignore */ }
    }
    const list = R.raf.splice(0);
    for (const [, cb] of list) { try { cb(R.t); } catch (e) { console.error("vt raf", e); } }
    return list.length;
  };
})();
