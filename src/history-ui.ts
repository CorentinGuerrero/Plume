function setupHistory({
  api,
  run,
  current,
  connected,
  restored,
}: {
  api: Window["plume"];
  run: (fn: () => Promise<void>) => Promise<void>;
  // Saves pending edits, then returns the open note.
  current: () => Promise<import("./models").Note>;
  connected: () => boolean;
  restored: (note: import("./models").Note, kept: boolean) => Promise<void>;
}) {
  const el = <T extends string>(id: T) =>
    document.getElementById(id) as Control<T>;
  const dialog = el("history"),
    list = el("historyList"),
    preview = el("historyPreview"),
    changes = el("historyChanges");
  let note: import("./models").Note,
    shown = "",
    text = "",
    request = 0;
  const state = (value = "") => {
    el("historyState").textContent = value;
  };
  const failed = (e: Error) =>
    state(
      e.message.replace(/^Error invoking remote method '\w+': (Error: )?/, ""),
    );
  async function draw() {
    const token = ++request;
    const same = text === note.body;
    el("historyRestore").disabled = !shown || same;
    preview.replaceChildren();
    if (!shown) return;
    const parts =
      changes.checked && !same
        ? await api.aiDiff({ before: note.body, after: text })
        : null;
    if (token !== request) return;
    preview.replaceChildren(
      ...(parts || [{ value: text, added: false, removed: false }]).map(
        (part) => {
          const span = document.createElement(
            part.added ? "ins" : part.removed ? "del" : "span",
          );
          span.textContent = part.value;
          return span;
        },
      ),
    );
    preview.scrollTop = 0;
    preview.querySelector("ins, del")?.scrollIntoView?.({ block: "center" });
    el("historyLegend").textContent = same
      ? "Identique au texte actuel."
      : parts
        ? "En restaurant, le vert reviendra et le rouge disparaîtra."
        : "Texte complet de cette version.";
  }
  async function read(oid: string) {
    const token = ++request;
    shown = "";
    for (const row of list.querySelectorAll<HTMLElement>("[data-name]"))
      row.classList.toggle("active", row.dataset.name === oid);
    const body = await api.version({ id: note.id, oid });
    if (token !== request) return;
    shown = oid;
    text = body;
    await draw();
  }
  async function load() {
    note = await current();
    const versions = await api.history(note.id);
    list.replaceChildren(
      ...versions.map((v) => {
        const row = document.createElement("div"),
          open = document.createElement("button"),
          day = document.createElement("strong"),
          time = document.createElement("small");
        row.dataset.name = v.oid;
        const date = new Date(v.date);
        day.textContent = date.toLocaleDateString("fr-FR", {
          weekday: "short",
          day: "numeric",
          month: "long",
          year: "numeric",
        });
        time.textContent = date.toLocaleTimeString("fr-FR", {
          hour: "2-digit",
          minute: "2-digit",
        });
        open.type = "button";
        open.append(day, time);
        open.onclick = () => read(v.oid).catch(failed);
        row.append(open);
        return row;
      }),
    );
    if (!versions.length) {
      list.textContent = connected()
        ? "Aucune version pour cette note. Il s’en crée une à chaque synchronisation."
        : "L’historique vient de la synchronisation GitHub. Connecte un dépôt pour garder les versions de tes notes.";
      return;
    }
    // Start with the latest version that differs from the open text.
    await read(versions[0].oid);
    if (text === note.body && versions[1]) await read(versions[1].oid);
  }
  changes.onchange = () => {
    draw().catch(failed);
  };
  el("historyClose").onclick = () => dialog.close();
  el("historyRestore").onclick = () =>
    run(async () => {
      state();
      try {
        const result = await api.restoreVersion({
          id: note.id,
          rev: note.rev,
          oid: shown,
        });
        dialog.close();
        await restored(result.note, result.kept);
      } catch (e) {
        failed(e);
      }
    });
  return () => {
    shown = text = "";
    state();
    list.textContent = "Chargement…";
    el("historyLegend").textContent = "";
    preview.replaceChildren();
    el("historyRestore").disabled = true;
    dialog.showModal();
    run(() => load().catch(failed));
  };
}
