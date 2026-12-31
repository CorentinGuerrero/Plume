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
interface Field {
  // The name, and the same with its quotes.
  name: string;
  written: string;
  value: string;
  more: string[];
  // Its lines in the header.
  start: number;
  end: number;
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
    const found = new Map<string, Field>();
    let last: Field;
    const lines = text.split("\n");
    for (let at = 0; at < lines.length; at++) {
      const line = lines[at].replace(/\r$/, "");
      if (!line.trim() || line.startsWith("#")) continue;
      const match = field.exec(line);
      if (match) {
        const name = match[1].replace(/^["']|["']$/g, "");
        last = {
          written: match[1],
          name,
          value: (match[2] || "").trim(),
          more: [],
          start: at,
          end: at + 1,
        };
        if (!found.has(name.toLowerCase())) found.set(name.toLowerCase(), last);
      } else if (last && /^(?:\s|-(?:\s|$)|[\]}]\s*$)/.test(line)) {
        last.more.push(line.trim());
        last.end = at + 1;
      } else return;
    }
    return found.size ? found : undefined;
  }
  const isTags = (name: string) => /^tags?$/i.test(name);
  function list(f: Field) {
    const whole = [f.value, ...f.more].join(" ").trim();
    if (whole.startsWith("["))
      return items(whole.slice(1).replace(/\][^\]]*$/, ""));
    if (isTags(f.name) && f.value) return scalar(f.value).split(/[\s,]+/);
    return f.more.map((x) => scalar(x.replace(/^-\s*/, "")));
  }
  // What the form shows. "raw" values are only edited as text.
  function entries(text: string) {
    return [...(fields(text)?.values() || [])].map((f) => {
      const { name, value, more } = f;
      const simple = more.every((x) => /^-\s+(?!.*:\s)[^[{|>-]/.test(x));
      if (isTags(name) || (value.startsWith("[") && !more.length) || (!value && more.length && simple)) {
        const all = list(f);
        if (!all.some((x) => /[,[\]{}]/.test(x)))
          return { name, kind: "list", value: all.join(", ") };
      }
      return more.length || /^[[{|>&*!]/.test(value)
        ? { name, kind: "raw", value: [value, ...more].join(" ").trim() }
        : { name, kind: "text", value: scalar(value) };
    });
  }
  const plain = (value: string) =>
    /^[\p{L}\p{N}]/u.test(value) && !/:(?:\s|$)|\s#|\s$/.test(value);
  // Rewrites one field, adds it at the end, or removes it. The other lines
  // are not touched.
  function assign(text: string, name: string, value?: string, kind = "text") {
    const f = fields(text)?.get(name.toLowerCase());
    const lines = text ? text.split("\n") : [];
    const cr = lines[f?.start ?? 0]?.endsWith("\r") ? "\r" : "";
    let written: string[] = [];
    if (value !== undefined) {
      const quoted = !f || !f.value || f.more.length || /^["']/.test(f.value);
      const word = (x: string) => (plain(x) ? x : JSON.stringify(x));
      const next =
        kind === "list"
          ? "[" +
            value
              .split(",")
              .map((x) => (isTags(name) ? x.trim().replace(/^#/, "") : x.trim()))
              .filter(Boolean)
              .map(word)
              .join(", ") +
            "]"
          : quoted
            ? JSON.stringify(value)
            : word(value);
      written = [(f?.written || name) + ": " + next + cr];
    }
    lines.splice(f?.start ?? lines.length, f ? f.end - f.start : 0, ...written);
    return lines.join("\n");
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
      return list(f);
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
    entries,
    assign,
    // A name that can be written as a field.
    named: (name: string) => field.test(name + ":"),
    retitle: (text: string, title: string) => assign(text, "title", title),
  };
})();
if (typeof module === "object") module.exports = frontMatter;
