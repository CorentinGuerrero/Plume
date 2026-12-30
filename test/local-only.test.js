const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { execFileSync } = require("node:child_process");
const { Vault } = require("../build/vault");
function setup(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "plume-local-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const url = path.join(tmp, "origin.git");
  execFileSync("git", ["init", "--bare", "-b", "main", url]);
  const git = (...args) =>
    execFileSync("git", ["--git-dir=" + url, ...args], { encoding: "utf8" });
  return {
    a: new Vault(path.join(tmp, "a")),
    b: new Vault(path.join(tmp, "b")),
    url,
    git,
    tree: () =>
      git("ls-tree", "-rz", "--name-only", "main").split("\0").filter(Boolean),
  };
}
const privacy = (v, source, localOnly) =>
  v.organize({ action: "privacy", source, localOnly });
test("une note locale, ses images, ses favoris, ses imports et ses dossiers restent hors de Git", async (t) => {
  const { a, url, tree } = setup(t);
  const pub = a.save({ body: "visible" });
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  const pic = a.images.add(png);
  const n = a.save({
    body: "secret ![photo](/Notes/.plume-images/" + pic + ")",
    localOnly: true,
  });
  a.organize({ action: "favorite", source: n.id });
  a.organize({ action: "create", target: "Perso", localOnly: true });
  a.organize({ action: "create", target: "Perso/Détails" });
  const child = a.save({ body: "cachée", folder: "Perso/Détails" });
  a.importNotes([
    { body: "local", folder: "Perso/Import" },
    { body: "privé", folder: "", localOnly: true },
  ]);
  assert.throws(() => privacy(a, child.id, false));
  await a.sync(url);
  assert.deepEqual(tree(), ["Notes/" + pub.id]);
  const again = new Vault(a.root);
  assert.equal(again.list().pending, false);
  again.save({ ...child, body: "autre" });
  again.organize({ action: "rename", source: "Perso", target: "Personnel" });
  again.organize({
    action: "move",
    source: "Personnel/Détails/" + path.basename(child.id),
    target: "",
    rev: again.read("Personnel/Détails/" + path.basename(child.id)).rev,
  });
  await again.sync();
  assert.deepEqual(tree(), ["Notes/" + pub.id]);
  assert(again.paused(path.basename(child.id)));
  privacy(again, n.id, false);
  await again.sync();
  assert(tree().includes("Notes/" + n.id));
  assert(tree().includes("Notes/.plume-images/" + pic));
  assert(tree().includes("Notes/.plume-star-" + n.id));
  assert(!tree().includes("Notes/" + path.basename(child.id)));
});
test("verrouiller retire la copie GitHub, sauve la version d’un autre appareil, puis reprend", async (t) => {
  const { a, b, url, tree } = setup(t);
  const n = a.save({ body: "initial" });
  await a.sync(url);
  await b.sync(url);
  privacy(a, n.id, true);
  assert.equal(a.list().pending, true);
  a.save({ ...n, body: "local seulement" });
  const other = a.save({ body: "autre note" });
  b.save({ ...n, body: "depuis un autre appareil" });
  await b.sync();
  assert.equal((await a.sync()).conflicts, 1);
  assert.deepEqual(tree(), ["Notes/" + other.id]);
  assert.equal(a.list().pending, false);
  const bodies = () =>
    a
      .list()
      .notes.map((n) => n.body)
      .sort();
  const all = ["autre note", "depuis un autre appareil", "local seulement"];
  assert.deepEqual(bodies(), all);
  for (const x of a.list().notes) assert.equal(a.paused(x.id), x.id !== other.id);
  await a.sync();
  assert.deepEqual(bodies(), all);
  // The other device keeps its version in its trash.
  await b.sync();
  assert.deepEqual(
    b.list().notes.map((n) => n.body),
    ["autre note"],
  );
  const trash = path.join(b.root, "Corbeille");
  assert.equal(
    fs.readFileSync(path.join(trash, fs.readdirSync(trash).find((f) => f.endsWith(".md"))), "utf8"),
    "depuis un autre appareil",
  );
  privacy(a, n.id, false);
  await a.sync();
  assert.deepEqual(tree().sort(), ["Notes/" + n.id, "Notes/" + other.id].sort());
});
test("verrouiller retire les images et favoris, sauf une image encore partagée", async (t) => {
  const { a, url, tree } = setup(t);
  const image = (tail) =>
    a.images.add(Buffer.from("89504e470d0a1a0a00000000" + tail, "hex"));
  const only = image("01"),
    shared = image("02");
  const link = (x) => "![i](/Notes/.plume-images/" + x + ")";
  const n = a.save({ body: link(only) + link(shared) });
  const pub = a.save({ body: link(shared) });
  a.organize({ action: "favorite", source: n.id });
  await a.sync(url);
  assert.equal(tree().length, 5);
  privacy(a, n.id, true);
  await a.sync();
  assert.deepEqual(
    tree().sort(),
    ["Notes/" + pub.id, "Notes/.plume-images/" + shared].sort(),
  );
  assert(fs.existsSync(a.images.file(only)));
});
test("un dossier verrouillé puis supprimé quitte GitHub, sans toucher aux notes d’un autre appareil", async (t) => {
  const { a, b, url, tree } = setup(t);
  a.organize({ action: "create", target: "Travail" });
  const n = a.save({ folder: "Travail", body: "secret" });
  await a.sync(url);
  privacy(a, "Travail", true);
  a.remove(n);
  a.organize({ action: "delete", source: "Travail" });
  // Profiles from the previous version look exactly like this one.
  const again = new Vault(a.root);
  assert.equal(again.list().pending, true);
  await again.sync();
  assert.deepEqual(tree(), []);
  assert.deepEqual(again.rules(), []);

  again.organize({ action: "create", target: "Perso", localOnly: true });
  await b.sync(url);
  b.organize({ action: "create", target: "Perso" });
  const theirs = b.save({ folder: "Perso", body: "à eux" });
  await b.sync();
  await again.sync();
  assert(tree().includes("Notes/" + theirs.id));
  assert.equal(again.list().notes.length, 0);
  assert.equal(again.list().pending, false);
});
test("renommer un parent synchronisé conserve les exclusions et retire la version distante", async (t) => {
  const { a, url, tree } = setup(t);
  a.organize({ action: "create", target: "Travail" });
  const note = a.save({ folder: "Travail", body: "avant" });
  await a.sync(url);
  privacy(a, note.id, true);
  a.save({ ...note, body: "après" });
  a.organize({ action: "rename", source: "Travail", target: "Equipe" });
  await a.sync();
  assert(!tree().includes("Notes/" + note.id));
  assert(!tree().includes("Notes/Equipe/" + path.basename(note.id)));
  assert(tree().includes("Notes/Equipe/.plume-folder"));
});
test("supprimer une note verrouillée supprime aussi sa copie distante", async (t) => {
  const { a, url, tree } = setup(t);
  const n = a.save({ body: "version GitHub" });
  await a.sync(url);
  privacy(a, n.id, true);
  a.remove(n);
  await a.sync();
  assert.deepEqual(tree(), []);
  assert.equal(a.list().notes.length, 0);
  assert.equal(a.list().pending, false);
});
