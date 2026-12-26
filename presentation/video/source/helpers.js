(() => {
  // find the TwinSim instance held in App's useRef, by walking the React fiber tree
  window.__S = () => {
    const root = document.getElementById("root");
    const key = Object.keys(root).find((k) => k.startsWith("__reactContainer"));
    const stack = [root[key]];
    const seen = new Set();
    while (stack.length) {
      const f = stack.pop();
      if (!f || seen.has(f)) continue;
      seen.add(f);
      let s = f.memoizedState;
      while (s && typeof s === "object") {
        const v = s.memoizedState;
        if (v && v.current && typeof v.current.injectFault === "function") return v.current;
        s = s.next;
      }
      if (f.child) stack.push(f.child);
      if (f.sibling) stack.push(f.sibling);
    }
    return null;
  };
  window.__btn = (text, exact = false) => {
    const els = [...document.querySelectorAll("button, summary, [role=tab]")];
    const b = els.find((e) => (exact ? e.textContent.trim() === text : e.textContent.trim().includes(text)) || e.getAttribute("aria-label") === text || e.title === text);
    if (!b) return "no button " + text;
    b.click();
    return "clicked " + b.textContent.trim().slice(0, 40);
  };
  return "ok " + !!window.__S();
})()
