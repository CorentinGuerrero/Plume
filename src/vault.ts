import type { Note, Draft, Profile, Organize, Repository } from "./models";
import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID, createHash } from "node:crypto";
const run = require("node:util").promisify(
  require("node:child_process").execFile,
);
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
import * as gh from "./github";
import { Images, prefix, filename } from "./images";
const starPrefix = ".plume-star-";
const favoriteId = (id: string) => starPrefix + path.basename(id);
const canonical = (s: string) => s.normalize("NFC").toLowerCase();
const within = (id: string, root: string) =>
  id === root || id.startsWith(root + "/");
const marker = ".plume-folder";
const part = (s: string) =>
  /^[\p{L}\p{M}\p{N}_-][\p{L}\p{M}\p{N} _.'’()-]{0,69}$/u.test(s) &&
  !/[. ]$/.test(s);
const folderOK = (s: string) =>
  typeof s === "string" &&
  (!s || (s.split("/").length <= 16 && s.split("/").every(part)));
const parent = (id: string) => id.slice(0, Math.max(0, id.lastIndexOf("/")));
const join = (dir: string, file: string) => (dir ? dir + "/" + file : file);
const valid = (id: string) =>
  typeof id === "string" &&
  !id.startsWith("/") &&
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
  fs.renameSync(tmp, file);
}
class Vault {
  readonly root: string;
  readonly dir: string;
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
        // A public parent may contain a private child. Keep its remote
        // path paused too, otherwise a rename looks like a Git deletion.
        if (tracked.some((id) => within(canonical(id), canonical(rule))))
          next.push(rule);
      } else next.push(rule);
    }
    // A move out of a private folder must never publish its contents.
    if (this.paused(source) && !this.paused(target)) next.push(target);
    // Keep an existing remote copy untouched when moving to a private path.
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
        syncFiles.length !==
          Object.keys(base).filter((id) => !excluded(id)).length,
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
        if (fs.readdirSync(dir).some((x) => x !== marker))
          throw Error(
            "Déplace les notes et les sous-dossiers avant de supprimer ce dossier.",
          );
        fs.rmSync(path.join(dir, marker), { force: true });
        fs.rmdirSync(dir);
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
    if (
      this.paused(id) &&
      this.read(favoriteId(id)) &&
      !this.rules().includes(id)
    )
      this.setRules([...this.rules(), id]);
    const trash = path.join(this.root, "Corbeille");
    fs.mkdirSync(trash, { recursive: true });
    fs.renameSync(
      path.join(this.dir, id),
      path.join(trash, randomUUID() + ".md"),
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
            ...(this.useGh ? gh.env : process.env),
            GIT_TERMINAL_PROMPT: "0",
            GIT_SSH_COMMAND: "ssh -o BatchMode=yes -o ConnectTimeout=10",
          },
          timeout: 45000,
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
    const file = path.join(this.root, "blob.tmp");
    atomic(file, body);
    try {
      return (await this.git("hash-object", "-w", "--", file)).trim();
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
      remoteImages = new Map<string, string>();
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
        )
          continue;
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
    // read-tree retains excluded blobs unchanged. Never treat them as deletions.
    for (const id of remote.keys()) if (excluded(id)) remote.delete(id);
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
    await this.images.sync(this, remoteImages, [
      ...local.values(),
      ...updates.filter((u) => u.body !== undefined),
    ]);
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
      if (!out.has(id))
        await this.git(
          "--work-tree=" + this.root,
          "--git-dir=" + this.db,
          "update-index",
          "--force-remove",
          "--",
          "Notes/" + id,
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
      await this.git("update-ref", "refs/plume/latest", commit);
      await this.git("push", url, commit + ":" + ref);
    }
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
    for (const u of updates) {
      if (this.paused(u.id)) continue;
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
    // Keep the last common revision for a safe three-way merge on resume.
    const frozen = Object.entries(base).filter(([id]) => excluded(id));
    const state = {
      ...this.state,
      ghRepo: repo,
      url,
      branch,
      last: Date.now(),
      base: Object.fromEntries([
        ...frozen,
        ...[...out].map(([id, n]) => [id, n.rev]),
      ]),
      objects: Object.fromEntries([
        ...Object.entries(previous.objects || {}).filter(([id]) =>
          excluded(id),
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
