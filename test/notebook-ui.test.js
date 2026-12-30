const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { JSDOM } = require("jsdom");
const { defaults } = require("../build/settings");
const { diffWordsWithSpace } = require("diff");
const { Vault } = require("../build/vault");

function open(t, extra = {}, confirmed = () => true) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "plume-notebook-"));
  const v = new Vault(root);
  const dom = new JSDOM(fs.readFileSync("index.html", "utf8"), {
    url: "https://localhost",
    runScripts: "outside-only",
  });
  t.after(() => {
    dom.window.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const w = dom.window,
    $ = (s) => w.document.querySelector(s);
  w.plume = {
    list: async () => v.list(),
    organize: async (arg) => v.organize(arg),
    save: async (n) => v.save(n),
    remove: async (n) => v.remove(n),
    trash: async () => v.trash(),
    restore: async (names) => v.restore(names),
    purge: async (names) => v.purge(names),
    history: (id) => v.history(id),
    version: (arg) => v.version(arg),
    restoreVersion: (arg) => v.restoreVersion(arg),
    aiDiff: async ({ before, after }) => diffWordsWithSpace(before, after),
    onClose() {},
    settings: async () => ({ ...defaults, helper: false, tools: [] }),
    related: async () => [],
    aiPreview: async () => ({ local: true, masked: [] }),
    ...extra,
  };
  w.confirm = confirmed;
  w.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  w.Range.prototype.getBoundingClientRect = () => new w.DOMRect();
  w.Range.prototype.getClientRects = () => [];
  w.focus = () => {};
  const start = async () => {
    for (const s of w.document.scripts)
      w.eval(fs.readFileSync(s.getAttribute("src"), "utf8"));
    await wait();
  };
  const wait = (ms = 40) => new Promise((r) => setTimeout(r, ms));
  const pick = async (title) => {
    [...w.document.querySelectorAll("nav button")]
      .find((b) => b.querySelector("strong").textContent === title)
      .click();
    await wait();
  };
  return { v, w, $, start, wait, pick, root };
}

test("Corbeille : dossier supprimé en une fois, recherche, restauration, vidage", async (t) => {
  const asked = [];
  const { v, w, $, start, wait } = open(t, {}, (text) => asked.push(text));
  v.organize({ action: "create", target: "Boulot" });
  v.organize({ action: "create", target: "Boulot/Sous" });
  v.save({ body: "# Alpha", folder: "Boulot" });
  v.save({ body: "# Bêta", folder: "Boulot/Sous" });
  v.save({ body: "# Gamma" });
  await start();
  $('button[title="Supprimer le dossier"]').click();
  assert.match($("#context").textContent, /2 notes et 1 sous-dossier/);
  $("#manager").onsubmit({ preventDefault() {} });
  await wait();
  assert.deepEqual(v.list().folders, []);
  const bin = () => $('#views button[title="Corbeille"]');
  assert.equal(bin().querySelector("small").textContent, "2");

  bin().click();
  await wait();
  assert.equal($("#trash").open, true);
  const rows = () => w.document.querySelectorAll("#trashList [data-name]");
  assert.equal(rows().length, 2);
  $("#trashQuery").value = "sous";
  $("#trashQuery").oninput();
  assert.equal(rows().length, 1);
  assert.match($("#trashWhere").textContent, /Boulot\/Sous/);
  $("#trashQuery").value = "";
  $("#trashQuery").oninput();
  $("#trashAll").checked = true;
  $("#trashAll").onchange();
  assert.equal($("#trashRestore").textContent, "Restaurer (2)");
  $("#trashRestore").click();
  await wait();
  assert.equal($("#trash").open, false);
  assert.equal(v.list().notes.length, 3);
  assert.deepEqual(v.list().folders, ["Boulot", "Boulot/Sous"]);

  $("#del").click();
  await wait();
  bin().click();
  await wait();
  $("#trashEmpty").click();
  await wait();
  assert.match(asked.at(-1), /Vider la Corbeille \? 1 note sera/);
  assert.equal(v.list().trash, 0);
  assert.match($("#trashList").textContent, /vide/);
  assert.equal($("#trashRestore").disabled, true);
});

test("liens : suggestions, aperçu cliquable, rétroliens, renommage et cadenas", async (t) => {
  const { v, w, $, start, wait, pick } = open(t);
  v.save({ body: "# Privée", localOnly: true });
  v.save({ body: "# Cible\n\ntexte" });
  const from = v.save({ body: "# Départ\n\n" });
  await start();
  await pick("Départ");
  const cm = $(".CodeMirror").CodeMirror;
  cm.focus();
  cm.setCursor({ line: 0, ch: 0 });
  cm.replaceRange("voir [[", { line: 0, ch: 0 }, undefined, "+input");
  await wait();
  const hints = () =>
    [...w.document.querySelectorAll(".CodeMirror-hint")].map((x) => x.textContent);
  assert.deepEqual(hints(), ["Cible"]);
  cm.state.completionActive.widget.pick();
  assert.equal(cm.getValue().trim(), "voir [[Cible]]");
  cm.replaceRange(
    " et [[Nouvelle]], `[[code]]`",
    { line: 0, ch: 14 },
    undefined,
    "+input",
  );
  await wait(450);
  // The toolbar links the selected words, then offers matching notes.
  const before = cm.getValue();
  cm.setValue("ma cible ici");
  cm.setSelection({ line: 0, ch: 3 }, { line: 0, ch: 8 });
  $("#addLink").click();
  assert.equal(cm.getValue(), "ma [[cible]] ici");
  await wait();
  assert.deepEqual(hints(), ["Cible"]);
  cm.state.completionActive.widget.pick();
  assert.equal(cm.getValue(), "ma [[Cible]] ici");
  cm.setValue(before);
  const links = () => $("#links").textContent;
  assert.equal(links(), "CiteCible");

  $("#preview").click();
  const spans = [...w.document.querySelectorAll("article [data-link]")];
  assert.deepEqual(
    spans.map((s) => [s.textContent, s.classList.contains("missing")]),
    [
      ["Cible", false],
      ["Nouvelle", true],
    ],
  );
  spans[0].click();
  await wait();
  assert.equal($("#title").value, "Cible");
  assert.equal(links(), "Citée parDépart");

  $("#title").focus();
  $("#title").value = "Destination";
  $("#title").dispatchEvent(new w.Event("input"));
  $("#title").dispatchEvent(new w.Event("change"));
  await wait(80);
  assert.match(v.read(from.id).body, /voir \[\[Destination\]\] et \[\[Nouvelle\]\], `\[\[code\]\]`/);
  assert.equal(links(), "Citée parDépart");

  await pick("Départ");
  $("#preview").click();
  w.document.querySelector("article .missing").click();
  await wait();
  assert.equal($("#title").value, "Nouvelle");
  assert.equal(links(), "Citée parDépart");
});

test("historique : différences puis restauration ; carnet : sources ouvrables et réponse verrouillée", async (t) => {
  const { v, w, $, start, wait, pick, root } = open(t, {
    aiEngines: async () => [
      {
        id: "ollama",
        label: "Ollama",
        host: "Ollama Cloud",
        models: [{ id: "ollama:petit", label: "petit", local: true }],
      },
    ],
    aiRun: async (req) => {
      assert.deepEqual(
        [req.action, req.text, req.title && "", req.instruction, req.source],
        ["notebook", "", "", "Quand ?", ""],
      );
      return {
        text: "Demain [2], pas [9].",
        cut: false,
        sources: [
          { id: "x.md", title: "X" },
          { id: secret.id, title: "Secret" },
        ],
        skipped: 0,
        private: true,
      };
    },
  });
  const url = path.join(root, "origin.git");
  execFileSync("git", ["init", "--bare", "-b", "main", url]);
  let n = v.save({ body: "# Note\n\nancien texte" });
  await v.sync(url);
  v.save({ ...n, body: "# Note\n\nnouveau texte" });
  await v.sync();
  const secret = v.save({ body: "# Secret\n\ndemain", localOnly: true });
  v.state.url = "";
  await start();
  await pick("Note");
  const until = async (ready) => {
    for (let i = 0; i < 200 && !ready(); i++) await wait(25);
  };
  $("#openHistory").click();
  await until(() => $("#historyPreview ins"));
  assert.equal(w.document.querySelectorAll("#historyList [data-name]").length, 2);
  assert.equal($("#historyPreview ins").textContent, "ancien");
  assert.equal($("#historyPreview del").textContent, "nouveau");
  $("#historyRestore").click();
  await until(() => !$("#history").open);
  await wait();
  assert.equal($("#history").open, false);
  assert.equal(v.read(n.id).body, "# Note\n\nancien texte");

  $("#aiOpen").click();
  await wait();
  $("#aiAsk").value = "Quand ?";
  $("#aiAsk").oninput();
  $("[data-ai=notebook]").click();
  await wait();
  assert.equal($("#aiOutput p").textContent, "Demain 2, pas [9].");
  assert.equal($(".sources").textContent, "2 · Secret");
  assert.equal($("#aiReplace").hidden, true);
  assert.equal($("#aiInsert").hidden, true);
  $(".cite").click();
  await wait();
  assert.equal($("#title").value, "Secret");
  await pick("Note");
  $("#aiNew").click();
  await wait();
  const made = v.list().notes.find((x) => x.body.startsWith("# Quand ?"));
  assert.match(made.body, /Demain {1,2}\[\[Secret\]\], pas \[9\]/);
  assert.equal(v.paused(made.id), true);
});

test("passages : titres et paragraphes suggérés, marqués, atteints et suivis au renommage", async (t) => {
  const { v, w, $, start, wait, pick } = open(t);
  v.save({ body: "# Privée\n\n## Secret", localOnly: true });
  v.save({ body: "# C# avancé\n\n## Types\n\ntexte" });
  const target = v.save({
    body: "# Guide\n\nIntro du guide\nsur deux lignes\n\n```\n## faux titre\n```\n\n## Étape **un**\n\n- premier point\n- second point\n\n#tag",
  });
  const from = v.save({ body: "# Départ\n\n## Ici\n\nbas\n" });
  await start();
  await pick("Départ");
  const cm = $(".CodeMirror").CodeMirror;
  cm.focus();
  const type = async (text) => {
    cm.state.completionActive?.close();
    cm.replaceRange(text, { line: 0, ch: 0 }, { line: 0, ch: 99 });
    cm.setCursor({ line: 0, ch: text.length });
    cm.replaceRange(text.at(-1), { line: 0, ch: text.length - 1 }, { line: 0, ch: text.length }, "+input");
    await wait();
    return [...w.document.querySelectorAll(".CodeMirror-hint")].map((x) => x.textContent);
  };
  assert.deepEqual(await type("[[Privée#"), []);
  assert.deepEqual(await type("[[C# avancé#"), ["Types", "texte"]);
  // Links inside the open note leave out the line being written.
  cm.replaceRange("\n\n## Ici\n\nbas", { line: 0, ch: 0 }, { line: 9, ch: 0 });
  assert.deepEqual(await type("[[#"), ["Ici", "bas"]);
  // An unfinished title is enough.
  assert.deepEqual(await type("[[gui#"), [
    "Étape un",
    "Intro du guide sur deux lignes",
    "premier point",
    "second point",
  ]);
  cm.state.completionActive.widget.pick();
  assert.equal(cm.getLine(0), "[[Guide#Étape un]]");
  assert.deepEqual(await type("[[Guide#sur deux"), ["Intro du guide sur deux lignes"]);
  cm.state.completionActive.widget.pick();
  await wait(80);
  const id = /^\[\[Guide#\^([a-f0-9]{6})\]\]$/.exec(cm.getLine(0))[1];
  const marked = v.list().notes.find((n) => n.body.startsWith("# Guide"));
  assert.equal(
    marked.body,
    v.read(target.id).body.replace(/ \^[a-f0-9]{6}/, "").replace("deux lignes", "deux lignes ^" + id),
  );

  cm.replaceRange(
    `[[Guide#^${id}]] [[Guide#Étape un]] [[Guide#Parti]] [[#Ici]] [[Guide#Étape un|ici]]`,
    { line: 0, ch: 0 },
    { line: 0, ch: 99 },
    "+input",
  );
  await wait(450);
  assert.equal($("#links").textContent, "CiteGuide");
  $("#preview").click();
  const spans = () => [...w.document.querySelectorAll("article [data-link]")];
  assert.deepEqual(
    spans().map((s) => [s.textContent, s.classList.contains("missing")]),
    [
      ["Guide ¶", false],
      ["Guide › Étape un", false],
      ["Guide › Parti", true],
      ["Ici", false],
      ["ici", false],
    ],
  );
  // Inside the same note, reading goes on.
  spans()[3].click();
  await wait();
  assert.equal($("article").hidden, false);
  spans()[1].click();
  await wait(60);
  assert.equal($("#title").value, "Guide");
  assert.equal(cm.getLine(cm.getCursor().line), "## Étape **un**");
  $("#preview").click();
  assert.ok(!$("article").textContent.includes(id));
  assert.equal(w.document.querySelectorAll("article [data-block]").length, 1);

  $("#title").focus();
  $("#title").value = "Manuel";
  $("#title").dispatchEvent(new w.Event("input"));
  $("#title").dispatchEvent(new w.Event("change"));
  await wait(80);
  assert.ok(
    v.read(from.id).body.includes(
      `[[Manuel#^${id}]] [[Manuel#Étape un]] [[Manuel#Parti]] [[#Ici]] [[Manuel#Étape un|ici]]`,
    ),
  );
});

test("graphe : liens, étiquettes, voisinage, recherche et ouverture", async (t) => {
  const { v, w, $, start, wait, pick } = open(t);
  w.HTMLCanvasElement.prototype.getContext = () => null;
  w.requestAnimationFrame = (fn) => setTimeout(fn, 0);
  v.save({ body: "# A\n\n[[B#x]] [[B]] #sujet" });
  v.save({ body: "# B\n\n[[A]]" });
  v.save({ body: "# Seule\n\n#sujet" });
  await start();
  await pick("A");
  const menu = () => $('#views button[aria-label^="Graphe"]').click();
  menu();
  await wait();
  assert.equal($("#graph").open, true);
  assert.match($("#graphState").textContent, /^3 notes · 1 lien ·/);
  $("#graphNear").click();
  assert.match($("#graphState").textContent, /^2 notes · 1 lien ·/);
  $("#graphTags").click();
  assert.match($("#graphState").textContent, /^3 notes · 3 liens ·/);
  $("#graphQuery").value = "seul";
  $("#graphQuery").dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter" }));
  await wait();
  assert.equal($("#graph").open, false);
  assert.equal($("#title").value, "Seule");

  // 5 000 notes: the layout stays finite and quick.
  const edges = Array.from({ length: 6000 }, (_, i) => [i % 5000, (i * 7919) % 5000]);
  const layout = w.graphLayout(5000, edges);
  const begin = performance.now();
  for (let i = 0; i < 20; i++) layout.step();
  t.diagnostic("5 000 notes : " + ((performance.now() - begin) / 20).toFixed(1) + " ms par étape");
  assert.ok(layout.x.every(Number.isFinite) && layout.y.every(Number.isFinite));
});

test("réglages, aperçu avant envoi, liens proposés et dictée", async (t) => {
  const saved = [],
    sent = [],
    asked = [];
  let prefs = { ...defaults, helper: true, tools: ["claude"] };
  const { v, w, $, start, wait, pick } = open(t, {
    settings: async () => prefs,
    saveSettings: async (patch) => {
      saved.push(patch);
      return (prefs = { ...prefs, ...patch });
    },
    connectTool: async (arg) => sent.push(arg),
    related: async (id) =>
      v
        .list()
        .notes.filter((n) => n.id !== id)
        .map((n) => ({
          id: n.id,
          title: n.body.split("\n")[0].slice(2),
          mention: n.body.startsWith("# Cité"),
        })),
    aiEngines: async () => [
      { id: "claude", label: "Claude", host: "Anthropic", models: [{ id: "claude:", label: "Par défaut", local: false }] },
    ],
    aiPreview: async (req) => {
      asked.push(["vu", req.reveal]);
      return {
        local: false,
        host: "Anthropic",
        content: "texte ⟦E-mail 1⟧",
        tokens: 420,
        masked: [{ kind: "E-mail", value: "a@b.fr", mark: "⟦E-mail 1⟧" }],
      };
    },
    aiRun: async (req) => {
      asked.push(["envoyé", req.reveal]);
      return { text: "Court", cut: false, masked: 1, lost: 0 };
    },
  });
  v.save({ body: "# Cité\n\nx" });
  v.save({ body: "# Autre\n\ny" });
  v.save({ body: "# Ici\n\nOn parle de cité, `cité` et a@b.fr.\n\n#mot" });
  await start();
  await pick("Ici");
  await wait(560);
  const cm = $(".CodeMirror").CodeMirror;
  const ideas = () => [...w.document.querySelectorAll("#links .idea")];
  const idea = (name) => ideas().find((x) => x.textContent.startsWith(name));
  assert.equal(ideas().length, 2);
  // In place when the title is already written, otherwise before the tags.
  idea("Cité").querySelector("button").click();
  assert.match(cm.getValue(), /^On parle de \[\[Cité\|cité\]\], `cité` et/);
  idea("Autre").querySelector("button").click();
  assert.match(cm.getValue(), /fr\.\n\nVoir aussi : \[\[Autre\]\]\n\n#mot$/);
  assert.equal(ideas().length, 0);
  await wait(450);
  await pick("Autre");
  await wait(560);
  idea("Cité").querySelectorAll("button")[1].click();
  assert.equal(idea("Cité"), undefined);
  await pick("Cité");
  await wait(560);
  assert.equal(idea("Autre"), undefined);

  // Nothing leaves before the preview is accepted.
  await pick("Ici");
  $("#aiOpen").click();
  await wait();
  $('[data-ai="summary"]').click();
  await wait();
  assert.equal($("#send").open, true);
  assert.match($("#sendHeading").textContent, /Anthropic/);
  assert.match($("#sendText").textContent, /⟦E-mail 1⟧/);
  $("#send").close();
  $("#send").dispatchEvent(new w.Event("close"));
  await wait();
  assert.deepEqual(asked, [["vu", undefined]]);
  assert.match($("#aiState").textContent, /Rien n’a été envoyé/);
  $('[data-ai="summary"]').click();
  await wait();
  $("#sendList input").click();
  await wait();
  $("#sendGo").click();
  $("#send").dispatchEvent(new w.Event("close"));
  await wait();
  assert.equal(JSON.stringify(asked.at(-1)), JSON.stringify(["envoyé", ["a@b.fr"]]));

  $("#openSettings").click();
  await wait();
  assert.equal($("#settings").open, true);
  assert.equal($('[data-tool="codex"]').hidden, true);
  assert.equal($('fieldset[data-needs="mcp"]').disabled, true);
  $('[data-pref="mcp"]').click();
  await wait();
  assert.equal($('fieldset[data-needs="mcp"]').disabled, false);
  $('[data-connect="on"]').click();
  await wait();
  assert.equal(JSON.stringify(sent), JSON.stringify([{ tool: "claude", on: true }]));
  assert.equal($("#dictate").hidden, false);
  $('[data-pref="dictation"]').click();
  $("#prefWords").value = "Lune\nSoleil";
  $("#prefWords").dispatchEvent(new w.Event("change"));
  await wait();
  assert.equal($("#dictate").hidden, true);
  assert.equal(JSON.stringify(saved), JSON.stringify([{ mcp: true }, { dictation: false }, { words: ["Lune", "Soleil"] }]));

  const wav = w.wavOf([new Float32Array([0, 1, -1]), new Float32Array([0.5])], 16000);
  const view = Buffer.from(wav);
  assert.equal(view.toString("latin1", 0, 4) + view.toString("latin1", 8, 16), "RIFFWAVEfmt ");
  assert.deepEqual([view.readUInt32LE(24), view.readUInt32LE(40), view.length], [16000, 8, 52]);
  assert.deepEqual([view.readInt16LE(46), view.readInt16LE(48)], [32767, -32767]);
});
