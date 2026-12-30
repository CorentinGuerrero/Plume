const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { JSDOM } = require("jsdom");
const sample = [
  "### Comparatif de projets",
  "",
  "| Test | Projet | ⭐ | Description et cas d’utilisation | Priorité |",
  "|---|---|---:|---|---|",
  "| - [ ] | [Atlas](https://github.com/example/atlas) | ~12k | Assistant personnel avec **outils** | P1 |",
  "| - [x] | 🆕 [Delta](https://github.com/example/delta) | ~10k | Mémoire \\| outils | P2 |",
  "",
  "Après le tableau.",
].join("\n");
function setup(t, body = sample) {
  const dom = new JSDOM(
    '<div id="body"></div><button id="addTable"></button><button id="tableSource"></button>',
    { runScripts: "outside-only" },
  );
  const w = dom.window,
    d = w.document;
  w.Range.prototype.getBoundingClientRect = () => new w.DOMRect();
  w.Range.prototype.getClientRects = () => [];
  w.focus = () => {};
  w.confirm = () => true;
  for (const file of [
    "node_modules/marked/lib/marked.umd.js",
    "node_modules/dompurify/dist/purify.min.js",
    "node_modules/codemirror/lib/codemirror.js",
    "build/tables.js",
  ])
    w.eval(fs.readFileSync(file, "utf8"));
  const cm = w.CodeMirror(d.querySelector("#body"), {
    value: body,
    lineWrapping: true,
  });
  const tables = w.attachTables(cm, () => {});
  tables.draw();
  const grid = (line = 2) => cm.getLineHandle(line).widgets[0].node;
  const key = (el, key, shiftKey = false) =>
    el.dispatchEvent(
      new w.KeyboardEvent("keydown", { bubbles: true, key, shiftKey }),
    );
  t.after(() => {
    tables.reset();
    w.close();
  });
  return { w, d, cm, tables, grid, key };
}
test("grille de veille : affichage, cellule éditable, sauvegarde et case à cocher", (t) => {
  const { w, d, cm, tables, grid, key } = setup(t);
  assert.equal(grid().querySelectorAll("th").length, 5);
  assert.equal(grid().querySelectorAll("tbody tr").length, 2);
  assert.equal(grid().querySelector("td:nth-child(2)").textContent, "Atlas");
  assert.equal(
    grid().querySelector("td:nth-child(3)").style.textAlign,
    "right",
  );
  assert.equal(
    grid().querySelector("tbody tr:last-child td:nth-child(4)").textContent,
    "Mémoire | outils",
  );
  assert.equal(cm.getValue(), sample);
  grid().querySelector("input").click();
  const checked = sample.replace("- [ ]", "- [x]");
  assert.equal(cm.getValue(), checked);
  grid().querySelector("td:nth-child(4)").click();
  const input = grid().querySelector("textarea");
  input.value = "Autre | idée";
  input.dispatchEvent(new w.Event("input"));
  const expected = checked.replace(
    "Assistant personnel avec **outils**",
    "Autre \\| idée",
  );
  assert.equal(tables.value(), expected);
  key(input, "Tab");
  assert.equal(cm.getValue(), expected);
  assert.equal(grid().querySelector("textarea").value, "P1");
  key(grid().querySelector("textarea"), "Tab", true);
  assert.equal(grid().querySelector("textarea").value, "Autre \\| idée");
  grid().querySelector("textarea").value = "annuler";
  key(grid().querySelector("textarea"), "Escape");
  assert.equal(tables.value(), expected);
  d.querySelector("#tableSource").click();
  assert(!cm.getLineHandle(2).widgets);
  d.querySelector("#tableSource").click();
  assert.equal(grid().querySelectorAll("th").length, 5);
  assert.equal(cm.getValue(), expected);
});
test("ajout de lignes et colonnes, tabulation finale, suppression et annulation", (t) => {
  const { cm, tables, grid, key } = setup(t);
  grid().querySelector("tr:last-child td:last-child").click();
  key(grid().querySelector("textarea"), "Tab");
  assert.equal(grid().querySelectorAll("tbody tr").length, 3);
  assert.equal(grid().querySelector("textarea").value, "- [ ]");
  grid().querySelector('[title="Ajouter une colonne"]').click();
  assert.equal(grid().querySelectorAll("th").length, 6);
  grid().querySelector("textarea").value = "Avis";
  key(grid().querySelector("textarea"), "Enter");
  assert.equal(grid().querySelector("th:last-child").textContent, "Avis");
  grid().querySelector('[title="Supprimer la colonne sélectionnée"]').click();
  assert.equal(grid().querySelectorAll("th").length, 5);
  cm.undo();
  tables.draw();
  assert.equal(grid().querySelectorAll("th").length, 6);
});
test("pas de grille dans un bloc de code, plusieurs tableaux indépendants et Markdown sans bordures", (t) => {
  const text =
    "```md\n" +
    sample +
    "\n```\n\nNom | Avis\n:--- | ---:\nA | Oui\n\n" +
    sample;
  const { w, cm } = setup(t, text);
  assert.equal(w.gridTables(text).length, 2);
  assert.equal(cm.getAllMarks().length, 2);
  assert.equal(cm.getValue(), text);
});
test("insertion via la barre d’outils sur une page vide", (t) => {
  const { cm, d, grid } = setup(t, "");
  d.querySelector("#addTable").click();
  assert.equal(grid(0).querySelectorAll("th").length, 3);
  assert.equal(grid(0).querySelector("textarea").value, "Colonne 1");
  assert.match(cm.getValue(), /Colonne 3/);
});
