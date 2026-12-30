import { pdfExport } from "./pdf";
import { localPicker } from "./local-picker";
import { setupUpdates } from "./updates";
import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import * as path from "node:path";
import { GitHub } from "./github";
import * as sources from "./sources";
import { Vault, github } from "./vault";
app.setName("Plume");
function makeActions(win: BrowserWindow, gh: GitHub, v: Vault) {
  let syncing = false;
  const picker = localPicker((options) => dialog.showOpenDialog(win, options));
  const actions = {
    pickImport: picker.pick,
    importImage: async (key: string) => v.images.add(await picker.image(key)),
    clearImport: picker.clear,
    openSource: (url: string) =>
      shell.openExternal(sources.publicURL(url).href),
    fetchSource: sources.fetchSource,
    fetchImage: (url: string) => sources.fetchImage(url, v.images),
    compareSource: sources.compare,
    importNotes: (batch: import("./models").Draft[]) => v.importNotes(batch),
    addImage: (bytes: Uint8Array) => v.images.add(bytes),
    imageURL: (name: string) => v.images.url(name),
    ...pdfExport(
      (options) => dialog.showSaveDialog(win, options),
      () =>
        win.webContents.printToPDF({
          pageSize: "A4",
          printBackground: true,
          preferCSSPageSize: true,
        }),
    ),
    list: () => v.list(),
    organize: (arg: import("./models").Organize) => v.organize(arg),
    save: (n: import("./models").Draft) => v.save(n),
    remove: (n: Pick<import("./models").Note, "id" | "rev">) => v.remove(n),
    folder: () => shell.openPath(v.dir),
    githubList: (page?: number) => gh.list(page),
    githubLogin: () =>
      gh.login((code) => {
        if (!win.isDestroyed()) win.webContents.send("github-code", code);
      }),
    githubCancel: () => gh.cancel(),
    githubBrowser: () => shell.openExternal("https://github.com/login/device"),
    sync: async (target?: string | import("./models").RepoChoice) => {
      if (syncing) throw Error("Synchronisation en cours");
      syncing = true;
      try {
        if (target && typeof target === "object") {
          const repo = await gh.connect(target, async (name, create) => {
            const switching =
              v.state.url &&
              v.state.url
                .split(/github.com[:/]/)[1]
                ?.replace(/\.git$/, "")
                .toLowerCase() !== name.toLowerCase();
            const { response } = await dialog.showMessageBox(win, {
              type: "question",
              buttons: [
                "Annuler",
                create ? "Créer et synchroniser" : "Connecter et synchroniser",
              ],
              defaultId: 0,
              cancelId: 0,
              message: create
                ? "Créer le dépôt privé " + name + " ?"
                : "Connecter le dépôt privé " + name + " ?",
              detail:
                (switching
                  ? "Le carnet ne sera plus synchronisé avec " +
                    v.state.url +
                    ". L’ancien dépôt restera intact.\n\n"
                  : "") +
                "Les notes de ce Mac seront fusionnées avec Notes/ dans " +
                name +
                ". Les personnes ayant accès à ce dépôt pourront les lire. Les éléments marqués « Sur ce Mac » resteront exclus.",
            });
            return response === 1;
          });
          if (!repo) return null;
          return await v.sync("https://github.com/" + repo.name + ".git", repo);
        }
        if (typeof target === "string" && target) {
          target = github(target);
          const { response } = await dialog.showMessageBox(win, {
            type: "question",
            buttons: ["Annuler", "Connecter et synchroniser"],
            defaultId: 0,
            cancelId: 0,
            message: "Synchroniser ce carnet avec ce dépôt ?",
            detail:
              target +
              "\nLes notes seront synchronisées dans Notes/. Les éléments marqués « Sur ce Mac » sont exclus. Vérifie que le dépôt est privé.",
          });
          if (!response) return null;
        }
        if (v.state.ghRepo)
          await gh.verify(v.state.ghRepo.name, v.state.ghRepo.id);
        return await v.sync(typeof target === "string" ? target : undefined);
      } finally {
        syncing = false;
      }
    },
  };

  return actions;
}
export type Actions = ReturnType<typeof makeActions>;
if (!app.requestSingleInstanceLock()) app.quit();
else
  app.whenReady().then(() => {
    const icon = path.join(__dirname, "..", "assets", "plume.png");
    if (process.platform === "darwin") app.dock.setIcon(icon);
    const gh = new GitHub();
    app.on("will-quit", () => gh.cancel());
    const v = new Vault(app.getPath("userData"));
    const win = new BrowserWindow({
      icon,
      width: 1280,
      height: 820,
      minWidth: 880,
      minHeight: 550,
      backgroundColor: "#fcfbf8",
      webPreferences: {
        preload: path.join(__dirname, "preload.js"),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    app.on("second-instance", () => {
      win.restore();
      win.focus();
    });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    let closing = false;
    const actions = makeActions(win, gh, v);
    for (const [name, fn] of Object.entries(actions))
      ipcMain.handle(name, (e, arg) => {
        if (e.senderFrame !== win.webContents.mainFrame)
          throw Error("Accès refusé");
        return Reflect.apply(fn, undefined, [arg]);
      });
    win.on("close", (e) => {
      if (!closing && !win.webContents.isCrashed()) {
        e.preventDefault();
        win.webContents.send("flush");
      }
    });
    ipcMain.on("ready-close", () => {
      closing = true;
      win.close();
    });
    win.loadFile(path.join(__dirname, "..", "index.html"));
    setupUpdates(require("electron"), win);
    if (v.damaged)
      dialog.showMessageBox(win, {
        type: "warning",
        message: "Les réglages du carnet étaient illisibles",
        detail:
          "Tes notes sont intactes. La connexion GitHub et les choix « Sur ce Mac » ont été réinitialisés. Vérifie les cadenas avant de reconnecter GitHub, sinon ces notes seront envoyées.\n\nL’ancien fichier est conservé : " +
          v.damaged,
      });
  });
app.on("window-all-closed", () => app.quit());
