const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { execFileSync } = require("node:child_process");
const { Vault } = require("../build/vault");
function setup(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "plume-trash-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const url = path.join(tmp, "origin.git");
  execFileSync("git", ["init", "--bare", "-b", "main", url]);
  const tree = () =>
    execFileSync(
      "git",
      ["--git-dir=" + url, "ls-tree", "-rz", "--name-only", "main"],
      { encoding: "utf8" },
    )
      .split("\0")
      .filter(Boolean)
      .sort();
  return {
    url,
    tree,
    a: new Vault(path.join(tmp, "a")),
    b: new Vault(path.join(tmp, "b")),
  };
}
const names = (v) => v.trash().map((n) => n.name);

test("Corbeille · un dossier entier part puis revient avec favoris et cadenas", async (t) => {
  const { a, url, tree } = setup(t);
  a.organize({ action: "create", target: "Travail" });
  a.organize({ action: "create", target: "Travail/Projet" });
  const one = a.save({ body: "# Un", folder: "Travail" });
  const two = a.save({ body: "# Deux", folder: "Travail/Projet" });
  const out = a.save({ body: "# Dehors" });
  a.organize({ action: "favorite", source: one.id });
  a.organize({ action: "privacy", source: two.id, localOnly: true });
  await a.sync(url);
  assert.equal(tree().length, 5);

  // A file Plume does not know blocks the deletion before it starts.
  const pdf = path.join(a.dir, "Travail/Projet/devis.pdf");
  fs.writeFileSync(pdf, "x");
  const drop = () => a.organize({ action: "delete", source: "Travail" });
  assert.throws(drop, /Travail\/Projet\/devis\.pdf/);
  assert.equal(a.list().notes.length, 3);
  fs.rmSync(pdf);
  fs.writeFileSync(path.join(a.dir, "Travail/.DS_Store"), "x");
  const after = drop();
  assert.deepEqual([after.notes.length, after.folders, after.trash], [1, [], 2]);
  assert.deepEqual(after.favorites, []);
  await a.sync();
  assert.deepEqual(tree(), ["Notes/" + out.id]);

  const ids = a.restore(names(a));
  assert.deepEqual(ids.sort(), [one.id, two.id].sort());
  assert.deepEqual(a.list().favorites, [one.id.split("/").pop()]);
  assert.equal(a.paused(two.id), true);
  assert.equal(a.paused(one.id), false);
  assert.equal(a.list().trash, 0);
  assert.deepEqual(fs.readdirSync(a.bin), []);
  await a.sync();
  assert(tree().includes("Notes/" + one.id));
  assert(!tree().includes("Notes/" + two.id));
});

test("Corbeille · anciennes notes restaurées verrouillées, place prise, suppression ciblée", async (t) => {
  const { a, b, url, tree } = setup(t);
  const old = "11111111-2222-3333-4444-555555555555.md";
  fs.mkdirSync(a.bin);
  fs.writeFileSync(path.join(a.bin, old), "# Ancienne");
  fs.writeFileSync(path.join(a.bin, "autre.txt"), "x");
  assert.deepEqual(names(a), [old]);
  assert.equal(a.trash()[0].known, false);
  const [id] = a.restore([old]);
  assert.equal(a.paused(id), true);
  await a.sync(url);
  assert.deepEqual(tree(), []);

  const n = a.save({ body: "première" });
  a.remove(n);
  a.save({ id: n.id, body: "seconde" });
  const [copy] = a.restore(names(a));
  assert.notEqual(copy, n.id);
  assert.equal(a.read(n.id).body, "seconde");
  assert.throws(() => a.restore(["../state.json"]), /plus dans la Corbeille/);

  for (const body of ["x", "y"]) a.remove(a.save({ body }));
  const [keep, gone] = a.trash();
  a.purge([gone.name, "../../state.json"]);
  assert.deepEqual(names(a), [keep.name]);
  assert(fs.existsSync(a.conf));

  // A favorite deleted elsewhere leaves with its note, without a conflict.
  const star = a.save({ body: "étoile" });
  a.organize({ action: "favorite", source: star.id });
  await a.sync();
  await b.sync(url);
  assert.equal(b.list().favorites.length, 1);
  a.remove(a.read(star.id));
  await a.sync();
  assert.equal((await b.sync()).conflicts, 0);
  assert.equal(b.list().favorites.length, 0);
});

test("images · celles qu’aucune note n’utilise quittent GitHub, puis reviennent", async (t) => {
  const { a, url, tree } = setup(t);
  const pic = a.images.add(Buffer.from("89504e470d0a1a0a0000000001", "hex"));
  const n = a.save({ body: "![i](/Notes/.plume-images/" + pic + ")" });
  await a.sync(url);
  assert(tree().includes("Notes/.plume-images/" + pic));
  a.remove(n);
  await a.sync();
  assert.deepEqual(tree(), []);
  a.restore(names(a));
  await a.sync();
  assert.equal(tree().length, 2);
});

test("historique · versions suivies malgré un déplacement, restauration sans perte", async (t) => {
  const { a, b, url } = setup(t);
  assert.deepEqual(await a.history("x.md"), []);
  let n = a.save({ body: "un" });
  await a.sync(url);
  n = a.save({ ...n, body: "deux" });
  await a.sync();
  a.organize({ action: "create", target: "Rangé" });
  a.organize({ action: "move", source: n.id, target: "Rangé", rev: n.rev });
  await a.sync();
  const id = "Rangé/" + n.id;
  const versions = await a.history(id);
  assert.equal(versions.length, 2);
  const text = (v) => a.version({ id, oid: v.oid });
  assert.deepEqual(await Promise.all(versions.map(text)), ["deux", "un"]);
  // The other device sees the same versions.
  await b.sync(url);
  assert.equal((await b.history(id)).length, 2);

  const other = a.save({ body: "secret" });
  await a.sync();
  const [foreign] = await a.history(other.id);
  await assert.rejects(a.version({ id, oid: foreign.oid }), /introuvable/);

  const oid = versions[1].oid;
  let { rev } = a.read(id);
  let result = await a.restoreVersion({ id, rev, oid });
  assert.deepEqual([result.note.body, result.kept], ["un", false]);
  const draft = a.save({ id, rev: result.note.rev, body: "jamais envoyé" });
  await assert.rejects(a.restoreVersion({ id, rev, oid }), /a changé/);
  result = await a.restoreVersion({ id, rev: draft.rev, oid });
  assert.equal(result.kept, true);
  assert.equal(a.trash()[0].body, "jamais envoyé");
  assert.equal(a.trash()[0].id, id);
});
