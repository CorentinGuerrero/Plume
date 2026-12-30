const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { pdfExport } = require("../build/pdf");

function target(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "plume-pdf-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "note.pdf");
}

test("PDF · annulation sans impression, nom nettoyé et validation de l’extension", async () => {
  let filePath = "";
  const flow = pdfExport(
    async (options) => {
      assert.equal(options.defaultPath, "Projet - test.pdf");
      return { filePath, canceled: !filePath };
    },
    () => assert.fail("impression inattendue"),
  );
  assert.equal(await flow.choosePDF("Projet / test"), null);
  filePath = "note.md";
  await assert.rejects(flow.choosePDF("Projet / test"), /\.pdf/);
  await assert.rejects(flow.pdf("note.md"), /Choisis/);
});

test("PDF · écriture au chemin choisi, autorisation à usage unique", async (t) => {
  const filePath = target(t);
  const data = Buffer.from("%PDF-1.7\n%%EOF");
  const flow = pdfExport(
    async () => ({ filePath }),
    async () => data,
  );
  const id = await flow.choosePDF("Titre");
  await assert.rejects(flow.pdf(filePath), /Choisis/);
  await flow.pdf(id);
  assert.deepEqual(fs.readFileSync(filePath), data);
  await assert.rejects(flow.pdf(id), /Choisis/);
});

test("PDF · impression bloquée ou invalide sans écrasement puis nouvel essai", async (t) => {
  const filePath = target(t);
  fs.writeFileSync(filePath, "original");
  const jobs = [
    () => new Promise(() => {}),
    async () => Buffer.alloc(0),
    async () => Buffer.from("%PDF-1.7"),
  ];
  const flow = pdfExport(
    async () => ({ filePath }),
    () => jobs.shift()(),
    25,
  );
  for (const pattern of [/trop de temps/, /invalide/]) {
    await assert.rejects(flow.pdf(await flow.choosePDF("Titre")), pattern);
    assert.equal(fs.readFileSync(filePath, "utf8"), "original");
  }
  await flow.pdf(await flow.choosePDF("Titre"));
  assert.equal(fs.readFileSync(filePath, "utf8"), "%PDF-1.7");
});

test("PDF · une fenêtre sans réponse ne bloque pas la tentative suivante", async () => {
  let late;
  const flow = pdfExport(
    () =>
      new Promise((resolve) => {
        late = resolve;
      }),
    async () => Buffer.alloc(0),
    100,
    20,
  );
  await assert.rejects(flow.choosePDF("Essai"), /expirée/);
  const first = late;
  const retry = flow.choosePDF("Relance");
  first({ canceled: false, filePath: "ignored.pdf" });
  late({ canceled: true });
  assert.equal(await retry, null);
});
