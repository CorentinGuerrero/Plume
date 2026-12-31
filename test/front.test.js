const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { JSDOM } = require("jsdom");
const front = require("../build/front");
const { titleOf, extracts } = require("../build/search");
const { defaults } = require("../build/settings");
const { Vault } = require("../build/vault");

const head = `---
title: "Little's law - Wikipedia"
url: "https://en.wikipedia.org/wiki/Little%27s_law"
topic: "en.wikipedia.org"
tags: []
captured: "2026-12-20T17:15:55+01:00"
---
`;

test("Entête : champs, titre et texte, sans perdre un caractère", () => {
  for (const body of [
    head + "\n# Little's law\n\nTexte",
    head + "Texte",
    head.trimEnd(),
    (head + "\n# Titre\n").replaceAll("\n", "\r\n"),
  ]) {
    const { front: f, rest } = front.split(body);
    assert.equal(f.open + f.text + f.close + rest, body);
    assert.equal(f.title, "Little's law - Wikipedia");
    assert.equal(f.url, "https://en.wikipedia.org/wiki/Little%27s_law");
    assert.equal(f.date, "2026-12-20");
    assert.deepEqual(f.tags, []);
    assert.equal(f.count, 5);
  }
  assert.equal(titleOf(head + "\n# Mon titre\n\nTexte"), "Mon titre");
  assert.equal(titleOf(head + "\nTexte"), "Little's law - Wikipedia");
  assert.equal(titleOf("---\ntags: a\n---\nPremière ligne"), "Première ligne");
  const tags = (text) => front.split("---\n" + text + "\n---\n").front.tags;
  assert.deepEqual(tags("tags: [Idée, \"deux mots\", '#x']"), ["idée", "deux-mots", "x"]);
  assert.deepEqual(tags("tags:\n  - a\n  - b/c"), ["a", "b/c"]);
  assert.deepEqual(tags("tags:\n- a\n- b"), ["a", "b"]);
  assert.deepEqual(tags("tags: a, b"), ["a", "b"]);
  assert.equal(front.split("---\nurl: javascript:alert(1)\n---\n").front.url, "");
});

test("Entête : une note qui commence par un trait reste intacte", () => {
  for (const body of [
    "---\nDu texte\n---\nsuite",
    "---\n\nNote : du texte\n\n---\nsuite",
    "---\ntitle: jamais fermée\n\ntexte",
    "---\n---\ntexte",
    "---\ntitle: x\nune phrase libre\n---\ntexte",
    "# Titre\n\n---\na: b\n---",
  ])
    assert.deepEqual(front.split(body), { rest: body });
});

test("Entête : renommer ne change que la ligne du titre", () => {
  const { text } = front.split(head).front;
  const next = front.retitle(text, 'Loi "de" Little : l\'essai');
  assert.deepEqual(next.split("\n").slice(1), text.split("\n").slice(1));
  assert.equal(front.split("---\n" + next + "\n---\n").front.title, 'Loi "de" Little : l\'essai');
  assert.equal(front.retitle("title: >\n  long\n  titre\nurl: x", "Court"), 'title: "Court"\nurl: x');
});

test("Entête : un champ modifié laisse les autres lignes intactes", () => {
  const text = "a: 'x'\nn: 3 # note\nliste:\n  - un\n  - deux\nobj:\n  k: v\nfin: oui";
  assert.deepEqual(
    front.entries(text).map((x) => [x.name, x.kind, x.value]),
    [["a", "text", "x"], ["n", "text", "3"], ["liste", "list", "un, deux"], ["obj", "raw", "k: v"], ["fin", "text", "oui"]],
  );
  assert.equal(front.assign(text, "n", "4"), text.replace("3 # note", "4"));
  assert.equal(front.assign(text, "liste", "un, x: y", "list"), text.replace("\n  - un\n  - deux", ' [un, "x: y"]'));
  assert.equal(front.assign(text, "obj"), text.replace("obj:\n  k: v\n", ""));
  assert.equal(front.assign(text, "neuf", ""), text + '\nneuf: ""');
});

test("Entête : absente des extraits envoyés à l’IA", () => {
  const [found] = extracts("little file", [
    { id: "a.md", body: head + "\nUne file d’attente.", private: false },
  ], 5000);
  assert.equal(found.title, "Little's law - Wikipedia");
  assert.equal(found.text, "Une file d’attente.");
});

test("Entête : repliée sous le titre, modifiable, jamais réécrite seule", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "plume-front-"));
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
    $ = (s) => w.document.querySelector(s),
    wait = (ms = 40) => new Promise((r) => setTimeout(r, ms));
  const opened = [];
  let printed = "";
  w.plume = {
    list: async () => v.list(),
    organize: async (arg) => v.organize(arg),
    save: async (n) => v.save(n),
    remove: async (n) => v.remove(n),
    onClose() {},
    openSource: async (url) => opened.push(url),
    settings: async () => ({ ...defaults, helper: false, tools: [] }),
    related: async () => [],
    importNotes: async (batch) => v.importNotes(batch),
    clearImport: async () => {},
    choosePDF: async () => "x",
    pdf: async () => (printed = $("#printNote").innerHTML),
    pickImport: async () => [
      { name: "clip.md", content: head + "\nImportée", size: 200 },
    ],
  };
  w.confirm = () => true;
  w.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  w.Range.prototype.getBoundingClientRect = () => new w.DOMRect();
  w.Range.prototype.getClientRects = () => [];
  w.focus = () => {};
  const body = head.replace("tags: []", "tags: [maths]") + "\nTexte *important*.\n";
  const { id } = v.save({ body });
  for (const s of w.document.scripts)
    w.eval(fs.readFileSync(s.getAttribute("src"), "utf8"));
  await wait();
  const file = () => v.read(id).body;
  const type = async (el, value) => {
    el.value = value;
    el.dispatchEvent(new w.Event("input"));
    await wait(420);
  };
  const cm = $(".CodeMirror").CodeMirror,
    area = $("#frontText");

  assert.equal($("nav strong").textContent, "Little's law - Wikipedia");
  assert.equal($("nav button span").textContent, "Texte important.");
  assert.equal($("#title").value, "Little's law - Wikipedia");
  assert.equal(cm.getValue(), "Texte *important*.\n");
  assert.equal($("#front").hidden, false);
  assert.equal(area.hidden, true);
  assert.equal($("#frontLink span").textContent, "en.wikipedia.org");
  assert.match($("#frontInfo").textContent, /20 déc\. 2026/);
  assert.equal($("#chips").textContent, "#maths");
  $("#frontLink").click();
  assert.deepEqual(opened, ["https://en.wikipedia.org/wiki/Little%27s_law"]);

  assert.equal($("#frontPanel").hidden, true);
  $("#frontToggle").click();
  assert.equal($("#frontPanel").hidden, false);
  // The title is already above: it is not repeated.
  assert.deepEqual(
    [...w.document.querySelectorAll("#frontFields > div > span")].map((x) => x.textContent),
    ["Lien", "Sujet", "Étiquettes", "Capturée le"],
  );
  assert.equal($("[data-field=captured]").value, "20 déc. 2026, 17:15");
  $("#frontMD").click();
  assert.equal(area.hidden, false);
  $("#preview").click();
  assert.equal(area.readOnly, true);
  assert(!$("article").textContent.includes("captured"));
  $("#write").click();
  assert.equal(area.readOnly, false);
  $("#pdf").click();
  await wait();
  assert.match(printed, /<h1>Little's law - Wikipedia<\/h1>/);
  assert(!printed.includes("captured"));

  // Editing the text leaves the header alone, byte for byte.
  cm.replaceRange("Un ", { line: 0, ch: 0 }, { line: 0, ch: 0 }, "+input");
  await wait(420);
  assert.equal(file(), body.replace("Texte", "Un Texte"));

  await type($("#title"), "Loi de Little");
  assert.equal(
    file(),
    body.replace("Texte", "Un Texte").replace("Little's law - Wikipedia", "Loi de Little"),
  );
  assert.match(area.value, /title: "Loi de Little"/);

  // A half-written header waits instead of damaging the file.
  const before = file(),
    good = area.value;
  await type(area, good + "\nune ligne sans champ");
  assert.equal($("#frontError").hidden, false);
  assert.equal(file(), before);
  await type(area, good.replace("Loi de Little", "Loi") + "\nlu: oui");
  assert.equal($("#frontError").hidden, true);
  assert.equal($("#title").value, "Loi");
  assert.match(file(), /^---\ntitle: "Loi"\n[^]*\nlu: oui\n---\n\nUn Texte/);

  // Without its header, the note keeps its title.
  await type(area, "");
  assert.equal(file(), "# Loi\n\nUn Texte *important*.\n");

  $("#openImport").click();
  $("#chooseFiles").click();
  await wait();
  assert.equal($("#importTitle").value, "Little's law - Wikipedia");
  $("#importTitle").value = "Autre";
  $("#importTitle").dispatchEvent(new w.Event("input"));
  $("#doImport").click();
  await wait(100);
  assert(
    v.list().notes.some(
      (n) => n.body === head.replace("Little's law - Wikipedia", "Autre") + "\nImportée",
    ),
    $("#importState").textContent,
  );

  // A note without a header shows nothing new, until one is added.
  $("#create").click();
  await wait();
  const last = () => file2().body,
    file2 = () => v.list().notes.find((n) => n.body.includes("Neuve"));
  assert.equal($("#front").hidden, true);
  assert.equal($("#addFront").hidden, false);
  await type($("#title"), "Neuve");
  $("#addFront").click();
  await wait(420);
  assert.equal($("#addFront").hidden, true);
  const day = /date: (\d{4}-\d\d-\d\d)\n/.exec(last())[1];
  assert.equal(last(), '---\nurl: ""\ndate: ' + day + "\ntags: []\n---\n\n# Neuve");
  await type($("[data-field=url]"), "https://example.org/a");
  await type($("[data-field=tags]"), "#idée, à lire");
  assert.match(last(), /url: "https:\/\/example.org\/a"\n[^]*tags: \[idée, à lire\]/);
  assert.match($("#chips").textContent, /#idée#à-lire/);
  $("#frontAdd").value = "auteur";
  $("#frontAdd").dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter" }));
  await type($("[data-field=auteur]"), "Little : John");
  assert.match(last(), /\nauteur: "Little : John"\n---\n\n# Neuve$/);
  while ($("#frontFields > div")) $("#frontFields > div button").click();
  await wait(420);
  assert.equal(last(), "# Neuve");
  assert.equal($("#front").hidden, true);
  assert.equal($("#addFront").hidden, false);

  // Pasted at the start of a new note, a header goes to its own place.
  $("#create").click();
  await wait();
  cm.replaceRange(head + "\nCollée", { line: 0, ch: 0 }, { line: 0, ch: 0 }, "paste");
  await wait(420);
  assert.equal($("#title").value, "Little's law - Wikipedia");
  assert.equal(cm.getValue(), "Collée");
  assert(v.list().notes.some((n) => n.body === head + "\nCollée"));
  $("#create").click();
  await wait();
  await type($("#title"), "À moi");
  cm.replaceRange(head, { line: 0, ch: 0 }, { line: 0, ch: 0 }, "paste");
  await wait(420);
  assert(v.list().notes.some((n) => n.body === head + "# À moi"));
  assert.equal($("#frontFields span").textContent, "Titre d’origine");
  // Straight in the title field of a new note.
  $("#create").click();
  await wait();
  const paste = new w.Event("paste", { cancelable: true });
  paste.clipboardData = { getData: () => head + "\n# Dans le titre\n\nSuite" };
  $("#title").dispatchEvent(paste);
  await wait(420);
  assert(paste.defaultPrevented);
  assert(v.list().notes.some((n) => n.body === head + "\n# Dans le titre\n\nSuite"));
});
