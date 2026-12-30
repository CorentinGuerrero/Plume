function setupTrash({
  api,
  render,
  title,
  run,
  restored,
  emptied,
}: {
  api: Window["plume"];
  render: (container: HTMLElement, markdown: string) => Promise<unknown>;
  title: (body: string) => string;
  run: (fn: () => Promise<void>) => Promise<void>;
  restored: (ids: string[], locked: number) => Promise<void>;
  emptied: () => Promise<void>;
}) {
  const el = <T extends string>(id: T) =>
    document.getElementById(id) as Control<T>;
  const dialog = el("trash"),
    list = el("trashList"),
    query = el("trashQuery"),
    all = el("trashAll");
  type Item = import("./models").Trashed;
  let items: Item[] = [],
    shown: Item | undefined;
  const picked = new Set<string>();
  const plural = (n: number) => n + (n > 1 ? " notes" : " note");
  const folderOf = (n: Item) => n.id.slice(0, Math.max(0, n.id.lastIndexOf("/")));
  const found = () => {
    const q = query.value.toLowerCase().trim();
    return items.filter((n) =>
      (folderOf(n) + "\n" + n.body).toLowerCase().includes(q),
    );
  };
  // Checked notes, or else the one being read.
  const targets = () =>
    picked.size ? [...picked] : shown ? [shown.name] : [];
  function buttons() {
    const n = targets().length,
      visible = found();
    el("trashRestore").disabled = el("trashDelete").disabled = !n;
    el("trashRestore").textContent = n > 1 ? "Restaurer (" + n + ")" : "Restaurer";
    all.checked = !!visible.length && visible.every((x) => picked.has(x.name));
    all.disabled = !visible.length;
    el("trashEmpty").disabled = !items.length;
  }
  function read(item?: Item) {
    shown = item;
    for (const row of list.querySelectorAll<HTMLElement>("[data-name]"))
      row.classList.toggle("active", row.dataset.name === item?.name);
    el("trashWhere").textContent = item
      ? (item.known
          ? "Vient de " + (folderOf(item) || "Sans dossier")
          : "Dossier d’origine inconnu") +
        (item.localOnly ? " · sera restaurée sur ce Mac, avec un cadenas" : "")
      : "";
    const preview = el("trashPreview");
    preview.replaceChildren();
    preview.scrollTop = 0;
    if (item) render(preview, item.body).catch((e) => state(e.message));
    buttons();
  }
  function state(text = "") {
    el("trashState").textContent = text;
  }
  function draw() {
    const visible = found();
    list.replaceChildren(
      ...visible.map((n) => {
        const row = document.createElement("div"),
          check = document.createElement("input"),
          open = document.createElement("button"),
          name = document.createElement("strong"),
          meta = document.createElement("small");
        row.dataset.name = n.name;
        check.type = "checkbox";
        check.checked = picked.has(n.name);
        check.setAttribute("aria-label", "Sélectionner " + title(n.body));
        check.onchange = () => {
          if (check.checked) picked.add(n.name);
          else picked.delete(n.name);
          buttons();
        };
        name.textContent = title(n.body);
        meta.textContent =
          new Date(n.date).toLocaleDateString("fr-FR", {
            day: "numeric",
            month: "short",
          }) + (folderOf(n) ? " · " + folderOf(n) : "");
        open.type = "button";
        open.append(name, meta);
        open.onclick = () => read(n);
        row.append(check, open);
        return row;
      }),
    );
    if (!visible.length)
      list.textContent = items.length
        ? "Aucun résultat"
        : "La Corbeille est vide.";
    read(visible.find((n) => n.name === shown?.name) || visible[0]);
  }
  async function load() {
    items = await api.trash();
    for (const name of picked)
      if (!items.some((n) => n.name === name)) picked.delete(name);
    draw();
  }
  // Errors belong in the dialog: the page behind it is hidden.
  const attempt = (fn: () => Promise<void>) =>
    run(async () => {
      state();
      try {
        await fn();
      } catch (e) {
        state(
          e.message.replace(/^Error invoking remote method '\w+': (Error: )?/, ""),
        );
      }
    });
  function remove(names: string[], text: string) {
    if (!names.length || !confirm(text)) return;
    attempt(async () => {
      await api.purge(names);
      await load();
      await emptied();
    });
  }
  query.oninput = draw;
  all.onchange = () => {
    for (const n of found())
      if (all.checked) picked.add(n.name);
      else picked.delete(n.name);
    draw();
  };
  el("trashClose").onclick = () => dialog.close();
  el("trashRestore").onclick = () =>
    attempt(async () => {
      const names = targets();
      const locked = items.filter(
        (n) => names.includes(n.name) && !n.known,
      ).length;
      const ids = await api.restore(names);
      picked.clear();
      dialog.close();
      await restored(ids, locked);
    });
  el("trashDelete").onclick = () => {
    const names = targets();
    remove(
      names,
      "Supprimer définitivement " + plural(names.length) + " de ce Mac ?",
    );
  };
  el("trashEmpty").onclick = () =>
    remove(
      items.map((n) => n.name),
      "Vider la Corbeille ? " +
        plural(items.length) +
        (items.length > 1 ? " seront supprimées" : " sera supprimée") +
        " définitivement de ce Mac.",
    );
  return () => {
    query.value = "";
    picked.clear();
    shown = undefined;
    dialog.showModal();
    attempt(load);
  };
}
