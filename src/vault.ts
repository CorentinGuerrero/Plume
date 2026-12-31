import type {
  Note,
  Draft,
  Profile,
  Organize,
  Repository,
  Trashed,
} from "./models";
import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID, createHash } from "node:crypto";
const run = require("node:util").promisify(
  require("node:child_process").execFile,
);
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
import * as gh from "./github";
import { replaceFile, reserved, toolPath } from "./platform";
import { Images, prefix, filename } from "./images";
const starPrefix = ".plume-star-";
const favoriteId = (id: string) => starPrefix + path.basename(id);
const canonical = (s: string) => s.normalize("NFC").toLowerCase();
const within = (id: string, root: string) =>
  id === root || id.startsWith(root + "/");
const marker = ".plume-folder";
const part = (s: string) =>
  /^[\p{L}\p{M}\p{N}_-][\p{L}\p{M}\p{N} _.'’()-]{0,69}$/u.test(s) &&
  !/[. ]$/.test(s) &&
  !reserved(s);
const folderOK = (s: string) =>
  typeof s === "string" &&
  (!s || (s.split("/").length <= 16 && s.split("/").every(part)));
const parent = (id: string) => id.slice(0, Math.max(0, id.lastIndexOf("/")));
const join = (dir: string, file: string) => (dir ? dir + "/" + file : file);
const valid = (id: string) =>
  typeof id === "string" &&
  !id.startsWith("/") &&
  !reserved(path.basename(id)) &&
  folderOK(parent(id)) &&
  (/^\.plume-star-[a-z0-9][a-z0-9_-]{0,149}\.md$/.test(id) ||
    /^[a-z0-9][a-z0-9_-]{0,149}\.md$/.test(id.split("/").at(-1)) ||
    id.endsWith("/" + marker));
function github(url: string): string {
  const m =
    /^(git@github\.com:|https:\/\/github\.com\/)([\w-]+\/[\w.-]+?)\/?$/.exec(
      url.trim(),
    );
  if (!m || /\/\.+$/.test(m[2]))
    throw Error("Indique une URL GitHub HTTPS ou SSH sans jeton.");
  return m[1] + m[2].replace(/\.git$/, "") + ".git";
}
function atomic(file: string, data: string | Buffer) {
  const tmp = file + "." + randomUUID() + ".tmp";
  fs.writeFileSync(tmp, data, { mode: 0o600, flush: true });
  replaceFile(tmp, file);
}
class Vault {
  readonly root: string;
  readonly dir: string;
  readonly bin: string;
  readonly db: string;
  readonly conf: string;
  readonly images: Images;
  state: Profile;
  damaged?: string;
  syncing = false;
  useGh = false;
  constructor(root: string) {
    this.root = root;
    this.dir = path.join(root, "Notes");
    this.images = new Images(this.dir);
    this.bin = path.join(root, "Corbeille");
    this.db = path.join(root, "objects.git");
    this.conf = path.join(root, "state.json");
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    this.state = this.loadState();
  }
  // Set aside an unreadable profile. Without its URL nothing can be sent
  // until the user reconnects, so lost privacy rules never cause an upload.
  private loadState(): Profile {
    if (!fs.existsSync(this.conf)) return { base: {} };
    const raw = fs.readFileSync(this.conf, "utf8");
    try {
      const state = JSON.parse(raw);
      const object = (x: unknown) =>
        !!x && typeof x === "object" && !Array.isArray(x);
      if (object(state) && object(state.base)) return state;
    } catch {}
    this.damaged = this.conf + ".abime-" + Date.now();
    fs.renameSync(this.conf, this.damaged);
    return { base: {} };
  }
  read(id: string): Note | undefined {
    if (!valid(id)) throw Error("Nom de note invalide");
    if (!fs.existsSync(path.join(this.dir, id))) return;
    this.directory(parent(id));
    const file = path.join(this.dir, id);
    if (!fs.lstatSync(file, { throwIfNoEntry: false })) return;
    if (!fs.lstatSync(file).isFile()) throw Error("Fichier non standard");
    const body = fs.readFileSync(file, "utf8");
    return { id, body, rev: hash(body), date: fs.statSync(file).mtimeMs };
  }
  directory(folder: string, create = false) {
    if (!folderOK(folder))
      throw Error(
        "Nom de dossier invalide. Utilise des lettres, chiffres, espaces ou tirets.",
      );
    let dir = this.dir;
    for (const segment of folder ? folder.split("/") : []) {
      dir = path.join(dir, segment);
      if (create && !fs.existsSync(dir)) fs.mkdirSync(dir, { mode: 0o700 });
      if (!fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory())
        throw Error("Dossier introuvable ou lien symbolique interdit.");
    }
    return dir;
  }
  entries() {
    const files: Note[] = [],
      folders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(this.directory(dir), {
        withFileTypes: true,
      })) {
        const id = join(dir, entry.name.normalize("NFC"));
        if (entry.isDirectory() && folderOK(id)) {
          folders.push(id);
          walk(id);
        }
        if (entry.isFile() && valid(id)) files.push(this.read(id));
      }
    };
    walk("");
    return { files, folders: folders.sort((a, b) => a.localeCompare(b, "fr")) };
  }
  // Rules live next to the Git cache, never in the synchronized work tree.
  rules() {
    return this.state.localOnly || [];
  }
  paused(id: string) {
    if (!id) return false;
    const key = canonical(id);
    return this.rules().some((root) => within(key, canonical(root)));
  }
  setRules(paths: string[]) {
    const rules = [...new Set(paths)];
    if (JSON.stringify(rules) === JSON.stringify(this.rules())) return;
    const next = { ...this.state, localOnly: rules };
    atomic(this.conf, JSON.stringify(next));
    this.state = next;
  }
  // Favoriting an excluded note must not publish its identifier either.
  exclusions(files: Note[], remoteIDs: Iterable<string> = []) {
    const stars = new Set();
    const ids = [
      ...files.map((n) => n.id),
      ...Object.keys(this.state.base),
      ...remoteIDs,
      ...this.rules(),
    ];
    for (const id of ids)
      if (id.endsWith(".md") && !id.startsWith(starPrefix) && this.paused(id))
        stars.add(favoriteId(id));
    // If a note was moved and later explicitly resumed, a preserved old
    // path must not prevent synchronizing the favorite of the active note.
    for (const { id } of files)
      if (id.endsWith(".md") && !id.startsWith(starPrefix) && !this.paused(id))
        stars.delete(favoriteId(id));
    return (id: string) => this.paused(id) || stars.has(id);
  }
  changePrivacy(source: string, localOnly: boolean) {
    if (!source || typeof localOnly !== "boolean")
      throw Error("Choix de synchronisation invalide.");
    const entries = this.entries();
    if (
      !entries.folders.includes(source) &&
      !entries.files.some(
        (n) =>
          n.id === source &&
          n.id.endsWith(".md") &&
          !n.id.startsWith(starPrefix),
      )
    )
      throw Error("Note ou dossier introuvable.");
    if (this.paused(parent(source)))
      throw Error("Ce réglage dépend du dossier parent.");
    const rest = this.rules().filter(
      (rule) => canonical(rule) !== canonical(source),
    );
    this.setRules(localOnly ? [...rest, source] : rest);
  }
  relocate(source: string, target: string, rename: () => void) {
    const before = this.rules(),
      next = [];
    const tracked = Object.keys(this.state.base);
    for (const rule of before) {
      if (within(canonical(rule), canonical(source))) {
        next.push(target + rule.slice(source.length));
        // Lock the old path too: the next sync withdraws its remote copy
        // instead of downloading a version edited elsewhere.
        if (tracked.some((id) => within(canonical(id), canonical(rule))))
          next.push(rule);
      } else next.push(rule);
    }
    // A move out of a private folder must never publish its contents.
    if (this.paused(source) && !this.paused(target)) next.push(target);
    // Same when a synchronized note moves to or from a private path.
    if (this.paused(source) || this.paused(target)) {
      if (Object.keys(this.state.base).some((id) => within(id, source)))
        next.push(source);
    }
    this.setRules(next);
    try {
      rename();
    } catch (error) {
      this.setRules(before);
      throw error;
    }
  }
  list() {
    const { files, folders } = this.entries(),
      { url, last, base } = this.state;
    const excluded = this.exclusions(files);
    const syncFiles = files.filter((n) => !excluded(n.id));
    return {
      localOnly: this.rules(),
      folders,
      trash: this.trashed().length,
      favorites: files
        .filter((n) => n.id.startsWith(starPrefix))
        .map((n) => n.id.slice(starPrefix.length)),
      notes: files
        .filter((n) => !n.id.endsWith(marker) && !n.id.startsWith(starPrefix))
        .sort((a, b) => b.date - a.date),
      url,
      last,
      pending:
        syncFiles.some((n) => base[n.id] !== n.rev) ||
        // Locked entries still listed here must be withdrawn from GitHub.
        syncFiles.length !== Object.keys(base).length,
    };
  }
  organize({
    action,
    source = "",
    target = "",
    rev,
    localOnly = false,
  }: Organize) {
    if (this.syncing && action !== "create")
      throw Error("Synchronisation en cours. Réessaie après le transfert.");
    if (action === "privacy") this.changePrivacy(source, localOnly);
    else if (action === "favorite") {
      if (
        !valid(source) ||
        source.startsWith(starPrefix) ||
        !source.endsWith(".md") ||
        !this.read(source)
      )
        throw Error("Note introuvable");
      const id = favoriteId(source),
        old = this.read(id);
      if (!old) this.save({ id, body: "" });
      else this.remove(old);
    } else if (action === "move") {
      if (
        !valid(source) ||
        !source.endsWith(".md") ||
        !rev ||
        this.read(source)?.rev !== rev
      )
        throw Error("Cette note a changé.");
      const dest = path.join(this.directory(target), path.basename(source));
      if (fs.existsSync(dest))
        throw Error("La destination contient déjà cette note.");
      this.relocate(source, join(target, path.basename(source)), () =>
        fs.renameSync(path.join(this.dir, source), dest),
      );
    } else if (action === "create") {
      if (!target || !folderOK(target)) throw Error("Nom de dossier invalide.");
      const dir = path.join(
        this.directory(parent(target)),
        path.basename(target),
      );
      if (fs.existsSync(dir)) throw Error("Ce dossier existe déjà.");
      if (localOnly && this.syncing)
        throw Error(
          "Fin de synchronisation en attente. Réessaie après le transfert.",
        );
      if (localOnly) this.setRules([...this.rules(), target]);
      fs.mkdirSync(dir, { mode: 0o700 });
      this.save({ id: join(target, marker), body: "" });
    } else {
      if (!source) throw Error("Action interdite");
      const dir = this.directory(source);
      if (
        action === "rename" &&
        target &&
        folderOK(target) &&
        !target.startsWith(source + "/")
      ) {
        this.directory(parent(target));
        if (
          this.entries().folders.some(
            (f) =>
              f.startsWith(source + "/") &&
              !folderOK(target + f.slice(source.length)),
          )
        )
          throw Error("Trop de niveaux de dossiers.");
        const to = path.join(this.dir, target);
        if (fs.existsSync(to)) throw Error("Ce nom existe déjà.");
        this.relocate(source, target, () => fs.renameSync(dir, to));
      } else if (action === "delete") {
        this.removeFolder(source);
      } else throw Error("Nom ou opération invalide.");
    }
    return this.list();
  }
  importNotes(batch: Draft[]) {
    if (
      !Array.isArray(batch) ||
      !batch.length ||
      batch.length > 500 ||
      batch.some((n) => typeof n.body !== "string" || !folderOK(n.folder))
    )
      throw Error("Vérifie les noms et la profondeur des dossiers.");
    const added = [],
      previous = this.rules();
    const planned = batch.map((n) => ({
      ...n,
      id: join(n.folder, randomUUID() + ".md"),
    }));
    try {
      for (const folder of new Set(batch.map((n) => n.folder)))
        this.directory(folder, true);
      // Persist the entire batch's exclusions before writing any Markdown.
      this.setRules([
        ...previous,
        ...planned.filter((n) => n.localOnly).map((n) => n.id),
      ]);
      for (const { body, id } of planned) added.push(this.save({ body, id }));
      return added[0].id;
    } catch (error) {
      for (const n of added)
        if (this.read(n.id)?.rev === n.rev)
          fs.unlinkSync(path.join(this.dir, n.id));
      this.setRules(previous);
      throw error;
    }
  }
  save({
    id,
    body,
    rev,
    folder = "",
    localOnly = false,
  }: Draft): Note & { conflict?: boolean } {
    if (typeof body !== "string") throw Error("Texte invalide");
    if (!id) {
      this.directory(folder);
      id = join(folder, randomUUID() + ".md");
      if (localOnly) this.setRules([...this.rules(), id]);
    }
    if (!valid(id)) throw Error("Nom de note invalide");
    this.directory(parent(id), true);
    const old = this.read(id);
    if (old?.rev !== rev) {
      if (old?.body === body) return old;
      const copy = this.save({
        body,
        folder: parent(id),
        localOnly: this.paused(id),
      });
      return { ...copy, conflict: true };
    }
    atomic(path.join(this.dir, id), body);
    return this.read(id);
  }
  remove({ id, rev }: Pick<Note, "id" | "rev">) {
    if (!rev || this.read(id)?.rev !== rev)
      throw Error("Note modifiée, recharge la liste.");
    if (id.endsWith(marker) || id.startsWith(starPrefix)) {
      fs.unlinkSync(path.join(this.dir, id));
      return;
    }
    const star = this.read(favoriteId(id));
    fs.renameSync(path.join(this.dir, id), this.discard(id, !!star));
    if (star) this.remove(star);
  }
  // Remembers where a note was, so that it can be restored as it was.
  private discard(id: string, favorite: boolean) {
    const name = randomUUID();
    fs.mkdirSync(this.bin, { recursive: true, mode: 0o700 });
    atomic(
      path.join(this.bin, name + ".json"),
      JSON.stringify({
        id,
        date: Date.now(),
        localOnly: this.paused(id),
        favorite,
      }),
    );
    return path.join(this.bin, name + ".md");
  }
  // Every synchronized version of a note, whatever its folder at the time.
  async history(id: string) {
    if (!valid(id)) throw Error("Nom de note invalide");
    if (
      !fs.existsSync(path.join(this.db, "HEAD")) ||
      !(await this.git("for-each-ref", "refs/plume/latest")).trim()
    )
      return [];
    const name = path.basename(id);
    const log = await this.git(
      "log",
      "-n",
      "300",
      "--format=%x00%ct",
      "--raw",
      "--no-abbrev",
      "--no-renames",
      "refs/plume/latest",
      "--",
      /^[a-f0-9-]{36}\.md$/.test(name)
        ? ":(glob)Notes/**/" + name
        : ":(literal)Notes/" + id,
    );
    const versions: { oid: string; date: number }[] = [];
    for (const commit of log.split("\0").slice(1)) {
      const oid = [...commit.matchAll(/^:\d+ \d+ \w+ (\w+) /gm)]
        .map((m) => m[1])
        .find((x) => !/^0+$/.test(x));
      if (!oid) continue;
      // Moving a note does not make a new version: keep the oldest date.
      if (versions.at(-1)?.oid === oid) versions.pop();
      versions.push({ oid, date: Number(commit.split("\n")[0]) * 1000 });
    }
    return versions;
  }
  async version({ id, oid }: { id: string; oid: string }) {
    if (!(await this.history(id)).some((v) => v.oid === oid))
      throw Error("Version introuvable.");
    return this.git("cat-file", "blob", oid);
  }
  async restoreVersion({ id, rev, oid }: { id: string; rev: string; oid: string }) {
    const body = await this.version({ id, oid });
    const versions = await this.history(id);
    const old = this.read(id);
    const saved = old && (await this.blob(old.body));
    if (this.syncing)
      throw Error("Synchronisation en cours. Réessaie après le transfert.");
    if (!old || old.rev !== rev || this.read(id)?.rev !== rev)
      throw Error("La note a changé. Rouvre l’historique.");
    // A text that Git never received would otherwise be lost.
    const kept = old.body !== body && !versions.some((v) => v.oid === saved);
    if (kept) atomic(this.discard(id, false), old.body);
    return { note: this.save({ id, rev, body }), kept };
  }
  trashed() {
    if (!fs.existsSync(this.bin)) return [];
    return fs
      .readdirSync(this.bin, { withFileTypes: true })
      .filter((f) => f.isFile() && /^[a-f0-9-]{36}\.md$/.test(f.name))
      .map((f) => f.name);
  }
  trash(): Trashed[] {
    return this.trashed()
      .map((name) => {
        const file = path.join(this.bin, name);
        let meta;
        try {
          meta = JSON.parse(
            fs.readFileSync(file.replace(/md$/, "json"), "utf8"),
          );
        } catch {
          // Deleted by an earlier version, which kept only the text.
        }
        const known = !!meta && valid(meta.id);
        return {
          name,
          body: fs.readFileSync(file, "utf8"),
          id: known ? meta.id : name,
          date: (known && meta.date) || fs.statSync(file).ctimeMs,
          // When in doubt the note stays off GitHub.
          localOnly: !known || meta.localOnly !== false,
          favorite: known && !!meta.favorite,
          known,
        };
      })
      .sort((a, b) => b.date - a.date);
  }
  restore(names: string[]) {
    if (this.syncing)
      throw Error("Synchronisation en cours. Réessaie après le transfert.");
    const items = this.trash().filter((n) => names.includes(n.name));
    if (!items.length) throw Error("Cette note n’est plus dans la Corbeille.");
    return items.map((n) => {
      let id = n.id;
      this.directory(parent(id), true);
      if (fs.existsSync(path.join(this.dir, id)))
        id = join(parent(id), randomUUID() + ".md");
      // The lock comes first: the note must never exist here without it.
      if (n.localOnly && !this.paused(id)) this.setRules([...this.rules(), id]);
      fs.renameSync(path.join(this.bin, n.name), path.join(this.dir, id));
      if (n.favorite && !this.read(favoriteId(id)))
        this.save({ id: favoriteId(id), body: "" });
      fs.rmSync(path.join(this.bin, n.name.replace(/md$/, "json")), {
        force: true,
      });
      return id;
    });
  }
  // Only the given notes: some may have been added since the user confirmed.
  purge(names: string[]) {
    for (const name of this.trashed().filter((n) => names.includes(n))) {
      fs.rmSync(path.join(this.bin, name));
      fs.rmSync(path.join(this.bin, name.replace(/md$/, "json")), {
        force: true,
      });
    }
  }
  removeFolder(source: string) {
    const strange: string[] = [];
    const walk = (dir: string) => {
      for (const f of fs.readdirSync(this.directory(dir), {
        withFileTypes: true,
      })) {
        const id = join(dir, f.name);
        if (f.isDirectory() && folderOK(id.normalize("NFC"))) walk(id);
        else if (f.name !== ".DS_Store" && !(f.isFile() && valid(id)))
          strange.push(id);
      }
    };
    walk(source);
    // Never delete a file that Plume does not show.
    if (strange.length)
      throw Error(
        "Ce dossier contient un fichier que Plume ne gère pas : " +
          strange[0] +
          ". Déplace-le dans le Finder avant de supprimer le dossier.",
      );
    for (const n of this.entries().files)
      if (within(n.id, source)) this.remove(n);
    fs.rmSync(this.directory(source), { recursive: true });
    // With a repository, the next sync needs the lock to withdraw its copy.
    if (!this.state.url) this.pruneRules();
  }
  // Forget locks whose note or folder no longer exists anywhere, so that a
  // new folder with the same name is not silently locked.
  pruneRules(elsewhere: Iterable<string> = []) {
    const { files, folders } = this.entries();
    const present = [...folders, ...files.map((n) => n.id), ...elsewhere];
    this.setRules(
      this.rules().filter(
        (rule) =>
          present.some((id) => within(canonical(id), canonical(rule))) ||
          (rule.endsWith(".md") && this.read(favoriteId(rule))),
      ),
    );
  }
  async git(...args: string[]): Promise<string> {
    return this.runGit("utf8", args);
  }
  async gitBytes(...args: string[]): Promise<Buffer> {
    return this.runGit("buffer", args);
  }
  async runGit(encoding: "utf8" | "buffer", args: string[]) {
    try {
      const { stdout } = await run(
        "git",
        [
          "-c",
          "user.name=Plume",
          "-c",
          "user.email=plume@localhost",
          "-c",
          "core.hooksPath=/dev/null",
          ...(this.useGh ? gh.credentials : []),
          ...args,
        ],
        {
          encoding,
          cwd: args[0].startsWith("--work-tree") ? this.root : this.db,
          env: {
            ...(this.useGh ? gh.env : { ...process.env, PATH: toolPath() }),
            GIT_TERMINAL_PROMPT: "0",
            GIT_SSH_COMMAND: "ssh -o BatchMode=yes -o ConnectTimeout=10",
          },
          timeout: 45000,
          windowsHide: true,
          maxBuffer: 32 * 1024 * 1024,
        },
      );
      return stdout;
    } catch (e) {
      throw Error(
        e.stderr?.toString().trim() ||
          "Git indisponible ou délai dépassé. Vérifie ta connexion et tes accès GitHub.",
      );
    }
  }
  async blob(body: string | Buffer) {
    const file = path.join(this.root, randomUUID() + ".blob.tmp");
    atomic(file, body);
    try {
      return (await this.git("hash-object", "-w", "--no-filters", "--", file)).trim();
    } finally {
      fs.unlinkSync(file);
    }
  }
  async sync(url = this.state.url, repo = this.state.ghRepo) {
    if (this.syncing) throw Error("Synchronisation en cours");
    this.syncing = true;
    try {
      if (repo && url !== "https://github.com/" + repo.name + ".git")
        throw Error("Dépôt GitHub différent du dépôt choisi.");
      this.useGh = !!repo;
      return await this.syncFiles(url, repo);
    } finally {
      this.useGh = false;
      this.syncing = false;
    }
  }
  async syncFiles(url: string, repo?: Repository) {
    const switching =
      repo &&
      this.state.url &&
      this.state.url
        .split(/github.com[:/]/)[1]
        ?.replace(/\.git$/, "")
        .toLowerCase() !== repo.name.toLowerCase();
    const previous: Profile = switching ? { base: {} } : this.state;
    if (!url || (!repo && this.state.url && this.state.url !== url))
      throw Error("Dépôt absent ou différent du dépôt configuré.");
    fs.mkdirSync(this.db, { recursive: true });
    if (!fs.existsSync(path.join(this.db, "HEAD")))
      await this.git("init", "--bare", "-b", "main");
    const refs = await this.git("ls-remote", "--heads", url);
    const branch =
      previous.branch ||
      (await this.git("ls-remote", "--symref", url, "HEAD")).match(
        /^ref: refs\/heads\/(.+)\tHEAD/m,
      )?.[1] ||
      "main";
    const ref = "refs/heads/" + branch;
    const exists = refs.split("\n").some((line) => line.endsWith("\t" + ref));
    if (!exists && (refs.trim() || previous.last))
      throw Error("Branche principale introuvable. Vérifie le dépôt.");
    let head;
    if (exists) {
      await this.git("fetch", "--no-tags", url, ref);
      head = (await this.git("rev-parse", "FETCH_HEAD")).trim();
    }
    const remote = new Map<string, { oid: string; rev: string }>(),
      remoteImages = new Map<string, string>(),
      shown: { body: string }[] = [];
    if (head) {
      const tree = await this.git("ls-tree", "-rz", head, "--", "Notes/");
      for (const line of tree.split("\0")) {
        if (!line) continue;
        const [meta, name] = line.split("\t"),
          id = name.slice(6);
        if (
          name.startsWith(prefix) &&
          filename.test(name.slice(prefix.length)) &&
          meta.startsWith("100644 blob ") &&
          line.split("\t").length === 2
        ) {
          remoteImages.set(name.slice(prefix.length), meta.split(" ")[2]);
          continue;
        }
        if (
          !valid(id) ||
          line.split("\t").length !== 2 ||
          !meta.startsWith("100644 blob ")
        ) {
          // Not shown by Plume, but it may still use an image.
          if (/ blob /.test(meta) && /\.(md|markdown)$/i.test(name))
            shown.push({
              body: await this.git("cat-file", "blob", meta.split(" ")[2]),
            });
          continue;
        }
        const oid = meta.split(" ")[2];
        const cached = previous.objects?.[id];
        const rev =
          cached?.oid === oid
            ? cached.rev
            : hash(await this.git("cat-file", "blob", oid));
        remote.set(id, { oid, rev });
      }
    }
    const files = this.entries().files;
    const excluded = this.exclusions(files, remote.keys());
    // A lock means "not on GitHub": withdraw every locked entry this Mac knows.
    // Entries it never had belong to another device and are left alone.
    const here = new Map(files.map((n) => [n.id, n])),
      withdrawn: string[] = [],
      foreign = new Set<string>(),
      rescued: Draft[] = [];
    for (const [id, { oid, rev }] of remote) {
      if (!excluded(id)) continue;
      remote.delete(id);
      const note = id.endsWith(".md") && !id.startsWith(starPrefix);
      const known = here.has(id) || Object.hasOwn(previous.base, id);
      const body = note ? await this.git("cat-file", "blob", oid) : "";
      if (!known) {
        shown.push({ body });
        foreign.add(id);
        continue;
      }
      withdrawn.push("Notes/" + id);
      // Edited on another device since the last sync: keep that version here.
      if (note && rev !== previous.base[id] && rev !== here.get(id)?.rev)
        rescued.push({ id: join(parent(id), randomUUID() + ".md"), body });
    }
    const local = new Map(
      files.filter((n) => !excluded(n.id)).map((n) => [n.id, n]),
    );
    const base = previous.base,
      updates = [],
      out = new Map(remote);
    let conflicts = 0;
    for (const id of new Set([
      ...Object.keys(base),
      ...local.keys(),
      ...remote.keys(),
    ])) {
      if (excluded(id)) continue;
      const l = local.get(id),
        r = remote.get(id);
      if (l?.rev === r?.rev) continue;
      if (r?.rev === base[id]) {
        if (l) out.set(id, { rev: l.rev, oid: await this.blob(l.body) });
        else out.delete(id);
      } else if (l?.rev === base[id]) {
        updates.push({
          id,
          old: l?.rev,
          body: r ? await this.git("cat-file", "blob", r.oid) : undefined,
        });
      } else {
        // Two independent edits. Keep the remote original and a separate local copy.
        conflicts++;
        if (l && r) {
          const copy = join(parent(id), randomUUID() + ".md");
          out.set(copy, { rev: l.rev, oid: await this.blob(l.body) });
          updates.push(
            { id: copy, body: l.body },
            { id, old: l.rev, body: await this.git("cat-file", "blob", r.oid) },
          );
        } else if (l) out.set(id, { rev: l.rev, oid: await this.blob(l.body) });
        else
          updates.push({ id, body: await this.git("cat-file", "blob", r.oid) });
      }
    }
    await this.git("read-tree", head || "--empty");
    shown.push(
      ...local.values(),
      ...updates.filter((u) => u.body !== undefined),
    );
    await this.images.sync(this, remoteImages, shown);
    // Images that no synchronized note uses any more leave the repository.
    // Their local files stay, in case a note comes back from the trash.
    for (const name of remoteImages.keys())
      if (!shown.some((n) => n.body.includes(name)))
        withdrawn.push(prefix + name);
    for (const [id, n] of out)
      if (n.oid !== remote.get(id)?.oid)
        await this.git(
          "update-index",
          "--add",
          "--cacheinfo",
          "100644",
          n.oid,
          "Notes/" + id,
        );
    for (const id of remote.keys())
      if (!out.has(id)) withdrawn.push("Notes/" + id);
    for (const name of withdrawn)
      await this.git(
        "--work-tree=" + this.root,
        "--git-dir=" + this.db,
        "update-index",
        "--force-remove",
        "--",
        name,
      );
    const tree = (await this.git("write-tree")).trim();
    if (
      !head ||
      tree !== (await this.git("rev-parse", head + "^{tree}")).trim()
    ) {
      const commit = (
        await this.git(
          "commit-tree",
          tree,
          ...(head ? ["-p", head] : []),
          "-m",
          "Plume · Notes " + new Date().toISOString(),
        )
      ).trim();
      await this.git("push", url, commit + ":" + ref);
      head = commit;
    }
    // Keeps every version available offline for the history window.
    await this.git("update-ref", "refs/plume/latest", head);
    // Once the new remote is committed, never send its downloaded notes
    // to the old repository, even if a local write fails mid-transfer.
    if (switching) {
      const linked: Profile = {
        ...this.state,
        ghRepo: repo,
        url,
        branch,
        base: {},
        objects: {},
        last: undefined,
      };
      atomic(this.conf, JSON.stringify(linked));
      this.state = linked;
    }
    for (const { id, body } of rescued) {
      if (!this.paused(id)) this.setRules([...this.rules(), id]);
      this.save({ id, body });
      conflicts++;
    }
    for (const u of updates) {
      if (this.paused(u.id)) continue;
      // A favorite may already have left with its note.
      if (u.body === undefined && !this.read(u.id)) continue;
      if (this.read(u.id)?.rev !== u.old) {
        if (u.body !== undefined) this.save({ body: u.body });
        conflicts++;
        continue;
      }
      if (u.body === undefined) this.remove({ id: u.id, rev: u.old });
      else this.save({ id: u.id, rev: u.old, body: u.body });
    }
    const obsolete = new Set<string>();
    for (const u of updates)
      if (u.body === undefined) {
        for (let dir = parent(u.id); dir; dir = parent(dir)) obsolete.add(dir);
      }
    for (const dir of [...obsolete].sort((a, b) => b.length - a.length)) {
      const full = path.join(this.dir, dir);
      if (
        fs.existsSync(full) &&
        fs.readdirSync(this.directory(dir)).length === 0
      )
        fs.rmdirSync(full);
    }
    this.pruneRules(foreign);
    const state = {
      ...this.state,
      ghRepo: repo,
      url,
      branch,
      last: Date.now(),
      base: Object.fromEntries([...out].map(([id, n]) => [id, n.rev])),
      objects: Object.fromEntries([
        ...Object.entries(previous.objects || {}).filter(([id]) =>
          foreign.has(id),
        ),
        ...out,
      ]),
    };
    atomic(this.conf, JSON.stringify(state));
    this.state = state;
    return { ...this.list(), conflicts };
  }
}
export { Vault, github };
