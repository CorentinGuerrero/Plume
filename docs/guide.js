{
  const sections = [...document.querySelectorAll("main section")], toc = document.querySelector("#toc"),
    find = document.querySelector("#find"), found = document.querySelector("#found");
  const plain = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").replaceAll("’", "'").toLowerCase();
  const links = sections.map((s) => {
    const a = document.createElement("a");
    a.href = "#" + s.id;
    a.textContent = s.querySelector("h2").textContent;
    toc.append(a);
    return a;
  });
  const texts = sections.map((s) => plain(s.textContent));
  find.oninput = () => {
    const words = plain(find.value).split(/\s+/).filter(Boolean);
    let count = 0;
    sections.forEach((s, i) => {
      s.hidden = links[i].hidden = !words.every((w) => texts[i].includes(w));
      if (!s.hidden) count++;
    });
    found.textContent = !words.length ? "" : count ? count + (count > 1 ? " chapitres en parlent" : " chapitre en parle") : "Rien trouvé. Essaie un autre mot.";
  };
  // A chapter hidden by the search opens again when a link leads to it.
  addEventListener("hashchange", () => {
    const target = document.getElementById(location.hash.slice(1));
    if (target?.hidden) { find.value = ""; find.oninput(); target.scrollIntoView(); }
  });
  function here() {
    const last = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
    const shown = sections.filter((s) => !s.hidden);
    const now = last ? shown.at(-1) : shown.findLast((s) => s.getBoundingClientRect().top < 160);
    links.forEach((a, i) => (sections[i] === now ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current")));
  }
  addEventListener("scroll", here, { passive: true });
  here();
}
