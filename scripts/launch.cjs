const fs = require("node:fs");
const path = require("node:path");
const { execFileSync, spawn } = require("node:child_process");
const root = path.resolve(__dirname, "..");
const electron = require("electron");
const { arch, native, dist, electronApp } = require("./arch.cjs");
const product = "Plume";
const version = require("../package.json").version;
const identifier = "com.plume.notes";
const output = path.join(dist, product + ".app");
const run = (tool, ...args) => execFileSync(tool, args, { stdio: "inherit" });

function brand(bundle, suffix, id) {
  const name = product + suffix;
  const contents = path.join(bundle, "Contents");
  const plist = path.join(contents, "Info.plist");
  const set = (key, value) =>
    run("plutil", "-replace", key, "-string", value, plist);
  for (const key of [
    "CFBundleName",
    "CFBundleDisplayName",
    "CFBundleExecutable",
  ])
    set(key, name);
  set("CFBundleIdentifier", id);
  set("CFBundleVersion", version);
  set("CFBundleShortVersionString", version);
  if (!suffix) {
    set("CFBundleIconFile", "Plume.icns");
    set(
      "NSMicrophoneUsageDescription",
      "Plume utilise le micro pour la dictée. Le son est transcrit sur ce Mac puis effacé.",
    );
  }
  fs.renameSync(
    path.join(contents, "MacOS", "Electron" + suffix),
    path.join(contents, "MacOS", name),
  );
}

// Replacing the bundle under a running app leaves it with missing files.
function isRunning() {
  const processes = execFileSync("ps", ["-axo", "comm="], { encoding: "utf8" });
  return processes
    .split("\n")
    .includes(path.join(output, "Contents/MacOS", product));
}

// Names and dictation rely on macOS. Without the Xcode tools, Plume still
// builds and simply leaves these two functions out.
const tool = path.join(root, "build/mac-helper" + (native ? "" : "-" + arch));
function helper() {
  const file = tool,
    source = path.join(root, "scripts/helper.swift");
  if (
    fs.existsSync(file) &&
    fs.statSync(file).mtimeMs > fs.statSync(source).mtimeMs
  )
    return;
  try {
    run(
      "swiftc",
      "-O",
      "-target",
      arch.replace("x64", "x86_64") + "-apple-macos12",
      // The Xcode tools have no Intel copy of this library. It only fixes
      // concurrency on older systems, where the helper does not use it.
      ...(arch === "x64" ? ["-runtime-compatibility-version", "none"] : []),
      source,
      "-o",
      file,
    );
  } catch {
    fs.rmSync(file, { force: true });
    console.warn("Dictée et détection des noms absentes : swiftc (macOS 26) est requis.");
  }
}
function build() {
  if (isRunning()) {
    console.error("Plume est ouverte. Quitte-la d’abord (⌘Q), puis relance.");
    process.exit(1);
  }
  helper();
  fs.mkdirSync(dist, { recursive: true });
  const temp = fs.mkdtempSync(path.join(dist, ".build-"));
  const app = path.join(temp, "Plume.app");
  const contents = path.join(app, "Contents");
  const resources = path.join(contents, "Resources");
  try {
    run("ditto", electronApp(), app);
    brand(app, "", identifier);
    for (const type of ["", "Renderer", "GPU", "Plugin"]) {
      const suffix = " Helper" + (type ? " (" + type + ")" : "");
      const helper = path.join(
        contents,
        "Frameworks",
        "Electron" + suffix + ".app",
      );
      brand(
        helper,
        suffix,
        identifier + ".helper" + (type ? "." + type.toLowerCase() : ""),
      );
      fs.renameSync(
        helper,
        path.join(contents, "Frameworks", product + suffix + ".app"),
      );
    }
    run(
      "plutil",
      "-remove",
      "ElectronAsarIntegrity",
      path.join(contents, "Info.plist"),
    );
    fs.unlinkSync(path.join(resources, "default_app.asar"));
    fs.copyFileSync(
      path.join(root, "assets/Plume.icns"),
      path.join(resources, "Plume.icns"),
    );
    for (const name of ["LICENSE", "LICENSES.chromium.html"])
      fs.copyFileSync(
        path.join(root, "node_modules/electron/dist", name),
        path.join(resources, name),
      );
    const dest = path.join(resources, "app");
    fs.mkdirSync(dest);
    for (const item of [
      "package.json",
      "LICENSE",
      ...fs
        .readdirSync(path.join(root, "src"))
        .filter((name) => name.endsWith(".ts") && !name.endsWith(".d.ts"))
        .map((name) => "build/" + name.slice(0, -3) + ".js"),
      "style.css",
      "index.html",
      "capture.html",
      "capture.css",
      "assets/plume.png",
      "assets/barTemplate.png",
      "assets/barTemplate@2x.png",
      ...Object.keys(require("../package.json").dependencies).map(
        (name) => "node_modules/" + name,
      ),
    ]) {
      fs.cpSync(path.join(root, item), path.join(dest, item), {
        recursive: true,
        // Mermaid ships many builds. Only the standalone file is used.
        filter: (file) =>
          !file.includes("node_modules/mermaid/dist/") ||
          file.endsWith("/mermaid.min.js"),
      });
    }
    if (fs.existsSync(tool))
      fs.copyFileSync(tool, path.join(dest, "build/mac-helper"));
    const identity = process.env.PLUME_SIGN_IDENTITY;
    if (identity) {
      if (!identity.startsWith("Developer ID Application: "))
        throw Error("Identité Developer ID Application attendue.");
      fs.writeFileSync(path.join(resources, "signed-feed"), version);
      const sign = (target, entitlements = false) =>
        run(
          "codesign",
          "--force",
          "--timestamp",
          "--options",
          "runtime",
          "--sign",
          identity,
          ...(entitlements
            ? ["--entitlements", path.join(root, "scripts/entitlements.plist")]
            : []),
          target,
        );
      const frameworks = path.join(contents, "Frameworks");
      const signNested = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const item = path.join(dir, entry.name);
          if (entry.isSymbolicLink()) continue;
          if (entry.isDirectory()) {
            signNested(item);
            if (entry.name.endsWith(".framework")) sign(item);
            if (entry.name.endsWith(".app")) sign(item, true);
          } else if (
            entry.name.endsWith(".dylib") ||
            ["chrome_crashpad_handler", "ShipIt"].includes(entry.name)
          )
            sign(item);
        }
      };
      signNested(frameworks);
      const inside = path.join(dest, "build/mac-helper");
      if (fs.existsSync(inside)) sign(inside);
      sign(app, true);
    } else run("codesign", "--force", "--deep", "--sign", "-", app);
    run("codesign", "--verify", "--deep", "--strict", app);
    if (fs.existsSync(output)) {
      const plist = path.join(output, "Contents", "Info.plist");
      if (
        execFileSync(
          "plutil",
          ["-extract", "CFBundleIdentifier", "raw", plist],
          { encoding: "utf8" },
        ).trim() !== identifier
      )
        throw Error("Une autre application occupe déjà ce chemin.");
      fs.renameSync(output, path.join(temp, "previous.app"));
    }
    fs.renameSync(app, output);
    console.log(output);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

const mac = process.platform === "darwin";
if (mac) build();
if (!process.argv.includes("--build")) {
  const child = spawn(
    mac ? path.join(output, "Contents/MacOS/Plume") : electron,
    mac ? [] : ["."],
    { cwd: root, stdio: "inherit" },
  );
  child.on("exit", (code) => {
    process.exitCode = code ?? 1;
  });
}
