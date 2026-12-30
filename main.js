const { app, BrowserWindow, dialog, ipcMain, shell } = require("electron");
const path = require("node:path");
const { GitHub } = require("./github");
const sources = require("./sources");
const { Vault, github } = require("./vault");
app.setName("Plume");
if (!app.requestSingleInstanceLock()) app.quit();
else
  app.whenReady().then(() => {
    const icon = path.join(__dirname, "assets", "plume.png");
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
    let syncing = false,
      closing = false;
    const picker = require("./local-picker").localPicker((options) =>
      dialog.showOpenDialog(win, options),
    );
    const actions = {
      pickImport: picker.pick,
      importImage: async (key) => v.images.add(await picker.image(key)),
      clearImport: picker.clear,
      openSource: (url) => shell.openExternal(sources.publicURL(url).href),
      fetchSource: sources.fetchSource,
      fetchImage: (url) => sources.fetchImage(url, v.images),
      compareSource: sources.compare,
      importNotes: (batch) => v.importNotes(batch),
      addImage: (bytes) => v.images.add(bytes),
      imageURL: (name) => v.images.url(name),
      pdf: async (title) => {
        const name =
          String(title)
            .replace(/[\\/:*?"<>|\x00-\x1f]/g, "-")
            .slice(0, 90)
            .trim() || "Note";
        const { canceled, filePath } = await dialog.showSaveDialog(win, {
          title: "Exporter en PDF",
          defaultPath: name + ".pdf",
          filters: [{ name: "PDF", extensions: ["pdf"] }],
        });
        if (canceled || !filePath) return false;
        if (path.extname(filePath).toLowerCase() !== ".pdf")
          throw Error("Choisis un fichier .pdf");
        const pdf = await win.webContents.printToPDF({
          pageSize: "A4",
          printBackground: true,
          preferCSSPageSize: true,
        });
        await require("node:fs/promises").writeFile(filePath, pdf);
        return true;
      },
      list: () => v.list(),
      organize: (arg) => v.organize(arg),
      save: (n) => v.save(n),
      remove: (n) => v.remove(n),
      folder: () => shell.openPath(v.dir),
      githubList: (page) => gh.list(page),
      githubLogin: () =>
        gh.login((code) => {
          if (!win.isDestroyed()) win.webContents.send("github-code", code);
        }),
      githubCancel: () => gh.cancel(),
      githubBrowser: () =>
        shell.openExternal("https://github.com/login/device"),
      sync: async (target) => {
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
                  create
                    ? "Créer et synchroniser"
                    : "Connecter et synchroniser",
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
            return await v.sync(
              "https://github.com/" + repo.name + ".git",
              repo,
            );
          }
          if (target) {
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
          return await v.sync(target);
        } finally {
          syncing = false;
        }
      },
    };
    for (const [name, fn] of Object.entries(actions))
      ipcMain.handle(name, (e, arg) => {
        if (e.senderFrame !== win.webContents.mainFrame)
          throw Error("Accès refusé");
        return fn(arg);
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
    win.loadFile("index.html");
    require("./updates").setupUpdates(require("electron"), win);
  });
app.on("window-all-closed", () => app.quit());
