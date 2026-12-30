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
  list: channel("list"),
  organize: channel("organize"),
  save: channel("save"),
  remove: channel("remove"),
  folder: channel("folder"),
  githubLogin: channel("githubLogin"),
  githubCancel: channel("githubCancel"),
  githubBrowser: channel("githubBrowser"),
  githubList: channel("githubList"),
  sync: channel("sync"),
} satisfies Calls;
const bridge = {
  ...calls,
  onGitHubCode: (fn: (code: string) => void) => {
    ipcRenderer.on("github-code", (_, code) => fn(code));
  },
  onClose: (fn: () => void) => {
    ipcRenderer.on("flush", () => fn());
  },
  close: () => ipcRenderer.send("ready-close"),
};
export type Bridge = typeof bridge;
contextBridge.exposeInMainWorld("plume", bridge);
