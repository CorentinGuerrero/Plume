const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { Vault } = require("../build/vault");
const { saveSettings } = require("../build/settings");
const { handle, callTool } = require("../build/mcp");
const { connectTool } = require("../build/connect");

function book(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "plume-mcp-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { root, v: new Vault(root) };
}
test("carnet pour Claude Code et Codex : coupé par défaut, lecture seule, cadenas respectés", async (t) => {
  const { root, v } = book(t);
  const open = v.save({ body: "# Serveur\n\nLe port est 8080. Contact : ana@exemple.fr" });
  const locked = v.save({ body: "# Serveur privé\n\nLe port secret est 9999", localOnly: true });
  await assert.rejects(callTool(root, "search_notes", { query: "port" }), /coupé/);
  saveSettings(root, { mcp: true, people: false });
  const found = await callTool(root, "search_notes", { query: "port serveur" });
  assert.match(found, /8080/);
  assert(!/9999|privé|exemple\.fr/.test(found), found);
  assert.match(found, /⟦E-mail 1⟧/);
  assert(!/privé/.test(await callTool(root, "list_notes")));
  assert.match(await callTool(root, "read_note", { id: open.id }), /8080/);
  await assert.rejects(callTool(root, "read_note", { id: locked.id }), /introuvable/);
  await assert.rejects(callTool(root, "read_note", { id: "../state.json" }), /introuvable/);
  // A lock closed while a session is open counts at once.
  v.organize({ action: "privacy", source: open.id, localOnly: true });
  await assert.rejects(callTool(root, "read_note", { id: open.id }), /introuvable/);
  // Unreadable rules: nothing is given, nothing is moved.
  fs.writeFileSync(path.join(root, "state.json"), "{");
  await assert.rejects(callTool(root, "list_notes"));
  assert.equal(fs.readFileSync(path.join(root, "state.json"), "utf8"), "{");
  const { result } = await handle(root, { id: 1, method: "tools/list" });
  assert(result.tools.every((x) => x.annotations.readOnlyHint));
});
test("carnet pour Claude Code et Codex : échange réel sur l’entrée standard", async (t) => {
  const { root, v } = book(t);
  v.save({ body: "# Bonjour" });
  saveSettings(root, { mcp: true, people: false });
  const child = spawn(process.execPath, ["build/mcp.js", root]);
  t.after(() => child.kill());
  let out = "";
  child.stdout.on("data", (d) => (out += d));
  child.stdin.end(
    [
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "list_notes" } },
      { jsonrpc: "2.0", id: 3, method: "autre" },
    ].map((x) => JSON.stringify(x)).join("\n") + "\nillisible\n",
  );
  await new Promise((r) => child.once("close", r));
  const lines = out.trim().split("\n").map((x) => JSON.parse(x));
  const by = (id) => lines.find((x) => x.id === id);
  assert.equal(lines.length, 4);
  assert.equal(by(1).result.serverInfo.name, "plume");
  assert.match(by(2).result.content[0].text, /Bonjour/);
  assert.equal(by(3).error.code, -32601);
  assert.equal(by(null).error.code, -32700);
});
test("connexion d’un outil : ancienne entrée remplacée, erreurs lisibles", { skip: process.platform === "win32" && "IA pas encore disponible sur Windows" }, async (t) => {
  const { root } = book(t);
  const file = path.join(root, "outil"),
    log = path.join(root, "journal");
  fs.writeFileSync(
    file,
    "#!" + process.execPath + '\nrequire("fs").appendFileSync(' + JSON.stringify(log) + ', JSON.stringify(process.argv.slice(2)) + "\\n"); if (process.argv[3] === "remove") process.exit(1);',
    { mode: 0o755 },
  );
  assert.equal(await connectTool({ tool: "claude", on: true }, file, root), true);
  const [first, second] = fs.readFileSync(log, "utf8").trim().split("\n").map((x) => JSON.parse(x));
  assert.deepEqual(first, ["mcp", "remove", "--scope", "user", "plume"]);
  assert.deepEqual(second.slice(0, 8), ["mcp", "add", "--scope", "user", "plume", "-e", "ELECTRON_RUN_AS_NODE=1", "--"]);
  assert.deepEqual(second.slice(9), [path.resolve("build/mcp.js"), root]);
  await assert.rejects(connectTool({ tool: "codex", on: false }, file, root), /pas connecté/);
  await assert.rejects(connectTool({ tool: "rm", on: true }, file, root), /installé/);
});
