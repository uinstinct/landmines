(() => {
  const $ = (q, el = document) => el.querySelector(q);
  const $$ = (q, el = document) => [...el.querySelectorAll(q)];

  const win = $("#session [data-demo]");
  if (win) {
    const ses = $(".ses", win), why = $(".why", win), fix = $("#fix", win), finds = $$(".find", win);
    const state = { stage: 0, file: "t", sel: 0, pane: "chat" };
    const views = [
      { file: "s", pane: "chat" },
      { file: "t", pane: "chat" },
      { file: "t", pane: "chat" },
      { file: "t", pane: "t" },
      { file: "t", pane: "chat" },
    ];
    const render = () => {
      const { stage, file, sel, pane } = state;
      ses.dataset.stage = stage;
      ses.dataset.file = file;
      ses.dataset.pane = pane;
      ses.classList.toggle("is-fixed", stage >= 3);
      for (const m of $$("[data-s]", ses)) {
        const [a, z] = m.dataset.s.split(" ").map(Number);
        m.hidden = stage < a || stage > z;
      }
      for (const b of $$("[data-file-to]", ses)) b.setAttribute("aria-pressed", b.dataset.fileTo === file);
      for (const b of $$("[data-pane-to]", ses)) b.setAttribute("aria-pressed", b.dataset.paneTo === pane);
      for (const l of $$(".cl.hit", ses)) l.classList.remove("hit", "sel");
      why.hidden = true;
      finds.forEach((f, i) => f.setAttribute("aria-pressed", stage === 2 && i === sel));
      if (stage === 2) {
        finds.forEach((f, i) => {
          const line = $(`[data-l="${f.dataset.file}:${f.dataset.line}"]`, ses);
          line.classList.add("hit");
          if (i !== sel) return;
          line.classList.add("sel");
          why.hidden = false;
          why.textContent = f.dataset.msg;
          line.after(why);
        });
      }
      fix.textContent = stage >= 3 ? "Show the old code" : "Fix them";
    };
    const go = (stage) => { Object.assign(state, views[stage], { stage, sel: 0 }); render(); };
    const follow = () => go(+(win.dataset.now || 0));
    win.addEventListener("living:step", follow);
    win.addEventListener("living:release", follow);
    finds.forEach((f, i) => f.addEventListener("click", () => {
      Object.assign(state, { sel: i, file: f.dataset.file, pane: f.dataset.file });
      render();
    }));
    $("#run", win).addEventListener("click", () => {
      go(state.stage >= 3 ? 4 : 2);
    });
    fix.addEventListener("click", () => go(state.stage >= 3 ? 2 : 3));
    for (const b of $$("[data-file-to]", ses)) b.addEventListener("click", () => { state.file = b.dataset.fileTo; render(); });
    for (const b of $$("[data-pane-to]", ses)) b.addEventListener("click", () => {
      state.pane = b.dataset.paneTo;
      if (state.pane !== "chat") state.file = state.pane;
      render();
    });
    follow();
  }

  const yard = $("#toy");
  if (yard) {
    const mines = $$(".code:not(.buried) .mine", yard), notes = $$("[data-notes] li", yard);
    const count = $("[data-count-mines]", yard), said = $("[data-toy-said]", yard), won = $("[data-won]", yard);
    const ground = $(".ground", yard), nope = $(".nope", yard);
    let found = [], timer;
    const render = () => {
      mines.forEach((m) => {
        const on = found.includes(m);
        m.classList.toggle("found", on);
        m.setAttribute("aria-label", on ? `${m.textContent}, flagged: ${m.dataset.rule}` : m.textContent);
      });
      notes.forEach((li, i) => {
        const m = found[i];
        li.classList.toggle("on", !!m);
        li.innerHTML = m ? `<b>${m.dataset.rule}</b><span>${m.dataset.advice}</span>` : "<span>?</span>";
      });
      count.textContent = `${found.length} of ${mines.length}`;
      won.hidden = found.length < mines.length;
    };
    yard.addEventListener("click", (e) => {
      if (e.target.closest("[data-again]")) {
        found = [];
        said.textContent = "";
        render();
        mines[0].focus();
        return;
      }
      if (!e.target.closest(".ground")) return;
      const mine = e.target.closest(".mine");
      const line = e.target.closest(".ln");
      if (!line) return;
      clearTimeout(timer);
      if (mine && !found.includes(mine)) {
        found.push(mine);
        render();
      }
      said.textContent = mine ? `${mine.dataset.rule}: ${mine.dataset.advice}` : "That line is fine.";
      const b = ground.getBoundingClientRect(), r = line.getBoundingClientRect();
      nope.textContent = said.textContent;
      nope.style.top = `${(mine ? r.bottom : r.top) - b.top}px`;
      nope.classList.toggle("hit", !!mine);
      nope.classList.add("on");
      timer = setTimeout(() => nope.classList.remove("on"), mine ? 2600 : 1400);
    });
    render();
  }

  const shelf = $("#rules");
  if (shelf) {
    const name = $(".rname", shelf), desc = $(".rdesc", shelf), meta = $(".rmeta", shelf), all = $$(".rwall button", shelf);
    shelf.classList.add("wired");
    const read = (b) => {
      all.forEach((o) => o.setAttribute("aria-pressed", o === b));
      name.textContent = b.textContent;
      desc.textContent = b.nextElementSibling.textContent;
      meta.textContent = `${b.dataset.group} · ${b.closest(".grp").classList.contains("on") ? "on by default" : "opt-in"} · ${b.dataset.sev}`;
    };
    for (const b of all) for (const type of ["pointerenter", "focus", "click"]) b.addEventListener(type, () => read(b));
    read(all.find((b) => b.textContent === "noFlakeMasking"));
  }

  for (const box of $$("[data-tabs]")) {
    const list = $("[role=tablist]", box), tabs = $$("[role=tab]", box), panels = $$(".pm", box);
    const pick = (i) => tabs.forEach((t, j) => {
      t.setAttribute("aria-selected", i === j);
      t.tabIndex = i === j ? 0 : -1;
      panels[j].hidden = i !== j;
    });
    panels.forEach((p, i) => { p.setAttribute("role", "tabpanel"); p.setAttribute("aria-labelledby", tabs[i].id); });
    tabs.forEach((t, i) => {
      t.addEventListener("click", () => pick(i));
      t.addEventListener("keydown", (e) => {
        const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (!d) return;
        const n = (i + d + tabs.length) % tabs.length;
        pick(n);
        tabs[n].focus();
      });
    });
    list.hidden = false;
    pick(0);
  }

  const copy = async (button, source, done) => {
    const label = button.dataset.label || (button.dataset.label = button.textContent);
    const said = button.parentElement.querySelector("[data-said]") || $("[data-said]");
    try {
      await navigator.clipboard.writeText(source.textContent);
      button.textContent = "Copied";
      if (said) said.textContent = done;
    } catch {
      source.scrollIntoView({ block: "center" });
      getSelection().selectAllChildren(source);
      button.textContent = "Text selected";
      if (said) said.textContent = "Copying was blocked. The text is selected: copy it with your keyboard.";
    }
    clearTimeout(button.timer);
    button.timer = setTimeout(() => (button.textContent = label), 2500);
  };
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-copy],[data-copy-cmd]");
    if (!b) return;
    const prompt = $("#prompt");
    if (b.dataset.copyCmd) copy(b, $(`#${b.dataset.copyCmd} code`), "");
    else if (prompt) copy(b, prompt, "Paste it into your agent.");
  });
})();
/* the launch video: a big play button on the poster, and it stops when you scroll on */
(() => {
  const video = document.querySelector("#video video"), play = document.querySelector("#video button");
  if (!video) return;
  play.hidden = false;
  play.addEventListener("click", () => { video.play(); video.focus(); });
  video.addEventListener("play", () => (play.hidden = true));
  new IntersectionObserver(([e]) => e.isIntersecting || video.pause()).observe(video);
})();
