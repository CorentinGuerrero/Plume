const { test } = require("node:test");
const assert = require("node:assert/strict");
const { newer, available, releaseRoot } = require("../build/updates");
test("versions stables uniquement et ordre numérique", () => {
  assert(newer("v1.10.0", "1.9.9"));
  for (const tag of ["v0.9.8", "v1.0.0", "v1.0.1-beta", "2.1.0/path", "main"])
    assert(!newer(tag, "1.0.0"));
});
test("mise à jour : uniquement le DMG officiel pour le bon processeur", async () => {
  const name = "Plume-1.0.1-arm64.dmg",
    url = releaseRoot + "/download/v1.0.1/" + name;
  const asset = { name, browser_download_url: url };
  const release = { tag_name: "v1.0.1", assets: [asset] };
  const request = async () => ({ ok: true, json: async () => release });
  assert.equal((await available("1.0.0", "arm64", request, "dmg")).url, url);
  assert.equal((await available("1.0.0", "x64", request, "dmg")).hasDisk, false);
  asset.browser_download_url = "https://example.org/" + name;
  assert.equal((await available("1.0.0", "arm64", request, "dmg")).hasDisk, false);
  release.prerelease = true;
  assert.equal(await available("1.0.0", "arm64", request, "dmg"), null);
  await assert.rejects(
    available("1.0.0", "arm64", async () => ({ status: 404 })),
  );
});
