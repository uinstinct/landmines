const CHECKS = [["checkout.test.ts", "passed"], ["lint", "clean"], ["build", "passed"], ["types", "ok"], ["1 test", "passed"], ["refund.test.ts", "passed"], ["ci / check", "passed"], ["cart.test.ts", "passed"], ["auth.test.ts", "passed"], ["format", "clean"], ["e2e", "passed"], ["coverage", "ok"]];
const face = (x, w, h, i) => {
  const [name, state] = CHECKS[i];
  x.fillStyle = "#fffaf0"; x.fillRect(0, 0, w, h);
  x.fillStyle = "#25c05a"; x.beginPath(); x.roundRect(24, 30, 108, 108, 30); x.fill();
  x.strokeStyle = "#fff"; x.lineWidth = 17; x.lineCap = x.lineJoin = "round"; x.beginPath(); x.moveTo(52, 86); x.lineTo(70, 104); x.lineTo(106, 64); x.stroke();
  x.textBaseline = "middle"; x.fillStyle = "#1b1410"; x.font = "600 34px Mono,monospace"; x.fillText(name, 154, 66, w - 172);
  x.fillStyle = "#14793a"; x.font = "700 32px Sans,sans-serif"; x.fillText(state, 154, 112, w - 172);
};

/* green checks drift in from both edges and settle beside the block the rat sleeps on */
Living.formation("settle", (i, c) => {
  const { clamp, smooth, mix } = Living.tools, [a, b, d] = c.r, side = i % 2 ? 1 : -1, u = (i / c.n + c.t * 0.022) % 1, e = smooth(u), w = c.size * (0.5 + d * 0.4);
  return [side * c.W * mix(0.54, 0.34 + a * 0.1, e), c.H * mix(0.36 + b * 0.16, -0.22 - b * 0.16, e), d * 200 - 140, Math.sin(c.t * 0.5 + i) * 0.3 * (1 - e), side * 0.35 * (1 - e), side * (a - 0.5) * 0.7 * (1 - e * 0.7), w, w * c.ratio, clamp(u * 8) * clamp((1 - u) * 8), 0.14];
});

/* the four ways to get a green check, one at a time, and the hard cut that clears the cards at the click */
Living.part("film", (page, el) => {
  const chips = [...el.querySelectorAll(".chips li")], boom = el.querySelector(".boom"), root = el.closest("[data-living]");
  return {
    el, name: "film",
    step() {
      const b = page.beatOf(chips[0]), k = b && b.on ? Math.min(3, Math.floor((b.u - 0.08) / 0.22)) : -1;
      chips.forEach((c, i) => c.classList.toggle("on", i === k));
      const c = page.beatOf(boom);
      root.classList.toggle("has-clicked", !!(c && c.on));
    },
    stop() {},
  };
});

{
  const root = document.querySelector("[data-living]"), story = root.querySelector(".story");
  if (story) story.setAttribute("data-film", "");
  window.page = Living.mount(root, { glide: 14, faces: { count: CHECKS.length, draw: face } });
  Promise.all(["600 34px Mono", "700 32px Sans"].map((f) => document.fonts.load(f))).then(() => window.page.get("cards")?.paint(CHECKS.length, face));
}
