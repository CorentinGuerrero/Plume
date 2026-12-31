import { contextBridge, ipcRenderer } from "electron";
import type { Actions } from "./main";
type Calls = {
  [K in keyof Actions]: (
    ...args: Parameters<Actions[K]>
  ) => Promise<Awaited<ReturnType<Actions[K]>>>;
};
function channel<K extends keyof Actions>(
  key: K,
): (
  ...args: Parameters<Actions[K]>
) => Promise<Awaited<ReturnType<Actions[K]>>> {
  return (...args: Parameters<Actions[K]>) => ipcRenderer.invoke(key, ...args);
}
const calls = {
  openSource: channel("openSource"),
  fetchSource: channel("fetchSource"),
  fetchImage: channel("fetchImage"),
  compareSource: channel("compareSource"),
  pickImport: channel("pickImport"),
  importImage: channel("importImage"),
  clearImport: channel("clearImport"),
  importNotes: channel("importNotes"),
  addImage: channel("addImage"),
  imageURL: channel("imageURL"),
  choosePDF: channel("choosePDF"),
  pdf: channel("pdf"),
  aiEngines: channel("aiEngines"),
  aiPreview: channel("aiPreview"),
  aiRun: channel("aiRun"),
  aiStop: channel("aiStop"),
  aiDiff: channel("aiDiff"),
  settings: channel("settings"),
  saveSettings: channel("saveSettings"),
  transcribe: channel("transcribe"),
  related: channel("related"),
  openAtLogin: channel("openAtLogin"),
  captureAnswer: channel("captureAnswer"),
  connectTool: channel("connectTool"),
  list: channel("list"),
  organize: channel("organize"),
  save: channel("save"),
  remove: channel("remove"),
  trash: channel("trash"),
  restore: channel("restore"),
  purge: channel("purge"),
  history: channel("history"),
  version: channel("version"),
  restoreVersion: channel("restoreVersion"),
  folder: channel("folder"),
  githubLogin: channel("githubLogin"),
  githubCancel: channel("githubCancel"),
  githubBrowser: channel("githubBrowser"),
  githubList: channel("githubList"),
  sync: channel("sync"),
} satisfies Calls;
const bridge = {
  windows: process.platform === "win32",
  ...calls,
  onGitHubCode: (fn: (code: string) => void) => {
    ipcRenderer.on("github-code", (_, code) => fn(code));
  },
  onAI: (fn: (chunk: { run: number; text: string }) => void) => {
    ipcRenderer.on("ai-chunk", (_, chunk) => fn(chunk));
  },
  onCaptureOffer: (
    fn: (offer: { token: string; id: string; text: string }) => void,
  ) => {
    ipcRenderer.on("capture-offer", (_, offer) => fn(offer));
  },
  onCaptured: (fn: (result: { id?: string; error?: string }) => void) => {
    ipcRenderer.on("captured", (_, result) => fn(result));
  },
  onSettings: (fn: () => void) => {
    ipcRenderer.on("settings", () => fn());
  },
  onClose: (fn: () => void) => {
    ipcRenderer.on("flush", () => fn());
  },
  close: () => ipcRenderer.send("ready-close"),
};
export type Bridge = typeof bridge;
contextBridge.exposeInMainWorld("plume", bridge);
