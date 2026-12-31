const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const { forWindows } = require("../scripts/windows-words.cjs");
const { available } = require("../build/updates");

test("Windows · plus aucun mot ni raccourci du Mac dans l’interface", () => {
  const root = path.join(__dirname, "..");
  const pages = ["index.html", "capture.html"],
    scripts = fs
      .readdirSync(path.join(root, "src"))
      .filter((name) => name.endsWith(".ts") && !name.endsWith(".d.ts"))
      .map((name) => "build/" + name.replace(/ts$/, "js"));
  for (const name of [...pages, ...scripts]) {
    const text = forWindows(fs.readFileSync(path.join(root, name), "utf8"));
    assert.doesNotMatch(text, /[⌘⌃⌥⇧⌫]|Finder|\bMac\b|\bmacOS\b/, name);
    if (name.endsWith(".js")) new vm.Script("(function () {" + text + "\n})");
  }
  assert.equal(forWindows("Importer (⌘ ⇧ I)"), "Importer (Ctrl + Maj + I)");
  assert.equal(forWindows("⌘ + clic, ⌘ ⌫"), "Ctrl + clic, Ctrl + Retour arrière");
});

test("Windows · la mise à jour propose l’installeur, le Mac son DMG", async () => {
  const base =
    "https://github.com/CorentinGuerrero/Plume/releases/download/v9.0.0/";
  const request = async () => ({
    status: 200,
    ok: true,
    json: async () => ({
      tag_name: "v9.0.0",
      assets: ["Plume-9.0.0-x64.exe", "Plume-9.0.0-x64.dmg"].map((name) => ({
        name,
        browser_download_url: base + name,
      })),
    }),
  });
  for (const kind of ["exe", "dmg"])
    assert.equal(
      (await available("1.0.0", "x64", request, kind)).url,
      base + "Plume-9.0.0-x64." + kind,
    );
});
