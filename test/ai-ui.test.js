const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { JSDOM } = require("jsdom");
const { defaults } = require("../build/settings");
const { Vault } = require("../build/vault");

test("assistant IA : relecture, sélection, insertion, étiquettes et notes locales", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "plume-ai-ui-"));
  const v = new Vault(root);
  const dom = new JSDOM(fs.readFileSync("index.html", "utf8"), {
    url: "https://localhost",
    runScripts: "outside-only",
  });
  t.after(() => {
    dom.window.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const w = dom.window,
    $ = (s) => w.document.querySelector(s);
  let answer = "",
    asked,
    chunk,
    gate;
  w.plume = {
    list: () => v.list(),
    organize: (arg) => v.organize(arg),
    save: async (n) => v.save(n),
    remove: async (n) => v.remove(n),
    onClose() {},
    settings: async () => ({ ...defaults, helper: false, tools: [] }),
    related: async () => [],
    aiPreview: async () => ({ local: true, masked: [] }),
    onAI: (fn) => (chunk = fn),
    aiEngines: async () => [
      {
        id: "claude",
        label: "Claude",
        host: "Anthropic",
        models: [
          { id: "claude:", label: "Par défaut", local: false },
          { id: "claude:haiku", label: "Haiku", local: false },
        ],
      },
      {
        id: "ollama",
        label: "Ollama",
        host: "Ollama Cloud",
        models: [
          { id: "ollama:petit", label: "petit", local: true },
          { id: "ollama:loin", label: "loin", local: false },
        ],
      },
    ],
    aiRun: async (req) => {
      asked = req;
      chunk({ run: req.run, text: "début" });
      chunk({ run: req.run - 1, text: "ANCIEN" });
      await gate;
      if (answer instanceof Error) throw answer;
      return { text: answer, cut: false };
    },
    aiStop() {},
    aiDiff: async () => [
      { value: "a", removed: true, added: false },
      { value: "b", removed: false, added: true },
    ],
  };
  w.confirm = () => true;
  w.Range.prototype.getBoundingClientRect = () => new w.DOMRect();
  w.Range.prototype.getClientRects = () => [];
  w.focus = () => {};
  for (const s of w.document.scripts)
    w.eval(fs.readFileSync(s.getAttribute("src"), "utf8"));
  const cm = $(".CodeMirror").CodeMirror;
  const wait = () => new Promise((r) => setTimeout(r, 25));
  const act = async (name) => {
    $('[data-ai="' + name + '"]').click();
    await wait();
  };
  await wait();
  $("#start").click();
  await wait();
  $("#title").value = "Titre";
  cm.replaceRange("un deu trois\n\nfin", { line: 0, ch: 0 }, undefined, "+input");
  $("#aiOpen").click();
  await wait();
  assert.equal($("#ai").hidden, false);
  assert.match($("#aiWhere").textContent, /Anthropic/);
  assert.match($("#aiScope").textContent, /Toute la note · 4 mots/);

  // The tool comes first, then its models. Each tool remembers its own.
  const pick = (id, value) => {
    $(id).value = value;
    $(id).dispatchEvent(new w.Event("change"));
  };
  const models = () => [...$("#aiEngine").options].map((o) => o.text);
  assert.deepEqual(models(), ["Par défaut", "Haiku"]);
  pick("#aiEngine", "claude:haiku");
  pick("#aiProvider", "ollama");
  assert.deepEqual(models(), ["petit · sur ce Mac", "loin · en ligne"]);
  assert.match($("#aiWhere").textContent, /reste sur ce Mac/);
  pick("#aiEngine", "ollama:loin");
  assert.match($("#aiWhere").textContent, /Ollama Cloud/);
  pick("#aiProvider", "claude");
  assert.equal($("#aiEngine").value, "claude:haiku");

  // Nothing is written before an explicit click, and undo restores the text.
  answer = "# Titre\n\nun deux trois\n\nfin";
  await act("review");
  assert.equal(asked.title, "Titre");
  assert.equal($("#aiDiff").open, true);
  assert.equal(cm.getValue(), "un deu trois\n\nfin");
  $("#aiReplace").click();
  assert.equal(cm.getValue(), "un deux trois\n\nfin");
  cm.execCommand("undo");
  assert.equal(cm.getValue(), "un deu trois\n\nfin");

  // Only the selection is sent and replaced.
  cm.setSelection({ line: 0, ch: 3 }, { line: 0, ch: 6 });
  answer = "deux";
  await act("review");
  assert.equal(asked.text, "deu");
  $("#aiReplace").click();
  assert.equal(cm.getValue(), "un deux trois\n\nfin");

  // Text typed while waiting is never overwritten.
  cm.setCursor(0, 0);
  let open;
  gate = new Promise((r) => (open = r));
  answer = "perdu";
  await act("enrich");
  assert.equal($("#aiOutput").textContent, "début");
  assert.equal($("#aiStop").hidden, false);
  cm.replaceRange("!", { line: 0, ch: 0 }, undefined, "+input");
  open();
  gate = undefined;
  await wait();
  $("#aiReplace").click();
  assert.match($("#aiState").textContent, /a changé/);
  assert.equal(cm.getValue(), "!un deux trois\n\nfin");

  answer = "- résumé";
  await act("summary");
  $("#aiInsert").click();
  assert.equal(cm.getValue(), "!un deux trois\n\nfin\n\n- résumé");

  answer = "Titre : **Compter**\nÉtiquettes : #Nombre #été";
  cm.setCursor(0, 0);
  await act("label");
  $("#aiReplace").click();
  assert.equal($("#title").value, "Compter");
  assert(cm.getValue().endsWith("- résumé\n\n#nombre #été"));

  answer = Error("Error invoking remote method 'aiRun': Error: Panne");
  await act("summary");
  assert.equal($("#aiState").textContent, "Panne");
  assert.equal($("#aiApply").hidden, true);

  $("#aiAsk").value = "Les ponts";
  $("#aiAsk").dispatchEvent(new w.Event("input"));
  answer = "# Les ponts\n\nTexte";
  await act("write");
  assert.equal(asked.text, "");
  assert.equal($("#aiReplace").hidden, true);
  $("#aiNew").click();
  await wait();
  assert.equal($("#title").value, "Les ponts");
  assert.equal(v.list().notes.length, 2);

  // A private note only accepts a local engine, and so does what it produces.
  $("#privacy").click();
  await wait();
  assert.equal($("#aiEngine").value, "ollama:petit");
  assert.equal($("#aiProvider").value, "ollama");
  assert.equal($("#aiProvider").options[0].disabled, true);
  assert.equal($("#aiEngine").options[1].disabled, true);
  assert.match($("#aiWhere").textContent, /reste sur ce Mac/);
  answer = "Court";
  await act("summary");
  assert.equal(asked.engine, "ollama:petit");
  $("#aiNew").click();
  await wait();
  assert.equal(v.list().notes.length, 3);
  assert.equal(v.list().localOnly.length, 2);

  // ⌘ ⌫ deletes the note, except while writing or when declined.
  const erase = async (options = {}) => {
    w.document.activeElement.dispatchEvent(
      new w.KeyboardEvent("keydown", {
        key: "Backspace",
        metaKey: true,
        bubbles: true,
        cancelable: true,
        ...options,
      }),
    );
    await wait();
    return v.list().notes.length;
  };
  $("#title").focus();
  assert.equal(await erase(), 3);
  cm.focus();
  assert.equal(await erase(), 3);
  w.document.activeElement.blur();
  assert.equal(await erase({ metaKey: false }), 3);
  assert.equal(await erase({ repeat: true }), 3);
  w.confirm = () => false;
  assert.equal(await erase(), 3);
  w.confirm = () => true;
  assert.equal(await erase(), 2);
});
