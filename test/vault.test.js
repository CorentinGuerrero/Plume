const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { Vault, github } = require("../build/vault");
test("validation", () => {
  assert.equal(
    github("git@github.com:me/notes.git"),
    "git@github.com:me/notes.git",
  );
  assert.equal(
    github("https://github.com/me/notes"),
    "https://github.com/me/notes.git",
  );
  assert.throws(() => github("https://token@github.com/me/notes"));
});
test("restauration, modifications simultanées et suppression", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "plume-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const url = path.join(tmp, "origin.git");
  require("node:child_process").execFileSync("git", [
    "init",
    "--bare",
    "-b",
    "main",
    url,
  ]);
  const a = new Vault(path.join(tmp, "a")),
    b = new Vault(path.join(tmp, "b"));
  assert.throws(() => a.read("../foo.md"));
  const note = a.save({ body: "# Café\n\n**bonjour**\n" });
  await a.sync(url);
  assert.equal((await b.sync(url)).notes[0].body, note.body);
  a.save({ ...note, body: "premier" });
  b.save({ ...note, body: "second" });
  await a.sync();
  assert.equal((await b.sync()).conflicts, 1);
  assert.deepEqual((await a.sync()).notes.map((n) => n.body).sort(), [
    "premier",
    "second",
  ]);
  a.remove(a.read(note.id));
  await a.sync();
  assert.equal((await b.sync()).notes.length, 1);
  assert.equal(new Vault(b.root).list().pending, false);
});
test("dépôt existant, README conservé, coupure réseau et reprise", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "plume-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const url = path.join(tmp, "origin.git"),
    run = (...args) =>
      require("node:child_process").execFileSync("git", args, {
        cwd: tmp,
        encoding: "utf8",
      });
  run("init", "-b", "trunk");
  fs.mkdirSync(path.join(tmp, "Notes"));
  fs.writeFileSync(path.join(tmp, "README.md"), "Projet");
  fs.writeFileSync(path.join(tmp, "Notes", "test.md"), "# Existant");
  run("add", "README.md", "Notes");
  run(
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@localhost",
    "commit",
    "-m",
    "Initial",
  );
  run("clone", "-q", "--bare", ".", url);
  const v = new Vault(path.join(tmp, "local"));
  const n = (await v.sync(url)).notes[0];
  assert.equal(n.body, "# Existant");
  fs.renameSync(url, url + ".bak");
  v.save({ ...n, body: "modifié" });
  await assert.rejects(v.sync());
  assert.equal(v.list().pending, true);
  fs.renameSync(url + ".bak", url);
  await v.sync();
  assert.equal(
    run("--git-dir=" + url, "show", "trunk:Notes/test.md"),
    "modifié",
  );
  assert.equal(run("--git-dir=" + url, "show", "trunk:README.md"), "Projet");
});
test("arborescence et déplacements sur deux machines", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "plume-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const url = path.join(tmp, "origin.git");
  require("node:child_process").execFileSync("git", [
    "init",
    "--bare",
    "-b",
    "main",
    url,
  ]);
  const a = new Vault(path.join(tmp, "a")),
    b = new Vault(path.join(tmp, "b"));
  for (const target of ["Équipe", "Équipe/Projet A", "Vacances"])
    a.organize({ action: "create", target });
  const n = a.save({ body: "ancien" });
  a.organize({ action: "favorite", source: n.id });
  a.organize({
    action: "move",
    source: n.id,
    rev: n.rev,
    target: "Équipe/Projet A",
  });
  assert.throws(() => a.organize({ action: "delete", source: "Équipe" }));
  await a.sync(url);
  const first = await b.sync(url);
  assert.equal(first.notes[0].id, "Équipe/Projet A/" + n.id);
  assert.equal(first.folders.length, 3);
  assert.deepEqual(first.favorites, [n.id]);
  assert.equal(first.notes.length, 1);
  b.organize({ action: "favorite", source: first.notes[0].id });
  assert.throws(() =>
    b.organize({
      action: "rename",
      source: "Équipe",
      target: "Équipe/Projet A/Équipe",
    }),
  );
  b.organize({ action: "rename", source: "Équipe", target: "Travail" });
  b.organize({ action: "delete", source: "Vacances" });
  await b.sync();
  const last = await a.sync();
  assert.deepEqual(last.folders, ["Travail", "Travail/Projet A"]);
  assert.equal(last.notes[0].body, "ancien");
  assert.equal(last.pending, false);
  assert.deepEqual(last.favorites, []);
  fs.symlinkSync(tmp, path.join(a.dir, "lien"));
  assert.throws(() => a.save({ folder: "lien", body: "test" }));
  assert.throws(() => a.organize({ action: "create", target: "../tmp" }));
});
test("ouverture d’un profil existant sans réécriture", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "plume-profile-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const config = JSON.stringify({
    url: "git@github.com:me/notes.git",
    branch: "trunk",
    base: {},
    last: 1234,
  });
  const file = path.join(root, "Notes", "existant.md");
  const body = "# Déjà là\r\n\r\n**À garder** #été\r\n";
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file, body);
  fs.writeFileSync(path.join(root, "state.json"), config);
  const vault = new Vault(root);
  assert.equal(vault.list().notes[0].body, body);
  vault.organize({ action: "favorite", source: "existant.md" });
  vault.organize({ action: "create", target: "Projets" });
  assert.equal(fs.readFileSync(file, "utf8"), body);
  assert.equal(fs.readFileSync(vault.conf, "utf8"), config);
});
test("réglages illisibles mis de côté, notes conservées et aucun envoi possible", async (t) => {
  for (const broken of ['{"base":{', "", "null", "[]", "{}"]) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "plume-damaged-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    fs.mkdirSync(path.join(root, "Notes"));
    fs.writeFileSync(path.join(root, "Notes", "existant.md"), "# Là");
    fs.writeFileSync(path.join(root, "state.json"), broken);
    const vault = new Vault(root);
    assert.equal(vault.list().notes[0].body, "# Là");
    assert.equal(fs.readFileSync(vault.damaged, "utf8"), broken);
    assert(!fs.existsSync(vault.conf));
    await assert.rejects(vault.sync(), /Dépôt absent/);
    assert.equal(new Vault(root).damaged, undefined);
  }
});
test("images binaires dédupliquées, synchronisées et restaurées après déplacement", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "plume-images-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const url = path.join(tmp, "origin.git");
  require("child_process").execFileSync("git", [
    "init",
    "--bare",
    "-b",
    "main",
    url,
  ]);
  const a = new Vault(path.join(tmp, "a")),
    b = new Vault(path.join(tmp, "b"));
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  const name = a.images.add(png);
  assert.equal(a.images.add(png), name);
  assert.throws(() => a.images.read("../state.json"));
  assert.throws(() => a.images.add(Buffer.from("<svg/>")));
  const n = a.save({
    body: "# Démo\n\n![Photo](/Notes/.plume-images/" + name + ")",
  });
  await a.sync(url);
  assert.equal((await b.sync(url)).notes[0].body, n.body);
  assert.deepEqual(b.images.read(name), png);
  assert.deepEqual(b.list().folders, []);
  b.organize({ action: "create", target: "Photos" });
  b.organize({ action: "move", source: n.id, target: "Photos", rev: n.rev });
  await b.sync();
  assert.equal((await a.sync()).notes[0].id, "Photos/" + n.id);
  assert.equal(a.list().pending, false);
  assert.equal(
    a.images.url(name),
    "data:image/png;base64," + png.toString("base64"),
  );
});
