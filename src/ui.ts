type NoteRecord = import("./models").Note;
type DragItem = { source: string; folder?: boolean };
const parentOf = (id: string) => id.slice(0, Math.max(0, id.lastIndexOf("/")));
const leaf = (id: string) => id.split("/").pop();
const joinPath = (dir: string, name: string) => (dir ? dir + "/" + name : name);
const inside = (id: string, path: string) =>
  id === path || id.startsWith(path + "/");
const favorite = (n: NoteRecord) => data.favorites?.includes(leaf(n.id));
const tagsOf = (body: string) => {
  const { front, rest } = frontMatter.split(body);
  return [
    ...new Set([
      ...(front?.tags || []),
      ...Array.from(
        withoutCode(rest).matchAll(/(?:^|\s)#([\p{L}\p{N}_][\p{L}\p{M}\p{N}_/-]*)/gu),
        (m) => m[1].toLowerCase(),
      ),
    ]),
  ];
};
const views: Record<string, string> = {
  notes: "Toutes les notes",
  star: "Favoris",
  inbox: "Sans dossier",
};
let scope = "notes",
  pathFilter = "",
  alpha = localStorage.sort === "alpha",
  drag: DragItem | null;
const collapsedFolders = new Set(JSON.parse(localStorage.collapsed || "[]"));
const node = <T extends keyof HTMLElementTagNameMap>(
  tag: T,
  txt = "",
  cls = "",
) => {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = txt;
  return el;
};
function button(title: string, symbol: string | null, click: () => void) {
  const b = node("button");
  b.title = title;
  b.setAttribute("aria-label", title);
  b.onclick = click;
  if (symbol) b.append(icon(symbol));
  return b;
}
function visible() {
  const q = $("#query").value.toLowerCase().trim();
  const list = data.notes.filter(
    (n) => n.body.toLowerCase().includes(q) && matches(n, scope, pathFilter),
  );
  return list.sort((a, b) =>
    alpha ? titleOf(a).localeCompare(titleOf(b), "fr") : b.date - a.date,
  );
}
function matches(n: NoteRecord, key: string, value: string) {
  switch (key) {
    case "folder":
      return inside(n.id, value);
    case "star":
      return favorite(n);
    case "inbox":
      return !parentOf(n.id);
    case "hash":
      return tagsOf(n.body).includes(value);
    default:
      return true;
  }
}
function filter(key: string, value = "") {
  job(async () => {
    await flush();
    scope = key;
    pathFilter = value;
    $("#query").value = "";
    const list = visible();
    select(list.find((n) => n.id === current?.id) || list[0]);
    $("nav").scrollTop = 0;
  });
}
function draggable(el: HTMLElement, item: DragItem) {
  el.draggable = true;
  el.ondragstart = (e) => {
    drag = item;
    e.dataTransfer.setData("application/x-plume", item.source);
    e.dataTransfer.effectAllowed = "move";
  };
  el.ondragend = () => {
    drag = null;
    document
      .querySelectorAll(".drop")
      .forEach((x) => x.classList.remove("drop"));
  };
}
function target(el: HTMLElement, dir: string) {
  el.ondragover = (e) => {
    if (
      !drag ||
      parentOf(drag.source) === dir ||
      (drag.folder && inside(dir, drag.source))
    )
      return;
    e.preventDefault();
    el.classList.add("drop");
  };
  el.ondragleave = (e) => {
    if (!(e.relatedTarget instanceof Node) || !el.contains(e.relatedTarget))
      el.classList.remove("drop");
  };
  el.ondrop = (e) => {
    e.preventDefault();
    el.classList.remove("drop");
    if (!drag || parentOf(drag.source) === dir) return;
    const { source, folder } = drag;
    drag = null;
    organize(
      folder ? "rename" : "move",
      source,
      folder ? joinPath(dir, leaf(source)) : dir,
    );
  };
}
function localRoot(id: string) {
  if (!id) return "";
  const key = id.normalize("NFC").toLowerCase();
  return (
    (data.localOnly || [])
      .filter((rule) => inside(key, rule.normalize("NFC").toLowerCase()))
      .sort((a, b) => a.length - b.length)[0] || ""
  );
}
function privacyLabel(id: string) {
  const inherited = localRoot(parentOf(id));
  if (inherited) return "Sur ce Mac · hérité de " + inherited;
  return localRoot(id)
    ? "Réactiver la synchronisation GitHub"
    : "Garder sur ce Mac, sans synchronisation GitHub";
}
function togglePrivacy(id: string, folder = false) {
  if (!id || localRoot(parentOf(id))) return;
  if (busy) {
    warn(
      "Synchronisation déjà en cours. Attends la fin du transfert avant de modifier ce réglage.",
    );
    return;
  }
  const pause = !localRoot(id);
  const subject = folder
    ? "Le dossier « " + id + " » et ses sous-dossiers"
    : "Cette note";
  const prompt = pause
    ? subject +
      (folder ? " ne seront plus synchronisés" : " ne sera plus synchronisée") +
      (data.url
        ? ". La copie sur GitHub sera supprimée à la prochaine synchronisation et ira dans la Corbeille de tes autres appareils. Les anciennes versions restent dans l’historique du dépôt."
        : ".")
    : "Réactiver la synchronisation GitHub ? Les modifications locales pourront être envoyées au dépôt.";
  if (confirm(prompt)) organize("privacy", id, "", pause);
}
function sidebar() {
  const folders = data.folders || [],
    tags = new Map();
  for (const n of data.notes)
    for (const t of tagsOf(n.body)) tags.set(t, (tags.get(t) || 0) + 1);
  for (const id of ["views", "folders", "tags"]) $("#" + id).replaceChildren();
  function row(key: string, value: string, label: string, count?: number) {
    const b = button(label, key, () => filter(key, value));
    b.append(
      node("span", label),
      node(
        "small",
        String(
          count ?? data.notes.filter((n) => matches(n, key, value)).length,
        ),
      ),
    );
    b.className = "item";
    if (scope === key && pathFilter === value) b.classList.add("active");
    return b;
  }
  for (const [key, label] of Object.entries(views)) {
    const b = row(key, "", label);
    if (key !== "star") target(b, "");
    $("#views").append(b);
  }
  const map = button("Graphe des notes (⌘ ⇧ G)", "graph", () => openGraph());
  map.append(node("span", "Graphe"));
  map.className = "item";
  $("#views").append(map);
  const bin = button("Corbeille", "trash", () => openTrash());
  bin.append(node("span", "Corbeille"), node("small", String(data.trash || "")));
  bin.className = "item";
  $("#views").append(bin);
  function tree(dir: string, container: HTMLElement) {
    for (const f of folders.filter((x) => parentOf(x) === dir)) {
      const line = node("div", "", "folderLine"),
        b = row("folder", f, leaf(f));
      const toggle = button(
        collapsedFolders.has(f) ? "Déplier" : "Replier",
        collapsedFolders.has(f) ? "right" : "down",
        () => {
          if (!collapsedFolders.delete(f)) collapsedFolders.add(f);
          localStorage.collapsed = JSON.stringify([...collapsedFolders]);
          sidebar();
        },
      );
      if (!folders.some((x) => parentOf(x) === f)) toggle.className = "empty";
      const privacy = button(
        privacyLabel(f),
        localRoot(f) ? "lock" : "unlock",
        () => togglePrivacy(f, true),
      );
      privacy.disabled = !!localRoot(parentOf(f));
      if (localRoot(f)) {
        b.firstChild.replaceWith(icon("lock"));
        b.title = f + " · Sur ce Mac";
      }
      line.append(
        toggle,
        b,
        privacy,
        button("Créer un sous-dossier", "plus", () => startFolder(f)),
        button("Renommer", "pen", () => manage("rename", f)),
        button("Supprimer le dossier", "trash", () => manage("delete", f)),
      );
      draggable(b, { source: f, folder: true });
      target(line, f);
      container.append(line);
      if (!collapsedFolders.has(f)) {
        const children = node("div", "", "children");
        container.append(children);
        tree(f, children);
      }
    }
  }
  tree("", $("#folders"));
  if (!folders.length) {
    const first = button("Créer un dossier", "folder", () => startFolder());
    first.append("Nouveau dossier");
    first.className = "item";
    $("#folders").append(first);
  }
  for (const t of [...tags.keys()].sort())
    $("#tags").append(row("hash", t, t, tags.get(t)));
  if (!tags.size) $("#tags").append(node("p", "Écris #idée dans une note."));
}
function organize(
  action: import("./models").Organize["action"],
  source: string,
  target = "",
  localOnly = false,
) {
  return job(async () => {
    await flush();
    if (!api.organize)
      throw Error(
        "Ferme complètement Plume avec ⌘ Q puis relance-la pour charger la nouvelle version.",
      );
    if (busy && action !== "create")
      throw Error("Réessaie à la fin de la synchronisation.");
    const n = data.notes.find((x) => x.id === source);
    let id = current?.id;
    if (action === "move" && parentOf(source) === target) return;
    if (action === "favorite" && current?.id !== source) return;
    data = await api.organize({
      action,
      source,
      target,
      rev: n?.rev,
      localOnly,
    });
    warn();
    if (action === "rename") {
      if (id && inside(id, source)) id = target + id.slice(source.length);
      if (scope === "folder" && inside(pathFilter, source))
        pathFilter = target + pathFilter.slice(source.length);
    }
    if (action === "move" && id === source) id = joinPath(target, leaf(source));
    if (
      action === "create" ||
      (action === "move" && current?.id === source) ||
      (action === "delete" && scope === "folder" && inside(pathFilter, source))
    ) {
      pathFilter = action === "delete" ? parentOf(source) : target;
      scope = pathFilter ? "folder" : "inbox";
      $("#query").value = "";
    }
    for (let d = pathFilter; d; d = parentOf(d)) collapsedFolders.delete(d);
    const list = visible(),
      next = list.find((n) => n.id === id) || list[0];
    if (next && next.id === current?.id && next.rev === current.rev) refresh();
    else select(next);
    schedule();
  });
}
function folderContents(folder: string) {
  const notes = data.notes.filter((n) => inside(n.id, folder)).length,
    folders = data.folders.filter((f) => f !== folder && inside(f, folder)).length;
  const count = (n: number, one: string, many: string) =>
    n ? [n + " " + (n > 1 ? many : one)] : [];
  const parts = [
    ...count(notes, "note", "notes"),
    ...count(folders, "sous-dossier", "sous-dossiers"),
  ];
  if (!parts.length) return "« " + folder + " » est vide.";
  return (
    "« " +
    folder +
    " » contient " +
    parts.join(" et ") +
    "." +
    (notes
      ? " Les notes iront dans la Corbeille" +
        (data.url && !localRoot(folder) ? " et quitteront GitHub" : "") +
        "."
      : "")
  );
}
function manage(action: "rename" | "delete" | "move", source: string) {
  const modal = $("#manage"),
    name = $("#name"),
    dest = $("#destination");
  $("#heading").textContent = {
    rename: "Renommer le dossier",
    delete: "Supprimer ce dossier ?",
    move: "Déplacer la note",
  }[action];
  $("#context").textContent =
    action === "move"
      ? titleOf(current)
      : action === "delete"
        ? folderContents(source)
        : source || "Notes";
  name.hidden = action !== "rename";
  name.required = !name.hidden;
  name.oninput = () => name.setCustomValidity("");
  name.setCustomValidity("");
  name.value = action === "rename" ? leaf(source) : "";
  dest.hidden = action !== "move";
  dest.replaceChildren(
    ...["", ...(data.folders || [])].map(
      (d) => new Option(d || "Sans dossier", d),
    ),
  );
  dest.value = parentOf(source);
  $("#apply").textContent = {
    rename: "Renommer",
    delete: "Supprimer",
    move: "Déplacer",
  }[action];
  $("#manager").onsubmit = (e) => {
    e.preventDefault();
    const value = name.value.trim().normalize("NFC");
    if (!name.hidden && (!value || value.includes("/"))) {
      name.setCustomValidity("Indique un nom sans barre oblique.");
      name.reportValidity();
      return;
    }
    modal.close();
    organize(
      action,
      source,
      action === "move"
        ? dest.value
        : joinPath(action === "rename" ? parentOf(source) : source, value),
    );
  };
  modal.showModal();
  if (!name.hidden) name.select();
}

const $ = <T extends string>(s: T) => document.querySelector(s) as Selected<T>,
  api = window.plume,
  editor = CodeMirror($("#body"), {
    mode: {
      name: "markdown",
      highlightFormatting: true,
      taskLists: true,
      strikethrough: true,
    },
    theme: "plume",
    lineWrapping: true,
    spellcheck: true,
    dragDrop: false,
    screenReaderLabel: "Note Markdown",
    placeholder: "Écris ici… Ajoute un #mot-clé pour organiser tes idées.",
    styleActiveLine: { nonEmpty: true },
    indentUnit: 2,
    tabSize: 2,
    extraKeys: {
      Tab: indentText,
      "Shift-Tab": "indentLess",
      Enter: "newlineAndIndentContinueMarkdownList",
    },
  });
const tables = attachTables(editor, changed, (href) =>
  api.openSource(href).catch((e) => warn(e.message)),
);
let data: Awaited<ReturnType<typeof api.list>> = {
    notes: [],
    folders: [],
    trash: 0,
    localOnly: [],
    favorites: [],
    url: undefined,
    last: undefined,
    pending: false,
  },
  current: import("./models").Note | undefined,
  dirty = false,
  busy = false,
  timer: ReturnType<typeof setTimeout>,
  auto: ReturnType<typeof setTimeout>,
  queue = Promise.resolve();
function warn(message = "") {
  $("#alert").hidden = !message;
  $("#alert").textContent = message;
}
function setLocked(value: boolean) {
  titleInput.readOnly = value;
  editor.setOption("readOnly", value);
  lockFront();
}
function job(fn: () => Promise<void>) {
  queue = queue
    .then(async () => {
      const lock = fn !== flush;
      if (lock) setLocked(true);
      try {
        await fn();
      } finally {
        if (lock) setLocked(false);
      }
    })
    .catch((e) => {
      warn(e.message);
      $("#saved").textContent = dirty ? "Échec de sauvegarde" : "";
    });
  return queue;
}
const titleInput = $("#title");
let prefs: Prefs | undefined;
const ai = setupAI({
  prefs: () => prefs,
  api,
  open: openNote,
  editor,
  tables,
  render: renderMarkdown,
  context: () => ({
    note: current,
    title: titleInput.value,
    folder: current
      ? parentOf(current.id)
      : scope === "folder"
        ? pathFilter
        : "",
    private: !!localRoot(
      current?.id || (scope === "folder" ? pathFilter : ""),
    ),
    preview: $("#body").hidden,
  }),
  write: () => {
    if ($("#body").hidden) mode(false);
  },
  label: (title, tags) => {
    if (title) {
      titleInput.select();
      // Unlike an assignment, this keeps the field's own undo history.
      if (!document.execCommand?.("insertText", false, title)) {
        titleInput.value = title;
        changed();
      }
    }
    const known = tagsOf(content());
    const added = [...new Set(tags.map((t) => t.toLowerCase()))].filter(
      (t) => !known.includes(t.slice(1)),
    );
    if (!added.length) return;
    const value = editor.getValue();
    editor.replaceRange(
      (value.trim() ? "\n\n" : "") + added.join(" "),
      editor.posFromIndex(value.trimEnd().length),
      editor.posFromIndex(value.length),
      "+ai",
    );
  },
  create: createNote,
});
async function createNote(body: string, folder: string, localOnly: boolean) {
    let created = false;
    await job(async () => {
      await flush();
      const n = await api.save({ body, folder, localOnly });
      data = await api.list();
      if (!matches(n, scope, pathFilter)) {
        scope = "notes";
        pathFilter = "";
      }
      $("#query").value = "";
      select(n);
      schedule();
      created = true;
    });
    return created;
}
const preferences = setupSettings({
  api,
  changed: (next) => {
    prefs = next;
    $("#dictate").hidden = !(next.dictation && next.helper);
    ai.reload();
    suggest();
  },
});
$("#openSettings").onclick = () =>
  preferences.open().catch((e) => warn(e.message));
api.onSettings?.(() => {
  if (!$("dialog[open]")) $("#openSettings").click();
});
const dictate = setupDictation({
  api,
  context: () => ({
    note: !!current,
    private: !!localRoot(
      current?.id || (scope === "folder" ? pathFilter : ""),
    ),
  }),
  insert: (text) => {
    if (!current) return;
    if ($("#body").hidden) mode(false);
    tables.finish();
    const at = editor.getCursor("to"),
      before = editor.getLine(at.line).slice(0, at.ch);
    editor.replaceRange((/\S$/.test(before) ? " " : "") + text, at, at, "+dictation");
    editor.focus();
  },
  create: (body, localOnly) =>
    createNote(
      body,
      current ? parentOf(current.id) : scope === "folder" ? pathFilter : "",
      localOnly,
    ),
});
$("#dictate").onclick = dictate;
const titleOf = (n: import("./models").Note) => frontMatter.title(n.body);
const dateLabel = (date: number) =>
  new Date(date).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    year:
      new Date(date).getFullYear() === new Date().getFullYear()
        ? undefined
        : "numeric",
  });
function openNote(id: string) {
  return job(async () => {
    await flush();
    const n = data.notes.find((x) => x.id === id);
    if (!n) throw Error("Cette note n’existe plus.");
    if (!visible().includes(n)) {
      scope = "notes";
      pathFilter = "";
      $("#query").value = "";
    }
    select(n);
  });
}
type NoteIndex = Map<string, NoteRecord[]>;
function indexNotes(): NoteIndex {
  const index: NoteIndex = new Map();
  for (const n of [...data.notes].sort((a, b) => b.date - a.date)) {
    const key = linkKey(titleOf(n));
    if (index.has(key)) index.get(key).push(n);
    else index.set(key, [n]);
  }
  return index;
}
// Two notes may share a title: prefer the same folder, then the latest.
function linkedPart(name: string, from = current, index = indexNotes()) {
  if (name.startsWith("#"))
    return from && { note: from, anchor: name.slice(1).trim() };
  const link = splitLink(name, (title) => {
    const same = index.get(linkKey(title));
    return (
      same?.find((n) => parentOf(n.id) === parentOf(from?.id || "")) ||
      same?.[0]
    );
  });
  return link && { note: link.found, anchor: link.anchor };
}
function linkedNote(name: string, from = current, index?: NoteIndex) {
  return linkedPart(name, from, index)?.note;
}
function followLink(name: string) {
  const link = linkedPart(name);
  if (link) {
    const { note, anchor } = link;
    // A link inside the note being read keeps the reading mode.
    if (note.id === current?.id && anchor && $("#body").hidden) {
      const target = readAnchor(anchor);
      if (target) return target.scrollIntoView?.({ behavior: "smooth" });
    }
    const opened = note.id === current?.id ? job(flush) : openNote(note.id);
    return opened.then(() => {
      if (current?.id !== note.id || !anchor) return;
      if ($("#body").hidden) mode(false);
      if (!links.reveal(anchor))
        $("#saved").textContent = "Passage introuvable dans cette note";
    });
  }
  // Only the title: the heading does not exist yet.
  name = name.split("#")[0].trim() || name;
  if (!confirm("Aucune note ne s’appelle « " + name + " ». La créer ?")) return;
  const folder = parentOf(current?.id || ""),
    locked = !!localRoot(current?.id);
  return job(async () => {
    await flush();
    const n = await api.save({
      body: "# " + name + "\n\n",
      folder,
      localOnly: locked,
    });
    data = await api.list();
    if (!matches(n, scope, pathFilter)) {
      scope = "notes";
      pathFilter = "";
    }
    $("#query").value = "";
    select(n);
    schedule();
  });
}
function readAnchor(anchor: string) {
  const article = $("article");
  if (anchor.startsWith("^"))
    return [...article.querySelectorAll<HTMLElement>("[data-block]")].find(
      (x) => x.dataset.block.toLowerCase() === anchor.slice(1).toLowerCase(),
    )?.parentElement;
  const heads = [...article.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6")];
  const named = (text: string) =>
    heads.find((h) => anchorKey(h.textContent) === anchorKey(text));
  return named(anchor) || named(anchor.split("#").pop());
}
function showLinks() {
  const box = $("#links");
  box.replaceChildren();
  if (current) {
    const row = (label: string, notes: NoteRecord[]) => {
      if (!notes.length) return;
      box.append(node("span", label));
      for (const n of notes) {
        const b = button("Ouvrir « " + titleOf(n) + " »", "notes", () =>
          openNote(n.id),
        );
        b.append(titleOf(n));
        box.append(b);
      }
    };
    const index = indexNotes();
    const cited = [...linksOf(current.body).values()]
      .map((name) => linkedNote(name, current, index))
      .filter((n) => n && n.id !== current.id);
    const citing = data.notes.filter(
      (n) =>
        n.id !== current.id &&
        n.body.includes("[[") &&
        [...linksOf(n.body).values()].some(
          (name) => linkedNote(name, n, index)?.id === current.id,
        ),
    );
    row("Cite", [...new Set(cited)]);
    row("Citée par", citing);
    propose(box, index);
  }
  box.hidden = !box.childNodes.length;
}
// Links worth adding, found on this Mac by comparing the words of the notes.
let ideas: { id: string; list: import("./search").Related[] } = {
    id: "",
    list: [],
  },
  ideaTimer: ReturnType<typeof setTimeout>;
const pair = (a: string, b: string) => [leaf(a), leaf(b)].sort().join(" ");
function declined(): string[] {
  try {
    return JSON.parse(localStorage.noLink || "[]");
  } catch {
    return [];
  }
}
function suggest() {
  clearTimeout(ideaTimer);
  ideaTimer = setTimeout(async () => {
    const id = current?.id;
    const list = id && prefs?.links ? await api.related(id).catch((): import("./search").Related[] => []) : [];
    if (id !== current?.id) return;
    ideas = { id, list };
    showLinks();
  }, 500);
}
function propose(box: HTMLElement, index: NoteIndex) {
  if (ideas.id !== current.id) return;
  const no = declined();
  const cited = [...linksOf(editor.getValue()).values()].map(
    (name) => linkedNote(name, current, index)?.id,
  );
  const list = ideas.list.filter(
    (n) =>
      !no.includes(pair(n.id, current.id)) &&
      !cited.includes(n.id) &&
      data.notes.some((x) => x.id === n.id && titleOf(x) === n.title),
  );
  if (!list.length) return;
  box.append(node("span", "À relier ?"));
  for (const n of list) {
    const group = node("span", "", "idea"),
      add = button(
        n.mention
          ? "« " + n.title + " » est cité dans le texte : en faire un lien"
          : "Ajouter un lien vers « " + n.title + " »",
        "plus",
        () => linkIdea(n),
      ),
      no = button("Ne plus proposer « " + n.title + " »", null, () => {
        localStorage.noLink = JSON.stringify(
          [...declined(), pair(n.id, current.id)].slice(-2000),
        );
        showLinks();
      });
    add.append(n.title);
    no.append("×");
    group.append(add, no);
    box.append(group);
  }
}
function linkIdea(n: import("./search").Related) {
  if (editor.getOption("readOnly")) return;
  tables.finish();
  const value = editor.getValue(),
    title = linkName(n.title);
  // Neither code nor an existing link is touched.
  const spare = value.replace(
    new RegExp(codeSource() + "|" + /\[\[[^\]\n]*\]\]|\]\([^)\n]*\)/.source, "gm"),
    (part) => part.replace(/[^\n]/g, "\0"),
  );
  const at = n.mention
    ? [
        ...spare.matchAll(
          new RegExp(n.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"),
        ),
      ].find(
        (m) =>
          !/[\p{L}\p{N}]/u.test(
            (spare[m.index - 1] || "") + (spare[m.index + m[0].length] || ""),
          ),
      )
    : undefined;
  const put = (text: string, from: number, to: number) =>
    editor.replaceRange(
      text,
      editor.posFromIndex(from),
      editor.posFromIndex(to),
      "+link",
    );
  if (at) {
    const line = editor.getLine(editor.posFromIndex(at.index).line);
    // A bar would add a column to a table.
    const same = linkKey(at[0]) === linkKey(title) && at[0] === title;
    put(
      "[[" + title + (same || line.trim().startsWith("|") ? "" : "|" + at[0]) + "]]",
      at.index,
      at.index + at[0].length,
    );
  } else {
    const also = /^Voir aussi : .*\]\]$/m.exec(value);
    // Tags often close a note: the link goes before them.
    const tags = /(?:^|\n)\s*(?:#[^\s#]+[ \t]*)+\s*$/.exec(value);
    const end = value.slice(0, tags ? tags.index : undefined).trimEnd().length;
    if (also) {
      const last = also.index + also[0].length;
      put(", [[" + title + "]]", last, last);
    } else
      put(
        (end ? "\n\n" : "") + "Voir aussi : [[" + title + "]]" + (tags && !end ? "\n\n" : ""),
        end,
        end,
      );
  }
  if ($("#body").hidden) mode(true);
  showLinks();
}
// Renaming a note keeps the links that point to it.
let titleBefore = "";
titleInput.addEventListener("focus", () => {
  titleBefore = titleInput.value;
});
titleInput.addEventListener("change", () => {
  const before = titleBefore,
    after = titleInput.value,
    id = current?.id;
  titleBefore = after;
  if (!id || !linkKey(before) || !linkKey(after)) return;
  if (linkKey(before) === linkKey(after)) return;
  job(async () => {
    await flush();
    // Another note still has this title: the links may be about that one.
    if (linkedNote(before)) return;
    let count = 0;
    const index = indexNotes();
    for (const n of data.notes) {
      // The title of a locked note must not reach a synchronized one.
      if (n.id === current?.id || (localRoot(id) && !localRoot(n.id))) continue;
      // The header of a file is left as it was written.
      const { rest } = frontMatter.split(n.body);
      const body =
        n.body.slice(0, n.body.length - rest.length) +
        renameLinks(
          rest,
          before,
          after,
          (name) => !!linkedNote(name, n, index),
        );
      if (body === n.body) continue;
      await api.save({ ...n, body });
      count++;
    }
    if (!count) return;
    data = await api.list();
    refresh();
    schedule();
    $("#saved").textContent =
      count > 1 ? count + " notes liées mises à jour" : "1 note liée mise à jour";
  });
});
const links = attachLinks(editor, {
  titles: () =>
    data.notes
      .filter(
        (n) =>
          n.id !== current?.id &&
          linkName(titleOf(n)) &&
          titleOf(n) !== "Sans titre" &&
          // Same reason: a synchronized note does not name a locked one.
          (localRoot(current?.id) || !localRoot(n.id)),
      )
      .sort((a, b) => b.date - a.date)
      .map((n) => ({
        id: n.id,
        title: titleOf(n),
        folder: parentOf(n.id),
        body: n.body,
      })),
  own: () => tables.value(),
  open: followLink,
  mark: (target, block, id) =>
    job(async () => {
      await flush();
      const n = data.notes.find((x) => x.id === target.id);
      if (n?.body !== target.body)
        throw Error(
          "Cette note vient de changer. Choisis de nouveau le paragraphe à lier.",
        );
      await api.save({ ...n, body: markBlock(n.body, block.end, id) });
      data = await api.list();
      refresh();
      schedule();
    }),
});
const openGraph = setupGraph({
  open: openNote,
  data: (tags) => {
    const index = indexNotes(),
      nodes: GraphNode[] = data.notes.map((n) => ({
        id: n.id,
        title: titleOf(n),
        tag: "",
        current: n.id === current?.id,
      })),
      at = new Map(nodes.map((n, i) => [n.id, i])),
      edges = new Map<string, [number, number]>();
    const join = (a: number, b: number) => {
      if (a !== b) edges.set(Math.min(a, b) + "-" + Math.max(a, b), [a, b]);
    };
    data.notes.forEach((n, i) => {
      if (n.body.includes("[["))
        for (const name of linksOf(n.body).values()) {
          const to = linkedNote(name, n, index);
          if (to) join(i, at.get(to.id));
        }
      if (tags)
        for (const tag of tagsOf(n.body)) {
          const id = "#" + tag;
          if (!at.has(id)) {
            at.set(id, nodes.length);
            nodes.push({ id, title: id, tag, current: false });
          }
          join(i, at.get(id));
        }
    });
    return { nodes, edges: [...edges.values()] };
  },
  tag: (tag) => filter("hash", tag),
  ready: () => job(flush),
});
$("#addLink").onclick = links.insert;
const openHistory = setupHistory({
  api,
  run: job,
  connected: () => !!data.url,
  current: async () => {
    await flush();
    return current;
  },
  restored: async (n, kept) => {
    data = await api.list();
    select(data.notes.find((x) => x.id === n.id));
    schedule();
    $("#saved").textContent = kept
      ? "Version restaurée · le texte remplacé est dans la Corbeille"
      : "Version restaurée";
  },
});
$("#openHistory").onclick = openHistory;
const openTrash = setupTrash({
  api,
  render: (box, body) => renderMarkdown(box, frontMatter.readable(body)),
  title: (body) => titleOf({ body } as NoteRecord),
  run: job,
  restored: async (ids, locked) => {
    await flush();
    data = await api.list();
    scope = "notes";
    pathFilter = "";
    $("#query").value = "";
    select(data.notes.find((n) => n.id === ids[0]));
    schedule();
    $("#saved").textContent =
      ids.length > 1 ? ids.length + " notes restaurées" : "Note restaurée";
    if (locked)
      warn(
        "Plume ne connaissait ni le dossier ni le réglage GitHub d’origine de " +
          (locked > 1 ? locked + " notes" : "cette note") +
          ". Par prudence, le cadenas est fermé : rien ne part sur GitHub.",
      );
  },
  emptied: async () => {
    await flush();
    data = await api.list();
    refresh();
  },
});
let sourceSuffix = "";
let heading = false,
  eol = "\n",
  separator = "";
// Header of the open file, edited apart from the text.
let front: Front | undefined,
  // The title field shows the "title" line of the header.
  frontTitled = false,
  frontTitle = "",
  frontNote = "";
const header = () => front?.text.trim()
  ? front.open +
    front.text +
    (front.close.endsWith("\n") ||
    !(heading || (titleInput.value && !frontTitled) || tables.value() || sourceSuffix)
      ? front.close
      : front.close + "\n")
  : "";
const content = () =>
  (
    header() +
    (heading || (titleInput.value && !frontTitled)
      ? "# " + titleInput.value + (separator || (tables.value() ? "\n\n" : ""))
      : "") +
    tables.value() +
    sourceSuffix
  ).replaceAll("\n", eol);
function drawFront() {
  $("#front").hidden = !front;
  if (!front) return;
  const { front: read } = frontMatter.split(header());
  const link = $("#frontLink");
  link.hidden = !read?.url;
  link.title = read?.url || "";
  link.querySelector("span").textContent = read?.url
    ? new URL(read.url).hostname.replace(/^www\./, "")
    : "";
  const day = read?.date
    ? new Date(read.date + "T12:00:00").toLocaleDateString("fr-FR", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "";
  $("#frontInfo").textContent =
    day ||
    (read?.url
      ? "Entête"
      : read
        ? "Entête · " + read.count + (read.count > 1 ? " champs" : " champ")
        : "Entête retirée");
}
const frontLabels: Record<string, string> = {
  url: "Lien",
  link: "Lien",
  source: "Source",
  topic: "Sujet",
  tags: "Étiquettes",
  tag: "Étiquettes",
  captured: "Capturée le",
  clipped: "Capturée le",
  created: "Créée le",
  updated: "Modifiée le",
  published: "Publiée le",
  date: "Date",
  author: "Auteur",
  description: "Description",
  aliases: "Alias",
};
let frontOpen = false,
  // The text of the header instead of its fields.
  frontRaw = false;
function openFront(open: boolean) {
  const toggle = $("#frontToggle");
  frontOpen = open;
  $("#frontPanel").hidden = !open;
  $("#frontText").hidden = !frontRaw;
  $("#frontFields").hidden = frontRaw;
  toggle.classList.toggle("open", open);
  toggle.setAttribute("aria-expanded", String(open));
  toggle.title = open ? "Masquer l’entête" : "Afficher l’entête";
  $("#frontMD").classList.toggle("active", frontRaw);
  $("#frontMD").setAttribute("aria-pressed", String(frontRaw));
}
function frontError(text = "") {
  $("#frontError").textContent = text;
  $("#frontError").hidden = !text;
}
// "2026-12-20T17:15:55+01:00" as written there, not in the time of this Mac.
function dateText(value: string) {
  const m = /^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d)/.exec(value);
  const day = m && new Date(m[1] + "T12:00:00");
  return day && !isNaN(day.getTime())
    ? day.toLocaleDateString("fr-FR", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }) +
        ", " +
        m[2]
    : value;
}
function drawFields() {
  const box = $("#frontFields");
  box.replaceChildren();
  if (!front) return;
  for (const { name, kind, value } of frontMatter.entries(front.text)) {
    const key = name.toLowerCase();
    // Already in the title field above.
    if (key === "title" && frontTitled) continue;
    const label =
        key === "title" ? "Titre d’origine" : frontLabels[key] || name,
      input = node("input"),
      row = node("div");
    let written = value;
    input.dataset.field = name;
    input.dataset.kind = kind;
    input.setAttribute("aria-label", label);
    if (kind === "text" && /^\d{4}-\d\d-\d\d$/.test(value)) input.type = "date";
    input.value = dateText(value);
    if (kind === "raw") input.title = "Se modifie avec le bouton MD";
    if (kind === "list") input.placeholder = "Séparées par des virgules";
    input.onfocus = () => {
      titleBefore = titleInput.value;
      if (!input.readOnly && input.value !== written) input.value = written;
    };
    input.onblur = () => (input.value = dateText(written));
    input.oninput = () => {
      // A date being typed is empty until it is complete.
      if (input.type === "date" && !input.value) return;
      written = input.value;
      setFront(frontMatter.assign(front.text, name, written, kind));
    };
    const remove = button("Retirer « " + label + " »", null, () => {
      setFront(frontMatter.assign(front.text, name));
      leaveFront();
    });
    remove.append("×");
    const text = node("span", label);
    text.title = name;
    row.append(text, input, remove);
    box.append(row);
  }
  const add = node("input");
  add.id = "frontAdd";
  add.placeholder = "+ Ajouter un champ";
  add.setAttribute("aria-label", "Nom du champ à ajouter");
  add.oninput = () => frontError();
  add.onkeydown = (e) => {
    if (e.key !== "Enter" || e.isComposing) return;
    e.preventDefault();
    const name = add.value.trim();
    if (!name) return;
    if (!frontMatter.named(name))
      return frontError("Utilise des lettres, des chiffres ou des tirets pour ce nom.");
    const known = frontMatter
      .entries(front.text)
      .some((x) => x.name.toLowerCase() === name.toLowerCase());
    if (!known)
      setFront(
        frontMatter.assign(front.text, name, "", /^tags?$/i.test(name) ? "list" : "text"),
      );
    drawFields();
    const made = [...box.querySelectorAll<HTMLInputElement>("[data-field]")].find(
      (x) => x.dataset.field.toLowerCase() === name.toLowerCase(),
    );
    (made || titleInput).focus();
  };
  box.append(add);
  lockFront();
}
function fillFront() {
  const area = $("#frontText");
  area.value = front?.text || "";
  area.rows = Math.min(12, area.value.split("\n").length);
  frontError();
  drawFields();
}
function lockFront() {
  const preview = $("#body").hidden,
    locked = titleInput.readOnly || preview;
  $("#frontText").readOnly = locked;
  for (const input of $("#frontFields").querySelectorAll("input"))
    input.readOnly = locked || input.dataset.kind === "raw";
  $("#front").classList.toggle("reading", preview);
  $("#addFront").hidden = preview || !!front;
}
function setFront(text: string) {
  front.text = text;
  const { title } = frontMatter.split(header()).front || {};
  if (!heading && title !== undefined && (frontTitle || !titleInput.value)) {
    titleInput.value = title;
    frontTitle = titleInput.value;
    frontTitled = true;
  } else frontTitled = false;
  drawFront();
  changed();
}
// Without any field left there is no header, and it can be added again.
function leaveFront() {
  if (front && !front.text.trim()) front = undefined;
  fillFront();
  drawFront();
  lockFront();
}
// A header written elsewhere and pasted at the start of a note goes to its
// own place. Returns the text that follows it.
function adoptFront(text: string) {
  if (!current || front || titleInput.readOnly) return;
  const parts = frontMatter.split(text.replace(/\r\n?/g, "\n"));
  if (!parts.front) return;
  let { rest } = parts;
  front = parts.front;
  if (!/\n$/.test(front.close)) front.close += "\n\n";
  if (!titleInput.value) {
    const h = rest.match(/^# ([^\n]*)(\n*)/);
    if (h) rest = rest.slice(h[0].length);
    heading = !!h;
    separator = h?.[2] || "";
    frontTitled = !h && front.title !== undefined;
    titleInput.value = h?.[1] || (frontTitled ? front.title : "");
    frontTitle = frontTitled ? titleInput.value : "";
  }
  fillFront();
  drawFront();
  lockFront();
  changed();
  return rest;
}
titleInput.addEventListener("paste", (e) => {
  if (titleInput.value.slice(titleInput.selectionStart, titleInput.selectionEnd) !== titleInput.value)
    return;
  const text = e.clipboardData?.getData("text/plain") || "";
  if (!frontMatter.split(text.replace(/\r\n?/g, "\n")).front) return;
  const old = titleInput.value;
  titleInput.value = "";
  const rest = adoptFront(text);
  if (rest === undefined) {
    titleInput.value = old;
    return;
  }
  e.preventDefault();
  if (rest) editor.replaceRange(rest, { line: 0, ch: 0 }, { line: 0, ch: 0 }, "+input");
});
editor.on("beforeChange", (_, change) => {
  if (change.origin !== "paste" || change.from.line || change.from.ch) return;
  const rest = adoptFront(change.text.join("\n"));
  if (rest !== undefined) change.update(null, null, rest.split("\n"));
});
$("#addFront").onclick = () => {
  if (!current || front || titleInput.readOnly) return;
  const now = new Date(),
    two = (n: number) => String(n).padStart(2, "0");
  front = frontMatter.split(
    '---\nurl: ""\ndate: ' +
      [now.getFullYear(), two(now.getMonth() + 1), two(now.getDate())].join("-") +
      "\ntags: []\n---\n\n",
  ).front;
  frontRaw = false;
  fillFront();
  openFront(true);
  drawFront();
  lockFront();
  changed();
  $("#frontFields").querySelector("input").focus();
};
$("#frontMD").onclick = () => {
  // Text that is not saved yet stays on screen until it is corrected.
  if (frontRaw && $("#frontError").textContent) return $("#frontText").focus();
  frontRaw = !frontRaw;
  leaveFront();
  openFront(true);
};
$("#frontToggle").onclick = () => openFront(!frontOpen);
$("#frontLink").onclick = () =>
  api.openSource($("#frontLink").title).catch((e) => warn(e.message));
$("#frontText").onfocus = () => (titleBefore = titleInput.value);
$("#frontText").onchange = () => {
  // Links follow a title changed here, as they do from the title field.
  titleInput.dispatchEvent(new Event("change"));
  if (!$("#frontText").value.trim()) leaveFront();
};
$("#frontText").oninput = () => {
  const area = $("#frontText"),
    text = area.value;
  area.rows = Math.min(12, text.split("\n").length);
  const valid = !text.trim() || frontMatter.valid(text);
  // A half-written header would no longer be one for Plume or other tools.
  frontError(
    valid
      ? ""
      : "Entête pas encore enregistrée : écris une ligne « nom: valeur » par champ.",
  );
  if (valid) setFront(text);
};
function refresh() {
  const nav = $("nav"),
    notes = visible();
  nav.replaceChildren();
  sidebar();
  $("#scope").textContent =
    views[scope] || (scope === "hash" ? "#" + pathFilter : leaf(pathFilter));
  $("#count").textContent = String(notes.length);
  $("#sort").title = alpha ? "Trier par date" : "Trier par titre";
  $("#sort").classList.toggle("on", alpha);
  for (const n of notes) {
    const b = button(titleOf(n), null, () =>
      job(async () => {
        await flush();
        select(data.notes.find((x) => x.id === n.id));
      }),
    );
    const title = node("strong", titleOf(n));
    if (favorite(n)) title.prepend(icon("star"));
    if (localRoot(n.id)) {
      title.prepend(icon("lock"));
      b.title += " · Sur ce Mac";
    }
    const desc = frontMatter
      .excerpt(n.body)
      .replace(/[*_`>]/g, "")
      .trim();
    const meta = node("small", dateLabel(n.date));
    if (parentOf(n.id))
      meta.append(icon("folder"), node("span", leaf(parentOf(n.id))));
    b.append(title, node("span", desc || "Aucun texte"), meta);
    b.classList.toggle("active", n.id === current?.id);
    draggable(b, { source: n.id });
    nav.append(b);
  }
  if (!notes.length)
    nav.append(
      node(
        "p",
        $("#query").value
          ? "Aucun résultat"
          : scope === "star"
            ? "Clique sur l’étoile d’une note pour la retrouver ici."
            : "Aucune note ici.",
      ),
    );
  $("#actions").hidden = !current;
  if (current) {
    const privacy = $("#privacy"),
      paused = !!localRoot(current.id);
    privacy.replaceChildren(icon(paused ? "lock" : "unlock"));
    privacy.title = privacyLabel(current.id);
    privacy.setAttribute("aria-label", privacy.title);
    privacy.setAttribute("aria-pressed", String(paused));
    privacy.disabled = !!localRoot(parentOf(current.id));
    if (paused && !dirty)
      $("#saved").textContent = "Sur ce Mac · GitHub désactivé";
    else if (!dirty && $("#saved").textContent.includes("GitHub désactivé"))
      $("#saved").textContent = "Enregistré en local";
  }
  $("#crumb").textContent =
    current && parentOf(current.id)
      ? parentOf(current.id).replaceAll("/", "  ›  ")
      : "Notes";
  $("#star").classList.toggle("on", !!current && !!favorite(current));
  $("#star").title =
    current && favorite(current)
      ? "Retirer des favoris"
      : "Ajouter aux favoris";
  $("#stamp").textContent = current
    ? new Date(current.date).toLocaleString("fr-FR", {
        dateStyle: "long",
        timeStyle: "short",
      })
    : "";
  $("#chips").replaceChildren(
    ...tagsOf(current?.body || "").map((t) => {
      const b = button("Afficher #" + t, null, () => filter("hash", t));
      b.textContent = "#" + t;
      return b;
    }),
  );
  showLinks();
  $("#intro").textContent = data.notes.length
    ? "Crée une note ou change de sélection."
    : "Commence une note ou retrouve ton carnet GitHub.";
  $("#repo").textContent = data.url
    ? (data.url.split(/github.com[:/]/)[1] || data.url).replace(/\.git$/, "")
    : "Connecter GitHub";
  $("#status").textContent = busy
    ? "Synchronisation…"
    : !data.url
      ? "Stockage local"
      : data.pending
        ? "En attente d’envoi"
        : "Synchronisé · " +
          new Date(data.last).toLocaleTimeString("fr-FR", {
            hour: "2-digit",
            minute: "2-digit",
          });
  $("#recover").hidden = !!data.url;
  ai.update();
}
function indentText(cm: Editor) {
  if (
    cm.somethingSelected() ||
    /^\s*(?:[-*+]|\d+[.)])\s/.test(cm.getLine(cm.getCursor().line))
  )
    cm.indentSelection("add");
  else cm.replaceSelection("  ", "end", "+input");
}
const imagePath =
  /^\/Notes\/\.plume-images\/([a-f0-9]{64}\.(?:png|jpg|gif|webp))$/;
function renderMarkdown(
  container: HTMLElement,
  markdown: string,
  missing?: () => void,
  dark = document.body.classList.contains("dark"),
) {
  const renderer = new marked.Renderer();
  renderer.image = ({ href, text }) => {
    const name = imagePath.exec(href)?.[1];
    const span = node("span", text || "Image");
    if (name) span.dataset.photo = name;
    return span.outerHTML;
  };
  container.innerHTML = DOMPurify.sanitize(
    marked.parse(markdown, { renderer, async: false }),
    {
      USE_PROFILES: { html: true },
      FORBID_TAGS: [
        "img",
        "style",
        "form",
        "video",
        "audio",
        "button",
        "picture",
        "source",
      ],
      FORBID_ATTR: ["href", "src", "srcset", "style", "id", "name"],
    },
  );
  for (const td of container.querySelectorAll("td")) {
    const task = td.textContent.trim().match(/^(?:[-*+]\s+)?\[([ xX])\]$/);
    if (task) {
      const box = node("input");
      box.type = "checkbox";
      box.disabled = true;
      box.checked = task[1] !== " ";
      td.replaceChildren(box);
    }
  }
  const noteLinks = [
    ...container.querySelectorAll<HTMLElement>("[data-link]"),
  ];
  const index = noteLinks.length ? indexNotes() : null;
  for (const link of noteLinks) {
    const { link: name, named } = link.dataset;
    const part = linkedPart(name, current, index);
    // "Title#^id" reads better as "Title ¶", "Title#Heading" as "Title › Heading".
    if (named === undefined && part?.anchor)
      link.textContent =
        (name.startsWith("#") ? "" : titleOf(part.note) + " ") +
        (part.anchor.startsWith("^")
          ? "¶"
          : (name.startsWith("#") ? "" : "› ") + part.anchor);
  }
  // Only the note being read has live links, not the previews in dialogs.
  if (container === $("article"))
    for (const link of noteLinks) {
      const { link: name } = link.dataset;
      const part = linkedPart(name, current, index);
      link.classList.toggle(
        "missing",
        !part ||
          (!!part.anchor &&
            !findAnchor(
              part.note.id === current?.id ? markdown : part.note.body,
              part.anchor,
            )),
      );
      link.role = "link";
      link.tabIndex = 0;
      link.onclick = () => followLink(name);
      link.onkeydown = (e) => {
        if (e.key === "Enter") followLink(name);
      };
    }
  const drawings = [
    ...container.querySelectorAll<HTMLElement>("pre > code.language-mermaid"),
  ].map(async (code) => {
    try {
      const img = node("img", "", "diagram");
      img.alt = "Schéma";
      img.src = await diagramURL(code.textContent, dark);
      if (img.decode) await img.decode();
      code.parentElement.replaceWith(img);
    } catch {
      // An invalid diagram stays readable as source code.
    }
  });
  return Promise.all([
    ...drawings,
    ...[...container.querySelectorAll<HTMLElement>("span[data-photo]")].map(
      async (slot) => {
        const img = node("img");
        img.alt = slot.textContent;
        try {
          img.src = await api.imageURL(slot.dataset.photo);
          slot.replaceWith(img);
          if (img.decode) await img.decode();
        } catch {
          const fallback = node("span", "Image indisponible · " + img.alt);
          if (slot.parentNode) slot.replaceWith(fallback);
          else img.replaceWith(fallback);
          if (missing) missing();
          else throw Error("Image indisponible : " + img.alt);
        }
      },
    ),
  ]);
}
const diagrams = attachDiagrams(editor, () =>
  document.body.classList.contains("dark"),
);
$("#addDiagram").onclick = diagrams.insert;
const pictures = new Map();
let pictureTimer: ReturnType<typeof setTimeout>;
function updatePictures() {
  clearTimeout(pictureTimer);
  diagrams.update();
  const keep = new Set();
  editor.operation(() => {
    editor.eachLine((line) => {
      if (!line.text.includes("/Notes/.plume-images/")) return;
      const refs = [
        ...line.text.matchAll(
          /!\[([^\]]*)\]\(\/Notes\/\.plume-images\/([a-f0-9]{64}\.(?:png|jpg|gif|webp))\)/g,
        ),
      ];
      if (!refs.length) return;
      const number = editor.getLineNumber(line);
      if (
        editor
          .getTokenAt({ line: number, ch: refs[0].index + 1 })
          .type?.includes("comment")
      )
        return;
      keep.add(line);
      if (pictures.get(line)?.text === line.text) return;
      pictures.get(line)?.widget.clear();
      const box = node("div", "", "photos");
      const widget = editor.addLineWidget(line, box);
      pictures.set(line, { widget, text: line.text });
      for (const [, alt, name] of refs) {
        const img = node("img");
        img.alt = alt || "Image";
        img.onload = () => {
          if (pictures.get(line)?.widget === widget) widget.changed();
        };
        box.append(img);
        api.imageURL(name).then(
          (url) => {
            img.src = url;
          },
          () => {
            img.alt = "Image indisponible · " + img.alt;
          },
        );
      }
    });
    for (const [line, { widget }] of pictures)
      if (!keep.has(line)) {
        widget.clear();
        pictures.delete(line);
      }
  });
}
function insertImages(files: File[] | FileList, position?: Pos) {
  const selected = Array.from(files).filter((f) => f.type.startsWith("image/"));
  if (!selected.length || !current) return;
  const note = current.id;
  job(async () => {
    if (current?.id !== note) throw Error("La note active a changé.");
    const lines = [];
    for (const file of selected) {
      if (file.size > 12 * 1024 * 1024)
        throw Error("Choisis une image de 12 Mo maximum.");
      const name = await api.addImage(new Uint8Array(await file.arrayBuffer()));
      const label =
        file.name
          .replace(/\.[^.]+$/, "")
          .replace(/[^\p{L}\p{M}\p{N} _-]/gu, " ")
          .trim() || "Image";
      lines.push("![" + label + "](/Notes/.plume-images/" + name + ")");
    }
    const from = position || editor.getCursor("from"),
      to = position || editor.getCursor("to");
    const value = (from.ch ? "\n\n" : "") + lines.join("\n\n") + "\n\n";
    const start = editor.indexFromPos(from);
    editor.replaceRange(value, from, to);
    editor.setCursor(editor.posFromIndex(start + value.length));
    editor.focus();
    await flush();
  });
}
$("#image").onclick = () => $("#imageFile").click();
$("#imageFile").onchange = (e) => {
  insertImages($("#imageFile").files);
  $("#imageFile").value = "";
};
$("#body").addEventListener(
  "paste",
  (e) => {
    const files = Array.from(e.clipboardData.files);
    if (files.some((f) => f.type.startsWith("image/"))) {
      e.preventDefault();
      e.stopPropagation();
      insertImages(files);
    }
  },
  true,
);
$("#body").ondragover = (e) => {
  if (e.dataTransfer.types.includes("Files")) {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  }
};
$("#body").ondrop = (e) => {
  e.preventDefault();
  insertImages(
    e.dataTransfer.files,
    editor.coordsChar({ left: e.clientX, top: e.clientY }, "window"),
  );
};
$("#pdf").onclick = async () => {
  const button = $("#pdf");
  if (!current || button.hasAttribute("aria-busy")) return;
  const page = $("#printNote");
  const snapshot = frontMatter.readable(content());
  const title = titleInput.value || titleOf(current);

  button.setAttribute("aria-busy", "true");
  const label = $("#pdfLabel");
  label.textContent = "Choix…";
  let deadline: ReturnType<typeof setTimeout>;
  try {
    const ticket = await api.choosePDF(title);
    if (!ticket) return;
    label.textContent = "Préparation…";
    let missing = false;
    const timeout = new Promise<never>((_, reject) => {
      deadline = setTimeout(
        () =>
          reject(Error("Préparation du PDF trop longue. Réessaie l’export.")),
        15000,
      );
    });
    const staging = document.createElement("section");
    await Promise.race([
      renderMarkdown(
        staging,
        snapshot,
        () => {
          missing = true;
        },
        false,
      ),
      timeout,
    ]);
    page.replaceChildren(...staging.childNodes);
    label.textContent = "Export…";
    await api.pdf(ticket);
    $("#saved").textContent = "PDF exporté";
    if (missing)
      warn(
        "PDF exporté avec des images indisponibles. Leur emplacement est indiqué dans le document.",
      );
  } catch (error) {
    warn("Export PDF impossible · " + error.message);
  } finally {
    clearTimeout(deadline);
    page.replaceChildren();

    button.removeAttribute("aria-busy");
    label.textContent = "PDF";
  }
};

function mode(preview: boolean) {
  if (preview) tables.finish();
  $("#addTable").hidden = preview;
  $("#addDiagram").hidden = preview;
  $("#addLink").hidden = preview;
  $("#tableSource").disabled = preview;
  $("#image").hidden = preview;
  $("#body").hidden = preview;
  if (!preview) editor.refresh();
  $("article").hidden = !preview;
  lockFront();
  $("#write").hidden = !preview;
  $("#preview").hidden = preview;
  $("#tag").hidden = preview;
  $("#preview").classList.toggle("active", preview);
  document
    .querySelectorAll<HTMLButtonElement>("[data-md]")
    .forEach((b) => (b.disabled = preview));
  if (preview) {
    renderMarkdown($("article"), editor.getValue()).catch((e) =>
      warn(e.message),
    );
    $("article").scrollTop = 0;
  }
}
function stats() {
  const n = (titleInput.value + " " + tables.value())
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  $("#words").textContent = n + (n === 1 ? " mot" : " mots");
}
function select(n: import("./models").Note | undefined) {
  current = n;
  $("#editor").hidden = !n;
  $("#welcome").hidden = !!n;
  const raw = n?.body || "";
  eol = raw.includes("\r\n") ? "\r\n" : "\n";
  const normalized = raw.replaceAll("\r\n", "\n");
  const info = sourceInfo(normalized);
  sourceSuffix = info?.suffix || "";
  const parts = frontMatter.split(
    normalized.slice(0, normalized.length - sourceSuffix.length),
  );
  const text = parts.rest;
  front = parts.front;
  $("#noteSource").hidden = !info;
  $("#noteSource span").textContent = info
    ? new URL(info.url).hostname + " · " + info.date
    : "";
  $("#noteSource span").title = info?.url || "";
  const h = text.match(/^# ([^\n]*)(\n*)/);
  heading = !!h;
  separator = h?.[2] || "";
  frontTitled = !h && front?.title !== undefined;
  titleInput.value = h?.[1] || (frontTitled ? front.title : "");
  frontTitle = frontTitled ? titleInput.value : "";
  fillFront();
  if (frontNote !== n?.id) {
    frontRaw = false;
    openFront(false);
  }
  frontNote = n?.id || "";
  drawFront();
  tables.reset();
  editor.setValue(h ? text.slice(h[0].length) : text);
  editor.clearHistory();
  tables.draw();
  updatePictures();
  editor.scrollTo(0, 0);

  $("#saved").textContent = n ? "Enregistré en local" : "";
  localStorage.setItem("current", n?.id || "");
  mode(false);
  stats();
  refresh();
  suggest();
}
function schedule() {
  clearTimeout(auto);
  if (data.url) auto = setTimeout(() => job(() => sync()), 8000);
}
async function flush() {
  clearTimeout(timer);
  while (dirty) {
    const n = await api.save({ ...current, body: content() });
    data.notes = [n, ...data.notes.filter((x) => x.id !== n.id)];
    current = n;
    if (!localRoot(n.id)) data.pending = true;
    if (n.conflict) {
      data = await api.list();
      warn(
        "Une autre version existe. Ton texte a été enregistré dans une copie.",
      );
    }
    dirty = content() !== n.body;
    localStorage.current = n.id;
    if (!dirty) $("#saved").textContent = "Enregistré en local";
    refresh();
    schedule();
    suggest();
  }
}
function changed() {
  if (frontTitled && titleInput.value !== frontTitle) {
    frontTitle = titleInput.value;
    front.text = frontMatter.retitle(front.text, frontTitle);
    if (!$("#frontError").textContent) fillFront();
  }
  clearTimeout(pictureTimer);
  pictureTimer = setTimeout(updatePictures, 120);
  dirty = true;
  stats();
  $("#saved").textContent = "Enregistrement…";
  clearTimeout(timer);
  timer = setTimeout(() => job(flush), 350);
}
function theme(dark: boolean) {
  document.body.classList.toggle("dark", !!dark);
  $("#theme").replaceChildren(icon(dark ? "sun" : "moon"));
  $("#theme").title = dark ? "Mode clair" : "Mode sombre";
}
theme(
  localStorage.theme
    ? localStorage.theme === "dark"
    : window.matchMedia?.("(prefers-color-scheme: dark)").matches,
);
$("#theme").onclick = () => {
  const dark = !document.body.classList.contains("dark");
  theme(dark);
  localStorage.theme = dark ? "dark" : "light";
  diagrams.update();
  const article = $("article");
  if (!article.hidden && current) {
    const top = article.scrollTop;
    renderMarkdown(article, editor.getValue()).then(
      () => (article.scrollTop = top),
      (e) => warn(e.message),
    );
  }
};
function focusMode(enabled: boolean) {
  document.body.classList.toggle("focus", enabled);
  $("#focus").title = enabled
    ? "Quitter le mode concentration (Échap)"
    : "Mode concentration (⌘ ⇧ F)";
  if (
    enabled &&
    !$("#body").hidden &&
    !document.activeElement?.classList.contains("gridInput")
  )
    editor.focus();
}
$("#focus").onclick = () =>
  focusMode(!document.body.classList.contains("focus"));
$("#sort").onclick = () => {
  alpha = !alpha;
  localStorage.sort = alpha ? "alpha" : "date";
  refresh();
};
const folderForm = $("#newFolder"),
  folderName = $("#folderName");
let folderParent = "";
function startFolder(parent = "") {
  folderParent = parent;
  $("#folderParent").textContent = parent ? "Dans " + parent : "À la racine";
  $("#folderLocal").checked = $("#folderLocal").disabled = !!localRoot(parent);
  folderForm.hidden = false;
  folderName.value = "";
  $("#folderError").textContent = "";
  folderName.focus();
}
function cancelFolder() {
  folderForm.hidden = true;
  $("#addFolder").focus();
}
$("#addFolder").onclick = $("#folderLabel").onclick = () => startFolder();
$("#cancelFolder").onclick = cancelFolder;
folderName.onkeydown = (e) => {
  if (e.key === "Escape") {
    e.preventDefault();
    cancelFolder();
  }
};
folderForm.onsubmit = async (e) => {
  e.preventDefault();
  const name = folderName.value.trim().normalize("NFC");
  const error = $("#folderError");
  if (!name || name.includes("/")) {
    error.textContent = "Indique un nom sans /.";
    return;
  }
  const submit = folderForm.querySelector<HTMLButtonElement>("[type=submit]");
  if (submit.disabled) return;
  submit.disabled = true;
  const target = joinPath(folderParent, name);
  if (data.folders?.includes(target)) {
    error.textContent = "Ce dossier existe déjà.";
    folderName.select();
    submit.disabled = false;
    return;
  }
  error.textContent = "Création…";
  try {
    await organize(
      "create",
      folderParent,
      target,
      $("#folderLocal").checked && !$("#folderLocal").disabled,
    );
    if (data.folders?.includes(target) && !$("#alert").textContent) {
      folderForm.hidden = true;
      $("#folders .active")?.scrollIntoView?.({ block: "nearest" });
    } else {
      error.textContent = $("#alert").textContent || "Création impossible.";
      folderName.select();
    }
  } finally {
    submit.disabled = false;
  }
};
$("#dismiss").onclick = () => $("#manage").close();
$("#move").onclick = () => manage("move", current.id);
$("#star").onclick = () => organize("favorite", current.id);
$("#tag").onclick = () => {
  mode(false);
  editor.focus();
  const end = editor.posFromIndex(editor.getValue().length);
  editor.replaceRange((editor.getValue() ? "\n\n" : "") + "#", end);
  editor.setCursor(editor.posFromIndex(editor.getValue().length));
};
titleInput.oninput = changed;
titleInput.onkeydown = (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    mode(false);
    editor.focus();
    editor.setCursor(0, 0);
  }
};
editor.on("mousedown", (cm, event) => {
  if (
    event.button !== 0 ||
    cm.getOption("readOnly") ||
    !(event.target as Element).closest(".cm-formatting-task")
  )
    return;
  const pos = cm.coordsChar(
    { left: event.clientX, top: event.clientY },
    "window",
  );
  // The checkbox glyph replaces three Markdown characters. Its visual
  // width need not coincide with a particular source column.
  const task = cm
    .getLineTokens(pos.line)
    .find((t) => t.type?.includes("formatting-task"));
  if (!task) return;
  event.preventDefault();
  cm.replaceRange(
    task.string === "[ ]" ? "[x]" : "[ ]",
    { line: pos.line, ch: task.start },
    { line: pos.line, ch: task.end },
  );
});
editor.on("change", (_, change) => {
  if (current && change.origin !== "setValue") changed();
});
if (window.ResizeObserver)
  new ResizeObserver(() => {
    if (!$("#body").hidden) editor.refresh();
  }).observe($("#body"));
$("#query").oninput = refresh;
$("#query").onkeydown = (e) => {
  if (e.key === "Enter") $("nav button")?.click();
};
$("#privacy").onclick = () => togglePrivacy(current?.id);
$("#create").onclick =
  $("#start").onclick =
  $("#createLocal").onclick =
    (event) =>
      job(async () => {
        await flush();
        const folder = scope === "folder" ? pathFilter : "";
        const n = await api.save({
          localOnly:
            (event.target as Element).closest("button").id === "createLocal",
          body: "# " + (scope === "hash" ? "\n\n#" + pathFilter : ""),
          folder,
        });
        if (scope === "star") scope = "notes";
        data = await api.list();
        $("#query").value = "";
        select(n);
        titleInput.focus();
        $("nav").scrollTop = 0;
        schedule();
      });
$("#del").onclick = () =>
  job(async () => {
    await flush();
    if (
      !current ||
      !confirm(
        "Mettre cette note à la Corbeille ?" +
          (data.url && !localRoot(current.id)
            ? " Elle quittera aussi GitHub à la prochaine synchronisation."
            : ""),
      )
    )
      return;
    setLocked(true);
    try {
      await api.remove(current);
      data = await api.list();
      select(visible()[0]);
      schedule();
    } finally {
      setLocked(false);
    }
  });
$("#write").onclick = () => {
  mode(false);
  editor.focus();
};
$("#preview").onclick = () => mode(true);
for (const btn of document.querySelectorAll<HTMLButtonElement>("[data-md]"))
  btn.onclick = () => {
    if (editor.getOption("readOnly")) return;
    const mark = btn.dataset.md,
      from = editor.getCursor("from"),
      to = editor.getCursor("to");
    const line = mark.endsWith(" ");
    const at = line ? { line: from.line, ch: 0 } : from;
    const start = editor.indexFromPos(from),
      end = editor.indexFromPos(to);
    editor.operation(() => {
      editor.replaceRange(
        mark + editor.getRange(at, to) + (line ? "" : mark),
        at,
        to,
      );
      editor.setSelection(
        editor.posFromIndex(start + mark.length),
        editor.posFromIndex(end + mark.length),
      );
    });
    editor.focus();
  };
$("#folder").onclick = () =>
  job(async () => {
    const err = await api.folder();
    if (err) warn(err);
  });
const settings = githubSettings(
  api,
  () => data.url,
  (target) => job(() => sync(target)),
);
$("#github").onclick = $("#recover").onclick = settings;
async function sync(url?: string | import("./models").RepoChoice) {
  if (busy) return;
  if (!url && !data.url) return settings();
  await flush();
  clearTimeout(auto);
  busy = true;
  $("#sync").disabled = true;
  refresh();
  warn();
  api.sync(url).then(
    (next) =>
      job(async () => {
        try {
          if (!next) return;
          data = await api.list();
          if (scope === "folder" && !data.folders.includes(pathFilter)) {
            scope = "notes";
            pathFilter = "";
          }
          const n = data.notes.find((x) => x.id === current?.id);
          if (!dirty && (!current || n?.rev !== current.rev))
            select(n || visible()[0]);
          if (next.conflicts)
            warn(
              "Modifications simultanées détectées. Les textes ont été conservés. Vérifie les notes en double.",
            );
          if (dirty) await flush();
        } finally {
          busy = false;
          $("#sync").disabled = false;
          refresh();
          if (data.pending && data.url) schedule();
        }
      }),
    (e) => {
      busy = false;
      $("#sync").disabled = false;
      refresh();
      warn(e.message);
    },
  );
}
$("#sync").onclick = () => job(() => sync());
document.addEventListener("keydown", (e) => {
  if ($("dialog[open]") || document.activeElement === folderName) return;
  if (e.key === "Escape") focusMode(false);
  if (!(e.metaKey || e.ctrlKey)) return;
  const commands: Record<string, () => void> = {
    p: () => {
      if (current) $("#pdf").click();
    },
    n: () => $("#create").click(),
    k: () => {
      focusMode(false);
      $("#query").focus();
    },
    f: () => $("#focus").click(),
    j: () => {
      if (!$("#aiOpen").hidden) ai.toggle();
    },
    g: () => openGraph(),
    d: () => {
      if (!$("#dictate").hidden) dictate();
    },
    backspace: () => {
      if (current) $("#del").click();
    },
    s: () =>
      job(async () => {
        await flush();
        if (data.url) await sync();
      }),
    b: () => $('[data-md="**"]').click(),
    i: () =>
      e.shiftKey ? $("#openImport").click() : $('[data-md="*"]').click(),
  };
  const key = e.key.toLowerCase();
  if (["f", "g", "d"].includes(key) && !e.shiftKey) return;
  // In a text field, ⌘ ⌫ keeps its macOS meaning: erase to the line start.
  if (
    key === "backspace" &&
    (e.repeat ||
      e.shiftKey ||
      e.altKey ||
      document.activeElement?.closest("input, textarea, select, .CodeMirror"))
  )
    return;
  if (["b", "i"].includes(key) && !e.shiftKey && !editor.hasFocus()) return;
  if (commands[key]) {
    e.preventDefault();
    commands[key]();
  }
});
$("#openSource").onclick = () => {
  const info = sourceInfo(sourceSuffix);
  if (info) api.openSource(info.url).catch((e) => warn(e.message));
};
setupImports({
  api,
  render: renderMarkdown,
  context: () => ({
    note: current,
    folders: data.folders || [],
    localRoot,
    folder: scope === "folder" ? pathFilter : "",
    connected: !!data.url,
  }),
  run: (fn) =>
    job(async () => {
      await flush();
      await fn();
    }),
  commit: async (batch, update, missed) => {
    let id: string;
    if (update) {
      const old = update.note;
      if (current?.id !== old.id || current.rev !== old.rev)
        throw Error("La note a changé, relance l’actualisation.");
      if (update.copy) {
        batch[0].folder = parentOf(old.id);
        batch[0].localOnly = !!localRoot(old.id);
      } else {
        const saved = await api.save({ ...old, body: batch[0].body });
        id = saved.id;
        if (saved.conflict)
          warn("Une modification simultanée a été conservée dans une copie.");
      }
    }
    if (!id) id = await api.importNotes(batch);
    data = await api.list();
    scope = "notes";
    pathFilter = "";
    $("#query").value = "";
    select(data.notes.find((n) => n.id === id));
    schedule();
    $("#saved").textContent = update
      ? "Source actualisée"
      : batch.length === 1
        ? "Note importée"
        : batch.length + " notes importées";
    if (missed)
      warn(
        missed +
          " image(s) non copiée(s). Les références d’origine sont conservées.",
      );
  },
});
// A quick capture for the note being edited is added by the editor itself:
// written behind its back, it would clash with the text being typed.
api.onCaptureOffer?.(({ token, id, text }) => {
  const answer = (step: string) => api.captureAnswer({ token, step });
  if (current?.id !== id) {
    answer("skip");
    return;
  }
  job(async () => {
    await flush();
    if (current?.id !== id) {
      await answer("skip");
      return;
    }
    if (!(await answer("claim"))) return;
    try {
      tables.finish();
      const at = editor.getCursor(),
        value = editor.getValue(),
        kept = value.trimEnd().length;
      editor.replaceRange(
        (kept ? "\n\n" : "") + text + "\n",
        editor.posFromIndex(kept),
        editor.posFromIndex(value.length),
        "+capture",
      );
      // Only when writing at the very end: elsewhere nothing has moved.
      const now = editor.getCursor();
      if (now.line !== at.line || now.ch !== at.ch) editor.setCursor(at);
      if (!$("article").hidden) {
        const top = $("article").scrollTop;
        await renderMarkdown($("article"), editor.getValue());
        $("article").scrollTop = top;
      }
      await flush();
      await answer("done");
    } catch (e) {
      await answer("failed");
      throw e;
    }
  });
});
api.onCaptured?.(({ error }) =>
  job(async () => {
    if (error) {
      warn(error);
      return;
    }
    data = await api.list();
    const n = data.notes.find((x) => x.id === current?.id);
    if (!dirty && n && n.rev !== current.rev) select(n);
    else if (!current && data.notes.length) select(visible()[0]);
    else refresh();
    schedule();
  }),
);
api.onClose(() =>
  job(async () => {
    await flush();
    if (busy) {
      warn("Synchronisation en cours. Fermeture dès la fin du transfert.");
      const check = setInterval(() => {
        if (!busy) {
          clearInterval(check);
          job(async () => {
            await flush();
            api.close();
          });
        }
      }, 200);
    } else api.close();
  }),
);
preferences.load();
job(async () => {
  data = await api.list();
  select(
    data.notes.find((n) => n.id === localStorage.getItem("current")) ||
      data.notes[0],
  );
  if (data.url) await sync();
});
setInterval(() => {
  if (data.url && !busy && !dirty && !$("dialog[open]")) job(() => sync());
}, 120000);
