const { JSDOM } = require("jsdom"),
  fs = require("fs"),
  assert = require("node:assert/strict");
const { Vault } = require("../build/vault"),
  v = new Vault(fs.mkdtempSync(require("path").join(require("os").tmpdir(), "plume-ui-")));
const dom = new JSDOM(fs.readFileSync("index.html", "utf8"), {
  url: "https://localhost",
  runScripts: "outside-only",
});
const w = dom.window,
  $ = (s) => w.document.querySelector(s);
w.plume = {
  list: () => v.list(),
  organize: (arg) => v.organize(arg),
  save: (n) => v.save(n),
  remove: (n) => v.remove(n),
  onClose: () => {},
  settings: async () => ({
    ...require("../build/settings").defaults,
    helper: false,
    tools: [],
  }),
  related: async () => [],
};
w.confirm = () => true;
w.HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
w.HTMLDialogElement.prototype.close = function () {
  this.open = false;
};
w.Range.prototype.getBoundingClientRect = () => new w.DOMRect();
w.Range.prototype.getClientRects = () => [];
w.focus = () => {};
for (const s of w.document.scripts)
  w.eval(fs.readFileSync(s.getAttribute("src"), "utf8"));
const cm = $(".CodeMirror").CodeMirror;
const typeBody = (value) =>
  cm.replaceRange(
    value,
    { line: 0, ch: 0 },
    cm.posFromIndex(cm.getValue().length),
    "+input",
  );
const wait = () => new Promise((r) => setTimeout(r, 20));
(async () => {
  await wait();
  $("#start").click();
  await wait();
  typeBody("# Café\n\n**Hello** <script>alert(1)</script>");
  assert(cm.getLineTokens(0).some((t) => t.type?.includes("header-1")));
  assert(
    cm
      .getLineTokens(2)
      .some((t) => t.string === "Hello" && t.type.includes("strong")),
  );

  $("#preview").click();
  assert.equal($("article strong").textContent, "Hello");
  assert(!$("article script"));
  $("#create").click();
  await wait();
  assert.equal(v.list().notes.length, 2);
  $("#query").value = "café";
  $("#query").dispatchEvent(new w.Event("input"));
  assert.equal($("#count").textContent, "1");
  $("nav button").click();
  await wait();
  assert(cm.getValue().includes("Café"));
  $("#del").click();
  await wait();
  assert.equal(v.list().notes.length, 1);

  $("#query").value = "";
  $("#folders button").click();
  assert.equal($("#newFolder").hidden, false);
  $("#cancelFolder").click();
  assert.equal($("#newFolder").hidden, true);
  $("#addFolder").click();
  assert.equal(w.document.activeElement, $("#folderName"));
  $("#folderName").value = "Équipe";
  $('#newFolder button[type="submit"]').click();
  await wait();
  assert.deepEqual(v.list().folders, ["Équipe"]);
  assert.equal($("#newFolder").hidden, true);
  $("#folderLabel").click();
  $("#folderName").value = "Équipe";
  $("#newFolder").requestSubmit();
  await wait();
  assert.match($("#folderError").textContent, /existe déjà/);
  assert.equal($("#newFolder").hidden, false);
  $("#cancelFolder").click();
  $('button[title="Créer un sous-dossier"]').click();
  $("#folderName").value = "Projet";
  $('#newFolder button[type="submit"]').click();
  await wait();
  $("#create").click();
  await wait();
  $("#title").value = "Premier titre";
  $("#title").dispatchEvent(new w.Event("input"));
  typeBody("Une idée #Été #été\n`#exemple`");

  $("#star").click();
  await wait();
  const n = v.list().notes.find((n) => n.id.startsWith("Équipe/Projet/"));
  assert.equal(n.body, "# Premier titre\n\nUne idée #Été #été\n`#exemple`");
  assert.equal(w.document.querySelectorAll("#tags button").length, 1);
  assert.equal($("#tags button span").textContent, "été");
  assert.equal(v.list().favorites.length, 1);
  cm.replaceRange(" !", cm.posFromIndex(cm.getValue().length));

  $("nav button").ondragstart({ dataTransfer: { setData() {} } });
  $('#views button[title="Sans dossier"]').ondrop({ preventDefault() {} });
  await wait();
  assert.equal(
    v.list().notes.find((x) => x.body.endsWith(" !")).id,
    n.id.split("/").pop(),
  );
  $('#views button[title="Favoris"]').click();
  await wait();
  assert.equal($("#count").textContent, "1");
  $("#move").click();
  $("#destination").value = "Équipe";
  $("#apply").click();
  await wait();
  assert.equal($("#crumb").textContent, "Équipe");
  $("#theme").click();
  assert(w.document.body.classList.contains("dark"));
  $("#focus").click();
  assert(w.document.body.classList.contains("focus"));
  w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape" }));
  assert(!w.document.body.classList.contains("focus"));
  assert.equal($("#alert").textContent, "");
  $("#create").click();
  await wait();
  assert.equal(cm.historySize().undo, 0);
  typeBody("- [ ] À faire");
  assert(cm.getLineTokens(0).some((t) => t.type?.includes("formatting-task")));
  const coordinates = cm.coordsChar;
  cm.coordsChar = () => ({ line: 0, ch: 2 });
  const checkbox = w.document.createElement("span");
  checkbox.className = "cm-formatting-task";
  const clickTask = () =>
    w.CodeMirror.signal(cm, "mousedown", cm, {
      button: 0,
      target: checkbox,
      preventDefault() {},
    });
  clickTask();
  assert.equal(cm.getValue(), "- [x] À faire");
  clickTask();
  assert.equal(cm.getValue(), "- [ ] À faire");
  cm.coordsChar = coordinates;
  cm.setCursor(0, 13);
  cm.execCommand("newlineAndIndentContinueMarkdownList");
  assert.equal(cm.getValue(), "- [ ] À faire\n- [ ] ");
  cm.setSelection({ line: 0, ch: 6 }, { line: 0, ch: 13 });
  $('[data-md="**"]').click();
  assert.equal(cm.getValue(), "- [ ] **À faire**\n- [ ] ");
  $("#create").click();
  await wait();
  assert(
    v.list().notes.some((n) => n.body.endsWith("- [ ] **À faire**\n- [ ] ")),
  );
  const keys = cm.getOption("extraKeys");
  typeBody("Texte");
  cm.setCursor(0, 5);
  keys.Tab(cm);
  assert.equal(cm.getValue(), "Texte  ");
  typeBody("- un");
  cm.setCursor(0, 4);
  keys.Tab(cm);
  assert.equal(cm.getValue(), "  - un");
  typeBody("- un\n- deux");
  cm.execCommand("selectAll");
  keys.Tab(cm);
  assert.equal(cm.getValue(), "  - un\n  - deux");
  cm.execCommand(keys["Shift-Tab"]);
  assert.equal(cm.getValue(), "- un\n- deux");
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  w.plume.addImage = async (bytes) => v.images.add(bytes);
  w.plume.imageURL = async (name) => v.images.url(name);
  let printed;
  w.plume.choosePDF = async () => "ticket";
  w.plume.pdf = async (id) => {
    assert.equal(id, "ticket");
    printed = $("#printNote").innerHTML;
    return true;
  };
  typeBody("**texte** ![externe](https://example.org/a.png)");
  cm.setCursor(0, cm.getLine(0).length);
  const paste = new w.Event("paste", { cancelable: true, bubbles: true });
  paste.clipboardData = {
    files: [
      {
        type: "image/png",
        name: "Démo.png",
        size: png.length,
        arrayBuffer: async () => png,
      },
    ],
  };
  $("#body").dispatchEvent(paste);
  assert(paste.defaultPrevented);
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert(cm.getLineHandle(2).widgets?.length);
  assert.match(cm.getValue(), /!\[Démo\]\(\/Notes\/\.plume-images\//);
  $("#preview").click();
  await wait();
  assert.equal(w.document.querySelectorAll("article img").length, 1);
  assert.equal(
    $("article img").src,
    "data:image/png;base64," + png.toString("base64"),
  );
  $("#pdf").click();
  await wait();
  assert.match(printed, /<strong>texte<\/strong>/);
  assert.match(printed, /data:image\/png;base64/);
  assert(!printed.includes("example.org"));
  assert.equal($("#printNote").innerHTML, "");
  const previousURL = w.plume.imageURL;
  w.plume.imageURL = async () => {
    throw Error("absente");
  };
  $("#pdf").click();
  await wait();
  assert.match(printed, /Image indisponible/);
  assert.equal($("#pdf").disabled, false);
  w.plume.imageURL = previousURL;
  w.plume.choosePDF = async () => null;
  printed = null;
  $("#pdf").click();
  await wait();
  assert.equal(printed, null);
  assert.equal($("#pdf").disabled, false);
  w.plume.choosePDF = async () => {
    throw Error("fenêtre indisponible");
  };
  $("#pdf").click();
  await wait();
  assert.match($("#alert").textContent, /fenêtre indisponible/);
  assert.equal($("#pdfLabel").textContent, "PDF");
  assert(!$("#pdf").hasAttribute("aria-busy"));
  let finishChoice,
    clicks = 0;
  w.plume.choosePDF = () =>
    new Promise((resolve) => {
      finishChoice = resolve;
      clicks++;
    });
  $("#pdf").click();
  $("#pdf").click();
  assert.equal(clicks, 1);
  assert.equal($("#pdfLabel").textContent, "Choix…");
  assert.equal($("#pdf").disabled, false);
  finishChoice(null);
  await wait();
  assert.equal($("#pdfLabel").textContent, "PDF");
  assert(!$("#pdf").hasAttribute("aria-busy"));
  // Only test against an isolated vault, never the user's repository.
  const source = "https://example.org/article";
  const sources = require("../build/sources");
  w.plume.importNotes = (batch) => v.importNotes(batch);
  w.plume.compareSource = sources.compare;
  let paragraph = "Premier contenu en **Markdown**.";
  w.plume.fetchSource = async (url) => ({
    url,
    base: url,
    text: "# Mon article\n\n" + paragraph,
  });
  const count = v.list().notes.length;
  $("#openImport").click();
  $("#importURL").value = source;
  $("#inspectURL").click();
  await wait();
  assert.equal($("#importTitle").value, "Mon article");
  assert.equal($("#importPreview strong").textContent, "Markdown");
  assert.equal(v.list().notes.length, count);
  $("#importTags").value = "veille";
  $("#importDest").value = "Équipe";
  $("#doImport").click();
  await wait();
  assert.equal($("#importer").open, false, $("#importState").textContent);
  assert.equal($("#crumb").textContent, "Équipe");
  assert.match(cm.getValue(), /#veille/);
  assert(!cm.getValue().includes("plume-source"));
  assert.equal($("#noteSource").hidden, false);
  typeBody(cm.getValue() + "\nMes idées");
  paragraph = "Nouvelle version";
  $("#refreshSource").click();
  await wait();
  assert.equal(
    $("#doImport").textContent,
    "Actualiser",
    $("#importState").textContent,
  );
  assert($("#sourceDiff ins").textContent.includes("Nouvelle version"));
  $("#doImport").click();
  await wait();
  assert.match(cm.getValue(), /Nouvelle version[\s\S]*Mes idées/);
  assert.equal(v.list().notes.length, count + 1);
  typeBody("Modification locale\n" + cm.getValue());
  $("#refreshSource").click();
  await wait();
  assert.equal($("#doImport").textContent, "Créer une copie");
  $("#doImport").click();
  await wait();
  assert(v.list().notes.some((n) => n.body.includes("Modification locale")));
  assert.equal(v.list().notes.length, count + 2);
  const html =
    '<html><head><title>Le carnet</title></head><body><nav>À exclure</nav><main><h1>Le carnet</h1><p>Une page avec un <strong>mot</strong> important, une <a href="/page">référence</a> et une explication suffisamment précise pour cet exemple de lecture.</p><img src="/photo.png" alt="Photo"><script>alert(1)</script></main></body></html>';
  const article = w.webNote({
    text: html,
    html: true,
    url: source,
    base: source,
  });
  assert.match(article.body, /\*\*mot\*\*/);
  assert.match(article.body, /https:\/\/example.org\/page/);
  assert(!article.body.includes("exclure") && !article.body.includes("alert("));
  const { localPicker } = require("../build/local-picker");
  const path = require("node:path");
  const root = path.join(v.root, "Cours");
  fs.mkdirSync(path.join(root, "Été"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "Été", "Lisez.md"),
    "# Photos\n\n![Démo](../image.png)",
  );
  fs.writeFileSync(path.join(root, "image.png"), png);
  fs.writeFileSync(path.join(root, "exemple.txt"), "Une autre note.");
  fs.writeFileSync(path.join(root, ".secret.md"), "Ne pas importer");
  fs.symlinkSync(path.join(root, "exemple.txt"), path.join(root, "lien.md"));
  const dialogs = [];
  let selection = { canceled: true, filePaths: [] };
  const picker = localPicker(async (options) => {
    dialogs.push(options);
    return selection;
  });
  w.plume.pickImport = picker.pick;
  w.plume.importImage = async (key) => v.images.add(await picker.image(key));
  w.plume.clearImport = picker.clear;
  $("#openImport").click();
  $("#chooseFiles small").click();
  await wait();
  assert.deepEqual(dialogs[0].properties, ["openFile", "multiSelections"]);
  assert.equal($("#chooseFiles").disabled, false);
  assert.equal($("#importReview").hidden, true);
  selection = { canceled: false, filePaths: [path.join(root, "exemple.txt")] };
  $("#chooseFiles").click();
  await wait();
  assert.equal(
    $("#importTitle").value,
    "exemple",
    $("#importState").textContent,
  );
  assert.match($("#importPreview").textContent, /Une autre note/);
  $("#importCancel").click();
  $("#openImport").click();
  selection = { canceled: false, filePaths: [root] };
  $("#chooseDirectory").click();
  await wait();
  assert.deepEqual(dialogs[2].properties, ["openDirectory"]);
  await assert.rejects(picker.image("arbitrary"), /hors sélection/);
  assert.equal($("#importList").options.length, 2);
  $("#doImport").click();
  await wait();
  assert(
    v
      .list()
      .notes.some(
        (n) =>
          n.id.startsWith("Cours/Été/") &&
          n.body.includes("/Notes/.plume-images/"),
      ),
    $("#importState").textContent,
  );
  assert(
    v
      .list()
      .notes.some(
        (n) => n.id.startsWith("Cours/") && n.body.includes("Une autre note."),
      ),
  );
  $("#createLocal").click();
  await wait();
  assert.equal($("#privacy").getAttribute("aria-pressed"), "true");
  assert.match($("#saved").textContent, /Sur ce Mac/);
  $("#privacy").click();
  await wait();
  assert.equal($("#privacy").getAttribute("aria-pressed"), "false");
  $("#addFolder").click();
  $("#folderName").value = "Local";
  $("#folderLocal").checked = true;
  $("#newFolder").requestSubmit();
  await wait();
  $("#create").click();
  await wait();
  assert.equal($("#privacy").disabled, true);
  assert.equal($("#privacy").getAttribute("aria-pressed"), "true");
  $('#folders button[title="Local · Sur ce Mac"]')
    .parentElement.querySelector(
      'button[title="Réactiver la synchronisation GitHub"]',
    )
    .click();
  await wait();
  assert.equal($("#privacy").getAttribute("aria-pressed"), "false");
  $("#openImport").click();
  $("#importURL").value = source;
  $("#inspectURL").click();
  await wait();
  $("#importLocal").click();
  $("#doImport").click();
  await wait();
  assert.equal($("#privacy").getAttribute("aria-pressed"), "true");
  let choice,
    authorized = false;
  w.plume.githubLogin = async () => {
    authorized = true;
  };
  w.plume.githubList = async () =>
    authorized
      ? {
          login: "alice",
          repos: [
            { name: "alice/notes", id: 12 },
            { name: "alice/demo", id: 13 },
          ],
          more: false,
        }
      : { needsLogin: true };
  w.plume.sync = async (target) => {
    choice = target;
    return null;
  };
  $("#github").click();
  $("#account").click();
  await wait();
  assert(authorized);
  $("#repoFilter").value = "demo";
  $("#repoFilter").dispatchEvent(new w.Event("input"));
  assert.equal($("#repoList").children.length, 1);
  $("#repoList button").click();
  $("#connect").click();
  await wait();
  assert.equal(choice.name, "alice/demo");
  assert.equal(choice.id, 13);
  $("#github").click();
  $("#account").click();
  await wait();
  $("#newRepo").click();
  $("#repoName").value = "carnet-perso";
  $("#connect").click();
  await wait();
  assert.equal(choice.name, "carnet-perso");
  assert.equal(choice.create, true);
  $("#createLocal").click();
  await wait();
  typeBody("| Projet | Avis |\n| --- | --- |\n| Plume | Test |");
  await new Promise((resolve) => setTimeout(resolve, 300));
  const widget = cm.getLineHandle(0).widgets[0].node;
  widget.querySelector("td:last-child").click();
  const cell = widget.querySelector("textarea");
  cell.value = "En cours";
  cell.dispatchEvent(new w.Event("input"));
  await new Promise((resolve) => setTimeout(resolve, 440));
  assert(v.list().notes.some((n) => n.body.endsWith("| Plume | En cours |")));
  $("#preview").click();
  assert.equal($("article td:last-child").textContent, "En cours");
  console.log("UI OK");
})().finally(() => {
  w.close();
  fs.rmSync(v.root, { recursive: true, force: true });
});
