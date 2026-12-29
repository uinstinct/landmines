(() => {
  const win = document.querySelector("#session [data-demo]");
  if (!win || !matchMedia("(max-width:760px)").matches) return;
  win.classList.add("is-compact");
  win.dataset.size = "420 600";
  for (const step of document.querySelectorAll("#session [data-step]")) {
    delete step.dataset.look;
    delete step.dataset.tap;
  }
})();

Living.part("sniff", (page, ground) => {
  const { spring, pull } = Living.tools;
  const code = ground.querySelector(".code"), ring = ground.querySelector(".ring");
  const mines = [...code.querySelectorAll(".mine")];
  const buried = code.cloneNode(true);
  buried.className = "code buried";
  buried.removeAttribute("role");
  buried.removeAttribute("aria-label");
  buried.setAttribute("aria-hidden", "true");
  buried.inert = true;
  for (const b of buried.querySelectorAll("button")) {
    const s = document.createElement("span");
    s.className = b.className;
    s.innerHTML = b.innerHTML;
    b.replaceWith(s);
  }
  ground.insertBefore(buried, ring);
  const x = spring(), y = spring();
  let hand = null, placed = false;
  const at = (node) => {
    const b = page.box(ground), r = page.box(node);
    return { x: r.left - b.left + r.width / 2, y: r.top - b.top + r.height / 2, w: r.width };
  };
  const follow = (e) => {
    const b = ground.getBoundingClientRect();
    hand = { x: e.clientX - b.left, y: e.clientY - b.top };
  };
  const focus = (e) => e.target.matches("button:focus-visible") && (hand = at(e.target));
  ground.addEventListener("pointermove", follow);
  ground.addEventListener("pointerdown", follow);
  ground.addEventListener("focusin", focus);
  return {
    el: ground, name: "sniff",
    step(time, dt) {
      if (!page.near(ground, 0.1)) return;
      let to = hand;
      if (!to) {
        if (page.calm) return;
        const m = at(mines[Math.floor(time / 2.4) % mines.length]);
        to = { x: m.x + Math.sin(time * 5) * 10, y: m.y + Math.cos(time * 4) * 6 };
      }
      if (page.calm || !placed) { x.x = to.x; y.x = to.y; placed = true; }
      else { pull(x, to.x, 60, 0.85, dt); pull(y, to.y, 60, 0.85, dt); }
      const r = Math.min(96, ground.clientWidth * 0.22);
      const hot = mines.some((m) => { const c = at(m); return Math.abs(c.x - x.x) < c.w / 2 + 20 && Math.abs(c.y - y.x) < 30; });
      ring.classList.toggle("is-hot", hot);
      for (const node of [buried, ring]) {
        node.style.setProperty("--x", `${x.x}px`);
        node.style.setProperty("--y", `${y.x}px`);
        node.style.setProperty("--r", `${r}px`);
      }
    },
    stop() {
      buried.remove();
      ground.removeEventListener("pointermove", follow);
      ground.removeEventListener("pointerdown", follow);
      ground.removeEventListener("focusin", focus);
    },
  };
});
