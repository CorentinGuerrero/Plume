type Control<Id extends string> = Id extends
  | "theme"
  | "aiOpen"
  | "trashClose"
  | "openHistory"
  | "historyClose"
  | "historyRestore"
  | "trashRestore"
  | "trashDelete"
  | "trashEmpty"
  | "aiClose"
  | "aiStop"
  | "aiReplace"
  | "aiInsert"
  | "aiNew"
  | "create"
  | "createLocal"
  | "openImport"
  | "folderLabel"
  | "addFolder"
  | "cancelFolder"
  | "github"
  | "sync"
  | "sort"
  | "focus"
  | "folder"
  | "privacy"
  | "pdf"
  | "star"
  | "move"
  | "del"
  | "start"
  | "recover"
  | "openSource"
  | "frontLink"
  | "frontToggle"
  | "frontMD"
  | "addFront"
  | "refreshSource"
  | "tag"
  | "addTable"
  | "addDiagram"
  | "addLink"
  | "graphClose"
  | "graphFit"
  | "openSettings"
  | "settingsClose"
  | "dictate"
  | "dictStop"
  | "dictCancel"
  | "dictClean"
  | "dictRaw"
  | "dictInsert"
  | "dictNew"
  | "sendCancel"
  | "sendGo"
  | "tableSource"
  | "image"
  | "preview"
  | "write"
  | "deviceBrowser"
  | "account"
  | "login"
  | "existing"
  | "newRepo"
  | "moreRepos"
  | "manualToggle"
  | "cancel"
  | "connect"
  | "dismiss"
  | "apply"
  | "inspectURL"
  | "chooseFiles"
  | "chooseDirectory"
  | "importCancel"
  | "doImport"
  ? HTMLElementTagNameMap["button"]
  : Id extends "newFolder" | "repository" | "manager"
    ? HTMLElementTagNameMap["form"]
    : Id extends
          | "folderName"
          | "folderLocal"
          | "query"
          | "trashQuery"
          | "trashAll"
          | "historyChanges"
          | "graphQuery"
          | "graphNear"
          | "graphTags"
          | "dictLocal"
          | "prefLogin"
          | "title"
          | "imageFile"
          | "repoFilter"
          | "repoName"
          | "url"
          | "name"
          | "importURL"
          | "importTitle"
          | "importTags"
          | "importLocal"
          | "importImages"
      ? HTMLElementTagNameMap["input"]
      : Id extends "gitDialog" | "trash" | "history" | "graph" | "settings" | "dictation" | "send" | "manage" | "importer"
        ? HTMLElementTagNameMap["dialog"]
        : Id extends "aiProvider" | "aiEngine" | "dictEngine" | "destination" | "importList" | "importDest"
          ? HTMLElementTagNameMap["select"]
          : Id extends "aiAsk" | "prefWords" | "dictText" | "frontText"
            ? HTMLElementTagNameMap["textarea"]
            : Id extends "dictLevel"
              ? HTMLMeterElement
              : Id extends "aiDiff"
              ? HTMLElementTagNameMap["details"]
              : HTMLElement;
type Selected<S extends string> = S extends `#${infer ID}`
  ? Control<ID>
  : HTMLElement;
declare const Readability: typeof import("@mozilla/readability").Readability;
declare const marked: typeof import("marked").marked;
declare const DOMPurify: typeof import("dompurify");
interface Window {
  plume: import("./preload").Bridge;
  capture: import("./capture-preload").CaptureBridge;
  mermaid?: {
    initialize(config: Record<string, unknown>): void;
    render(
      id: string,
      code: string,
      container?: Element,
    ): Promise<{ svg: string }>;
  };
}
interface Pos {
  line: number;
  ch: number;
}
interface LineHandle {
  text: string;
}
interface LineWidget {
  clear(): void;
  changed(): void;
}
interface TextMarker {
  clear(): void;
  find(): { from: Pos; to: Pos } | undefined;
}
interface Editor {
  getValue(): string;
  setValue(text: string): void;
  getRange(from: Pos, to: Pos): string;
  getLine(line: number): string;
  replaceRange(text: string, from: Pos, to?: Pos, origin?: string): void;
  getOption(key: string): unknown;
  setOption(key: string, value: unknown): void;
  eachLine(fn: (line: LineHandle) => void): void;
  getLineHandle(line: number): LineHandle;
  getLineNumber(line: LineHandle): number;
  getTokenAt(pos: Pos): { type: string };
  getLineTokens(
    line: number,
  ): { type: string; string: string; start: number; end: number }[];
  operation(fn: () => void): void;
  heightAtLine(line: number | LineHandle, mode: string): number;
  addLineClass(line: LineHandle, where: string, name: string): void;
  removeLineClass(line: LineHandle, where: string, name: string): void;
  getScrollInfo(): { top: number };
  scrollTo(x: number | null, y: number): void;
  addLineWidget(
    line: number | LineHandle,
    node: HTMLElement,
    options?: Record<string, boolean>,
  ): LineWidget;
  markText(from: Pos, to: Pos, options: { collapsed: boolean }): TextMarker;
  state: { completionActive?: unknown };
  addOverlay(mode: {
    token(stream: {
      match(pattern: RegExp): unknown;
      next(): string | undefined;
      peek(): string | undefined;
      eol(): boolean;
    }): string | null;
  }): void;
  showHint(options: Record<string, unknown>): void;
  getCursor(which?: string): Pos;
  setCursor(pos: number | Pos, ch?: number): void;
  indexFromPos(pos: Pos): number;
  posFromIndex(index: number): Pos;
  coordsChar(coords: { left: number; top: number }, mode: string): Pos;
  clearHistory(): void;
  refresh(): void;
  focus(): void;
  hasFocus(): boolean;
  setSelection(from: Pos, to: Pos): void;
  somethingSelected(): boolean;
  indentSelection(how: string): void;
  replaceSelection(value: string, collapse?: string, origin?: string): void;
  on(event: "cursorActivity", callback: () => void): void;
  on(
    event: "mousedown",
    callback: (cm: Editor, event: MouseEvent) => void,
  ): void;
  on(
    event: "change" | "beforeChange",
    callback: (
      cm: Editor,
      change: {
        origin: string;
        from: Pos;
        to: Pos;
        text: string[];
        cancel(): void;
        // Only before the change.
        update?(from: Pos | null, to: Pos | null, text: string[]): void;
      },
    ) => void,
  ): void;
}
declare function CodeMirror(
  root: HTMLElement,
  options: Record<string, unknown>,
): Editor;
declare namespace CodeMirror {
  function cmpPos(a: Pos, b: Pos): number;
}
