// [[Title]] links between notes, [[Title#Heading]] and [[Title#^id]] to a part
// of one. They stay readable in any Markdown editor.
const codeParts = /^```[^]*?^```.*$|^~~~[^]*?^~~~.*$|`[^`\n]*`/gm;
const noteLinks = /\[\[([^[\]\n|]+)(?:\|([^[\]\n]+))?\]\]/g;
function codeSource() {
  return codeParts.source;
}
function linkName(title: string) {
  return title
    .replace(/[[\]|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
function linkKey(title: string) {
  return linkName(title).normalize("NFC").toLowerCase();
}
function withoutCode(body: string) {
  return body.replace(codeParts, "");
}
function linksOf(body: string) {
  const found = new Map<string, string>();
  for (const [, name] of withoutCode(body).matchAll(noteLinks))
    if (linkKey(name)) found.set(linkKey(name), linkName(name));
  return found;
}
// A title may itself contain "#": try the longest title first.
function splitLink<T>(name: string, find: (title: string) => T | undefined) {
  for (let at = name.length; at > 0; at = name.lastIndexOf("#", at - 1)) {
    const found = find(name.slice(0, at).trim());
    if (found) return { found, anchor: name.slice(at + 1).trim() };
  }
}
function renameLinks(
  body: string,
  from: string,
  to: string,
  // Links that already lead somewhere else are left alone.
  taken: (name: string) => boolean = () => false,
) {
  return body.replace(
    new RegExp("(" + codeParts.source + ")|" + noteLinks.source, "gm"),
    (whole, code, name, label) => {
      if (code) return whole;
      const link = splitLink(
        linkName(name),
        (title) => linkKey(title) === linkKey(from),
      );
      if (!link || (link.anchor && taken(linkName(name)))) return whole;
      return (
        "[[" +
        linkName(to) +
        (link.anchor ? "#" + link.anchor : "") +
        (label ? "|" + label : "") +
        "]]"
      );
    },
  );
}
type Anchor = {
  // 0 for a paragraph or a list item.
  level: number;
  text: string;
  id: string;
  // First line, and the line that carries the ^id.
  line: number;
  end: number;
};
const blockMark = /(?:^|\s)\^([\w-]{4,})\s*$/;
function plainText(text: string) {
  return linkName(
    text
      .replace(/\[\[(?:[^[\]\n|]*\|)?([^[\]\n]*)\]\]/g, "$1")
      .replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, "$1")
      .replace(/[*`~]/g, ""),
  );
}
function anchorKey(text: string) {
  return linkKey(plainText(text).replace(/[#^_]/g, ""));
}
// Number of the first line after the header.
function textStart(body: string) {
  const { front, rest } = frontMatter.split(body);
  return front
    ? body.slice(0, body.length - rest.length).split("\n").length - 1
    : 0;
}
function anchorsOf(body: string) {
  const list: Anchor[] = [];
  let fence = "",
    open: Anchor;
  const start = textStart(body);
  body.split("\n").forEach((raw, line) => {
    if (line < start) return;
    const text = raw.trim();
    const mark = /^(?:`{3,}|~{3,})/.exec(text)?.[0];
    if (fence) {
      if (mark?.startsWith(fence) && text === mark) fence = "";
      return;
    }
    if (mark) {
      fence = mark;
      open = null;
      return;
    }
    const title = /^(#{1,6})\s+(.+?)(?:\s+#+)?$/.exec(text);
    // Tables, rules, comments and lines of tags are not worth a link.
    if (
      !text ||
      /^(?:\||<|[-*_=]{3,}$)/.test(text) ||
      /^(?:#[^\s#]+\s*)+$/.test(text)
    ) {
      open = null;
      return;
    }
    const id = blockMark.exec(text)?.[1] || "";
    if (id && open && text === "^" + id) {
      open.id = id;
      open.end = line;
      return;
    }
    const item = /^(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/.exec(text)?.[0];
    const words = plainText(
      (title?.[2] || text.slice(item?.length || 0)).replace(blockMark, ""),
    );
    if (open && !title && !item) {
      open.text += " " + words;
      open.end = line;
      open.id = id;
      return;
    }
    const anchor = { level: title?.[1].length || 0, text: words, id, line, end: line };
    if (words) list.push(anchor);
    open = title || !words ? null : anchor;
  });
  return list;
}
function findAnchor(body: string, anchor: string) {
  const list = anchorsOf(body);
  if (anchor.startsWith("^"))
    return list.find((a) => a.id.toLowerCase() === anchor.slice(1).toLowerCase());
  const named = (text: string) =>
    list.find((a) => a.level && anchorKey(a.text) === anchorKey(text));
  // Obsidian also writes the parent headings: Title#Parent#Heading.
  return named(anchor) || named(anchor.split("#").pop());
}
function markBlock(body: string, line: number, id: string) {
  const lines = body.split("\n");
  lines[line] = lines[line].replace(
    /\s*$/,
    (tail) => " ^" + id + (tail.endsWith("\r") ? "\r" : ""),
  );
  return lines.join("\n");
}
marked.use({
  extensions: [
    {
      name: "noteLink",
      level: "inline",
      start: (text: string) => text.indexOf("[["),
      tokenizer(text: string) {
        const match = new RegExp("^" + noteLinks.source).exec(text);
        if (match)
          return {
            type: "noteLink",
            raw: match[0],
            name: linkName(match[1]),
            label: (match[2] || match[1]).trim(),
          };
      },
      renderer(token) {
        const span = document.createElement("span");
        span.className = "noteLink";
        span.dataset.link = token.name;
        span.textContent = token.label;
        if (token.label !== token.name) span.dataset.named = "";
        return span.outerHTML;
      },
    },
    {
      // The ^id at the end of a paragraph is a target, not text to read.
      name: "blockMark",
      level: "inline",
      start: (text: string) => text.search(/\s\^[\w-]{4,}[ \t]*(?:\n|$)/),
      tokenizer(text: string) {
        const match = /^\s\^([\w-]{4,})[ \t]*(?=\n|$)/.exec(text);
        if (match) return { type: "blockMark", raw: match[0], id: match[1] };
      },
      renderer(token) {
        const span = document.createElement("span");
        span.dataset.block = token.id;
        return span.outerHTML;
      },
    },
  ],
});
type LinkTarget = { id: string; title: string; folder: string; body: string };
function attachLinks(
  cm: Editor,
  {
    titles,
    own,
    open,
    mark,
  }: {
    // Notes the open one may cite, best candidates first.
    titles: () => LinkTarget[];
    // Text of the open note, for links inside it.
    own: () => string;
    open: (name: string) => void;
    // Writes the ^id of a paragraph in another note.
    mark: (note: LinkTarget, block: Anchor, id: string) => void;
  },
) {
  cm.addOverlay({
    token(stream) {
      if (stream.match(/^\[\[[^[\]]+\]\]/)) return "note-link";
      if (stream.match(/^\s\^[\w-]{4,}\s*$/)) return "block-mark";
      stream.next();
      while (!stream.eol() && !/[[\s]/.test(stream.peek())) stream.next();
      return null;
    },
  });
  type Hint = {
    text: string;
    displayText: string;
    className: string;
    hint?: (cm: Editor, all: { from: Pos; to: Pos }) => void;
  };
  function parts(typed: string, notes: LinkTarget[]): Hint[] {
    const at = typed.indexOf("#");
    if (at < 0) return [];
    const link = at
      ? splitLink(typed, (title) =>
          notes.find((n) => linkKey(n.title) === linkKey(title)),
        ) ||
        // "[[pla#" is enough to reach the first note suggested for "pla".
        {
          found: ranked(typed.slice(0, at), notes)[0],
          anchor: typed.slice(at + 1),
        }
      : { found: null, anchor: typed.slice(1) };
    if (at && !link.found) return [];
    const note = link.found,
      prefix = "[[" + (note ? linkName(note.title) : "") + "#",
      query = anchorKey(link.anchor),
      { line } = cm.getCursor();
    const top = note ? textStart(note.body) : 0;
    const found = anchorsOf(note ? note.body : own()).filter(
      (a) =>
        // The first heading of a note is its title.
        !(note && a.level === 1 && a.line === top) &&
        // Not the line being written.
        (note || line < a.line || line > a.end) &&
        anchorKey(a.text).includes(query),
    );
    return [
      ...found.filter((a) => a.level),
      ...found.filter((a) => !a.level),
    ]
      .slice(0, 30)
      .map((a) => {
        if (a.level)
          return {
            text: prefix + a.text + "]]",
            displayText: a.text,
            className: "linkHeading",
          };
        const id =
          a.id ||
          Array.from(crypto.getRandomValues(new Uint8Array(3)), (n) =>
            n.toString(16).padStart(2, "0"),
          ).join("");
        const text = prefix + "^" + id + "]]";
        return {
          text,
          displayText:
            a.text.length > 70 ? a.text.slice(0, 70).trim() + "…" : a.text,
          className: "linkBlock",
          hint: (_, all) =>
            cm.operation(() => {
              cm.replaceRange(text, all.from, all.to, "complete");
              if (a.id) return;
              if (note) return mark(note, a, id);
              const ch = cm.getLine(a.end).trimEnd().length;
              cm.replaceRange(
                " ^" + id,
                { line: a.end, ch },
                { line: a.end, ch: cm.getLine(a.end).length },
                "complete",
              );
            }),
        };
      });
  }
  function ranked(typed: string, notes: LinkTarget[]) {
    const query = linkKey(typed);
    return notes
      .filter((n) => linkKey(n.title).includes(query))
      .sort(
        (a, b) =>
          Number(linkKey(b.title).startsWith(query)) -
          Number(linkKey(a.title).startsWith(query)),
      );
  }
  function hint() {
    const { line, ch } = cm.getCursor(),
      text = cm.getLine(line);
    const typed = /\[\[([^[\]|]*)$/.exec(text.slice(0, ch));
    if (!typed) return;
    const notes = titles();
    const list: Hint[] = (
      typed[1].startsWith("#") ? [] : ranked(typed[1], notes)
    )
      .slice(0, 10)
      .map((n) => ({
        text: "[[" + linkName(n.title) + "]]",
        displayText: linkName(n.title) + (n.folder ? "  ·  " + n.folder : ""),
        className: "linkTitle",
      }));
    return {
      list: [...list, ...parts(typed[1], notes)],
      from: { line, ch: typed.index },
      to: { line, ch: ch + (text.startsWith("]]", ch) ? 2 : 0) },
    };
  }
  function suggest() {
    if (hint()?.list.length)
      cm.showHint({ hint, completeSingle: false, closeCharacters: /[\]|]/ });
  }
  cm.on("change", (_, change) => {
    if (change.origin === "+input" && !cm.state.completionActive) suggest();
  });
  cm.on("mousedown", (_, event) => {
    if (event.button || !(event.metaKey || event.ctrlKey)) return;
    const { line, ch } = cm.coordsChar(
      { left: event.clientX, top: event.clientY },
      "window",
    );
    for (const m of cm.getLine(line).matchAll(noteLinks))
      if (ch >= m.index && ch <= m.index + m[0].length) {
        event.preventDefault();
        return open(linkName(m[1]));
      }
  });
  // Links the selected words, or an empty link to fill from the list.
  function insert() {
    if (cm.getOption("readOnly")) return;
    const from = cm.getCursor("from"),
      end = cm.getCursor("to"),
      to = end.line === from.line ? end : from;
    const text = linkName(cm.getRange(from, to));
    cm.replaceRange("[[" + text + "]]", from, to);
    cm.setCursor({ line: from.line, ch: from.ch + 2 + text.length });
    cm.focus();
    suggest();
  }
  let lit: LineHandle;
  function reveal(anchor: string) {
    const found = findAnchor(cm.getValue(), anchor);
    if (!found) return false;
    cm.setCursor({ line: found.line, ch: 0 });
    const show = () =>
      cm.scrollTo(null, Math.max(0, cm.heightAtLine(lit, "local") - 24));
    if (lit) cm.removeLineClass(lit, "background", "revealed");
    lit = cm.getLineHandle(found.line);
    const line = lit;
    cm.addLineClass(line, "background", "revealed");
    show();
    // Images and diagrams above take their place a little later.
    const user = cm.getScrollInfo().top;
    setTimeout(() => {
      if (lit === line && Math.abs(cm.getScrollInfo().top - user) < 2) show();
    }, 400);
    setTimeout(() => cm.removeLineClass(line, "background", "revealed"), 1800);
    return true;
  }
  return { insert, reveal };
}
