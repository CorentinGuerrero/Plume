type Prefs = Awaited<ReturnType<Window["plume"]["settings"]>>;
function setupSettings({
  api,
  changed,
}: {
  api: Window["plume"];
  changed: (prefs: Prefs) => void;
}) {
  const el = <T extends string>(id: T) =>
    document.getElementById(id) as Control<T>;
  const dialog = el("settings");
  const checks = [
    ...dialog.querySelectorAll<HTMLInputElement>("input[data-pref]"),
  ];
  const lists = [
    ...dialog.querySelectorAll<HTMLSelectElement>("select[data-pref]"),
  ];
  let prefs: Prefs;
  // Each system has its own shortcuts, and some functions exist only on Mac.
  document.body.classList.toggle("windows", !!api.windows);
  for (const option of dialog.querySelectorAll<HTMLElement>("option[data-on]"))
    if ((option.dataset.on === "windows") !== !!api.windows) option.remove();
  if (api.windows) el("aiOpen").hidden = true;
  const say = (text = "") => {
    el("settingsState").textContent = text;
  };
  const reason = (error: Error) =>
    error.message.replace(/^Error invoking remote method '\w+': (?:Error: )?/, "");
  function draw() {
    const values = prefs as unknown as Record<string, unknown>;
    for (const box of checks) box.checked = !!values[box.dataset.pref];
    for (const list of lists) list.value = String(values[list.dataset.pref]);
    if (document.activeElement !== el("prefWords"))
      el("prefWords").value = prefs.words.join("\n");
    // A choice that has no effect right now is greyed, not hidden.
    for (const part of dialog.querySelectorAll<HTMLFieldSetElement>("[data-needs]"))
      part.disabled = part.dataset.needs
        .split(" ")
        .some((key) => (key === "tools" ? !prefs.tools.length : !values[key]));
    for (const row of dialog.querySelectorAll<HTMLElement>("[data-tool]"))
      row.hidden = !prefs.tools.includes(row.dataset.tool);
    el("prefLogin").checked = prefs.login;
    el("prefKeyTaken").hidden = !prefs.capture || !prefs.captureTaken;
    el("prefNoTool").hidden = !!prefs.tools.length;
  }
  // One change after the other: the last one always wins.
  let queue = Promise.resolve();
  function save(patch: Partial<Prefs>) {
    queue = queue.then(async () => {
      try {
        prefs = await api.saveSettings(patch);
        draw();
        changed(prefs);
        say("Enregistré.");
      } catch (e) {
        draw();
        say(reason(e));
      }
    });
    return queue;
  }
  for (const box of checks)
    box.onchange = () => save({ [box.dataset.pref]: box.checked });
  for (const list of lists)
    list.onchange = () => save({ [list.dataset.pref]: list.value });
  el("prefLogin").onchange = async () => {
    const on = el("prefLogin").checked;
    try {
      prefs = await api.openAtLogin(on);
      draw();
      say(
        prefs.login === on
          ? "Enregistré."
          : "macOS n’a pas accepté. Ajoute Plume dans Réglages Système → Général → Ouverture.",
      );
    } catch (e) {
      draw();
      say(reason(e));
    }
  };
  el("prefWords").onchange = () =>
    save({ words: el("prefWords").value.split("\n") });
  for (const b of dialog.querySelectorAll<HTMLButtonElement>("[data-connect]"))
    b.onclick = async () => {
      const tool = b.closest<HTMLElement>("[data-tool]").dataset.tool,
        on = b.dataset.connect === "on",
        label = tool === "claude" ? "Claude Code" : "Codex";
      say("Un instant…");
      b.disabled = true;
      try {
        await api.connectTool({ tool, on });
        say(
          on
            ? label + " est connecté. Ouvre une nouvelle session pour en profiter."
            : label + " est déconnecté.",
        );
      } catch (e) {
        say(reason(e));
      }
      b.disabled = false;
    };
  el("settingsClose").onclick = () => dialog.close();
  // A list still being typed is saved too.
  dialog.addEventListener("close", () => {
    if (prefs && el("prefWords").value !== prefs.words.join("\n"))
      save({ words: el("prefWords").value.split("\n") });
  });
  return {
    load: async () => {
      prefs = await api.settings();
      changed(prefs);
    },
    open: async () => {
      if (dialog.open) return;
      say();
      prefs = await api.settings();
      draw();
      dialog.showModal();
      dialog.querySelector(".settingsBody").scrollTop = 0;
    },
  };
}
