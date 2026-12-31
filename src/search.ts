// Finds the passages of the notebook that can answer a question. Everything
// happens on this Mac: only the selected passages reach the chosen model.
export interface Source {
  id: string;
  body: string;
  private: boolean;
}
export interface Extract {
  id: string;
  title: string;
  text: string;
  private: boolean;
}
const common = new Set(
  "les des une dans sur pour par avec sans que qui quoi quel quelle quels quelles est sont ete etre ont avoir fait mes mon ton tes ses nos vos notre votre leur leurs cette ces ceux moi toi lui elle elles nous vous ils mais donc car comment pourquoi quand combien ou et en au aux du de la le un il je tu on se si ne pas plus tout tous toute toutes note notes note carnet parle dit sais dis moi the and for with what which how are from this that"
    .split(" "),
);
const fold = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
function words(text: string) {
  return (fold(text).match(/[\p{L}\p{N}]{2,}/gu) || [])
    .filter((w) => !common.has(w))
    .map((w) => (w.length > 4 ? w.replace(/(?:es|s|x)$/, "") : w));
}
const front: typeof frontMatter = require("./front");
export const titleOf = front.title;
function pieces(body: string, size = 1500) {
  const out: string[] = [];
  let piece = "";
  for (const paragraph of body.split(/\n{2,}/))
    for (let at = 0; at < paragraph.length; at += size) {
      const part = paragraph.slice(at, at + size);
      if (piece && piece.length + part.length > size) {
        out.push(piece);
        piece = "";
      }
      piece += (piece ? "\n\n" : "") + part;
    }
  if (piece.trim()) out.push(piece);
  return out;
}
// Notes come most recent first, which settles ties.
export function extracts(question: string, notes: Source[], budget: number) {
  const terms = [...new Set(words(question))];
  const hits = (list: string[], term: string) =>
    list.filter((w) => w === term || (term.length > 4 && w.startsWith(term)))
      .length;
  const all = notes.flatMap((note, rank) => {
    const title = titleOf(note.body),
      { front: header, rest } = front.split(note.body),
      head = words(
        [title, note.id.replace(/[^/]*$/, ""), ...(header?.tags || [])].join(" "),
      );
    const text = rest.replace(/!\[([^\]]*)\]\([^)]*\)/g, "[image $1]");
    return pieces(text).map((piece, order) => {
      const list = words(piece);
      return {
        note,
        rank,
        order,
        title,
        piece,
        counts: terms.map((t) => hits(list, t) + 2 * hits(head, t)),
        score: 0,
      };
    });
  });
  terms.forEach((_, i) => {
    const found = all.filter((p) => p.counts[i]).length;
    const rarity = Math.log(1 + all.length / (found || 1));
    for (const p of all)
      p.score += (rarity * p.counts[i]) / (p.counts[i] + 1.2);
  });
  all.sort((a, b) => b.score - a.score || a.rank - b.rank || a.order - b.order);
  const chosen = new Map<Source, typeof all>();
  let used = 0;
  for (const p of all) {
    if (used + p.piece.length > budget) continue;
    used += p.piece.length;
    chosen.set(p.note, [...(chosen.get(p.note) || []), p]);
  }
  return [...chosen].map(([note, parts]): Extract => {
    parts.sort((a, b) => a.order - b.order);
    return {
      id: note.id,
      title: parts[0].title,
      private: note.private,
      text: parts
        .map((p, i) =>
          i && p.order !== parts[i - 1].order + 1 ? "[…]\n\n" + p.piece : p.piece,
        )
        .join("\n\n"),
    };
  });
}

export interface Related {
  id: string;
  title: string;
  // The title is written in the text, but not linked yet.
  mention: boolean;
}
const linked = /\[\[([^[\]\n|]+)(?:\|[^[\]\n]+)?\]\]/g;
const codeParts = /^```[^]*?^```.*$|^~~~[^]*?^~~~.*$|`[^`\n]*`/gm;
interface Profiled {
  rev: string;
  title: string;
  counts: Map<string, number>;
}
// Words worth comparing, kept from one call to the next.
const profiles = new Map<string, Profiled>();
function profile(note: Source & { rev?: string }): Profiled {
  const rev = note.rev || note.body;
  const known = profiles.get(note.id);
  if (known?.rev === rev) return known;
  const title = titleOf(note.body);
  const text = front
    .split(note.body)
    .rest.replace(codeParts, " ")
    .replace(/!?\[[^\]]*\]\([^)]*\)|https?:\/\/\S+|<!--[^]*?-->|\s\^[\w-]{4,}$/gm, " ");
  const counts = new Map<string, number>();
  for (const w of words(text))
    if (w.length > 2 && !/^\d+$/.test(w)) counts.set(w, (counts.get(w) || 0) + 1);
  for (const w of words(title))
    if (w.length > 2) counts.set(w, (counts.get(w) || 0) + 2);
  const made = { rev, title, counts };
  profiles.set(note.id, made);
  return made;
}
// Notes that talk about the same thing as this one and are not linked to it.
export function related(
  id: string,
  notes: (Source & { rev?: string })[],
  limit = 3,
): Related[] {
  const note = notes.find((n) => n.id === id);
  if (!note) return [];
  const own = profile(note),
    body = front.split(note.body).rest.replace(codeParts, " "),
    key = (text: string) => text.replace(/\s+/g, " ").trim().normalize("NFC").toLowerCase();
  const cites = (text: string, title: string) =>
    [...text.matchAll(linked)].some(
      (m) => key(m[1]) === key(title) || key(m[1]).startsWith(key(title) + "#"),
    );
  const others = notes.filter(
    (n) =>
      n.id !== id &&
      // A synchronized note must not name a locked one.
      (note.private || !n.private),
  );
  const all = [own, ...others.map(profile)];
  const spread = new Map<string, number>();
  for (const { counts } of all)
    for (const w of counts.keys()) spread.set(w, (spread.get(w) || 0) + 1);
  const weight = (counts: Map<string, number>, w: string) =>
    (1 + Math.log(counts.get(w))) * Math.log(1 + all.length / spread.get(w));
  const length = (counts: Map<string, number>) =>
    Math.sqrt([...counts.keys()].reduce((s, w) => s + weight(counts, w) ** 2, 0));
  const size = length(own.counts) || 1;
  const plain = " " + key(body.replace(linked, " ").replace(/^#[^\n]*/, "")) + " ";
  return others
    .flatMap((n, i) => {
      const { title, counts } = all[i + 1];
      if (title === "Sans titre" || cites(body, title) || cites(n.body, own.title))
        return [];
      const name = key(title.replace(/[[\]|]/g, " "));
      const at = name.length > 3 ? plain.indexOf(name) : -1;
      const mention =
        at > 0 && !/[\p{L}\p{N}]/u.test(plain[at - 1] + (plain[at + name.length] || ""));
      const shared = [...own.counts.keys()].filter((w) => counts.has(w));
      const score =
        shared.reduce(
          (s, w) => s + weight(own.counts, w) * weight(counts, w),
          0,
        ) /
        (size * (length(counts) || 1));
      return mention || (shared.length >= 3 && score > 0.16)
        ? [{ id: n.id, title, mention, score: score + (mention ? 1 : 0) }]
        : [];
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ id, title, mention }) => ({ id, title, mention }));
}
