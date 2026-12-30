type Control<Id extends string> = Id extends
  | "theme"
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
  | "refreshSource"
  | "tag"
  | "addTable"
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
      : Id extends "gitDialog" | "manage" | "importer"
        ? HTMLElementTagNameMap["dialog"]
        : Id extends "destination" | "importList" | "importDest"
          ? HTMLElementTagNameMap["select"]
          : HTMLElement;
type Selected<S extends string> = S extends `#${infer ID}`
  ? Control<ID>
  : HTMLElement;
declare const Readability: typeof import("@mozilla/readability").Readability;
declare const marked: typeof import("marked").marked;
declare const DOMPurify: typeof import("dompurify");
interface Window {
  plume: import("./preload").Bridge;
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
  getLineNumber(line: LineHandle): number;
  getTokenAt(pos: Pos): { type: string };
  getLineTokens(
    line: number,
  ): { type: string; string: string; start: number; end: number }[];
  operation(fn: () => void): void;
  getScrollInfo(): { top: number };
  scrollTo(x: number | null, y: number): void;
  addLineWidget(
    line: number | LineHandle,
    node: HTMLElement,
    options?: Record<string, boolean>,
  ): LineWidget;
  markText(from: Pos, to: Pos, options: { collapsed: boolean }): TextMarker;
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
  on(
    event: "mousedown",
    callback: (cm: Editor, event: MouseEvent) => void,
  ): void;
  on(
    event: "change" | "beforeChange",
    callback: (
      cm: Editor,
      change: { origin: string; from: Pos; to: Pos; cancel(): void },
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
