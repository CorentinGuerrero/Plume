import * as path from "node:path";
import { randomUUID } from "node:crypto";
import type { Capture } from "./journal";
import type { Settings } from "./settings";
import { windows } from "./platform";

type Electron = typeof import("electron");
export interface CaptureState {
  to: Settings["captureTo"];
  dictation: boolean;
  key: string;
}
interface Options {
  settings: () => Settings;
  dictation: () => boolean;
  save: (c: Capture) => void;
  remember: (to: Settings["captureTo"]) => void;
  transcribe: (wav: Uint8Array) => Promise<string>;
  openMain: () => void;
}
const asset = (...parts: string[]) => path.join(__dirname, "..", ...parts);
const signs: Record<string, string> = {
  Control: "⌃",
  Alt: "⌥",
  Shift: "⇧",
  Command: "⌘",
  Space: "Espace",
};
export const keyLabel = (key: string) =>
  key.split("+").map((k) => signs[k] || k).join(" ");

// The small window that opens over any app, its shortcut and its menu.
export function setupCapture(
  { app, BrowserWindow, globalShortcut, ipcMain, Menu, nativeImage, screen, Tray }: Electron,
  options: Options,
) {
  let bar: Electron.BrowserWindow | undefined,
    tray: Electron.Tray | undefined,
    registered = "",
    free = true;

  function create() {
    bar = new BrowserWindow({
      width: 640,
      height: 132,
      show: false,
      frame: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      // A panel takes the keyboard without bringing Plume to the front.
      ...(process.platform === "darwin" ? { type: "panel" } : {}),
      webPreferences: {
        preload: path.join(__dirname, "capture-preload.js"),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        // The microphone must not be slowed down.
        backgroundThrottling: false,
      },
    });
    bar.setAlwaysOnTop(true, "floating");
    bar.setVisibleOnAllWorkspaces(true, {
      visibleOnFullScreen: true,
      skipTransformProcessType: true,
    });
    bar.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    bar.webContents.on("will-navigate", (e) => e.preventDefault());
    bar.on("blur", () => bar?.webContents.send("capture:blur"));
    bar.on("closed", () => (bar = undefined));
    bar.webContents.on("render-process-gone", () => bar?.destroy());
    return bar.loadFile(asset("capture.html"));
  }
  async function toggle() {
    if (!bar) await create();
    if (bar.isVisible()) return bar.webContents.send("capture:again");
    const { workArea } = screen.getDisplayNearestPoint(
        screen.getCursorScreenPoint(),
      ),
      { width } = bar.getBounds();
    bar.setPosition(
      Math.round(workArea.x + (workArea.width - width) / 2),
      Math.round(workArea.y + workArea.height * 0.22),
    );
    bar.webContents.send("capture:show");
    bar.show();
  }
  const actions = {
    "capture:state": (): CaptureState => {
      const { captureTo, captureKey } = options.settings();
      return {
        to: captureTo,
        dictation: options.dictation(),
        key: keyLabel(captureKey),
      };
    },
    "capture:save": (c: Omit<Capture, "date">) => {
      if (
        typeof c?.text !== "string" ||
        c.text.length > 200000 ||
        !["day", "note"].includes(c.to)
      )
        throw Error("Capture invalide.");
      options.save({
        text: c.text,
        spoken: c.spoken === true,
        // Anything but a clear "no" keeps the text on this Mac.
        locked: c.locked !== false,
        to: c.to,
        date: Date.now(),
      });
      if (options.settings().captureTo !== c.to) options.remember(c.to);
      bar?.hide();
    },
    "capture:transcribe": (wav: Uint8Array) => options.transcribe(wav),
    "capture:hide": () => bar?.hide(),
    "capture:height": (height: number) => {
      if (bar && Number.isFinite(height))
        bar.setSize(640, Math.round(Math.min(460, Math.max(90, height))));
    },
  };
  for (const [name, fn] of Object.entries(actions))
    ipcMain.handle(name, (e, arg) => {
      if (!bar || e.senderFrame !== bar.webContents.mainFrame)
        throw Error("Accès refusé");
      return Reflect.apply(fn, undefined, [arg]);
    });

  function menu() {
    const { captureKey } = options.settings();
    tray.setContextMenu(
      Menu.buildFromTemplate([
        {
          label: "Capture rapide",
          ...(free ? { accelerator: captureKey, registerAccelerator: false } : {}),
          click: () => toggle(),
        },
        { label: "Ouvrir Plume", click: options.openMain },
        { type: "separator" },
        { label: "Quitter Plume", click: () => app.quit() },
      ]),
    );
  }
  // Follows the settings: called at start and after each change.
  function apply() {
    const { capture, captureKey } = options.settings(),
      wanted = capture ? captureKey : "";
    if (registered !== wanted) {
      if (registered) globalShortcut.unregister(registered);
      registered = "";
      free = true;
      if (wanted) {
        free = globalShortcut.register(wanted, () => toggle());
        if (free) registered = wanted;
      }
    }
    if (capture && !tray) {
      let image = nativeImage.createFromPath(
        asset(windows ? "assets/plume.png" : "assets/barTemplate.png"),
      );
      if (windows) image = image.resize({ width: 32, height: 32 });
      else image.setTemplateImage(true);
      tray = new Tray(image);
      // There, a click opens the app and a right click opens the menu.
      if (windows) tray.on("click", options.openMain);
      tray.setToolTip("Plume");
    }
    if (tray && capture) menu();
    if (!capture) {
      tray?.destroy();
      tray = undefined;
      bar?.destroy();
    }
  }
  app.on("will-quit", () => globalShortcut.unregisterAll());
  apply();
  return {
    apply,
    toggle,
    // Another app already uses the shortcut.
    taken: () => !free,
    owns: (contents: Electron.WebContents) => !!bar && contents === bar.webContents,
    close: () => {
      tray?.destroy();
      tray = undefined;
      bar?.destroy();
    },
    // Ready before the first use: the window then opens at once.
    warm: () => {
      if (options.settings().capture && !bar) create();
    },
  };
}
// Asks the main window to add a text to the note it has open. It answers in
// two steps, so that the text is never added both here and there.
export function editorOffer(send: (offer: { token: string; id: string; text: string }) => boolean, patience = 1500) {
  const waiting = new Map<string, (step: string) => boolean>();
  return {
    offer: (id: string, text: string) =>
      new Promise<boolean>((resolve, reject) => {
        const token = randomUUID();
        let claimed = false,
          timer = setTimeout(() => finish(() => resolve(false)), patience);
        const finish = (end: () => void) => {
          clearTimeout(timer);
          waiting.delete(token);
          end();
          return true;
        };
        waiting.set(token, (step) => {
          if (step === "claim" && !claimed) {
            claimed = true;
            clearTimeout(timer);
            timer = setTimeout(
              () => finish(() => reject(Error("L’éditeur ne répond pas."))),
              10000,
            );
            return true;
          }
          if (step === "skip" && !claimed) return finish(() => resolve(false));
          if (step === "done" && claimed) return finish(() => resolve(true));
          if (step === "failed" && claimed)
            return finish(() => reject(Error("La note ouverte n’a pas été enregistrée.")));
          return false;
        });
        if (!send({ token, id, text })) finish(() => resolve(false));
      }),
    answer: (arg: { token: string; step: string }) =>
      waiting.get(arg?.token)?.(arg.step) ?? false,
  };
}
