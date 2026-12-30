// The processor a build is meant for: this Mac's, or PLUME_ARCH=x64 / arm64.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
const arch = process.env.PLUME_ARCH || process.arch;
if (!["arm64", "x64"].includes(arch))
  throw Error("PLUME_ARCH accepte arm64 ou x64.");
const native = arch === process.arch;
const dist = path.join(root, "dist", ...(native ? [] : [arch]));

// npm only installs Electron for this Mac. The other one comes from its
// official release and must match the sum shipped with the npm package.
function electronApp() {
  if (native) return path.resolve(require("electron"), "../../..");
  const { version } = require("electron/package.json");
  const name = "electron-v" + version + "-darwin-" + arch + ".zip";
  const expected = require("electron/checksums.json")[name];
  if (!expected) throw Error("Somme de contrôle absente pour " + name);
  const cache = path.join(root, "dist", "electron-" + version + "-" + arch);
  const zip = path.join(cache, name);
  fs.mkdirSync(cache, { recursive: true });
  const valid = () =>
    fs.existsSync(zip) &&
    createHash("sha256").update(fs.readFileSync(zip)).digest("hex") === expected;
  if (!valid()) {
    fs.rmSync(zip, { force: true });
    execFileSync(
      "curl",
      ["-fL", "--retry", "5", "--retry-all-errors", "-o", zip,
        "https://github.com/electron/electron/releases/download/v" + version + "/" + name],
      { stdio: "inherit" },
    );
    if (!valid()) throw Error("Electron téléchargé non conforme : " + name);
  }
  // Unpacked again each time, from the archive that was just checked.
  const out = path.join(cache, "app");
  fs.rmSync(out, { recursive: true, force: true });
  execFileSync("ditto", ["-x", "-k", zip, out]);
  return path.join(out, "Electron.app");
}
module.exports = { arch, native, dist, electronApp };
