{
  const $ = (s) => document.querySelector(s);
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  // Quick capture: it plays by itself until someone takes over.
  const idea = $("#idea"), lines = $("#lines");
  const title = new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  $("#today").textContent = title[0].toUpperCase() + title.slice(1);
  let mine = false;
  function keep(text) {
    const from = idea.getBoundingClientRect(), p = document.createElement("p"), b = document.createElement("b");
    b.textContent = new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
    p.append(b, " " + text);
    lines.append(p);
    while (lines.children.length > 4) lines.firstElementChild.remove();
    if (calm) return;
    const to = p.getBoundingClientRect();
    p.animate(
      [{ transform: `translate(${from.left - to.left}px,${from.top - to.top}px) scale(1.15) rotate(-2deg)`, opacity: 0.2 }, { transform: "none", opacity: 1 }],
      { duration: 620, easing: "cubic-bezier(.2,1.1,.3,1)" },
    );
  }
  $("#bar").onsubmit = (e) => {
    e.preventDefault();
    const text = idea.value.trim();
    if (!mine) idea.value = "";
    take();
    if (text) keep(text);
    idea.value = "";
    idea.focus({ preventScroll: true });
  };
  function take() {
    if (mine) return;
    mine = true;
    lines.setAttribute("aria-live", "polite");
  }
  idea.onfocus = () => {
    if (!mine) idea.value = "";
    take();
  };
  addEventListener("keydown", (e) => {
    if (e.code === "Space" && e.ctrlKey && e.altKey) {
      e.preventDefault();
      idea.focus({ preventScroll: true });
      idea.scrollIntoView({ block: "center" });
    }
  });
  async function play() {
    lines.removeAttribute("aria-live");
    for (const text of ["Racheter du café", "Demander la clé à Inès", "Relire le chapitre deux"]) {
      for (let i = 1; i <= text.length; i++) {
        if (mine) return;
        idea.value = text.slice(0, i);
        await wait(45 + Math.random() * 60);
      }
      await wait(650);
      if (mine) return;
      idea.value = "";
      keep(text);
      await wait(1700);
    }
  }
  if (!calm) {
    const seen = new IntersectionObserver(([x]) => {
      if (!x.isIntersecting) return;
      seen.disconnect();
      play();
    }, { threshold: 0.6 });
    seen.observe($("#bar"));
  }

  // Day and night, one slider.
  const shot = $("#shot"), night = $("#night");
  const slide = () => shot.style.setProperty("--at", night.value + "%");
  night.oninput = slide;
  slide();

  // What an online model receives.
  const note = [
    "Rappeler ", ["Inès Fabre", "Personne 1"], " au ", ["06 39 98 14 02", "Téléphone 1"],
    " pour l’acompte. Envoyer le reçu à ", ["ines@exemple.fr", "E-mail 1"], ", virement depuis le ",
    ["FR76 3000 6000 0112 3456 7890 189", "IBAN 1"], ".",
  ];
  const hide = $("#hide"), box = $("#masked");
  function show(on) {
    hide.setAttribute("aria-pressed", String(on));
    hide.textContent = on ? "Voir ta note" : "Voir ce que l’IA reçoit";
    box.replaceChildren(...note.map((part, i) => {
      if (typeof part === "string") return part;
      if (!on) return part[0];
      const m = document.createElement("mark");
      m.textContent = "⟦" + part[1] + "⟧";
      if (!calm) m.animate([{ transform: "scale(.6)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 320, delay: i * 55, fill: "backwards", easing: "cubic-bezier(.2,1.5,.4,1)" });
      return m;
    }));
  }
  hide.onclick = () => show(hide.getAttribute("aria-pressed") !== "true");
  show(false);

  // The header reads well over both grounds, and the window leans back.
  const header = $("header"), solid = [...document.querySelectorAll("[data-solid]")];
  let before = scrollY;
  function scroll() {
    // It steps aside while reading down and comes back on the way up.
    if (Math.abs(scrollY - before) > 6) {
      header.classList.toggle("away", scrollY > before && scrollY > 200);
      before = scrollY;
    }
    header.classList.toggle("moved", scrollY > 60);
    header.classList.toggle("on-paper", solid.some((el) => {
      const r = el.getBoundingClientRect();
      return r.top < 36 && r.bottom > 36;
    }));
    if (calm) return;
    const t = Math.min(1, Math.max(0, (shot.parentElement.getBoundingClientRect().top + 120) / innerHeight));
    shot.style.setProperty("--tilt", 24 * t + "deg");
    shot.style.setProperty("--size", 1 - 0.1 * t);
  }
  addEventListener("scroll", scroll, { passive: true });
  addEventListener("resize", scroll);
  scroll();

  // Straight to the file when GitHub answers, to the releases page otherwise.
  fetch("https://api.github.com/repos/CorentinGuerrero/Plume/releases/latest")
    .then((r) => (r.ok ? r.json() : Promise.reject()))
    .then((release) => {
      for (const a of document.querySelectorAll("[data-dmg]")) {
        const file = release.assets.find((f) => f.name.endsWith("-" + a.dataset.dmg + ".dmg"));
        if (file) a.href = file.browser_download_url;
      }
    })
    .catch(() => {});
}
