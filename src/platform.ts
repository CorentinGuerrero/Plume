import * as fs from "node:fs";
import * as path from "node:path";

// Everything that depends on the system starts here.
export const windows = process.platform === "win32";

const inside = (root: string | undefined, ...parts: string[]) =>
  root ? [path.join(root, ...parts)] : [];
// An app opened from the desktop does not always see the PATH of a terminal.
const usual = windows
  ? [
      ...inside(process.env.ProgramFiles, "Git", "cmd"),
      ...inside(process.env.ProgramFiles, "GitHub CLI"),
      ...inside(process.env.LOCALAPPDATA, "Programs", "Git", "cmd"),
      ...inside(process.env.LOCALAPPDATA, "Microsoft", "WinGet", "Links"),
    ]
  : ["/opt/homebrew/bin", "/usr/local/bin"];
export const toolPath = () =>
  [...usual, process.env.PATH].filter(Boolean).join(path.delimiter);

// Windows refuses to replace a file that an antivirus is still reading.
export function replaceFile(from: string, to: string) {
  for (let tries = windows ? 10 : 0; ; tries--)
    try {
      return fs.renameSync(from, to);
    } catch (e) {
      if (!tries || !["EPERM", "EACCES", "EBUSY"].includes(e.code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30);
    }
}
// Names that Windows keeps for itself, with or without an extension.
export const reserved = (name: string) =>
  windows && /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name);
