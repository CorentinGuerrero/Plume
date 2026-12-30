import { execFile } from "node:child_process";
import * as os from "node:os";
import * as path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const name = "plume";
export function command(root: string, exe = process.execPath) {
  // Plume itself runs the server: nothing else has to be installed.
  return [exe, path.join(__dirname, "mcp.js"), root];
}
// Adds or removes Plume in the user's own Claude Code or Codex settings.
export async function connectTool(
  { tool, on }: { tool: string; on: boolean },
  file: string | undefined,
  root: string,
) {
  if (!["claude", "codex"].includes(tool) || !file)
    throw Error("Cet outil n’est pas installé.");
  const claude = tool === "claude",
    scope = claude ? ["--scope", "user"] : [];
  const call = (args: string[]) =>
    run(file, args, {
      cwd: os.tmpdir(),
      timeout: 30000,
      env: {
        ...process.env,
        PATH: [path.dirname(file), "/opt/homebrew/bin", "/usr/local/bin", process.env.PATH].join(":"),
      },
    });
  // Replaces an older entry, whose path may have changed.
  const removed = await call(["mcp", "remove", ...scope, name]).then(
    () => true,
    () => false,
  );
  if (!on) {
    if (!removed) throw Error("Plume n’était pas connecté à cet outil.");
    return false;
  }
  try {
    await call([
      "mcp",
      "add",
      ...scope,
      ...(claude ? [name, "-e"] : [name, "--env"]),
      "ELECTRON_RUN_AS_NODE=1",
      "--",
      ...command(root),
    ]);
  } catch (error) {
    throw Error(
      "Connexion impossible. " +
        String((error as { stderr?: string }).stderr || "").trim().slice(0, 300),
    );
  }
  return true;
}
