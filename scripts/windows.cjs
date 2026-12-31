// Builds the Windows app and its installer. Runs on Windows, with NSIS.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { copyApp } = require("./files.cjs");
const { forWindows } = require("./windows-words.cjs");
const { version } = require("../package.json");
const root = path.resolve(__dirname, "..");
if (process.platform !== "win32" || process.arch !== "x64")
  throw Error("L’installeur se construit sur un PC Windows x64.");

async function build() {
  const out = path.join(root, "dist", "windows");
  const app = path.join(out, "Plume");
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  fs.cpSync(path.dirname(require("electron")), app, { recursive: true });
  fs.rmSync(path.join(app, "resources", "default_app.asar"));
  const exe = path.join(app, "Plume.exe");
  fs.renameSync(path.join(app, "electron.exe"), exe);
  const { rcedit } = require("rcedit");
  await rcedit(exe, {
    icon: path.join(root, "assets", "plume.ico"),
    "file-version": version,
    "product-version": version,
    "version-string": {
      ProductName: "Plume",
      FileDescription: "Plume",
      CompanyName: "Plume",
      InternalName: "Plume",
      OriginalFilename: "Plume.exe",
      LegalCopyright: "Licence MIT",
    },
  });
  const dest = path.join(app, "resources", "app");
  copyApp(dest);
  for (const name of [
    "index.html",
    "capture.html",
    ...fs.readdirSync(path.join(dest, "build")).map((file) => "build/" + file),
  ]) {
    const file = path.join(dest, name);
    fs.writeFileSync(file, forWindows(fs.readFileSync(file, "utf8")));
  }
  const setup = path.join(out, "Plume-" + version + "-x64.exe");
  const nsis = [
    path.join(process.env["ProgramFiles(x86)"] || "", "NSIS", "makensis.exe"),
    path.join(process.env.ProgramFiles || "", "NSIS", "makensis.exe"),
  ].find((file) => fs.existsSync(file));
  execFileSync(
    nsis || "makensis",
    [
      "/V2",
      "/INPUTCHARSET",
      "UTF8",
      "/DVERSION=" + version,
      "/DAPP=" + app,
      "/DICON=" + path.join(root, "assets", "plume.ico"),
      "/DSETUP=" + setup,
      path.join(__dirname, "windows.nsi"),
    ],
    { stdio: "inherit" },
  );
  const sum = createHash("sha256").update(fs.readFileSync(setup)).digest("hex");
  fs.writeFileSync(setup + ".sha256", sum + "  " + path.basename(setup) + "\n");
  console.log(setup);
}
build();
