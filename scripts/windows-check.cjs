// Uses the installed Windows app as a person would, with a throwaway profile.
const { _electron } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const exe = path.join(process.env.LOCALAPPDATA, "Programs", "Plume", "Plume.exe");
const shots = path.resolve(process.argv[2] || "dist/windows/captures");
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "plume-essai-"));
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
fs.mkdirSync(shots, { recursive: true });

async function open() {
  const app = await _electron.launch({
    executablePath: exe,
    args: ["--user-data-dir=" + profile],
  });
  const used = await app.evaluate(({ app }) => app.getPath("userData"));
  assert.equal(fs.realpathSync.native(used), fs.realpathSync.native(profile));
  let page;
  for (let i = 0; !page && i < 50; i++, await pause(100))
    page = app.windows().find((w) => w.url().includes("index.html"));
  page.setDefaultTimeout(8000);
  await page.waitForSelector("#create");
  return { app, page };
}
const notes = () => {
  const dir = path.join(profile, "Notes");
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".md"))
    .map((name) => fs.readFileSync(path.join(dir, name), "utf8"));
};
async function main() {
  let { app, page } = await open();
  await page.keyboard.press("Control+n");
  await pause(500);
  await page.keyboard.type("Première note\nÉcrite sur Windows, avec des accents : été, œuvre.");
  await pause(1500);
  await page.screenshot({ path: path.join(shots, "1-note.png") });
  assert(notes().some((body) => body.includes("œuvre")), "note enregistrée");
  assert(!notes().some((body) => body.includes("\r")), "fins de ligne intactes");
  assert(!(await page.isVisible("#aiOpen")), "IA masquée");
  assert(!(await page.isVisible("#dictate")), "dictée masquée");
  await page.keyboard.press("Control+Shift+I");
  await page.waitForSelector("dialog[open]");
  assert(
    !(await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().some((w) => w.webContents.isDevToolsOpened()),
    )),
    "Ctrl + Maj + I ouvre l’import",
  );
  await page.screenshot({ path: path.join(shots, "2-import.png") });
  await page.keyboard.press("Escape");
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((w) => w.webContents.getURL().includes("index.html"))
      .webContents.send("settings"),
  );
  await page.waitForSelector("#settings[open]");
  await pause(300);
  await page.screenshot({ path: path.join(shots, "3-reglages.png") });
  // The quick capture is off until asked for. The shortcut must be free.
  assert.equal(await page.isChecked('[data-pref="capture"]'), false);
  await page.check('[data-pref="capture"]');
  await pause(1000);
  assert(!(await page.isVisible("#prefKeyTaken")), "raccourci disponible");
  await page.screenshot({ path: path.join(shots, "4-capture-active.png") });
  await page.uncheck('[data-pref="capture"]');
  await pause(300);
  await page.click("#settingsClose");
  const pdf = await app.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) =>
      w.webContents.getURL().includes("index.html"),
    );
    return (await win.webContents.printToPDF({ pageSize: "A4" })).length;
  });
  assert(pdf > 5000, "PDF");
  // Closing the window quits: nothing stays behind.
  const ended = new Promise((done) => app.process().once("exit", done));
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((w) => w.webContents.getURL().includes("index.html"))
      .close(),
  ).catch(() => {});
  await Promise.race([
    ended,
    pause(8000).then(() => {
      throw Error("Plume ne se ferme pas.");
    }),
  ]);
  ({ app, page } = await open());
  await pause(800);
  assert.match(await page.textContent("body"), /Première note/);
  await app.evaluate(({ app }) => app.exit()).catch(() => {});
  console.log("Application installée : contrôles réussis.");
}
main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
