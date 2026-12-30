const { test } = require("node:test");
const assert = require("node:assert/strict");
const { extracts } = require("../build/search");
const note = (id, body, locked = false) => ({ id, body, private: locked });

test("carnet · les passages utiles passent en premier, dans le budget", () => {
  const filler = "Du texte sans rapport avec le reste.\n\n".repeat(200);
  const notes = [
    note("a.md", "# Courses\n\nDu pain et du lait"),
    note("b.md", "# Bases\n\n" + filler + "Les clés Bigtable évitent les points chauds."),
    note("Bigtable/c.md", "# Schéma\n\nUne ligne par capteur", true),
    note("d.md", "# Vacances\n\n" + filler),
  ];
  const found = extracts("Qu'est-ce que j'ai noté sur BIGTABLE ?", notes, 3500);
  assert.deepEqual(
    found.slice(0, 2).map((n) => n.id).sort(),
    ["Bigtable/c.md", "b.md"],
  );
  assert.match(found.find((n) => n.id === "b.md").text, /points chauds/);
  assert.equal(found.find((n) => n.id === "Bigtable/c.md").private, true);
  assert(found.reduce((n, x) => n + x.text.length, 0) < 3700);
  // Accents and plurals do not matter.
  assert.equal(extracts("les schemas", notes, 60)[0].id, "Bigtable/c.md");
  assert.equal(extracts("rien", [], 100).length, 0);
});

test("liens proposés : sujet proche ou titre cité, sans lien existant ni cadenas trahi", () => {
  const { related } = require("../build/search");
  const note = (id, body, locked = false) => ({ id, body, private: locked });
  const filler = Array.from({ length: 20 }, (_, i) => note("x" + i, "# Divers " + i + "\n\nsujet" + i + " banal" + i + " texte" + i + " chose" + i));
  const notes = [
    note("velo", "# Entretien du vélo\n\nNettoyer la chaîne, régler les freins et gonfler les pneus. Voir Crêpes maison."),
    note("roues", "# Changer une roue\n\nDémonter les pneus, vérifier les freins, remonter la chaîne du vélo."),
    note("secret", "# Vélo secret\n\nchaîne freins pneus vélo régler gonfler", true),
    note("crepes", "# Crêpes maison\n\nFarine, œufs, lait."),
    note("deja", "# Déjà lié\n\n[[Entretien du vélo]] chaîne freins pneus vélo"),
    ...filler,
  ];
  const ids = (id) => related(id, notes).map((n) => [n.id, n.mention]);
  assert.deepEqual(ids("velo"), [["crepes", true], ["roues", false]]);
  // A locked note may name the others.
  assert(ids("secret").some(([id]) => id === "velo"));
  assert.deepEqual(ids("x3"), []);
  assert.deepEqual(related("absent", notes), []);
});
