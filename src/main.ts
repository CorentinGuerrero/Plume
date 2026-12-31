import { pdfExport } from "./pdf";
import { assistant, findTool, tidyCapture } from "./ai";
import { editorOffer, setupCapture } from "./capture";
import { captures } from "./journal";
import { hasHelper, transcribe } from "./helper";
import { connectTool } from "./connect";
import { related } from "./search";
import { readSettings, saveSettings, type Settings } from "./settings";
import { localPicker } from "./local-picker";
import { setupUpdates } from "./updates";
import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import * as path from "node:path";
import { GitHub } from "./github";
import { windows } from "./platform";
import * as sources from "./sources";
import { Vault, github } from "./vault";
app.setName("Plume");
if (windows) app.setAppUserModelId("com.plume.notes");
// Windows does not say that an app was opened with the session: ask it to.
const atLogin = windows ? { args: ["--session"] } : {};
function makeActions(
  win: BrowserWindow,
  gh: GitHub,
  v: Vault,
  capture: ReturnType<typeof setupCapture>,
  editor: ReturnType<typeof editorOffer>,
) {
  let syncing = false;
  const picker = localPicker((options) => dialog.showOpenDialog(win, options));
  const notes = () =>
    v.list().notes.map((n) => ({ ...n, private: v.paused(n.id) }));
  const settings = () => ({
    ...readSettings(v.root),
    // What this Mac can do, for the settings page.
    helper: hasHelper(),
    tools: ["claude", "codex"].filter((tool) => findTool(tool)),
    captureTaken: capture.taken(),
    login: app.getLoginItemSettings(atLogin).openAtLogin,
  });
  const actions = {
    settings,
    saveSettings: (patch: Partial<Settings>) => {
      saveSettings(v.root, patch);
      capture.apply();
      return settings();
    },
    // macOS keeps this choice itself, among the login items.
    openAtLogin: (on: boolean) => {
      app.setLoginItemSettings({ openAtLogin: on === true, ...atLogin });
      return settings();
    },
    captureAnswer: (arg: { token: string; step: string }) => editor.answer(arg),
    transcribe: (wav: Uint8Array) => transcribe(wav),
    related: (id: string) =>
      readSettings(v.root).links ? related(id, notes()) : [],
    connectTool: (arg: { tool: string; on: boolean }) =>
      connectTool(arg, findTool(arg?.tool), v.root),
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
    ...assistant({
      isPrivate: (source) => v.paused(source),
      notes,
      settings: () => readSettings(v.root),
      progress: (chunk) => {
        if (!win.isDestroyed()) win.webContents.send("ai-chunk", chunk);
      },
    }),
    list: () => v.list(),
    organize: (arg: import("./models").Organize) => v.organize(arg),
    save: (n: import("./models").Draft) => v.save(n),
    remove: (n: Pick<import("./models").Note, "id" | "rev">) => v.remove(n),
    trash: () => v.trash(),
    restore: (names: string[]) => v.restore(names),
    purge: (names: string[]) => v.purge(names),
    history: (id: string) => v.history(id),
    version: (arg: { id: string; oid: string }) => v.version(arg),
    restoreVersion: (arg: { id: string; rev: string; oid: string }) =>
      v.restoreVersion(arg),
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
    // Started with the session: only the feather in the menu bar.
    const quiet =
      readSettings(v.root).capture &&
      (windows
        ? process.argv.includes("--session")
        : !!app.getLoginItemSettings().wasOpenedAtLogin);
    const win = new BrowserWindow({
      icon,
      show: !quiet,
      autoHideMenuBar: true,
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
    const openMain = () => {
      if (win.isDestroyed()) return;
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    };
    app.on("second-instance", openMain);
    app.on("activate", openMain);
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    let closing = false,
      quitting = false;
    app.on("before-quit", () => (quitting = true));
    // The locks were lost with the damaged profile: close the outside access.
    if (v.damaged) saveSettings(v.root, { mcp: false });
    // Only the microphone, and only for these two windows.
    const allow = (permission: string, details: { mediaTypes?: string[] }) =>
      permission === "media" &&
      !!details.mediaTypes?.length &&
      details.mediaTypes.every((type) => type === "audio");
    win.webContents.session?.setPermissionRequestHandler(
      (contents, permission, answer, details) =>
        answer((contents === win.webContents || capture.owns(contents)) && allow(permission, details as { mediaTypes?: string[] })),
    );
    const editor = editorOffer((offer) => {
      if (win.isDestroyed() || win.webContents.isCrashed()) return false;
      win.webContents.send("capture-offer", offer);
      return true;
    });
    const inbox = captures({
      vault: v,
      clean: async (text) =>
        readSettings(v.root).captureClean ? tidyCapture(text) : text,
      offer: editor.offer,
      done: (result) => {
        if (!win.isDestroyed()) win.webContents.send("captured", result);
      },
    });
    const capture = setupCapture(require("electron"), {
      settings: () => readSettings(v.root),
      dictation: () => readSettings(v.root).dictation && hasHelper(),
      save: (c) => void inbox.add(c),
      remember: (captureTo) => saveSettings(v.root, { captureTo }),
      transcribe,
      openMain,
    });
    // What an earlier session had no time to file.
    win.webContents.once("did-finish-load", () => {
      inbox.run();
      capture.warm();
    });
    win.on("focus", () => inbox.run());
    const actions = makeActions(win, gh, v, capture, editor);
    app.on("will-quit", () => actions.aiStop());
    for (const [name, fn] of Object.entries(actions))
      ipcMain.handle(name, (e, arg) => {
        if (e.senderFrame !== win.webContents.mainFrame)
          throw Error("Accès refusé");
        return Reflect.apply(fn, undefined, [arg]);
      });
    win.on("close", (e) => {
      if (closing || win.webContents.isCrashed()) return;
      e.preventDefault();
      if (quitting || !readSettings(v.root).capture)
        win.webContents.send("flush");
      // The shortcut needs Plume running: only the window goes away.
      else if (win.isFullScreen()) {
        win.once("leave-full-screen", () => win.hide());
        win.setFullScreen(false);
      } else win.hide();
    });
    ipcMain.on("ready-close", () => {
      closing = true;
      // It would otherwise keep Plume running.
      capture.close();
      win.close();
    });
    win.loadFile(path.join(__dirname, "..", "index.html"));
    setupUpdates(require("electron"), win, openMain);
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
