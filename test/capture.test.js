const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { JSDOM } = require("jsdom");
const { Vault } = require("../build/vault");
const { captures, store, faithful } = require("../build/journal");
const { editorOffer } = require("../build/capture");
const { tidyCapture } = require("../build/ai");
const { defaults } = require("../build/settings");

const wait = (ms = 40) => new Promise((r) => setTimeout(r, ms));
const noon = new Date(2026, 9, 6, 14, 32).getTime();
const note = (text, more = {}) => ({
  text,
  spoken: false,
  locked: false,
  to: "day",
  date: noon,
  ...more,
});
function vault(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "plume-capture-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return new Vault(root);
}

test("note du jour : créée, complétée, retrouvée après déplacement", (t) => {
  const v = vault(t);
  const first = store(v, note("Rappeler le traiteur"));
  assert.equal(first.id, "Journal/2026-10-06.md");
  assert.equal(first.body, "# Mardi 6 octobre 2026\n\n**14:32** Rappeler le traiteur\n");
  v.organize({ action: "create", target: "Perso" });
  v.organize({ action: "move", source: first.id, target: "Perso", rev: first.rev });
  const next = store(v, note("- pain\n- lait"));
  assert.equal(next.id, "Perso/2026-10-06.md");
  assert.match(next.body, /traiteur\n\n\*\*14:32\*\*\n\n- pain\n- lait\n$/);
  assert.equal(v.list().notes.length, 1);
  assert.equal(store(v, note("Demain", { date: noon + 864e5 })).id, "Journal/2026-10-07.md");
});
test("une capture à cadenas ne rejoint jamais une note synchronisée", (t) => {
  const v = vault(t);
  const shared = store(v, note("public"));
  const secret = store(v, note("secret", { locked: true }));
  assert.notEqual(secret.id, shared.id);
  assert(v.paused(secret.id));
  assert(!v.paused(shared.id));
  assert(!v.read(shared.id).body.includes("secret"));
  assert.equal(store(v, note("secret 2", { locked: true })).id, secret.id);
  assert.equal(store(v, note("public 2")).id, shared.id);
  // Lock opened by hand: the next secret starts another note.
  v.organize({ action: "privacy", source: secret.id, localOnly: false });
  const third = store(v, note("secret 3", { locked: true }));
  assert.notEqual(third.id, secret.id);
  assert(v.paused(third.id));
  assert(v.paused(store(v, note("Idée", { locked: true, to: "note" })).id));
});
test("nouvelle note : la première ligne sert de titre", (t) => {
  const v = vault(t);
  assert.equal(store(v, note("Courses\npain", { to: "note" })).body, "# Courses\n\npain\n");
  const long = "mot ".repeat(40).trim();
  const { body } = store(v, note(long, { to: "note" }));
  assert.match(body, /^# (mot ){10,}mot…\n\n/);
  assert(body.includes(long));
});
test("file sur disque : rien ne se perd si le nettoyage ou l’enregistrement échoue", async (t) => {
  const v = vault(t),
    file = path.join(v.root, "captures.json"),
    done = [];
  let broken = true;
  const make = (more = {}) =>
    captures({
      vault: v,
      clean: async () => {
        // Already safe while the model is at work.
        assert(fs.readFileSync(file, "utf8").includes("euh"));
        throw Error("modèle absent");
      },
      offer: async () => {
        if (broken) throw Error("panne");
        return false;
      },
      done: (r) => done.push(r),
      ...more,
    });
  store(v, note("début"));
  await make().add(note("euh bonjour", { spoken: true }));
  assert.match(done[0].error, /panne/);
  assert(fs.existsSync(file));
  broken = false;
  // A new session files what was left.
  await make().run();
  assert(!fs.existsSync(file));
  assert.match(v.read("Journal/2026-10-06.md").body, /début[^]*euh bonjour/);
  fs.writeFileSync(file, "{abîmé");
  await make({ clean: async (x) => x }).add(note("suite"));
  assert(fs.readdirSync(v.root).some((n) => n.startsWith("captures.json.abime-")));
  assert.match(v.read("Journal/2026-10-06.md").body, /suite/);
  // Several at once: each one is filed once, in order.
  const list = make({ clean: async (x) => (await wait(5), x) });
  await Promise.all(["un", "deux", "trois"].map((x) => list.add(note(x, { spoken: true }))));
  assert.match(v.read("Journal/2026-10-06.md").body, /un\n[^]*deux\n[^]*trois\n$/);
  assert.equal(v.read("Journal/2026-10-06.md").body.match(/deux/g).length, 1);
});
test("nettoyage : gardé seulement s’il est fidèle", async () => {
  const raw = "euh rappeler le traiteur avant vendredi 15";
  assert(faithful(raw, "Rappeler le traiteur avant vendredi 15."));
  assert(!faithful(raw, "Rappeler le traiteur avant vendredi 16."));
  assert(!faithful(raw, "Bien sûr, voici une liste de traiteurs."));
  const model = (text, cut = false, ready = true) => ({
    ready: async () => ready,
    write: async () => ({ text, cut }),
  });
  const good = "Rappeler le traiteur avant vendredi 15.";
  assert.equal(await tidyCapture(raw, model(good)), good);
  assert.equal(await tidyCapture(raw, model(good, true)), raw);
  assert.equal(await tidyCapture(raw, model(good, false, false)), raw);
  assert.equal(await tidyCapture(raw, model("Je ne peux pas.")), raw);
});
test("éditeur : une capture n’est jamais ajoutée des deux côtés", async () => {
  let sent;
  const make = (send = (o) => ((sent = o), true)) => editorOffer(send, 30);
  let e = make();
  let result = e.offer("a.md", "x");
  assert.equal(e.answer({ token: "autre", step: "claim" }), false);
  assert.equal(e.answer({ token: sent.token, step: "claim" }), true);
  await wait(60);
  assert.equal(e.answer({ token: sent.token, step: "done" }), true);
  assert.equal(await result, true);
  // Too late: the disk already has it, so the editor is refused.
  result = e.offer("a.md", "x");
  assert.equal(await result, false);
  assert.equal(e.answer({ token: sent.token, step: "claim" }), false);
  result = e.offer("a.md", "x");
  e.answer({ token: sent.token, step: "skip" });
  assert.equal(await result, false);
  result = e.offer("a.md", "x");
  e.answer({ token: sent.token, step: "claim" });
  e.answer({ token: sent.token, step: "failed" });
  await assert.rejects(result);
  assert.equal(await make(() => false).offer("a.md", "x"), false);
});
test("note ouverte et en cours de frappe : le texte et la capture sont gardés", async (t) => {
  const v = vault(t);
  const day = store(v, note("début"));
  const dom = new JSDOM(fs.readFileSync("index.html", "utf8"), {
    url: "https://localhost",
    runScripts: "outside-only",
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  let offered, captured;
  const editor = editorOffer((o) => (offered(o), true));
  w.plume = {
    list: async () => v.list(),
    save: async (n) => v.save(n),
    onClose() {},
    onCaptureOffer: (fn) => (offered = fn),
    onCaptured: (fn) => (captured = fn),
    captureAnswer: async (arg) => editor.answer(arg),
    settings: async () => ({ ...defaults, helper: false, tools: [] }),
    related: async () => [],
    aiPreview: async () => ({ local: true, masked: [] }),
  };
  w.Range.prototype.getBoundingClientRect = () => new w.DOMRect();
  w.Range.prototype.getClientRects = () => [];
  w.focus = () => {};
  for (const s of w.document.scripts) w.eval(fs.readFileSync(s.getAttribute("src"), "utf8"));
  await wait();
  const inbox = captures({
    vault: v,
    clean: async (x) => x,
    offer: editor.offer,
    done: (r) => captured(r),
  });
  const cm = w.document.querySelector(".CodeMirror").CodeMirror;
  cm.replaceRange("Frappe. ", { line: 0, ch: 0 });
  await inbox.add(note("capture"));
  await wait();
  assert.equal(
    v.read(day.id).body,
    "# Mardi 6 octobre 2026\n\nFrappe. **14:32** début\n\n**14:32** capture\n",
  );
  assert.equal(cm.getCursor().line, 0);
  cm.replaceRange("Suite. ", { line: 0, ch: 0 });
  await wait(450);
  assert.match(v.read(day.id).body, /Suite\. Frappe[^]*capture/);
  assert.equal(v.list().notes.length, 1);
  // Another note goes to the disk and shows up in the list.
  await inbox.add(note("Ailleurs", { to: "note" }));
  await wait();
  assert.match(w.document.querySelector("nav").textContent, /Ailleurs/);
});
test("barre : saisie, dictée, cadenas, annulation", async (t) => {
  const dom = new JSDOM(fs.readFileSync("capture.html", "utf8"), {
    url: "https://localhost",
    runScripts: "outside-only",
  });
  t.after(() => dom.window.close());
  const w = dom.window,
    $ = (id) => w.document.getElementById(id),
    saved = [],
    on = {};
  let hidden = 0,
    stopped = 0,
    fail = false;
  w.capture = {
    state: async () => ({ to: "day", dictation: true, key: "⌃ ⌥ Espace" }),
    save: async (c) => {
      if (fail) throw Error("Error invoking remote method 'capture:save': Error: disque plein");
      saved.push({ ...c });
    },
    transcribe: async () => "rappeler le traiteur",
    hide: () => hidden++,
    height() {},
    onShow: (fn) => (on.show = fn),
    onAgain: (fn) => (on.again = fn),
    onBlur: (fn) => (on.blur = fn),
  };
  for (const s of w.document.scripts) w.eval(fs.readFileSync(s.getAttribute("src"), "utf8"));
  w.recordVoice = async () => () => (stopped++, new Uint8Array(1));
  const press = (key, more) =>
    $("text").dispatchEvent(new w.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more }));
  await on.show();
  $("text").value = "Une idée";
  press("Enter", { shiftKey: true });
  assert.equal(saved.length, 0);
  $("lock").click();
  press("Enter");
  await wait(5);
  assert.deepEqual(saved.pop(), { text: "Une idée", spoken: false, locked: true, to: "day" });
  assert.equal($("text").value, "");
  assert.equal($("lock").getAttribute("aria-pressed"), "false");
  // Shortcut twice, then Enter: spoken, transcribed, saved.
  on.again();
  await wait(5);
  assert.equal(w.document.body.dataset.step, "recording");
  on.blur();
  assert.equal(hidden, 0);
  press("Enter");
  await wait(5);
  assert.equal(stopped, 1);
  assert.deepEqual(saved.pop(), { text: "rappeler le traiteur", spoken: true, locked: false, to: "day" });
  // Corrected by hand: no longer touched by the model.
  on.again();
  await wait(5);
  on.again();
  await wait(5);
  $("text").value += " demain";
  fail = true;
  press("Enter");
  await wait(5);
  assert.match($("hint").textContent, /^disque plein/);
  assert.equal($("text").value, "rappeler le traiteur demain");
  fail = false;
  press("Enter");
  await wait(5);
  assert.equal(saved.pop().spoken, false);
  // Escape stops the microphone and forgets.
  on.again();
  await wait(5);
  press("Escape");
  assert.equal(stopped, 3);
  assert.equal(hidden, 1);
  assert.equal(saved.length, 0);
  $("text").value = "en cours";
  on.blur();
  assert.equal($("text").value, "en cours");
  assert.equal(hidden, 2);
});
