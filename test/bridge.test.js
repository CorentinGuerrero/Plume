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
  const mainFrame = {};
  const app = Object.assign(new EventEmitter(), {
    setName() {},
    requestSingleInstanceLock: () => true,
    whenReady: () => Promise.resolve(),
    getPath: () => root,
    getVersion: () => "1.0.0",
    dock: { setIcon() {} },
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
          setWindowOpenHandler() {},
          printToPDF: async (options) => {
            assert.equal(options.pageSize, "A4");
            return Buffer.from("%PDF-1.7\n%%EOF");
          },
        });
      }
      loadFile(file) {
        assert(fs.existsSync(file));
      }
    },
    Menu: { setApplicationMenu() {}, buildFromTemplate() {} },
    dialog: { showSaveDialog: async () => ({ canceled: false, filePath }) },
    ipcMain: { handle: (name, fn) => handlers.set(name, fn), on() {} },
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
  for (const name of handlers.keys())
    assert.equal(typeof bridge[name], "function", name);
  const id = await bridge.choosePDF("Export");
  assert.notEqual(id, filePath);
  assert.throws(() => handlers.get("pdf")({ senderFrame: {} }, id), /refusé/);
  assert.equal(await bridge.pdf(id), true);
  assert(fs.existsSync(filePath));
});
