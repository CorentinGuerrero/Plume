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
  // The page shows before its scripts run: wait for what they draw.
  await page.waitForLoadState("load");
  await page.waitForSelector("#create svg");
  await pause(500);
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
  await page.waitForFunction(() => document.activeElement?.id === "title");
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
  const pdf = path.join(shots, "5-export.pdf");
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, pdf);
  await page.keyboard.press("Control+p");
  for (let i = 0; !fs.existsSync(pdf) && i < 80; i++) await pause(100);
  await pause(300);
  assert.equal(fs.readFileSync(pdf).toString("latin1", 0, 5), "%PDF-");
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
  // With the capture on, the bar is ready from the start and what it takes
  // reaches a note. Closing the window then keeps Plume near the clock.
  await page.evaluate(() => window.plume.saveSettings({ capture: true }));
  await app.evaluate(({ app }) => app.exit()).catch(() => {});
  await pause(1000);
  ({ app, page } = await open());
  let bar;
  for (let i = 0; !bar && i < 80; i++, await pause(100))
    bar = app.windows().find((w) => w.url().includes("capture.html"));
  assert(bar, "barre de capture");
  bar.setDefaultTimeout(8000);
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) =>
      w.webContents.getURL().includes("capture.html"),
    );
    win.webContents.send("capture:show");
    win.show();
  });
  await bar.fill("#text", "Une idée attrapée au vol");
  await pause(300);
  await bar.screenshot({ path: path.join(shots, "6-barre.png") });
  await bar.click("#save");
  await pause(2500);
  const dir = path.join(profile, "Notes");
  assert(
    fs
      .readdirSync(dir, { recursive: true })
      .filter((name) => name.endsWith(".md"))
      .some((name) =>
        fs.readFileSync(path.join(dir, name), "utf8").includes("attrapée au vol"),
      ),
    "capture enregistrée",
  );
  await page.screenshot({ path: path.join(shots, "7-journal.png") });
  const visible = await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) =>
      w.webContents.getURL().includes("index.html"),
    );
    win.close();
    return win.isDestroyed() || win.isVisible();
  });
  assert.equal(visible, false, "fenêtre cachée, Plume ouverte");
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
