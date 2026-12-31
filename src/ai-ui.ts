interface AIOptions {
  api: Window["plume"];
  editor: Editor;
  tables: ReturnType<typeof attachTables>;
  render: typeof renderMarkdown;
  context: () => {
    note: import("./models").Note | undefined;
    title: string;
    folder: string;
    private: boolean;
    preview: boolean;
  };
  // Leaves the preview so that the change and its undo are visible.
  write: () => void;
  label: (title: string, tags: string[]) => void;
  create: (body: string, folder: string, localOnly: boolean) => Promise<boolean>;
  open: (id: string) => void;
  prefs: () => Prefs | undefined;
}
interface AITarget {
  action: string;
  id: string;
  title: string;
  folder: string;
  private: boolean;
  from: number;
  text: string;
  whole: boolean;
  sources: { id: string; title: string }[];
}
// These use the free field only, not the open note.
const freeActions = ["write", "notebook"];
function setupAI({
  api,
  editor,
  tables,
  render,
  context,
  write,
  label,
  create,
  open,
  prefs,
}: AIOptions) {
  const el = <T extends string>(id: T) =>
    document.getElementById(id) as Control<T>;
  const panel = el("ai"),
    provider = el("aiProvider"),
    engine = el("aiEngine"),
    ask = el("aiAsk"),
    output = el("aiOutput"),
    diff = el("aiDiff");
  const names: Record<string, string> = {
    review: "Relecture",
    enrich: "Version enrichie",
    summary: "Résumé",
    label: "Titre et étiquettes",
    ask: "Demande",
    write: "Nouvelle note",
    notebook: "Question au carnet",
    check: "Contradictions",
  };
  let providers: import("./ai").Provider[] = [],
    run = 0,
    busy = false,
    target: AITarget | undefined,
    answer = "";

  function message(text = "") {
    el("aiState").textContent = text;
  }
  // Electron prefixes errors that cross the bridge with technical details.
  const reason = (error: Error) =>
    error.message.replace(/^Error invoking remote method '\w+': (?:Error: )?/, "");
  function selection() {
    const from = editor.indexFromPos(editor.getCursor("from")),
      to = editor.indexFromPos(editor.getCursor("to"));
    const value = editor.getValue();
    return !context().preview && value.slice(from, to).trim()
      ? { from, text: value.slice(from, to), whole: false }
      : { from: 0, text: value, whole: true };
  }
  // The last model picked is remembered separately for each tool.
  let memory: Record<string, string> = {};
  try {
    memory = JSON.parse(localStorage.aiModels || "{}");
  } catch {
    // Start again from the defaults.
  }
  let drawn = "";
  const tool = () => providers.find((p) => p.id === provider.value);
  const chosen = () => tool()?.models.find((m) => m.id === engine.value);
  function choose(locked: boolean) {
    const usable = (p: import("./ai").Provider) =>
      p.models.some((m) => m.local || !locked);
    for (const option of provider.options)
      option.disabled = !usable(providers.find((p) => p.id === option.value));
    if (!tool() || !usable(tool())) {
      const next =
        providers.find((p) => p.id === localStorage.aiProvider && usable(p)) ||
        providers.find(usable);
      provider.value = next?.id || "";
    }
    const models = tool()?.models || [];
    const allowed = (id: string) =>
      models.find((m) => m.id === id && (m.local || !locked));
    const wanted =
      allowed(engine.value) ||
      allowed(memory[provider.value]) ||
      models.find((m) => m.local || !locked);
    const mixed = provider.value === "ollama";
    // Rebuilding on every keystroke would close a list being browsed.
    const shape = JSON.stringify([models, locked]);
    if (shape === drawn) return;
    drawn = shape;
    engine.replaceChildren(
      ...models.map((m) => {
        const option = new Option(
          m.label + (mixed ? (m.local ? " · sur ce Mac" : " · en ligne") : ""),
          m.id,
        );
        option.disabled = locked && !m.local;
        return option;
      }),
    );
    engine.value = wanted?.id || "";
  }
  function update() {
    if (panel.hidden) return;
    const { note, private: locked } = context();
    choose(locked);
    const current = chosen();
    const { text, whole } = selection();
    const count = text.trim().split(/\s+/).filter(Boolean).length;
    el("aiScope").textContent = !note
      ? "Aucune note ouverte"
      : (whole ? "Toute la note" : "Sélection") +
        " · " +
        count +
        (count > 1 ? " mots" : " mot") +
        (current && !current.local
          ? // The instructions of Plume count too.
            " · ≈ " +
            (Math.ceil((text.length + 1200) / 300) * 100).toLocaleString("fr-FR") +
            " tokens"
          : "");
    el("aiWhere").textContent = !providers.length
      ? "Aucun outil trouvé. Installe Claude Code, Codex, Copilot CLI ou Antigravity CLI, ouvre Ollama, ou active Apple Intelligence dans les Réglages Système."
      : !current
        ? "Cette note reste sur ce Mac. Active Apple Intelligence ou installe un modèle Ollama local pour utiliser l’IA ici."
        : current.local
          ? "Le texte reste sur ce Mac."
          : "Le texte sera envoyé en ligne à " +
            tool().host +
            (prefs()?.filter === false
              ? "."
              : ". Les données sensibles repérées sont masquées.") +
            " Une question au carnet envoie des extraits de plusieurs notes, jamais celles à cadenas.";
    panel.querySelector<HTMLElement>('[data-ai="check"]').hidden =
      prefs()?.contradictions === false;
    // The engine refuses it too: this model misses contradictions.
    const weak = current?.id === "apple:";
    panel.querySelector<HTMLElement>('[data-ai="check"]').title = weak
      ? "Apple Intelligence n’est pas assez fiable pour ça. Choisis un autre modèle."
      : "";
    for (const b of panel.querySelectorAll<HTMLButtonElement>("[data-ai]"))
      b.disabled =
        busy ||
        !current ||
        (weak && b.dataset.ai === "check") ||
        (freeActions.includes(b.dataset.ai)
          ? !ask.value.trim()
          : !text.trim() || !note || (b.dataset.ai === "ask" && !ask.value.trim()));
    provider.disabled = engine.disabled = busy || !providers.length;
    el("aiStop").hidden = !busy;
    const same = target?.id === note?.id;
    const done = !!answer && !busy;
    el("aiApply").hidden = !done;
    el("aiReplace").hidden = [...freeActions, "check"].includes(target?.action);
    el("aiReplace").textContent =
      target?.action === "label" ? "Appliquer" : "Remplacer";
    el("aiReplace").disabled = !same;
    el("aiInsert").hidden = [...freeActions, "label", "check"].includes(target?.action);
    el("aiInsert").disabled = !same;
    el("aiNew").hidden = target?.action === "label";
  }
  async function refreshEngines() {
    try {
      providers = await api.aiEngines();
    } catch (e) {
      providers = [];
      message(reason(e));
    }
    const previous = provider.value || localStorage.aiProvider;
    provider.replaceChildren(...providers.map((p) => new Option(p.label, p.id)));
    provider.value = providers.some((p) => p.id === previous) ? previous : "";
    update();
  }
  function toggle(open = panel.hidden) {
    panel.hidden = !open;
    el("aiOpen").setAttribute("aria-pressed", String(open));
    if (!open) return editor.focus();
    update();
    refreshEngines();
    ask.focus();
  }
  function clear() {
    answer = "";
    target = undefined;
    output.replaceChildren();
    diff.replaceChildren();
    el("aiResult").hidden = diff.hidden = true;
  }
  async function start(action: string) {
    if (busy || !chosen()) return;
    const current = context();
    const free = freeActions.includes(action);
    if (!free) tables.finish();
    const source = free
      ? undefined
      : action === "check"
        ? { from: 0, text: editor.getValue(), whole: true }
        : selection();
    clear();
    const goal: AITarget = {
      action,
      id: current.note?.id || "",
      title: current.title,
      folder: current.folder,
      private: current.private,
      from: source?.from || 0,
      text: source?.text || "",
      whole: source?.whole ?? true,
      sources: [],
    };
    target = goal;
    busy = true;
    const token = ++run;
    el("aiResult").hidden = false;
    el("aiName").textContent =
      names[action] + (!free && goal.title ? " · " + goal.title : "");
    output.className = "live";
    message(
      action === "check"
        ? "Comparaison avec tes autres notes…"
        : "Réflexion en cours…",
    );
    update();
    try {
      const request: import("./ai").AIRequest = {
        run: token,
        engine: engine.value,
        action,
        text: goal.text,
        title: goal.title,
        instruction: ["ask", ...freeActions].includes(action) ? ask.value.trim() : "",
        // A question to the notebook does not depend on the open note.
        source: action === "notebook" ? "" : goal.id || goal.folder,
      };
      const wanted = prefs()?.confirm;
      if (!chosen().local && wanted && wanted !== "never") {
        const go = await approve(request, wanted === "always");
        if (!go) {
          clear();
          return message("Rien n’a été envoyé.");
        }
      }
      const result = await api.aiRun(request);
      answer = result.text;
      if (result.model) el("aiName").textContent += " · " + result.model;
      goal.sources = result.sources || [];
      goal.private ||= !!result.private;
      await present(goal, result.cut, result.skipped, result.masked, result.lost);
    } catch (e) {
      message(reason(e));
      if (!output.textContent) el("aiResult").hidden = true;
    } finally {
      busy = false;
      update();
    }
  }
  // Shows what is about to leave this Mac. Resolves to false when declined.
  async function approve(
    request: import("./ai").AIRequest,
    always: boolean,
  ): Promise<boolean> {
    let preview = await api.aiPreview(request);
    if (preview.local || !(always || preview.masked.length)) return true;
    const dialog = el("send"),
      clear = new Set<string>();
    let asking = 0;
    const state = (text = "") => {
      el("sendState").textContent = text;
    };
    const draw = () => {
      const count = preview.masked.length - clear.size;
      el("sendHeading").textContent = "Ce qui part vers " + preview.host;
      el("sendInfo").textContent =
        "Environ " +
        (Math.ceil(preview.tokens / 100) * 100).toLocaleString("fr-FR") +
        " tokens, sans compter la réponse. " +
        (!count
          ? "Rien n’est masqué."
          : count > 1
            ? count + " éléments sont masqués. Décoche ceux qui peuvent partir."
            : "1 élément est masqué. Décoche-le s’il peut partir.");
      el("sendText").textContent = preview.content;
    };
    el("sendList").replaceChildren(
      ...preview.masked.map((item) => {
        const row = document.createElement("label"),
          box = document.createElement("input"),
          value = document.createElement("span"),
          mark = document.createElement("small");
        row.className = "localChoice";
        box.type = "checkbox";
        box.checked = true;
        value.textContent =
          item.value.length > 60 ? item.value.slice(0, 59) + "…" : item.value;
        mark.textContent = item.mark;
        box.onchange = async () => {
          if (box.checked) clear.delete(item.value);
          else clear.add(item.value);
          const token = ++asking;
          el("sendGo").disabled = true;
          state("Mise à jour…");
          try {
            const next = await api.aiPreview({ ...request, reveal: [...clear] });
            if (token !== asking) return;
            preview = next;
            draw();
            state();
            el("sendGo").disabled = false;
          } catch (e) {
            if (token === asking) state(reason(e));
          }
        };
        row.append(box, value, mark);
        return row;
      }),
    );
    dialog.querySelector("details").open = false;
    state();
    draw();
    el("sendGo").disabled = false;
    return new Promise((resolve) => {
      let sent = false;
      el("sendGo").onclick = () => {
        sent = true;
        request.reveal = [...clear];
        dialog.close();
      };
      el("sendCancel").onclick = () => dialog.close();
      dialog.addEventListener("close", () => resolve(sent), { once: true });
      dialog.showModal();
      el("sendGo").focus();
    });
  }
  // Turns [2] into a button that opens the second note.
  function cite(goal: AITarget) {
    const link = (n: number, text: string) => {
      const { id, title } = goal.sources[n - 1];
      const b = document.createElement("button");
      b.type = "button";
      b.className = "cite";
      b.textContent = text;
      b.title = "Ouvrir « " + title + " »";
      b.onclick = () => open(id);
      return b;
    };
    const cited = new Set<number>();
    const texts = document.createTreeWalker(output, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (texts.nextNode()) nodes.push(texts.currentNode as Text);
    for (const node of nodes) {
      const parts = node.data.split(/\[(\d+)\]/);
      if (parts.length === 1 || node.parentElement.closest("pre, code")) continue;
      node.replaceWith(
        ...parts.map((part, i) => {
          if (i % 2 === 0) return part;
          if (!goal.sources[Number(part) - 1]) return "[" + part + "]";
          cited.add(Number(part));
          return link(Number(part), part);
        }),
      );
    }
    if (!cited.size) return false;
    const list = document.createElement("div");
    list.className = "sources";
    list.append(
      ...[...cited]
        .sort((a, b) => a - b)
        .map((n) => link(n, n + " · " + goal.sources[n - 1].title)),
    );
    output.append(list);
    return true;
  }
  async function present(
    goal: AITarget,
    cut: boolean,
    skipped = 0,
    masked = 0,
    lost = 0,
  ) {
    output.className = "";
    let missing = false;
    await render(output, answer, () => {
      missing = true;
    });
    const notes = [];
    if (goal.action === "notebook") {
      if (!cite(goal)) notes.push("Aucune note citée : vérifie cette réponse.");
      if (skipped)
        notes.push(
          skipped +
            (skipped > 1 ? " notes à cadenas ignorées" : " note à cadenas ignorée") +
            " avec ce modèle en ligne.",
        );
      if (goal.private)
        notes.push("Réponse tirée de notes à cadenas : à garder sur ce Mac.");
    }
    if (goal.action === "check") {
      if (cite(goal)) notes.push("Vérifie dans les notes avant de corriger.");
      else notes.push("Seules les notes les plus proches ont été comparées.");
      if (skipped) 
        notes.push(
          skipped +
            (skipped > 1 ? " notes à cadenas ignorées." : " note à cadenas ignorée."),
        );
    }
    if (masked)
      notes.push(
        masked > 1
          ? masked + " éléments masqués à l’envoi."
          : "1 élément masqué à l’envoi.",
      );
    if (lost)
      notes.push(
        lost > 1
          ? lost + " éléments masqués manquent dans la réponse."
          : "1 élément masqué manque dans la réponse.",
      );
    if (cut) notes.push("Réponse coupée par le moteur, la fin manque.");
    if (["review", "enrich", "ask"].includes(goal.action)) {
      const pictures = goal.text.match(/\/Notes\/\.plume-images\/[\w.]+/g) || [];
      const lost = pictures.filter((p) => !answer.includes(p)).length;
      if (lost) notes.push(lost + " image(s) absente(s) de cette version.");
    }
    if (missing) notes.push("Une image est indisponible.");
    if (["review", "enrich"].includes(goal.action)) {
      const parts = await api.aiDiff({ before: goal.text.trim(), after: answer });
      if (parts) {
        const summary = document.createElement("summary");
        summary.textContent = parts.some((p) => p.added || p.removed)
          ? "Voir les changements"
          : "Aucun changement proposé";
        diff.append(
          summary,
          ...parts.map((part) => {
            const span = document.createElement(
              part.added ? "ins" : part.removed ? "del" : "span",
            );
            span.textContent = part.value;
            return span;
          }),
        );
        diff.open = goal.action === "review";
        diff.hidden = false;
      }
    }
    message(notes.join(" ") || "Relis avant d’appliquer.");
  }
  // The note stays editable while the engine works. Find the passage again
  // and refuse to overwrite anything typed in the meantime.
  function locate(goal: AITarget) {
    if (context().note?.id !== goal.id) return;
    const value = editor.getValue();
    if (goal.whole) return value === goal.text ? 0 : undefined;
    if (value.startsWith(goal.text, goal.from)) return goal.from;
    const at = value.indexOf(goal.text);
    return at >= 0 && at === value.lastIndexOf(goal.text) ? at : undefined;
  }
  function put(text: string, from: number, to: number) {
    write();
    editor.replaceRange(
      text,
      editor.posFromIndex(from),
      editor.posFromIndex(to),
      "+ai",
    );
    editor.setSelection(
      editor.posFromIndex(from),
      editor.posFromIndex(from + text.length),
    );
    editor.focus();
  }
  function apply(insert: boolean) {
    if (!target || !answer || editor.getOption("readOnly")) return;
    if (target.action === "label") {
      const title = /^\W*titre\W*:\W*(.+)$/im.exec(answer)?.[1];
      const line = /^\W*[ée]tiquettes\W*:(.+)$/im.exec(answer)?.[1] || "";
      const tags = line.match(/#[\p{L}\p{N}_][\p{L}\p{M}\p{N}_/-]*/gu) || [];
      if (!title && !tags.length)
        return message("Réponse inattendue. Relance la demande.");
      write();
      label((title || "").replace(/[*_"«»]+/g, "").trim(), tags);
      return finish("Titre et étiquettes appliqués.");
    }
    tables.finish();
    const at = locate(target);
    if (at === undefined)
      return message(
        "Le texte a changé depuis la demande. Relance-la ou crée une nouvelle note.",
      );
    const end = at + target.text.length;
    if (insert) {
      const before = editor.getValue().slice(0, end);
      const gap = "\n".repeat(
        Math.max(0, 2 - (/\n*$/.exec(before)?.[0].length || 0)),
      );
      const after = editor.getValue().slice(end);
      put(
        (before ? gap : "") + answer + (after && !after.startsWith("\n\n") ? "\n\n" : ""),
        end,
        end,
      );
      return finish("Inséré. ⌘ Z pour annuler.");
    }
    // The title has its own field. Do not repeat it in the body.
    const body =
      target.whole && target.title
        ? answer.replace(/^# ([^\n]*)\n+/, (line, title) =>
            title.trim() === target.title.trim() ? "" : line,
          )
        : answer;
    const lead = /^\s*/.exec(target.text)[0],
      tail = target.text.trim() ? /\s*$/.exec(target.text)[0] : "";
    put(lead + body + tail, at, end);
    finish("Remplacé. ⌘ Z pour annuler.");
  }
  function finish(text: string) {
    clear();
    message(text);
    update();
  }
  el("aiOpen").onclick = () => toggle();
  el("aiClose").onclick = () => toggle(false);
  el("aiStop").onclick = () => api.aiStop();
  engine.onchange = () => {
    localStorage.aiProvider = provider.value;
    memory[provider.value] = engine.value;
    localStorage.aiModels = JSON.stringify(memory);
    update();
  };
  provider.onchange = () => {
    localStorage.aiProvider = provider.value;
    update();
  };
  ask.oninput = update;
  ask.onkeydown = (e) => {
    if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey)) return;
    e.preventDefault();
    const button = panel.querySelector<HTMLButtonElement>(
      context().note && selection().text.trim()
        ? '[data-ai="ask"]'
        : '[data-ai="write"]',
    );
    if (!button.disabled) button.click();
  };
  for (const b of panel.querySelectorAll<HTMLButtonElement>("[data-ai]"))
    b.onclick = () => start(b.dataset.ai);
  el("aiReplace").onclick = () => apply(false);
  el("aiInsert").onclick = () => apply(true);
  el("aiNew").onclick = async () => {
    if (!target || !answer) return;
    const goal = target;
    const text =
      ["notebook", "check"].includes(goal.action)
        ? answer.replace(/\s*\[(\d+)\]/g, (whole, n) => {
            const source = goal.sources[Number(n) - 1];
            return source ? " [[" + linkName(source.title) + "]]" : whole;
          })
        : answer;
    const body = /^# \S/.test(text)
      ? text
      : "# " +
        (freeActions.includes(goal.action)
          ? ask.value.trim().split("\n")[0].slice(0, 80)
          : names[goal.action] + (goal.title ? " · " + goal.title : "")) +
        "\n\n" +
        text;
    if (await create(body + "\n", goal.folder, goal.private))
      finish("Note créée.");
  };
  api.onAI?.((chunk) => {
    if (!busy || chunk.run !== run) return;
    if (!output.textContent) message("Écriture…");
    const follow =
      output.scrollTop + output.clientHeight >= output.scrollHeight - 30;
    output.append(chunk.text);
    if (follow) output.scrollTop = output.scrollHeight;
  });
  editor.on("cursorActivity", update);
  return {
    toggle,
    update,
    // The settings changed: some models may have appeared or gone.
    reload: () => {
      if (!panel.hidden) refreshEngines();
    },
  };
}
