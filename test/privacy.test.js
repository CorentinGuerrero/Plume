const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { masker } = require("../build/redact");
const { assistant, conflicts } = require("../build/ai");
const { defaults, readSettings, saveSettings } = require("../build/settings");

const values = (text, settings = {}, people) => {
  const m = masker({ ...defaults, ...settings }, people);
  const sent = m.mask(text);
  assert.equal(m.unmask(sent), text.normalize("NFC"));
  return m.list().map((x) => x.value);
};
const folder = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "plume-prive-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test("filtre · données repérées, faux positifs évités", () => {
  assert.deepEqual(
    values("Écris à jean.dupont+pro@mail.example.fr ou appelle le 06 12 34 56 78, +33 6 12 34 56 79, +44 20 7946 0958."),
    ["jean.dupont+pro@mail.example.fr", "06 12 34 56 78", "+33 6 12 34 56 79", "+44 20 7946 0958"],
  );
  assert.deepEqual(
    values("IBAN FR14 2004 1010 0505 0001 3M02 606 avec la carte 4242 4242 4242 4242, sécu 2 55 08 14 168 025 38"),
    ["FR14 2004 1010 0505 0001 3M02 606", "4242 4242 4242 4242", "2 55 08 14 168 025 38"],
  );
  assert.deepEqual(
    values("Mot de passe : Azerty!42\nmot de passe du serveur est tournesol9\n**Clé API** = `abcd-1234`\nghp_abcdefghijklmnopqrstuvwxyz0123\nhttps://moi:secret1@site.fr/x"),
    ["ghp_abcdefghijklmnopqrstuvwxyz0123", "secret1", "Azerty!42", "tournesol9", "abcd-1234"],
  );
  const calm =
    "Le 14/04/2026, 42 000 € et 1 234 567 890 123 vues. Version 1.2.3, réf 2026-0412-33, réunion 10 h 30. #06 [2] ![x](/Notes/.plume-images/" +
    "4242424242424242".repeat(4) +
    ".png) Le mot de passe reste à choisir.";
  assert.deepEqual(values(calm), []);
  assert.deepEqual(values("a@b.fr", { contacts: false }), []);
  assert.deepEqual(values("a@b.fr", { filter: false }), []);
});

test("filtre · noms, mots choisis, reprise de la réponse même découpée", () => {
  const m = masker({ ...defaults, words: ["Projet Lune"] }, ["Paul", "Paul Durand"]);
  const sent = m.mask("[[Paul Durand]] et Paul, pas Pauline. projet  lune !");
  assert.equal(sent, "[[⟦Personne 1⟧]] et ⟦Personne 2⟧, pas Pauline. ⟦Mot 1⟧ !");
  // The same value keeps the same mark in every part of the request.
  assert.equal(m.mask("Paul Durand"), "⟦Personne 1⟧");
  assert.equal(m.unmask("[personne 1] ⟦ Personne 2 ⟧ [2] ⟦Personne 9⟧"), "Paul Durand Paul [2] ⟦Personne 9⟧");
  let text = "";
  const live = m.stream((part) => (text += part));
  for (const c of "Oui ⟦Personne 1⟧ [2] et [lien](x) ⟦Mo") live.push(c);
  live.end();
  assert.equal(text, "Oui Paul Durand [2] et [lien](x) ⟦Mo");
  assert.equal(m.lost(sent, "⟦Personne 1⟧ seul"), 2);
  const open = masker(defaults, [], ["a@b.fr"]);
  assert.equal(open.mask("a@b.fr c@d.fr"), "a@b.fr ⟦E-mail 2⟧");
});

test("envoi · l’aperçu correspond à ce qui part, la réponse retrouve ses vraies valeurs", { skip: process.platform === "win32" && "IA pas encore disponible sur Windows" }, async (t) => {
  const dir = folder(t),
    file = path.join(dir, "claude");
  fs.writeFileSync(
    file,
    "#!" + process.execPath + '\nconst fs = require("fs"); const text = fs.readFileSync(0, "utf8"); fs.writeFileSync(' + JSON.stringify(dir + "/recu") + ', text); console.log(JSON.stringify({ type: "result", result: "Bonjour ⟦Personne 1⟧, voir [1]" }));',
    { mode: 0o755 },
  );
  const settings = { ...defaults };
  const ai = assistant({
    isPrivate: () => false,
    progress() {},
    find: (name) => (name === "claude" ? file : undefined),
    ollama: "http://127.0.0.1:9",
    settings: () => settings,
    apple: { ready: async () => false },
    names: async () => ["Karim Benali"],
    notes: () => [
      { id: "a.md", body: "# Karim Benali\n\nkarim@exemple.fr attend", private: false },
      { id: "b.md", body: "# Karim privé\n\nKarim Benali cache tout", private: true },
    ],
  });
  const req = { run: 1, engine: "claude:", action: "notebook", text: "", title: "", instruction: "Que veut Karim Benali ?", source: "" };
  const seen = await ai.aiPreview(req);
  assert.equal(seen.host, "Anthropic");
  assert.equal(fs.existsSync(dir + "/recu"), false);
  const done = await ai.aiRun(req);
  const got = fs.readFileSync(dir + "/recu", "utf8");
  for (const text of [seen.content, got]) assert(!/Karim|exemple\.fr|cache tout/.test(text), text);
  const plain = (text) => text.replace(/note-[0-9a-f]{8}/g, "");
  assert.equal(plain(got).trim(), plain(seen.content).replaceAll("@", "＠").trim());
  assert.equal(done.text, "Bonjour Karim Benali, voir [1]");
  assert.deepEqual([done.masked, done.sources[0].title, done.skipped], [2, "Karim Benali", 1]);
  // Only what the user cleared goes through.
  await ai.aiRun({ ...req, reveal: ["Karim Benali"] });
  assert.match(fs.readFileSync(dir + "/recu", "utf8"), /Karim Benali/);
  assert(!/exemple\.fr/.test(fs.readFileSync(dir + "/recu", "utf8")));

  fs.rmSync(dir + "/recu");
  await assert.rejects(ai.aiRun({ ...req, action: "dictation", text: "euh" }), /local/);
  const broken = assistant({ isPrivate: () => false, progress() {}, find: () => file, names: async () => { throw Error("panne"); } });
  await assert.rejects(broken.aiRun({ ...req, action: "review", text: "x" }), /Rien n’a été envoyé\. panne/);
  settings.online = false;
  await assert.rejects(ai.aiRun(req), /coupés/);
  assert.deepEqual(await ai.aiEngines(), []);
  assert.equal(fs.existsSync(dir + "/recu"), false);
});

test("contradictions · seules les citations exactes sont gardées", () => {
  const found = [
    { id: "1", title: "Budget", text: "Le lancement est prévu **le 14 avril**." },
    { id: "2", title: "Autre", text: "Rien à voir." },
  ];
  const body = "Le lancement aura lieu en mars.\nOn commence en mai.";
  const answer = [
    "CONTRADICTION | Date | Le lancement aura lieu en mars. | 1 | « Le lancement est prévu le 14 avril »",
    "CONTRADICTION | Inventée | On commence en mai. | 2 | On commence en juin",
    "CONTRADICTION | Note absente | On commence en mai. | 7 | Rien à voir",
    "CONTRADICTION | Pas ici | On finit en mai. | 2 | Rien à voir",
    "Voilà !",
  ].join("\n");
  assert.equal(
    conflicts(answer, body, found),
    "- **Date** : ici « Le lancement aura lieu en mars. », mais « Le lancement est prévu le 14 avril » dans [1]",
  );
  assert.match(
    conflicts('CONTRADICTION | Date | "Le lancement est prévu le 14 avril" | 1 | "Le lancement aura lieu en mars"', body, found),
    /ici « Le lancement aura lieu en mars », mais « Le lancement est prévu/,
  );
  assert.equal(conflicts("AUCUNE", body, found), "");
});

test("dictée · l’annonce du modèle est retirée, pas les mots dictés", () => {
  const { unannounced } = require("../build/ai");
  assert.equal(unannounced("Voici la dictée mise en forme :\n\n---\n\nBon, alors.", "bon alors"), "Bon, alors.");
  assert.equal(unannounced("Voici la liste :\n\n- lait", "voici la liste lait"), "Voici la liste :\n\n- lait");
  assert.equal(unannounced("Bon, alors :\n\n- lait", "bon alors lait"), "Bon, alors :\n\n- lait");
});

test("réglages · valeurs vérifiées et fichier abîmé prudent", (t) => {
  const dir = folder(t);
  assert.deepEqual(readSettings(dir), defaults);
  const next = saveSettings(dir, { words: [" Lune ", "Lune", "x", 3], budget: "énorme", mcp: "oui", links: false, inconnu: 1 });
  assert.deepEqual(next, { ...defaults, words: ["Lune"], links: false });
  assert.deepEqual(readSettings(dir), next);
  fs.writeFileSync(path.join(dir, "settings.json"), "{");
  const safe = readSettings(dir);
  assert.deepEqual([safe.online, safe.mcp, safe.filter], [false, false, true]);
});
