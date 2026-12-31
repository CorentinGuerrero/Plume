const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { EventEmitter } = require("node:events");
const { registerHooks } = require("node:module");

test("Electron simulé · le pont compilé relie le choix du fichier et l’impression A4", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "plume-bridge-"));
  const filePath = path.join(root, "export.pdf");
  const handlers = new Map();
  let bridge, window;
  const sent = [],
    keys = new Set(),
    trays = new Set();
  const mainFrame = {};
  const windows = process.platform === "win32",
    [first, taken, third] = windows
      ? ["Control+Shift+Space", "Alt+Shift+N", "Control+Shift+Space"]
      : ["Control+Alt+Space", "Alt+Space", "Control+Alt+N"];
  const app = Object.assign(new EventEmitter(), {
    setName() {},
    setAppUserModelId() {},
    requestSingleInstanceLock: () => true,
    whenReady: () => Promise.resolve(),
    getPath: () => root,
    getVersion: () => "1.0.0",
    dock: { setIcon() {} },
    getLoginItemSettings: () => ({ openAtLogin: false, wasOpenedAtLogin: false }),
    setLoginItemSettings() {},
    quit() {},
  });
  const electron = {
    app,
    BrowserWindow: class extends EventEmitter {
      constructor(options) {
        super();
        window = this;
        this.options = options;
        this.webContents = Object.assign(new EventEmitter(), {
          mainFrame,
          isCrashed: () => false,
          send: (...args) => sent.push(args),
          setWindowOpenHandler() {},
          printToPDF: async (options) => {
            assert.equal(options.pageSize, "A4");
            return Buffer.from("%PDF-1.7\n%%EOF");
          },
        });
      }
      isFullScreen = () => false;
      isDestroyed = () => false;
      hide() {
        this.hidden = true;
      }
      close() {
        let stopped = false;
        this.emit("close", { preventDefault: () => (stopped = true) });
        this.closed = !stopped;
      }
      loadFile(file) {
        assert(fs.existsSync(file));
      }
    },
    globalShortcut: {
      register: (key) => key !== taken && !!keys.add(key),
      unregister: (key) => keys.delete(key),
      unregisterAll() {},
    },
    nativeImage: { createFromPath: (file) => (assert(fs.existsSync(file)), {
      setTemplateImage() {},
      resize() {
        return this;
      },
    }) },
    screen: {},
    Tray: class {
      constructor() {
        trays.add(this);
      }
      on() {}
      setToolTip() {}
      setContextMenu() {}
      destroy() {
        trays.delete(this);
      }
    },
    Menu: { setApplicationMenu() {}, buildFromTemplate() {} },
    dialog: { showSaveDialog: async () => ({ canceled: false, filePath }) },
    ipcMain: { handle: (name, fn) => handlers.set(name, fn), on: (name, fn) => handlers.set("on:" + name, fn) },
    ipcRenderer: {
      invoke: async (key, arg) =>
        handlers.get(key)({ senderFrame: mainFrame }, arg),
    },
    contextBridge: {
      exposeInMainWorld(name, value) {
        assert.equal(name, "plume");
        bridge = value;
      },
    },
  };
  const stub = path.join(root, "electron.cjs");
  fs.writeFileSync(stub, "module.exports=globalThis.plumeElectronStub");
  globalThis.plumeElectronStub = electron;
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === "electron") return next(stub, context);
      return next(specifier, context);
    },
  });
  t.after(() => {
    hooks.deregister();
    delete globalThis.plumeElectronStub;
    fs.rmSync(root, { recursive: true, force: true });
  });
  require("../build/main");
  await new Promise((resolve) => setImmediate(resolve));
  require(window.options.webPreferences.preload);
  // The capture window has its own bridge.
  for (const name of [...handlers.keys()].filter((n) => !n.includes(":")))
    assert.equal(typeof bridge[name], "function", name);
  const id = await bridge.choosePDF("Export");
  assert.notEqual(id, filePath);
  assert.throws(() => handlers.get("pdf")({ senderFrame: {} }, id), /refusé/);
  assert.equal(await bridge.pdf(id), true);
  assert(fs.existsSync(filePath));

  // The capture handlers are closed to the main window.
  for (const name of handlers.keys())
    if (name.startsWith("capture:"))
      assert.throws(() => handlers.get(name)({ senderFrame: mainFrame }, {}), /refusé/);
  // On Windows, the capture waits to be turned on.
  if (windows) {
    assert.equal(keys.size + trays.size, 0);
    await bridge.saveSettings({ capture: true });
  }
  assert.deepEqual([...keys], [first]);
  assert.equal(trays.size, 1);
  let state = await bridge.saveSettings({ captureKey: taken });
  assert.equal(state.captureTaken, true);
  assert.equal(keys.size, 0);
  state = await bridge.saveSettings({ captureKey: third });
  assert.equal(state.captureTaken, false);

  // Closing keeps Plume ready. Without the capture, or when leaving, it ends.
  window.close();
  assert.equal(window.hidden, true);
  assert(!sent.some(([name]) => name === "flush"));
  await bridge.saveSettings({ capture: false });
  assert.equal(keys.size + trays.size, 0);
  window.close();
  assert.equal(sent.filter(([name]) => name === "flush").length, 1);
  await bridge.saveSettings({ capture: true });
  app.emit("before-quit");
  window.close();
  assert.equal(sent.filter(([name]) => name === "flush").length, 2);
  handlers.get("on:ready-close")();
  assert.equal(window.closed, true);
  assert.equal(trays.size, 0);
});
