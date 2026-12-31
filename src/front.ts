// The "---" header many tools put at the top of a Markdown file (Obsidian,
// web clippers, Hugo…). Plume reads a few fields and never reformats it.
// Loaded by the page as a script, and by the main process with require().
interface Front {
  // Exact text of the three parts: open + text + close + rest is the note.
  open: string;
  text: string;
  close: string;
  title?: string;
  url: string;
  // YYYY-MM-DD, as written.
  date: string;
  tags: string[];
  count: number;
}
// "var" shares it with the other scripts of the page, like a function.
var frontMatter = (() => {
  const shape = /^(\uFEFF?---[ \t]*\r?\n)([^]*?)(\r?\n---[ \t]*(?:(?:\r?\n)+|$))/;
  const field = /^("[^"\n]+"|'[^'\n]+'|[\p{L}_](?:[\p{L}\p{M}\p{N}_ .-]*[\p{L}\p{M}\p{N}_-])?):(?:[ \t]+(.*))?$/u;
  function scalar(raw: string) {
    const value = raw.trim();
    const double = /^"(?:[^"\\]|\\.)*"/.exec(value)?.[0];
    if (double)
      try {
        return String(JSON.parse(double));
      } catch {
        return double.slice(1, -1);
      }
    const single = /^'((?:[^']|'')*)'/.exec(value);
    if (single) return single[1].replaceAll("''", "'");
    return value.replace(/(?:^|\s+)#.*$/, "");
  }
  // Items of [a, "b, c"].
  const items = (inside: string) =>
    (inside.match(/"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^,]+/g) || [])
      .map(scalar)
      .filter((x) => x.trim());
  // Undefined when these lines are not a header: a note may simply start
  // with a horizontal rule.
  function fields(text: string) {
    const found = new Map<string, { value: string; more: string[] }>();
    let last: { value: string; more: string[] };
    for (const raw of text.split("\n")) {
      const line = raw.replace(/\r$/, "");
      if (!line.trim() || line.startsWith("#")) continue;
      const match = field.exec(line);
      if (match) {
        last = { value: (match[2] || "").trim(), more: [] };
        const key = match[1].replace(/^["']|["']$/g, "").toLowerCase();
        if (!found.has(key)) found.set(key, last);
      } else if (last && /^(?:\s|-(?:\s|$)|[\]}]\s*$)/.test(line))
        last.more.push(line.trim());
      else return;
    }
    return found.size ? found : undefined;
  }
  function split(body: string): { front?: Front; rest: string } {
    if (!/^\uFEFF?---/.test(body)) return { rest: body };
    const parts = shape.exec(body);
    const all = parts && fields(parts[2]);
    if (!all) return { rest: body };
    const one = (key: string) => {
      const f = all.get(key);
      if (!f) return;
      if (/^[|>][+-]?\d?$/.test(f.value)) return f.more.join(" ");
      return scalar([f.value, ...f.more].join(" "));
    };
    const first = (keys: string[], fits: (value: string) => string | undefined) => {
      for (const key of keys) {
        const value = fits(one(key) || "");
        if (value) return value;
      }
      return "";
    };
    const tags = ["tags", "tag"].flatMap((key) => {
      const f = all.get(key);
      if (!f) return [];
      const whole = [f.value, ...f.more].join(" ").trim();
      if (whole.startsWith("["))
        return items(whole.slice(1).replace(/\][^\]]*$/, ""));
      if (f.value) return scalar(f.value).split(/[\s,]+/);
      return f.more.map((x) => scalar(x.replace(/^-\s*/, "")));
    });
    return {
      front: {
        open: parts[1],
        text: parts[2],
        close: parts[3],
        title: one("title")?.trim(),
        url: first(["url", "source", "link"], (value) => {
          try {
            const url = new URL(value.trim());
            // The browser only opens these.
            return url.protocol === "https:" ? url.href : undefined;
          } catch {
            return;
          }
        }),
        date: first(
          ["captured", "clipped", "date", "published", "created"],
          (value) => /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])(?!\d)/.exec(value)?.[0],
        ),
        // Written like the #tags of the text, which have no spaces.
        tags: [
          ...new Set(
            tags
              .map((t) => t.trim().replace(/^#/, "").replace(/\s+/g, "-").toLowerCase())
              .filter((t) => /^[\p{L}\p{N}_][\p{L}\p{M}\p{N}_/-]*$/u.test(t)),
          ),
        ],
        count: all.size,
      },
      rest: body.slice(parts[0].length),
    };
  }
  const firstLine = (text: string) => text.trim().split("\n")[0].trim();
  // The title comes from the header only when the text does not start with one.
  const titled = (front: Front | undefined, rest: string) =>
    !!front?.title && !/^#\s+\S/.test(firstLine(rest));
  return {
    split,
    // What is typed in the header field is a header Plume can read back.
    valid: (text: string) =>
      split("---\n" + text + "\n---\n").front?.text === text,
    title(body: string) {
      const { front, rest } = split(body);
      return titled(front, rest)
        ? front.title
        : firstLine(rest).replace(/^#+\s*/, "").trim() || "Sans titre";
    },
    excerpt(body: string) {
      const { front, rest } = split(body);
      return rest
        .trim()
        .split("\n")
        .slice(titled(front, rest) ? 0 : 1)
        .join(" ");
    },
    // The note as it is read: its title, then its text.
    readable(body: string) {
      const { front, rest } = split(body);
      return titled(front, rest) ? "# " + front.title + "\n\n" + rest : rest;
    },
    // Changes this one line, or the few lines of a long title.
    retitle(text: string, title: string) {
      const lines = text.split("\n");
      const at = lines.findIndex(
        (line) =>
          field.exec(line.replace(/\r$/, ""))?.[1].replace(/^["']|["']$/g, "").toLowerCase() === "title",
      );
      if (at < 0) return text;
      let end = at + 1;
      while (end < lines.length && /^[ \t]+\S/.test(lines[end])) end++;
      const key = /^("[^"]+"|'[^']+'|[^:]+):/.exec(lines[at])[0];
      const cr = lines[at].endsWith("\r") ? "\r" : "";
      lines.splice(at, end - at, key + " " + JSON.stringify(title) + cr);
      return lines.join("\n");
    },
  };
})();
if (typeof module === "object") module.exports = frontMatter;
