import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

// Built from scripts/helper.swift. Uses what macOS offers on the device.
const file = path.join(__dirname, "mac-helper");
export const hasHelper = (tool = file) =>
  process.platform === "darwin" && fs.existsSync(tool);

function call(tool: string, args: string[], input: string, timeout: number) {
  return new Promise<string>((resolve, reject) => {
    const child = spawn(tool, args, { timeout });
    let out = "",
      errors = "";
    child.stdout.setEncoding("utf8").on("data", (s) => (out += s));
    child.stderr.setEncoding("utf8").on("data", (s) => (errors += s));
    child.stdin.on("error", () => {});
    child.once("error", reject);
    child.once("close", (code, signal) =>
      code === 0
        ? resolve(out)
        : reject(
            Error(
              signal
                ? "macOS n’a pas répondu à temps."
                : errors.replace("installation\n", "").trim() || "Erreur de macOS.",
            ),
          ),
    );
    child.stdin.end(input);
  });
}
export async function namesIn(text: string, tool = file): Promise<string[]> {
  if (!hasHelper(tool) || !text.trim()) return [];
  const list = JSON.parse(await call(tool, ["names"], text, 20000));
  return Array.isArray(list) ? list.filter((n) => typeof n === "string") : [];
}
const maxAudio = 120 * 1024 * 1024;
export async function transcribe(wav: Uint8Array, tool = file) {
  if (!hasHelper(tool))
    throw Error("La dictée n’est pas disponible sur ce Mac.");
  const bytes = Buffer.from(wav);
  if (bytes.length < 1000 || bytes.toString("latin1", 0, 4) !== "RIFF")
    throw Error("Enregistrement vide.");
  if (bytes.length > maxAudio) throw Error("Enregistrement trop long.");
  const audio = path.join(os.tmpdir(), "plume-dictee-" + randomUUID() + ".wav");
  try {
    fs.writeFileSync(audio, bytes, { mode: 0o600 });
    // The first call may download the French voice model of macOS.
    const { text } = JSON.parse(
      await call(tool, ["transcribe", audio], "", 900000),
    );
    if (!text) throw Error("Aucune parole reconnue. Vérifie le micro.");
    return text as string;
  } finally {
    fs.rmSync(audio, { force: true });
  }
}
