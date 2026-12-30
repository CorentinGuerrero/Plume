import { contextBridge, ipcRenderer } from "electron";
const captureBridge = {
  state: (): Promise<import("./capture").CaptureState> =>
    ipcRenderer.invoke("capture:state"),
  save: (
    c: Omit<import("./journal").Capture, "date">,
  ): Promise<void> => ipcRenderer.invoke("capture:save", c),
  transcribe: (wav: Uint8Array): Promise<string> =>
    ipcRenderer.invoke("capture:transcribe", wav),
  hide: () => ipcRenderer.invoke("capture:hide"),
  height: (value: number) => ipcRenderer.invoke("capture:height", value),
  onShow: (fn: () => void) => ipcRenderer.on("capture:show", () => fn()),
  onAgain: (fn: () => void) => ipcRenderer.on("capture:again", () => fn()),
  onBlur: (fn: () => void) => ipcRenderer.on("capture:blur", () => fn()),
};
export type CaptureBridge = typeof captureBridge;
contextBridge.exposeInMainWorld("capture", captureBridge);
