const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path"),
  fs = require("node:fs"),
  os = require("node:os");
const { execFileSync } = require("node:child_process");
const { GitHub } = require("../build/github");
const { Vault } = require("../build/vault");

const sample = {
  id: 25,
  full_name: "user/carnet",
  private: true,
  permissions: { push: true },
};
test("sélecteur GitHub : uniquement les dépôts privés accessibles en écriture", async () => {
  const api = new GitHub(async (args) =>
    args[1] === "user"
      ? "user"
      : JSON.stringify([
          sample,
          { ...sample, private: false },
          { ...sample, archived: true },
          { ...sample, permissions: { push: false } },
          { ...sample, visibility: "internal" },
        ]),
  );
  assert.deepEqual(await api.list(), {
    login: "user",
    repos: [{ name: "user/carnet", id: 25 }],
    more: false,
  });
});
test("création privée après confirmation uniquement, sans identifiant fourni par le client", async () => {
  const calls = [];
  const api = new GitHub(async (args) => {
    calls.push(args);
    return args[1] === "user" ? "user" : JSON.stringify(sample);
  });
  const input = { login: "user", create: true, name: "carnet" };
  assert.equal(await api.connect(input, () => false), null);
  assert.equal(
    calls.some((args) => args.includes("POST")),
    false,
  );
  await assert.rejects(api.connect({ ...input, name: "foo/bar" }, () => true));
  assert.deepEqual(await api.connect(input, () => true), {
    id: 25,
    name: "user/carnet",
  });
  const post = calls.filter((args) => args.includes("POST"));
  assert.equal(post.length, 1);
  assert(post[0].includes("private=true") && post[0].includes("user/repos"));
});
test("une modification du dépôt ou du compte interrompt la connexion", async () => {
  const api = new GitHub(async (args) =>
    args[1] === "user" ? "user" : JSON.stringify(sample),
  );
  const input = { login: "user", name: "user/carnet", id: 25 };
  await assert.rejects(api.connect({ ...input, id: 1 }, () => true));
  await assert.rejects(api.connect({ ...input, login: "other" }, () => true));
  await assert
    .rejects(
      api.connect(input, () => {
        sample.private = false;
        return true;
      }),
    )
    .finally(() => {
      sample.private = true;
    });
});
test("changer de dépôt conserve l’ancien Git, fusionne sans perte et exclut le local", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "plume-switch-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const init = (name) => {
    const file = path.join(tmp, name + ".git");
    execFileSync("git", ["init", "--bare", "-b", "main", file]);
    return file;
  };
  const a = init("old"),
    b = init("new"),
    v = new Vault(path.join(tmp, "local"));
  const n = v.save({ body: "original" });
  await v.sync(a);
  const oldHead = () =>
    execFileSync("git", ["--git-dir=" + a, "rev-parse", "HEAD"], {
      encoding: "utf8",
    });
  const head = oldHead();
  const remote = new Vault(path.join(tmp, "seed"));
  remote.save({ id: n.id, body: "remote" });
  await remote.sync(b);
  v.save({ ...n, body: "modifié" });
  v.save({ body: "hors ligne", localOnly: true });
  const repo = { name: "user/carnet", id: 25 };
  const url = "https://github.com/" + repo.name + ".git";
  const run = v.runGit.bind(v);
  let destination = path.join(tmp, "missing.git");
  v.runGit = (enc, args) =>
    run(
      enc,
      args.map((x) => (x === url ? destination : x)),
    );
  await assert.rejects(v.sync(url, repo));
  assert.equal(v.state.url, a);
  destination = b;
  await v.sync(url, repo);
  assert.equal(oldHead(), head);
  assert.equal(v.state.url, url);
  assert.deepEqual(new Vault(v.root).state.ghRepo, repo);
  assert.deepEqual((await remote.sync()).notes.map((n) => n.body).sort(), [
    "modifié",
    "remote",
  ]);
  assert.equal(v.list().notes.length, 3);
});
