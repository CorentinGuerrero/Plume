function safeLink(raw: string, base?: string) {
  if (!raw) return "";
  try {
    const u = new URL(raw, base);
    if (["https:", "http:"].includes(u.protocol) && !u.username && !u.password)
      return u.href.replaceAll("(", "%28").replaceAll(")", "%29");
  } catch {}
  return "";
}
type ImportFile = NonNullable<
  Awaited<ReturnType<Window["plume"]["pickImport"]>>
>[number];
interface ImportItem {
  title: string;
  body: string;
  folder: string;
  url?: string;
  path?: string;
  originalTitle?: string;
  header?: string;
  // "---" header of the file, kept as it is.
  front?: string;
  assets?: Map<string, ImportFile>;
  suggestions?: string[];
}
interface RefreshSource {
  note: import("./models").Note;
  annotations: string;
  copy: boolean;
}
interface ImportOptions {
  api: Window["plume"];
  render: typeof renderMarkdown;
  context: () => {
    note: import("./models").Note;
    folders: string[];
    localRoot: typeof localRoot;
    folder: string;
    connected: boolean;
  };
  commit: (
    batch: import("./models").Draft[],
    update: RefreshSource | null,
    missed: number,
  ) => Promise<void>;
  run: (fn: () => Promise<void>) => Promise<void>;
}
function webNote(
  source: Awaited<ReturnType<Window["plume"]["fetchSource"]>>,
): ImportItem {
  const { text, base, url, repo, html } = source;
  let title = repo || new URL(url).hostname,
    body = text;
  if (html) {
    const doc = new DOMParser().parseFromString(text, "text/html");
    doc
      .querySelectorAll(
        "script,style,base,iframe,object,embed,noscript,form,nav,footer,aside,svg,template",
      )
      .forEach((el) => el.remove());
    for (const el of doc.querySelectorAll("a[href],img")) {
      const attr = el.tagName === "IMG" ? "src" : "href";
      el.setAttribute(
        attr,
        safeLink(el.getAttribute(attr) || el.getAttribute("data-src"), base),
      );
    }
    const article = new Readability(doc.cloneNode(true) as Document, {
      charThreshold: 80,
      maxElemsToParse: 50000,
      serializer: (el) => el,
    }).parse();
    const root =
      article?.content || doc.querySelector("article,main") || doc.body;
    title = (
      article?.title ||
      doc.querySelector("h1")?.textContent ||
      doc.title ||
      title
    )
      .replace(/\s+/g, " ")
      .trim();
    function markdown(el: Node): string {
      if (el.nodeType === 3) return el.textContent.replace(/\s+/g, " ");
      if (!(el instanceof Element)) return "";
      const tag = el.tagName.toLowerCase();
      if (tag === "pre")
        return "\n\n```\n" + el.textContent.trimEnd() + "\n```\n\n";
      if (tag === "code") return "`" + el.textContent + "`";
      if (tag === "br") return "\n";
      if (tag === "hr") return "\n\n---\n\n";
      const inner = Array.from(el.childNodes, markdown).join("");
      const value = inner.trim();
      if (tag === "img" || tag === "a") {
        const href = safeLink(
          el.getAttribute(tag === "img" ? "src" : "href"),
          base,
        );
        const label = (
          tag === "img" ? el.getAttribute("alt") || "Image" : value || href
        ).replace(/[\[\]]/g, "");
        return href
          ? (tag === "img" ? "!" : "") + "[" + label + "](" + href + ")"
          : value;
      }
      if (!value) return inner;
      if (/^h[1-6]$/.test(tag))
        return "\n\n" + "#".repeat(+tag[1]) + " " + value + "\n\n";
      if (tag === "strong" || tag === "b") return "**" + value + "**";
      if (tag === "em" || tag === "i") return "*" + value + "*";
      if (tag === "blockquote")
        return "\n\n> " + value.replaceAll("\n", "\n> ") + "\n\n";
      if (tag === "li")
        return (
          "\n" +
          (el.parentElement.tagName === "OL" ? "1. " : "- ") +
          value.replaceAll("\n", "\n  ")
        );
      if (tag === "td" || tag === "th") return value + " | ";
      if (tag === "tr") return "\n| " + inner;
      if (
        [
          "p",
          "section",
          "div",
          "article",
          "ul",
          "ol",
          "table",
          "figure",
          "figcaption",
        ].includes(tag)
      )
        return "\n\n" + value + "\n\n";
      return inner;
    }
    body = markdown(root)
      .trim()
      .replace(/\n{3,}/g, "\n\n");
  } else {
    body = body
      .replace(/\r\n/g, "\n")
      .replace(
        /^```[^]*?^```.*$|^~~~[^]*?^~~~.*$|`[^`\n]*`|\]\(([^\s)]+)\)/gm,
        (m, link) =>
          !link || link.startsWith("#")
            ? m
            : "](" + (safeLink(link, base) || link) + ")",
      );
  }
  const h = body.match(/^# ([^\n]+)\n*/);
  if (h) {
    title = h[1].trim();
    body = body.slice(h[0].length);
  }
  if (!body.trim())
    throw Error(
      "Aucun texte extrait. Essaie une page publique accessible sans JavaScript.",
    );
  return {
    title,
    body: body.trim(),
    url,
    folder: "",
    suggestions: [
      repo
        ? "github"
        : new URL(url).hostname.replace(/^www\./, "").split(".")[0],
      ...(body.match(/^#{2,3} [\p{L}\p{N}-]{3,20}$/gmu) || [])
        .slice(0, 3)
        .map((s) => s.split(" ")[1].toLowerCase()),
    ],
  };
}
function sourceInfo(text: string) {
  const m = text.match(
    /\n\n\[plume-source\]: <(https:\/\/[^>\s]+)> "(\d{4}-\d\d-\d\d) ([a-f0-9]{64}) ([01])"$/,
  );
  if (!m || !safeLink(m[1])) return null;
  return {
    url: m[1],
    date: m[2],
    hash: m[3],
    images: m[4] === "1",
    suffix: m[0],
  };
}
function localPath(file: ImportFile) {
  return (file.relative || file.name).normalize("NFC");
}
async function localNotes(files: ImportFile[]) {
  const paths = files.filter(
    (f) =>
      !localPath(f)
        .split("/")
        .some((part) => part.startsWith(".") || part === "node_modules"),
  );
  const text = paths.filter((f) => /\.(md|markdown|txt)$/i.test(f.name));
  if (!text.length) throw Error("Choisis un fichier .md, .markdown ou .txt.");
  if (
    text.length > 500 ||
    text.some((f) => f.size > 3000000) ||
    text.reduce((s, f) => s + f.size, 0) > 25000000
  )
    throw Error(
      "Limite de 500 notes, 3 Mo par fichier et 25 Mo de texte par lot.",
    );
  const assets = new Map(
    paths
      .filter((f) => /\.(png|jpe?g|gif|webp)$/i.test(f.name))
      .map((f) => [localPath(f), f]),
  );
  const notes = [];
  for (const file of text) {
    const path = localPath(file),
      parts = path.split("/");
    parts.pop();
    const folder = parts
      .map((s) =>
        s
          .replace(/[^\p{L}\p{M}\p{N} _.'’()-]/gu, "-")
          .replace(/^[^\p{L}\p{N}_-]/u, "-")
          .slice(0, 70)
          .replace(/[. ]+$/, ""),
      )
      .join("/");
    const raw = file.content;
    if (raw.includes("\0"))
      throw Error("Fichier binaire ou non UTF-8 : " + path);
    const { front, rest } = frontMatter.split(raw);
    const h = rest.match(/^# ([^\r\n]*)(?:\r?\n)*/);
    const title = h?.[1] || front?.title || file.name.replace(/\.[^.]+$/, "");
    notes.push({
      title,
      body: h ? rest.slice(h[0].length) : rest,
      originalTitle: title,
      header: h?.[0] || "",
      front: raw.slice(0, raw.length - rest.length),
      path,
      folder,
      assets,
    });
  }
  return notes;
}
function localImage(item: ImportItem, src: string) {
  if (!item.assets || /^(?:[a-z]+:|\/)/i.test(src)) return;
  try {
    const parts = item.path.split("/").slice(0, -1);
    for (const segment of decodeURIComponent(src).normalize("NFC").split("/")) {
      if (segment === "..") {
        if (!parts.length) return;
        parts.pop();
      } else if (segment !== ".") parts.push(segment);
    }
    return item.assets.get(parts.join("/"));
  } catch {
    return;
  }
}
async function withImages(
  item: ImportItem,
  api: Window["plume"],
  online: boolean,
  progress: (message: string) => void,
) {
  const pattern = /!\[([^\]\n]*)\]\((?:<([^>]+)>|([^\s)]+))(?:\s+"[^"]*")?\)/g;
  const seen = new Map();
  let body = "",
    start = 0,
    missed = 0;
  for (const match of item.body.matchAll(pattern)) {
    const src = match[2] || match[3],
      file = localImage(item, src);
    if (!file && !(online && item.url && src.startsWith("https://"))) {
      if (item.assets && !src.includes(":")) missed++;
      continue;
    }
    try {
      if (!seen.has(src)) {
        if (!file && seen.size >= 30) {
          missed++;
          continue;
        }
        seen.set(src, null);
        progress("Copie de l’image " + seen.size + "…");
        if (file && file.size > 12 * 1024 * 1024) throw Error();
        const name = file
          ? await api.importImage(file.key)
          : await api.fetchImage(src);
        seen.set(src, name);
      }
      const name = seen.get(src);
      if (!name) continue;
      body +=
        item.body.slice(start, match.index) +
        "![" +
        match[1] +
        "](/Notes/.plume-images/" +
        name +
        ")";
      start = match.index + match[0].length;
    } catch {
      missed++;
    }
  }
  return { body: body + item.body.slice(start), missed };
}
function setupImports({ api, render, context, commit, run }: ImportOptions) {
  const el = <T extends string>(id: T) =>
    document.getElementById(id) as Control<T>;
  const modal = el("importer"),
    status = el("importState"),
    apply = el("doImport"),
    list = el("importList"),
    dest = el("importDest"),
    title = el("importTitle"),
    tags = el("importTags");
  const boundary = "\n\n## Mes annotations\n";
  let items: ImportItem[] = [],
    index = 0,
    update: RefreshSource | null = null,
    session = 0,
    locked = false;
  function message(text: string) {
    status.textContent = text;
  }
  function lock(value: boolean, reading = false) {
    locked = value;
    for (const field of modal.querySelectorAll<
      HTMLInputElement | HTMLButtonElement | HTMLSelectElement
    >("button,input,select"))
      field.disabled = value && !(reading && field.id === "importCancel");
  }
  function show(item: ImportItem) {
    title.value = item.title;
    el("importPreview").scrollTop = 0;
    render(el("importPreview"), item.body).catch(() =>
      message("Certaines images sont indisponibles."),
    );
  }
  function ready(notes: ImportItem[]) {
    items = notes;
    index = 0;
    el("importReview").hidden = false;
    el("importChoose").hidden = true;
    el("importChoices").hidden = !!update;
    el("importImageOption").hidden = !notes[0].url;
    list.hidden = notes.length === 1;
    list.replaceChildren(
      ...notes.map((n, i) => new Option(n.path || n.title, String(i))),
    );
    el("importSuggestions").replaceChildren();
    for (const tag of notes[0].suggestions || []) {
      const b = document.createElement("button");
      b.textContent = "+" + " #" + tag;
      b.onclick = () => {
        tags.value = [
          ...new Set((tags.value + " #" + tag).trim().split(/\s+/)),
        ].join(" ");
      };
      el("importSuggestions").append(b);
    }
    show(notes[0]);
    message(
      notes.length > 1
        ? notes.length + " notes · Parcours les fichiers avec la liste."
        : "",
    );
    apply.hidden = false;
    apply.textContent =
      notes.length > 1 ? "Importer " + notes.length + " notes" : "Importer";
  }
  function showDestination() {
    const inherited = !!context().localRoot(dest.value);
    el("importLocal").disabled = locked || inherited;
    el("importNotice").textContent =
      inherited || el("importLocal").checked
        ? "Ces notes resteront sur ce Mac, hors synchronisation GitHub."
        : context().connected
          ? "Ces notes seront synchronisées avec ton dépôt GitHub."
          : "Les notes seront ajoutées au carnet local.";
  }
  dest.onchange = el("importLocal").onchange = showDestination;
  function start() {
    session++;
    items = [];
    update = null;
    tags.value = "";
    el("importURL").value = "";
    el("importImages").checked = false;
    list.replaceChildren();
    dest.replaceChildren(
      ...["", ...context().folders].map(
        (folder) => new Option(folder || "Sans dossier", folder),
      ),
    );
    dest.value = context().folder;
    el("importLocal").checked = false;
    el("importChoose").hidden = false;
    el("importReview").hidden = apply.hidden = el("sourceDiff").hidden = true;
    el("importHeading").textContent = "Importer dans Plume";
    el("importNotice").textContent = context().connected
      ? "Ces notes seront synchronisées avec ton dépôt GitHub."
      : "Les notes seront ajoutées au carnet local.";
    message("");
    lock(false);
    showDestination();
    modal.showModal();
    el("importURL").focus();
  }
  async function load(
    fn: () => Promise<ImportItem[] | null>,
    initial = "Lecture du contenu…",
  ) {
    const token = ++session;
    lock(true, true);
    message(initial);
    try {
      const notes = await fn();
      if (session === token) {
        if (notes) ready(notes);
        else message("");
      }
    } catch (e) {
      if (token === session) message(e.message);
    } finally {
      if (token === session) {
        lock(false);
        showDestination();
      }
    }
  }
  el("openImport").onclick = start;
  el("importCancel").onclick = () => {
    session++;
    modal.close();
  };
  modal.addEventListener("close", () => {
    api.clearImport?.();
    session++;
    items = [];
    update = null;
    el("sourceDiff").replaceChildren();
    el("importPreview").replaceChildren();
  });
  modal.oncancel = (e) => {
    if (locked && el("importCancel").disabled) e.preventDefault();
    else session++;
  };
  el("inspectURL").onclick = () =>
    load(async () => [webNote(await api.fetchSource(el("importURL").value))]);
  el("importURL").onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      el("inspectURL").click();
    }
  };
  for (const type of ["Files", "Directory"] as const) {
    el("choose" + type).onclick = () =>
      load(
        async () => {
          if (!api.pickImport)
            throw Error(
              "Quitte Plume avec ⌘ Q puis rouvre la version mise à jour.",
            );
          const files = await api.pickImport(type);
          if (!files) return null;
          return localNotes(files);
        },
        type === "Files" ? "Sélection des fichiers…" : "Sélection du dossier…",
      );
  }
  list.onchange = () => {
    index = Number(list.value);
    show(items[index]);
  };
  title.oninput = () => {
    items[index].title = title.value;
  };
  el("refreshSource").onclick = () =>
    run(async () => {
      const { note } = context(),
        raw = note.body.replaceAll("\r\n", "\n");
      const info = sourceInfo(raw);
      if (!info) return;
      start();
      el("importHeading").textContent = "Actualiser la source";
      el("importChoose").hidden = true;
      el("importURL").value = info.url;
      el("importImages").checked = info.images;
      const whole = raw.slice(0, -info.suffix.length);
      const original = frontMatter.split(whole).rest;
      const head = original.match(/^# ([^\n]*)\n\n/);
      const split = original.lastIndexOf(boundary);
      const before = original.slice(
        head?.[0].length || 0,
        split < 0 ? undefined : split,
      );
      message("Lecture de " + info.url);
      const token = ++session;
      try {
        const item = webNote(await api.fetchSource(info.url));
        if (token !== session || !modal.open) return;
        const result = await api.compareSource({
          before,
          after: item.body,
          hash: info.hash,
        });
        if (token !== session || !modal.open) return;
        update = {
          note,
          annotations: split < 0 ? boundary : original.slice(split),
          copy: result.edited || split < 0 || !head,
        };
        item.title = head?.[1] || item.title;
        // A header added since the import stays above the new text.
        item.front = whole.slice(0, whole.length - original.length);
        item.header = head?.[0] || "";
        ready([item]);
        el("importNotice").textContent = info.url;
        const diff = el("sourceDiff");
        diff.replaceChildren();
        diff.hidden = false;
        const summary = document.createElement("summary");
        summary.textContent = "Voir les différences avec la note";
        diff.append(summary);
        for (const change of result.parts || [
          {
            added: false,
            removed: false,
            value: "Comparaison trop volumineuse. Vérifie l’aperçu.",
          },
        ]) {
          const line = document.createElement(
            change.added ? "ins" : change.removed ? "del" : "span",
          );
          line.textContent = change.value;
          diff.append(line);
        }
        apply.textContent = update.copy ? "Créer une copie" : "Actualiser";
        message(
          update.copy
            ? "Le texte importé a été modifié. La note originale sera conservée."
            : before === item.body
              ? "Le texte est à jour."
              : "Tes annotations seront conservées.",
        );
      } catch (e) {
        if (token === session) message(e.message);
      }
    });
  apply.onclick = () => {
    if (locked) return;
    if (items.some((item) => !item.title.trim()))
      return message("Donne un titre à chaque note.");
    const folder = dest.value;
    if (
      items.some(
        (item) =>
          [folder, item.folder].filter(Boolean).join("/").split("/").length >
          16,
      )
    )
      return message("Choisis un dossier moins profond (16 niveaux maximum).");
    lock(true);
    run(async () => {
      try {
        const suffix = tags.value
          .split(/[\s,]+/)
          .filter(Boolean)
          .map((tag) => "#" + tag.replace(/^#+/, ""))
          .join(" ");
        const batch = [];
        let missed = 0;
        for (const item of items) {
          message("Préparation de " + item.title + "…");
          const result = await withImages(
            item,
            api,
            el("importImages").checked,
            message,
          );
          missed += result.missed;
          const { front } = frontMatter.split(item.front || "");
          // The title is already in the header of the file.
          const inFront = !item.url && !!front?.title && !item.header;
          const header =
            inFront ||
            (!item.url &&
              item.originalTitle === item.title &&
              (item.header || item.body.startsWith("---")))
              ? item.header
              : "# " + item.title.trim() + "\n\n";
          const top =
            inFront && item.originalTitle !== item.title
              ? front.open +
                frontMatter.retitle(front.text, item.title.trim()) +
                front.close
              : item.front || "";
          let body =
            top +
            (top && !top.endsWith("\n") && header + result.body ? "\n" : "") +
            header +
            result.body;
          if (item.url) {
            const { hash } = await api.compareSource({
              before: result.body,
              after: result.body,
            });
            const date = new Date().toISOString().slice(0, 10);
            body += update?.annotations ?? boundary + "\n" + suffix;
            body +=
              "\n\n[plume-source]: <" +
              item.url +
              '> "' +
              date +
              " " +
              hash +
              " " +
              Number(el("importImages").checked) +
              '"';
          } else if (suffix) body += "\n\n" + suffix + "\n";
          batch.push({
            localOnly: !update && el("importLocal").checked,
            body,
            folder: [folder, item.folder].filter(Boolean).join("/"),
          });
        }
        await commit(batch, update, missed);
        modal.close();
      } catch (e) {
        message(e.message);
      } finally {
        lock(false);
      }
    });
  };
}
