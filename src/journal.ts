import { replaceFile } from "./platform";
import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import type { Note } from "./models";
import type { Vault } from "./vault";

export interface Capture {
  text: string;
  // Dictated and left as macOS heard it: only then may it be tidied up.
  spoken: boolean;
  locked: boolean;
  to: "day" | "note";
  date: number;
}
const two = (n: number) => String(n).padStart(2, "0");
// The same name on every Mac, so that they all share one note per day. The
// note can be renamed or moved: only its title and its folder change.
export const dayKey = (d: Date) =>
  d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate());
function dayTitle(d: Date) {
  const name = d.toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  return name[0].toUpperCase() + name.slice(1);
}
export function block({ text, date }: Capture) {
  const at = new Date(date),
    time = "**" + two(at.getHours()) + ":" + two(at.getMinutes()) + "**";
  const value = text.trim();
  return time + (/\n|^(?:#|[-*+>|`] ?|\d+[.)] )/.test(value) ? "\n\n" : " ") + value;
}
// Where a capture goes. A locked one never joins a synchronized note.
export function dayNote(v: Vault, c: Capture) {
  const key = dayKey(new Date(c.date)),
    { files, folders } = v.entries();
  // macOS ignores case in names: follow a folder that already exists.
  const folder =
    folders.find((f) => f.toLowerCase() === "journal") || "Journal";
  const absent = (name: string) => ({
    id: folder + "/" + name,
    body: undefined as string | undefined,
    rev: undefined as string | undefined,
  });
  const shared =
    files.find((n) => path.basename(n.id) === key + ".md") ||
    absent(key + ".md");
  if (!c.locked || v.paused(shared.id)) return { ...shared, suffix: "" };
  // Its name is unique, so it can never match a note of another Mac. If its
  // lock was opened since, another one is started.
  const mine = files.find(
    (n) =>
      path.basename(n.id).startsWith(key + "-mac-") && v.paused(n.id),
  );
  return {
    ...(mine || absent(key + "-mac-" + randomUUID().slice(0, 8) + ".md")),
    suffix: " · sur ce Mac",
  };
}
export function store(v: Vault, c: Capture): Note {
  const text = c.text.trim();
  if (c.to === "note") {
    const [line, ...rest] = text.split("\n"),
      name = line.replace(/^#+\s*/, "").trim() || "Capture";
    const short =
      name.length <= 70 ? name : name.slice(0, 70).replace(/\s+\S*$/, "") + "…";
    const body = short === name ? rest.join("\n").trim() : text;
    return v.save({
      body: "# " + short + "\n\n" + (body ? body + "\n" : ""),
      localOnly: c.locked,
    });
  }
  const { id, body, rev, suffix } = dayNote(v, c);
  if (body === undefined) {
    // The lock comes first: the note is never visible to a sync without it.
    if (c.locked && !v.paused(id)) v.setRules([...v.rules(), id]);
    return v.save({
      id,
      body: "# " + dayTitle(new Date(c.date)) + suffix + "\n\n" + block(c) + "\n",
    });
  }
  const eol = body.includes("\r\n") ? "\r\n" : "\n";
  return v.save({
    id,
    rev,
    body: body.trimEnd() + eol + eol + block(c).replaceAll("\n", eol) + eol,
  });
}
// A small model may drop or change something. Then what was said is kept.
export function faithful(raw: string, tidy: string) {
  const words = (s: string) =>
    s.normalize("NFC").toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const numbers = (s: string) => (s.match(/\d+/g) || []).sort().join(" ");
  const before = words(raw).filter((w) => w.length > 3),
    after = new Set(words(tidy)),
    size = words(tidy).length / (words(raw).length || 1);
  return (
    numbers(raw) === numbers(tidy) &&
    size > 0.6 &&
    size < 1.25 &&
    before.filter((w) => after.has(w)).length >= before.length * 0.85
  );
}
interface Steps {
  vault: Vault;
  // Tidies up speech, or returns it as is.
  clean: (text: string) => Promise<string>;
  // Lets the editor add the text when that note is open. False: not open.
  offer: (id: string, text: string) => Promise<boolean>;
  done: (result: { id?: string; error?: string }) => void;
}
// Every capture is on the disk before its window closes, and leaves this list
// only once it is in a note.
export function captures({ vault, clean, offer, done }: Steps) {
  const file = path.join(vault.root, "captures.json");
  function read(): Capture[] {
    if (!fs.existsSync(file)) return [];
    try {
      const list = JSON.parse(fs.readFileSync(file, "utf8"));
      if (Array.isArray(list) && list.every((c) => typeof c?.text === "string"))
        return list;
    } catch {}
    fs.renameSync(file, file + ".abime-" + Date.now());
    return [];
  }
  function write(list: Capture[]) {
    if (!list.length) return fs.rmSync(file, { force: true });
    const temp = file + "." + randomUUID() + ".tmp";
    fs.writeFileSync(temp, JSON.stringify(list), { mode: 0o600, flush: true });
    replaceFile(temp, file);
  }
  let running: Promise<void> | undefined;
  async function work() {
    for (let next = read()[0]; next; next = read()[0]) {
      const text = next.spoken
        ? await clean(next.text).catch(() => next.text)
        : next.text;
      const c = { ...next, text };
      const place = c.to === "day" ? dayNote(vault, c) : undefined;
      const taken =
        place?.body !== undefined && (await offer(place.id, block(c)));
      const id = taken ? place.id : store(vault, c).id;
      write(read().slice(1));
      done({ id });
    }
  }
  const run = () =>
    (running ||= work()
      .catch((e) =>
        done({
          error:
            "Une capture attend d’être rangée. Plume réessaiera. " + e.message,
        }),
      )
      .finally(() => (running = undefined)));
  return {
    add(c: Capture) {
      if (!c.text.trim()) throw Error("Rien à enregistrer.");
      write([...read(), c]);
      return run();
    },
    run,
  };
}
