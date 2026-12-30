const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const { version } = require("../package.json");
if (process.platform !== "darwin")
  throw Error("La création du DMG nécessite macOS.");
const dist = path.resolve(__dirname, "..", "dist");
const app = path.join(dist, "Plume.app");
const name = "Plume-" + version + "-" + process.arch + ".dmg";
const stage = fs.mkdtempSync(path.join(dist, ".dmg-"));
function run(cmd, ...args) {
  execFileSync(cmd, args, { stdio: "inherit" });
}
try {
  if (fs.existsSync(path.join(app, "Contents/Resources/signed-feed"))) {
    const profile = process.env.PLUME_NOTARY_PROFILE;
    if (!profile)
      throw Error(
        "Définis PLUME_NOTARY_PROFILE pour distribuer la version signée.",
      );
    const zipName = "Plume-" + version + "-" + process.arch + ".zip";
    const zip = path.join(stage, zipName);
    const archive = () => run("ditto", "-c", "-k", "--keepParent", app, zip);
    archive();
    run(
      "xcrun",
      "notarytool",
      "submit",
      zip,
      "--keychain-profile",
      profile,
      "--wait",
    );
    run("xcrun", "stapler", "staple", app);
    run("xcrun", "stapler", "validate", app);
    fs.unlinkSync(zip);
    archive();
    const { releaseRoot } = require("../build/updates");
    const updateTo = {
      version,
      name: "Plume " + version,
      pub_date: new Date().toISOString(),
      url: releaseRoot + "/download/v" + version + "/" + zipName,
      size: fs.statSync(zip).size,
      sha256: createHash("sha256").update(fs.readFileSync(zip)).digest("hex"),
    };
    fs.renameSync(zip, path.join(dist, zipName));
    fs.writeFileSync(
      path.join(dist, "updates-" + process.arch + ".json"),
      JSON.stringify(
        { currentRelease: version, releases: [{ version, updateTo }] },
        null,
        2,
      ),
    );
  }
  const source = path.join(stage, "volume");
  fs.mkdirSync(source);
  run("ditto", app, path.join(source, "Plume.app"));
  fs.symlinkSync("/Applications", path.join(source, "Applications"));
  run(
    "codesign",
    "--verify",
    "--deep",
    "--strict",
    path.join(source, "Plume.app"),
  );
  const output = path.join(stage, name);
  // makehybrid adds Finder metadata to every file and breaks the signature.
  run(
    "hdiutil",
    "create",
    "-srcfolder",
    source,
    "-volname",
    "Plume",
    "-fs",
    "HFS+",
    "-format",
    "UDZO",
    output,
  );
  run("hdiutil", "verify", output);
  const mount = path.join(stage, "mount");
  fs.mkdirSync(mount);
  run(
    "hdiutil",
    "attach",
    "-nobrowse",
    "-readonly",
    "-mountpoint",
    mount,
    output,
  );
  try {
    run(
      "codesign",
      "--verify",
      "--deep",
      "--strict",
      path.join(mount, "Plume.app"),
    );
  } finally {
    run("hdiutil", "detach", "-force", mount);
  }
  const sum = createHash("sha256")
    .update(fs.readFileSync(output))
    .digest("hex");
  fs.renameSync(output, path.join(dist, name));
  fs.writeFileSync(path.join(dist, name + ".sha256"), sum + "  " + name + "\n");
  console.log(name, sum);
} finally {
  fs.rmSync(stage, { recursive: true, force: true });
}
