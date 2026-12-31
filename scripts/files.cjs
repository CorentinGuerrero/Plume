const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");

// What the app needs to run, copied into the package of each system.
exports.copyApp = (dest) => {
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
  ])
    fs.cpSync(path.join(root, item), path.join(dest, item), {
      recursive: true,
      // Mermaid ships many builds. Only the standalone file is used.
      filter: (file) => {
        const name = file.split(path.sep).join("/");
        return (
          !name.includes("node_modules/mermaid/dist/") ||
          name.endsWith("/mermaid.min.js")
        );
      },
    });
};
