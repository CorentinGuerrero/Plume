import { windows } from "./platform";
const { repository } = require("../package.json");
const project = repository.url
  .replace(/^git\+https:\/\/github.com\//, "")
  .replace(/\.git$/, "");
const releaseRoot = "https://github.com/" + project + "/releases";
const stable = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
function newer(tag: string, current: string) {
  const a = stable.exec(tag),
    b = stable.exec(current);
  if (!a || !b) return false;
  for (let i = 1; i <= 3; i++)
    if (a[i] !== b[i]) return Number(a[i]) > Number(b[i]);
  return false;
}
async function available(current: string, arch: string, request = fetch, kind = windows ? "exe" : "dmg") {
  const res = await request(
    "https://api.github.com/repos/" + project + "/releases/latest",
    {
      redirect: "error",
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "Plume/" + current,
      },
      signal: AbortSignal.timeout(10000),
    },
  );
  if (res.status === 404) throw Error("Aucune version publique disponible.");
  if (!res.ok) throw Error("GitHub indisponible. Réessaie plus tard.");
  const release: {
    tag_name: string;
    draft: boolean;
    prerelease: boolean;
    assets?: { name: string; browser_download_url: string }[];
  } = await res.json();
  const tag = release.tag_name;
  if (release.draft || release.prerelease || !newer(tag, current)) return null;
  const name = "Plume-" + tag.replace(/^v/, "") + "-" + arch + "." + kind;
  const download = releaseRoot + "/download/" + tag + "/" + name;
  const asset = release.assets?.find(
    (a) => a.name === name && a.browser_download_url === download,
  );
  return {
    tag,
    url: asset ? download : releaseRoot + "/tag/" + tag,
    hasDisk: !!asset,
  };
}
function setupUpdates(
  { app, dialog, Menu, shell, autoUpdater }: typeof import("electron"),
  win: Electron.BrowserWindow,
  openMain: () => void,
) {
  const current = app.getVersion();
  let running = false,
    late = false,
    pending = false,
    seen = "";
  const show = (options: Electron.MessageBoxOptions) =>
    dialog.showMessageBox(win, { title: "Mises à jour de Plume", ...options });
  // Only a distribution signed by its developer may use Squirrel to install code.
  const signed =
    process.platform === "darwin" &&
    app.isPackaged &&
    require("node:fs").existsSync(
      require("node:path").join(process.resourcesPath, "signed-feed"),
    );
  if (signed) {
    autoUpdater.setFeedURL({
      url: releaseRoot + "/latest/download/updates-" + process.arch + ".json",
      serverType: "json",
    });
    autoUpdater.on("error", () => {
      pending = false;
      if (!win.isDestroyed())
        show({
          message: "Téléchargement impossible",
          detail: "Plume réessaiera lors de la prochaine vérification.",
        });
    });
    autoUpdater.on("update-not-available", () => {
      pending = false;
    });
    autoUpdater.on("update-downloaded", () => {
      pending = false;
      if (!win.isDestroyed())
        show({
          message: "Mise à jour téléchargée",
          detail:
            "Plume installera la nouvelle version à la fermeture de l’application.",
        });
    });
  }
  async function check(manual: boolean) {
    if (running || pending || win.isDestroyed()) return;
    if (manual) openMain();
    // Nobody asked: wait for the window rather than bring it back.
    else if (!win.isVisible()) {
      late = true;
      return;
    }
    running = true;
    try {
      const next = await available(current, process.arch);
      if (win.isDestroyed()) return;
      if (!next) {
        if (manual)
          await show({ message: "Plume " + current + " est à jour." });
        return;
      }
      if (!manual && seen === next.tag) return;
      if (signed) {
        pending = true;
        autoUpdater.checkForUpdates();
        return;
      }
      seen = next.tag;
      const { response } = await show({
        message: "Plume " + next.tag + " est disponible",
        detail:
          "Version installée · " +
          current +
          (windows
            ? "\nTélécharge l’installeur depuis GitHub, quitte Plume et lance-le. Tes notes sont conservées."
            : "\nTélécharge la nouvelle version depuis GitHub, quitte Plume et remplace l’application dans Applications."),
        buttons: [
          "Plus tard",
          next.hasDisk
            ? windows
              ? "Télécharger l’installeur"
              : "Télécharger le DMG"
            : "Voir la version",
        ],
        cancelId: 0,
        defaultId: 1,
      });
      if (response === 1) await shell.openExternal(next.url);
    } catch (e) {
      pending = false;
      if (manual && !win.isDestroyed())
        await show({ message: "Vérification impossible", detail: e.message });
    } finally {
      running = false;
    }
  }
  const settings = {
    label: "Réglages…",
    accelerator: "CommandOrControl+,",
    click: () => {
      if (win.isDestroyed()) return;
      openMain();
      win.webContents.send("settings");
    },
  };
  // Hidden until Alt is pressed. Its shortcuts must leave Control+Shift+I,
  // the import, alone: the menu Electron adds by itself takes it.
  if (windows)
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        {
          label: "Fichier",
          submenu: [
            settings,
            { label: "Rechercher les mises à jour…", click: () => check(true) },
            { type: "separator" },
            { label: "Quitter", accelerator: "Control+Q", click: () => app.quit() },
          ],
        },
        {
          label: "Affichage",
          submenu: [
            { role: "zoomIn", label: "Agrandir" },
            { role: "zoomOut", label: "Réduire" },
            { role: "resetZoom", label: "Taille normale" },
            { type: "separator" },
            { role: "togglefullscreen", label: "Plein écran" },
          ],
        },
      ]),
    );
  if (process.platform === "darwin")
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        {
          label: app.name,
          submenu: [
            { role: "about" },
            { label: "Rechercher les mises à jour…", click: () => check(true) },
            { type: "separator" },
            settings,
            { type: "separator" },
            { role: "services" },
            { type: "separator" },
            { role: "hide" },
            { role: "hideOthers" },
            { role: "unhide" },
            { type: "separator" },
            { role: "quit" },
          ],
        },
        { role: "fileMenu" },
        { role: "editMenu" },
        { role: "viewMenu" },
        { role: "windowMenu" },
      ]),
    );
  if (app.isPackaged) {
    win.on("show", () => {
      if (late) check(false);
      late = false;
    });
    const first = setTimeout(() => check(false), 30000);
    const loop = setInterval(() => check(false), 24 * 60 * 60 * 1000);
    win.once("closed", () => {
      clearTimeout(first);
      clearInterval(loop);
    });
  }
}
export { setupUpdates, available, newer, releaseRoot };
