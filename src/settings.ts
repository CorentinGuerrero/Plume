import { replaceFile, windows } from "./platform";
import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";

export interface Settings {
  // Models that receive the text outside this Mac.
  online: boolean;
  filter: boolean;
  contacts: boolean;
  bank: boolean;
  secrets: boolean;
  people: boolean;
  words: string[];
  confirm: "always" | "masked" | "never";
  // Largest text sent for a question to the notebook.
  budget: "small" | "medium" | "large";
  contradictions: boolean;
  dictation: boolean;
  links: boolean;
  // Read access for Claude Code and Codex.
  mcp: boolean;
  // The small window that opens over any app.
  capture: boolean;
  captureKey: string;
  captureTo: "day" | "note";
  captureClean: boolean;
}
export const defaults: Settings = {
  online: true,
  filter: true,
  contacts: true,
  bank: true,
  secrets: true,
  people: true,
  words: [],
  confirm: "masked",
  budget: "small",
  contradictions: true,
  dictation: true,
  links: true,
  mcp: false,
  // On Windows, closing the window is expected to quit. And Control+Alt is
  // also AltGr there, which French keyboards use all the time.
  capture: !windows,
  captureKey: windows ? "Control+Shift+Space" : "Control+Alt+Space",
  captureTo: "day",
  captureClean: true,
};
const choices: Partial<Record<keyof Settings, string[]>> = {
  confirm: ["always", "masked", "never"],
  budget: ["small", "medium", "large"],
  captureKey: windows
    ? ["Control+Shift+Space", "Alt+Shift+N"]
    : [
        "Control+Alt+Space",
        "Alt+Space",
        "Control+Alt+N",
        "Command+Shift+Space",
      ],
  captureTo: ["day", "note"],
};
// Characters. A token is worth about three of them in French.
export const budgets = { small: 18000, medium: 36000, large: 60000 };
export const tokens = (text: string) => Math.ceil(text.length / 3);

function check(raw: unknown): Settings {
  const out: Record<string, unknown> = { ...defaults };
  if (!raw || typeof raw !== "object") return out as unknown as Settings;
  for (const [key, value] of Object.entries(raw)) {
    const known = defaults[key as keyof Settings];
    if (key === "words") {
      if (Array.isArray(value))
        out.words = [
          ...new Set(
            value
              .filter((w): w is string => typeof w === "string")
              .map((w) => w.trim())
              // One letter would hide half of the text.
              .filter((w) => w.length > 1 && w.length <= 100),
          ),
        ].slice(0, 500);
    } else if (typeof known === "boolean") {
      if (typeof value === "boolean") out[key] = value;
    } else if (choices[key as keyof Settings]?.includes(value as string))
      out[key] = value;
  }
  return out as unknown as Settings;
}
export function readSettings(root: string): Settings {
  const file = path.join(root, "settings.json");
  if (!fs.existsSync(file)) return { ...defaults };
  try {
    return check(JSON.parse(fs.readFileSync(file, "utf8")));
  } catch {
    // Unreadable: keep to what protects most.
    return { ...defaults, online: false, confirm: "always" };
  }
}
export function saveSettings(root: string, patch: Partial<Settings>) {
  const next = check({ ...readSettings(root), ...patch });
  const file = path.join(root, "settings.json"),
    temp = file + "." + randomUUID() + ".tmp";
  fs.writeFileSync(temp, JSON.stringify(next, null, 2), { mode: 0o600 });
  replaceFile(temp, file);
  return next;
}
