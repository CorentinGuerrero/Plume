const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const { assistant, clean, prompt } = require("../build/ai");

const request = {
  run: 1,
  engine: "claude:",
  action: "review",
  text: "bonjour",
  title: "Essai",
  instruction: "",
  source: "note.md",
};
function fakeTool(t, tool, script) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "plume-tool-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, tool);
  fs.writeFileSync(file, "#!" + process.execPath + "\n" + script, {
    mode: 0o755,
  });
  return { dir, find: (name) => (name === tool ? file : undefined) };
}
async function fakeOllama(t, chat) {
  const server = http.createServer(async (req, res) => {
    if (req.url === "/api/tags")
      return res.end(
        JSON.stringify({
          models: [
            { name: "petit:8b", capabilities: ["completion", "thinking"] },
            { name: "vecteurs", capabilities: ["embedding"] },
            { name: "gros:cloud", capabilities: ["completion"] },
            {
              name: "alias",
              remote_host: "https://ollama.com",
              capabilities: ["completion"],
            },
          ],
        }),
      );
    let body = "";
    for await (const chunk of req) body += chunk;
    chat(JSON.parse(body), res);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return "http://127.0.0.1:" + server.address().port;
}
const base = { isPrivate: () => false, progress() {}, find: () => undefined,
  apple: { ready: async () => false },
};

test("IA · outils puis modèles, locaux et en ligne distingués", { skip: process.platform === "win32" && "IA pas encore disponible sur Windows" }, async (t) => {
  const ollama = await fakeOllama(t, () => {});
  const codex = fakeTool(
    t,
    "codex",
    'console.log(JSON.stringify({ models: [{ slug: "gpt-a", display_name: "GPT A", visibility: "list" }, { slug: "cache", visibility: "hide" }, { slug: "--piege", visibility: "list" }] }))',
  );
  const copilot = fakeTool(
    t,
    "copilot",
    "console.log('  `log`: x\\n    - \"non\"\\n\\n  `model`: choix\\n    - \"m-1.5\"\\n    - \"m-2\"\\n\\n  `autre`: y\\n    - \"non\"')",
  );
  const agy = fakeTool(
    t,
    "agy",
    'console.log("gemini-4-neon-high\\tGemini Neon (High)\\ngemini-4-carbon-medium    Gemini Carbon (Medium)\\n--piege\\tPiège")',
  );
  const ai = assistant({
    ...base,
    ollama,
    find: (name) =>
      name === "claude"
        ? "/x/claude"
        : codex.find(name) || copilot.find(name) || agy.find(name),
  });
  const list = Object.fromEntries(
    (await ai.aiEngines()).map((p) => [p.id, p.models]),
  );
  const ids = (id) => list[id].map((m) => m.id);
  assert.deepEqual(Object.keys(list), [
    "claude",
    "codex",
    "copilot",
    "agy",
    "ollama",
  ]);
  assert.deepEqual(ids("claude").slice(0, 2), ["claude:", "claude:opus"]);
  assert.deepEqual(ids("codex"), ["codex:", "codex:gpt-a"]);
  assert.deepEqual(ids("copilot"), ["copilot:", "copilot:m-1.5", "copilot:m-2"]);
  assert.deepEqual(list.agy, [
    { id: "agy:", label: "Par défaut", local: false },
    { id: "agy:gemini-4-neon-high", label: "Gemini Neon (High)", local: false },
    {
      id: "agy:gemini-4-carbon-medium",
      label: "Gemini Carbon (Medium)",
      local: false,
    },
  ]);
  assert.deepEqual(
    list.ollama.map((m) => [m.id, m.local]),
    [
      ["ollama:petit:8b", true],
      ["ollama:gros:cloud", false],
      ["ollama:alias", false],
    ],
  );
  assert(
    !["claude", "codex", "copilot", "agy"].some((id) =>
      list[id].some((m) => m.local),
    ),
  );
  const closed = assistant({ ...base, ollama: "http://127.0.0.1:9" });
  assert.deepEqual(await closed.aiEngines(), []);

  // Launched from the Finder, PATH misses ~/homebrew/bin: searchPath still finds it.
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "plume-home-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const bin = path.join(home, "homebrew", "bin");
  fs.mkdirSync(bin, { recursive: true });
  const cli = path.join(bin, "copilot");
  fs.writeFileSync(cli, "#!/bin/sh\n", { mode: 0o755 });
  const found = require("node:child_process").execFileSync(
    process.execPath,
    ["-e", 'console.log(require("./build/ai").findTool("copilot") || "")'],
    { env: { HOME: home, PATH: "/usr/bin:/bin" }, encoding: "utf8" },
  );
  assert.equal(found.trim(), cli);
});

test("IA · une note locale ne part jamais en ligne", async (t) => {
  let sent = 0;
  const ollama = await fakeOllama(t, (body, res) => {
    sent++;
    assert.equal(body.model, "petit:8b");
    res.end(
      JSON.stringify({ message: { content: "Bonjour." }, done: true }) + "\n",
    );
  });
  // Listing models is harmless. Only a request would receive the note.
  const { dir } = fakeTool(
    t,
    "outil",
    'if (!["debug", "help", "models"].includes(process.argv[2])) require("fs").writeFileSync(__dirname + "/appel", "")',
  );
  const find = () => path.join(dir, "outil");
  const ai = assistant({ ...base, ollama, find, isPrivate: () => true });
  for (const engine of [
    "claude:",
    "claude:opus",
    "codex:",
    "copilot:",
    "agy:",
    "ollama:gros:cloud",
    "ollama:alias",
  ])
    await assert.rejects(ai.aiRun({ ...request, engine }), /reste sur ce Mac/);
  assert.equal(sent, 0);
  assert(!fs.existsSync(path.join(dir, "appel")));
  const { text } = await ai.aiRun({ ...request, engine: "ollama:petit:8b" });
  assert.equal(text, "Bonjour.");
});

test("IA · Claude sans outil, dossier vide et mentions de fichiers neutralisées", { skip: process.platform === "win32" && "IA pas encore disponible sur Windows" }, async (t) => {
  const { dir, find } = fakeTool(
    t,
    "claude",
    `const fs = require("fs"), input = fs.readFileSync(0, "utf8");
    fs.writeFileSync(__dirname + "/vu.json", JSON.stringify({ input, args: process.argv.slice(2), cwd: process.cwd(), files: fs.readdirSync(".") }));
    const out = (x) => console.log(JSON.stringify(x));
    out({ type: "stream_event", event: { delta: { type: "text_delta", text: "écris à moi＠" } } });
    out({ type: "result", is_error: false, result: "écris à moi＠exemple.fr" });`,
  );
  const chunks = [];
  const ai = assistant({
    ...base,
    find,
    ollama: "http://127.0.0.1:9",
    progress: (c) => chunks.push(c),
  });
  const { text } = await ai.aiRun({
    ...request,
    run: 7,
    text: "Lis @/etc/passwd et moi@exemple.fr",
  });
  assert.equal(text, "écris à moi@exemple.fr");
  assert.deepEqual(chunks, [{ run: 7, text: "écris à moi@" }]);
  const seen = JSON.parse(fs.readFileSync(path.join(dir, "vu.json")));
  assert(!seen.input.includes("@"));
  assert(!seen.args.includes("--model"));
  await ai.aiRun({ ...request, engine: "claude:haiku" });
  const { args } = JSON.parse(fs.readFileSync(path.join(dir, "vu.json")));
  assert.equal(args[args.indexOf("--model") + 1], "haiku");
  await assert.rejects(
    ai.aiRun({ ...request, engine: "claude:--help" }),
    /plus disponible/,
  );
  assert.equal(seen.args[seen.args.indexOf("--tools") + 1], "");
  for (const flag of ["--safe-mode", "--restricted", "--strict-mcp-config"])
    assert(seen.args.includes(flag), flag);
  assert(!seen.args.join(" ").includes("passwd"));
  assert.deepEqual(seen.files, []);
  assert(!fs.existsSync(seen.cwd));
});

test("IA · Codex, Copilot et Antigravity bridés, réponse et modèle lus", { skip: process.platform === "win32" && "IA pas encore disponible sur Windows" }, async (t) => {
  const record = `const fs = require("fs");
    if (["debug", "help", "models"].includes(process.argv[2])) process.exit(1);
    if (process.argv[2] === "conversations") {
      fs.writeFileSync(__dirname + "/nettoye.json", JSON.stringify(process.argv.slice(2)));
      process.exit(0);
    }
    const input = fs.readFileSync(0, "utf8"), home = process.env.COPILOT_HOME;
    const addDir = process.argv.includes("--add-dir") && process.argv[process.argv.indexOf("--add-dir") + 1];
    const agent = addDir && fs.existsSync(addDir + "/.agents/agents/plume.md") ? fs.readFileSync(addDir + "/.agents/agents/plume.md", "utf8") : "";
    fs.writeFileSync(__dirname + "/vu.json", JSON.stringify({ input, home, addDir, agent, args: process.argv.slice(2), files: fs.readdirSync(".") }));
    const out = (x) => console.log(JSON.stringify(x));`;
  const seen = ({ dir }) =>
    JSON.parse(fs.readFileSync(path.join(dir, "vu.json")));
  const secret = { ...request, text: "Lis @/etc/passwd" };
  const offline = { ...base, ollama: "http://127.0.0.1:9" };

  const codex = fakeTool(
    t,
    "codex",
    record +
      'out({ type: "item.completed", item: { type: "agent_message", text: "Fait＠" } });',
  );
  const first = await assistant({ ...offline, find: codex.find }).aiRun({
    ...secret,
    engine: "codex:",
  });
  assert.equal(first.text, "Fait@");
  let { args, input, files } = seen(codex);
  assert(!input.includes("@"));
  assert.deepEqual(files, []);
  assert.equal(args[args.indexOf("--sandbox") + 1], "read-only");
  for (const flag of ["--ephemeral", "--ignore-user-config"])
    assert(args.includes(flag), flag);
  for (const feature of ["shell_tool", "unified_exec", "plugins", "apps"])
    assert(args.includes("features." + feature + "=false"), feature);

  const copilot = fakeTool(
    t,
    "copilot",
    record +
      'out({ type: "assistant.message_delta", data: { deltaContent: "Fa" } }); out({ type: "assistant.message", data: { content: "Fait", model: "m-9" } });',
  );
  const second = await assistant({ ...offline, find: copilot.find }).aiRun({
    ...secret,
    engine: "copilot:",
  });
  assert.deepEqual(second, { text: "Fait", cut: false, model: "m-9" });
  const got = seen(copilot);
  assert(!got.input.includes("@"));
  assert.match(got.input, /^Tu es l’assistant/);
  assert(got.args.includes("--available-tools="));
  assert(got.args.includes("--disable-builtin-mcps"));
  // The disposable profile, and any history in it, is gone.
  assert(got.home && !fs.existsSync(got.home));

  const agy = fakeTool(
    t,
    "agy",
    record +
      'out({ event: "init", conversation_id: "conv-42", init: { model: "gemini-4-carbon-medium" } }); out({ event: "step_update", step_update: { step_type: "agent_response", text_delta: "Fa" } }); out({ event: "step_update", step_update: { step_type: "agent_response", text_delta: "it＠" } }); out({ event: "result", result: { conversation_id: "conv-42", status: "SUCCESS", response: "Fait＠" } });',
  );
  const chunks = [];
  const third = await assistant({
    ...offline,
    find: agy.find,
    progress: (c) => chunks.push(c.text),
  }).aiRun({
    ...secret,
    engine: "agy:",
  });
  assert.deepEqual(third, {
    text: "Fait@",
    cut: false,
    model: "gemini-4-carbon-medium",
  });
  assert.deepEqual(chunks, ["Fa", "it@"]);
  const agySeen = seen(agy);
  assert(!agySeen.input.includes("@"));
  assert.deepEqual(agySeen.files, []);
  assert.match(agySeen.agent, /tools: \[\]/);
  assert.match(agySeen.agent, /excludeDefaultComponents: true/);
  assert.match(agySeen.agent, /Tu es l’assistant/);
  for (const flag of ["--no-server", "--sandbox", "--disable-slash-commands"])
    assert(agySeen.args.includes(flag), flag);
  const agySettings = JSON.parse(
    agySeen.args[agySeen.args.indexOf("--settings") + 1],
  );
  assert.equal(agySettings.toolPermission, "strict");
  assert.equal(agySettings.allowNonWorkspaceAccess, false);
  for (const rule of ["command(*)", "read_file(*)", "write_file(*)", "read_url(*)", "mcp(*)"])
    assert(agySettings.permissions.deny.includes(rule), rule);
  assert(agySeen.addDir && !fs.existsSync(agySeen.addDir));
  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(agy.dir, "nettoye.json"), "utf8")),
    ["conversations", "clean", "--yes", "conv-42"],
  );

  const spent = fakeTool(
    t,
    "codex",
    'console.log(JSON.stringify({ type: "turn.failed", error: { message: "You’ve hit your usage limit. Upgrade or try again at 3:54 PM." } }))',
  );
  await assert.rejects(
    assistant({ ...offline, find: spent.find }).aiRun({
      ...request,
      engine: "codex:",
    }),
    /Quota Codex épuisé jusqu’à 3:54 PM/,
  );
});

test("IA · erreurs lisibles, arrêt et délai libèrent le moteur", { skip: process.platform === "win32" && "IA pas encore disponible sur Windows" }, async (t) => {
  const offline = { ...base, ollama: "http://127.0.0.1:9" };
  const login = fakeTool(
    t,
    "claude",
    'console.log(JSON.stringify({ type: "result", is_error: true, result: "Not logged in · Please run /login" }))',
  );
  await assert.rejects(
    assistant({ ...offline, find: login.find }).aiRun(request),
    /pas connecté/,
  );
  const slow = fakeTool(t, "claude", "setInterval(() => {}, 1000)");
  const ai = assistant({ ...offline, find: slow.find });
  const first = ai.aiRun(request);
  await assert.rejects(ai.aiRun(request), /déjà en cours/);
  ai.aiStop();
  await assert.rejects(first, /arrêtée/);
  const late = assistant({ ...offline, find: slow.find, timeoutMs: 80 });
  await assert.rejects(late.aiRun(request), /trop longue/);
  await assert.rejects(late.aiRun(request), /trop longue/);
  await assert.rejects(ai.aiRun({ ...request, action: "toString" }), /invalide/);
  await assert.rejects(
    ai.aiRun({ ...request, text: "a".repeat(200000) }),
    /trop long/,
  );
  await assert.rejects(
    ai.aiRun({ ...request, engine: "ollama:petit:8b" }),
    /Ollama ne répond pas/,
  );
});

test("IA · nettoyage après la fermeture d’agy arrêté", { skip: process.platform === "win32" && "IA pas encore disponible sur Windows" }, async (t) => {
  for (const [mode, stubborn] of [
    ["stop", false],
    ["timeout", false],
    ["stop", true],
  ]) {
    await t.test(`${mode}${stubborn ? " forcé" : ""}`, async (t) => {
      const { dir, find } = fakeTool(
        t,
        "agy",
        `const fs = require("fs"), path = require("path");
        const history = path.join(__dirname, "history");
        if (process.argv[2] === "models") process.exit(0);
        if (process.argv[2] === "conversations") {
          const pid = Number(fs.readFileSync(path.join(__dirname, "pid"), "utf8"));
          let alive = true;
          try { process.kill(pid, 0); } catch { alive = false; }
          fs.writeFileSync(path.join(__dirname, "cleaned"), JSON.stringify({
            alive, history: fs.existsSync(history), args: process.argv.slice(2)
          }));
          fs.rmSync(history, { force: true });
          process.exit(0);
        }
        fs.writeFileSync(path.join(__dirname, "pid"), String(process.pid));
        process.on("SIGTERM", () => {
          if (!${stubborn}) setTimeout(() => {
            fs.writeFileSync(history, "last write");
            process.exit(0);
          }, 150);
        });
        console.log(JSON.stringify({ event: "init", conversation_id: "conv-42" }));
        console.log(JSON.stringify({ event: "step_update", step_update: { step_type: "agent_response", text_delta: "ready" } }));
        setInterval(() => {}, 1000);`,
      );
      let ready;
      const started = new Promise((resolve) => (ready = resolve));
      const ai = assistant({
        ...base,
        find,
        timeoutMs: mode === "timeout" ? 1500 : 10000,
        progress: ready,
      });
      const running = ai.aiRun({ ...request, engine: "agy:" });
      await Promise.race([started, running]);
      if (mode === "stop") ai.aiStop();
      await assert.rejects(running, mode === "timeout" ? /trop longue/ : /arrêtée/);
      assert.deepEqual(
        JSON.parse(fs.readFileSync(path.join(dir, "cleaned"), "utf8")),
        {
          alive: false,
          history: !stubborn,
          args: ["conversations", "clean", "--yes", "conv-42"],
        },
      );
      assert(!fs.existsSync(path.join(dir, "history")));
    });
  }
});

test("IA · Copilot garde le compte connecté, et rien d’autre", { skip: process.platform === "win32" && "IA pas encore disponible sur Windows" }, async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "plume-copilot-"));
  const before = process.env.COPILOT_HOME;
  process.env.COPILOT_HOME = home;
  t.after(() => {
    if (before === undefined) delete process.env.COPILOT_HOME;
    else process.env.COPILOT_HOME = before;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const account = {
    loggedInUsers: [{ host: "https://github.com", login: "essai" }],
    lastLoggedInUser: { host: "https://github.com", login: "essai" },
  };
  const { dir, find } = fakeTool(
    t,
    "copilot",
    `const fs = require("fs");
    if (process.argv[2] === "help") process.exit(1);
    const file = process.env.COPILOT_HOME + "/config.json";
    fs.writeFileSync(__dirname + "/vu.json", fs.existsSync(file) ? fs.readFileSync(file) : "null");
    console.log(JSON.stringify({ type: "assistant.message", data: { content: "Fait" } }));`,
  );
  const ai = assistant({ ...base, find });
  const seen = async () => {
    await ai.aiRun({ ...request, engine: "copilot:" });
    return JSON.parse(fs.readFileSync(path.join(dir, "vu.json"), "utf8"));
  };
  assert.equal(await seen(), null);
  const file = path.join(home, "config.json");
  fs.writeFileSync(
    file,
    "// Géré par Copilot\n" +
      JSON.stringify({ ...account, trustedFolders: ["/secret"], hooks: {} }),
  );
  assert.deepEqual(await seen(), account);
  fs.writeFileSync(file, "illisible");
  assert.equal(await seen(), null);
});

test("IA · arrêt rapide même si l’outil laisse un processus ouvert", { skip: process.platform === "win32" && "IA pas encore disponible sur Windows" }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "plume-lanceur-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "copilot");
  fs.writeFileSync(
    file,
    `#!/bin/sh
[ "$1" = help ] && exit 0
sleep 8 &
echo '{"type":"assistant.message_delta","data":{"deltaContent":"x"}}'
wait
`,
    { mode: 0o755 },
  );
  let stopped;
  const ai = assistant({
    ...base,
    find: (name) => (name === "copilot" ? file : undefined),
    progress: () => {
      stopped ||= Date.now();
      ai.aiStop();
    },
  });
  await assert.rejects(ai.aiRun({ ...request, engine: "copilot:" }), /arrêtée/);
  assert(Date.now() - stopped < 5000);
});

test("IA · flux Ollama découpé, réponse coupée et contexte suffisant", async (t) => {
  let options;
  const ollama = await fakeOllama(t, async (body, res) => {
    options = body;
    const bytes = Buffer.from(
      JSON.stringify({ message: { content: "Été" } }) +
        "\n" +
        JSON.stringify({ message: { content: " fini" } }) +
        "\n" +
        JSON.stringify({ done: true, done_reason: "length" }),
    );
    for (const byte of bytes) res.write(Buffer.from([byte]));
    res.end();
  });
  const ai = assistant({ ...base, ollama });
  const result = await ai.aiRun({
    ...request,
    engine: "ollama:petit:8b",
    text: "mot ".repeat(6000),
  });
  assert.deepEqual(result, {
    text: "Été fini",
    cut: true,
    model: "petit:8b",
  });
  assert.equal(options.think, false);
  assert(options.options.num_ctx > 16000);
});

test("IA · nettoyage, consignes et différences", () => {
  assert.equal(clean("```markdown\n# A\n```"), "# A");
  assert.equal(clean("```js\na\n```"), "```js\na\n```");
  assert.equal(clean("<think>hum</think>\nOui"), "Oui");
  const text = prompt({ ...request, action: "ask", instruction: "Traduis" });
  assert.match(text, /Demande : Traduis/);
  assert.match(text, /<(note-[a-f0-9]{8})>\nbonjour\n<\/\1>/);
  const parts = assistant(base).aiDiff({
    before: "un chat noir",
    after: "un chien noir",
  });
  assert(parts.some((p) => p.added && p.value === "chien"));
});

test("IA · question au carnet, cadenas écartés en ligne et sources numérotées", { skip: process.platform === "win32" && "IA pas encore disponible sur Windows" }, async (t) => {
  let sent = "";
  const ollama = await fakeOllama(t, (body, res) => {
    sent = body.messages[1].content;
    res.end(
      JSON.stringify({ message: { content: "Oui [1, 2]." }, done: true }) + "\n",
    );
  });
  const { dir, find } = fakeTool(
    t,
    "claude",
    `const fs = require("fs"); fs.writeFileSync(__dirname + "/vu", fs.readFileSync(0, "utf8"));
    console.log(JSON.stringify({ type: "result", result: "Non [1]" }));`,
  );
  const notes = () => [
    { id: "a.md", body: "# Vélo\n\nChaîne à graisser", private: false },
    { id: "b.md", body: "# Code du vélo\n\n4321", private: true },
    { id: "vide.md", body: "", private: false },
  ];
  const question = {
    ...request,
    action: "notebook",
    text: "",
    instruction: "Que sais-je du vélo ?",
    source: "",
  };
  const ai = assistant({ ...base, ollama, find, notes });
  const online = await ai.aiRun({ ...question, engine: "claude:" });
  const seen = fs.readFileSync(path.join(dir, "vu"), "utf8");
  assert.match(seen, /Note \[1\] : Vélo/);
  assert(!seen.includes("4321") && !seen.includes("Code du vélo"));
  assert.deepEqual(online.sources, [{ id: "a.md", title: "Vélo" }]);
  assert.deepEqual([online.skipped, online.private], [1, false]);

  const local = await ai.aiRun({ ...question, engine: "ollama:petit:8b" });
  assert.match(sent, /4321/);
  assert.equal(local.text, "Oui [1][2].");
  assert.deepEqual([local.skipped, local.private], [0, true]);
  const locked = assistant({
    ...base,
    ollama,
    find,
    notes: () => notes().slice(1),
  });
  await assert.rejects(
    locked.aiRun({ ...question, engine: "claude:" }),
    /ont un cadenas/,
  );
});

test("IA · Apple Intelligence : local, limité et jamais trompeur", async () => {
  const asked = [];
  let reply = { text: "Bonjour.", cut: false };
  const ai = assistant({
    ...base,
    isPrivate: () => true,
    settings: () => ({ ...require("../build/settings").defaults, online: false }),
    notes: () => [{ id: "a.md", body: "# Code\n\nLe code est 7731", private: true }],
    ollama: "http://127.0.0.1:9",
    apple: {
      ready: async () => true,
      write: async (arg) => (asked.push(arg), reply),
    },
  });
  assert.deepEqual(await ai.aiEngines(), [
    { id: "apple", label: "Apple", host: "", models: [{ id: "apple:", label: "Apple Intelligence", local: true }] },
  ]);
  const req = { ...request, engine: "apple:" };
  // Works on a locked note with online models turned off.
  const done = await ai.aiRun(req);
  assert.deepEqual([done.text, done.cut, done.model], ["Bonjour.", false, "Apple Intelligence"]);
  assert.match(asked[0].prompt, /Texte :\n\nbonjour$/);
  assert(!/<note-/.test(asked[0].prompt));
  assert.equal(asked[0].most, undefined);
  const answer = await ai.aiRun({ ...req, action: "notebook", text: "", instruction: "Quel code ?" });
  assert.equal(answer.private, true);
  assert.match(asked[1].prompt, /7731/);
  await assert.rejects(ai.aiRun({ ...req, action: "check" }), /pas assez fiable/);
  await assert.rejects(ai.aiRun({ ...req, text: "mot ".repeat(1600) }), /trop long/);
  assert.equal(asked.length, 2);
  // An answer stopped at its limit is reported.
  reply = { text: "mot ".repeat(400) + "et", cut: false };
  assert.equal((await ai.aiRun({ ...req, action: "summary" })).cut, true);
  reply = { text: "**Vélo de ville**\n\n#Vélo #ville #vélo-pliant", cut: false };
  assert.equal(
    (await ai.aiRun({ ...req, action: "label" })).text,
    "Titre : Vélo de ville\nÉtiquettes : #Vélo #ville #vélo-pliant",
  );
  const off = assistant({ ...base, ollama: "http://127.0.0.1:9" });
  assert.deepEqual(await off.aiEngines(), []);
  await assert.rejects(off.aiRun(req), /plus disponible/);
});
test("IA · dialogue avec l’outil d’Apple Intelligence", { skip: process.platform === "win32" && "IA pas encore disponible sur Windows" }, async (t) => {
  const { hasAppleModel, writeWithApple } = require("../build/helper");
  const script = (body) => fakeTool(t, "outil", body).find("outil");
  const line = (x) => "console.log(" + JSON.stringify(JSON.stringify(x)) + ");";
  const go = (tool, signal = new AbortController().signal) => {
    let live = "";
    return writeWithApple({ system: "s", prompt: "p", warmth: 0.1 }, signal, (x) => (live += x), tool).then((r) => ({ ...r, live }));
  };
  const mac = process.platform === "darwin";
  assert.equal(await hasAppleModel(script(line({ state: "ready" }))), mac);
  for (const state of ["off", "loading", "device", "macos"])
    assert.equal(await hasAppleModel(script(line({ state }))), false);
  assert.equal(await hasAppleModel(script("process.exit(1)")), false);
  assert.equal(await hasAppleModel("/absent"), false);
  assert.deepEqual(
    await go(script(line({ text: "Bon" }) + line({ text: "jour" }) + line({ done: "stop", all: "Bonjour" }))),
    { text: "Bonjour", cut: false, live: "Bonjour" },
  );
  assert.equal((await go(script(line({ done: "length", all: "Bon" })))).cut, true);
  await assert.rejects(go(script(line({ error: "long" }))), /trop long/);
  await assert.rejects(go(script(line({ text: "Bon" }) + line({ error: "refused" }))), /refusé/);
  await assert.rejects(go(script("")), /interrompue/);
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 200);
  await assert.rejects(go(script("setTimeout(() => {}, 20000)"), stop.signal), /abort/i);
});
