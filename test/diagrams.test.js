const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { JSDOM } = require("jsdom");
const { defaults } = require("../build/settings");
const { Vault } = require("../build/vault");

test("schémas Mermaid : éditeur, erreur de frappe, aperçu, PDF clair et insertion", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "plume-diagram-"));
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
  let printed, theme, active = 0;
  w.plume = {
    list: () => v.list(),
    save: async (n) => v.save(n),
    onClose() {},
    settings: async () => ({ ...defaults, helper: false, tools: [] }),
    related: async () => [],
    aiPreview: async () => ({ local: true, masked: [] }),
    choosePDF: async () => "ticket",
    pdf: async () => (printed = $("#printNote").innerHTML),
  };
  // The real library needs a layout engine. It is exercised in Electron.
  const drawn = [];
  w.mermaid = {
    initialize: (config) => {
      assert.equal(config.securityLevel, "strict");
      theme = config.themeVariables.darkMode ? "dark" : "neutral";
    },
    render: async (id, code) => {
      assert.equal(++active, 1, "un seul dessin à la fois");
      const current = theme;
      await new Promise((r) => setTimeout(r, 2));
      active--;
      if (code.includes("CASSÉ")) throw Error("Ligne 2\ndétail");
      drawn.push(current);
      return {
        svg: '<svg viewBox="0 0 120 40.5" width="100%"><text>' + current + "</text></svg>",
      };
    },
  };
  w.Range.prototype.getBoundingClientRect = () => new w.DOMRect();
  w.Range.prototype.getClientRects = () => [];
  w.focus = () => {};
  for (const s of w.document.scripts)
    w.eval(fs.readFileSync(s.getAttribute("src"), "utf8"));
  const cm = $(".CodeMirror").CodeMirror;
  const wait = (ms = 200) => new Promise((r) => setTimeout(r, ms));
  const svg = (img) => decodeURIComponent(img.src.split(",")[1]);
  await wait(20);
  $("#start").click();
  await wait(20);
  if (!w.document.body.classList.contains("dark")) $("#theme").click();

  $("#addDiagram").click();
  assert.match(cm.getValue(), /^```mermaid\nflowchart TD\n/);
  assert.equal(cm.getSelection(), "Début");
  await wait();
  const image = () => $(".photos.diagram img");
  assert.match(svg(image()), /width="120" height="41"/);
  assert.match(svg(image()), /dark/);

  // A typing mistake keeps the last drawing and explains itself.
  cm.replaceRange("CASSÉ", { line: 1, ch: 12 }, undefined, "+input");
  await wait();
  assert(image());
  assert.equal($(".photos.diagram small").textContent, "Schéma incomplet · Ligne 2");
  cm.execCommand("undo");
  await wait();
  assert.equal($(".photos.diagram small"), null);

  // The PDF is always light, whatever the current theme.
  $("#pdf").click();
  await wait();
  assert.match(decodeURIComponent(printed), /neutral/);
  assert(!printed.includes("flowchart"));
  $("#preview").click();
  await wait();
  assert.match(svg($("article img.diagram")), /dark/);
  assert.equal($("#addDiagram").hidden, true);
  $("#theme").click();
  await wait();
  assert.match(svg($("article img.diagram")), /neutral/);
  $("#write").click();

  // Only complete Mermaid blocks count, and invalid ones stay as code.
  const count = drawn.length;
  cm.setValue("````md\n```mermaid\na\n```\n````\n\n```js\nb\n```\n\n```mermaid\nc");
  await wait();
  assert.equal(drawn.length, count);
  assert.equal($(".photos.diagram"), null);
  cm.setValue("```mermaid\nCASSÉ\n```");
  $("#preview").click();
  await wait();
  assert.equal($("article code").textContent.trim(), "CASSÉ");
});
