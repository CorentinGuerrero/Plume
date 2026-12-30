function githubSettings(
  api: Window["plume"],
  getURL: () => string,
  submit: (target: string | import("./models").RepoChoice) => void,
) {
  const $ = <T extends string>(id: T) =>
    document.getElementById(id) as Control<T>;
  const modal = $("gitDialog");
  let mode: string,
    login: string,
    items: import("./models").Repository[],
    page: number,
    selected: import("./models").Repository | null,
    epoch = 0,
    waiting = false;
  function status(message: string) {
    $("gitStatus").textContent = message;
  }
  function view(next: string) {
    mode = next;
    const linked = getURL();
    $("picker").hidden = !["new", "select"].includes(mode);
    $("repoCreation").hidden = mode !== "new";
    $("repoChoice").hidden = mode !== "select";
    $("existing").classList.toggle("active", mode === "select");
    $("newRepo").classList.toggle("active", mode === "new");
    $("manualGit").hidden = mode !== "manual";
    $("account").hidden = mode !== "start" && mode !== "manual";
    $("account").textContent = linked
      ? "Choisir ou créer un autre dépôt"
      : "Se connecter à GitHub";
    $("account").prepend(icon("git"));
    $("login").hidden = mode !== "login";
    $("manualToggle").hidden = !!linked || mode === "manual" || waiting;
    $("device").hidden = mode !== "device";
    $("connect").hidden = !(
      (linked && mode === "start") ||
      mode === "manual" ||
      mode === "new" ||
      mode === "select"
    );
    $("connect").disabled = waiting || (mode === "select" && !selected);
    $("connect").textContent =
      mode === "start"
        ? "Synchroniser"
        : mode === "new"
          ? "Créer et connecter"
          : "Connecter";
    $("details").textContent =
      mode === "start" && linked
        ? "Dépôt actuel · " + linked + "\nSynchronisation automatique activée."
        : login
          ? "Compte · @" +
            login +
            "\nSeuls les dépôts privés accessibles en écriture sont proposés."
          : "Choisis un dépôt privé ou crée-en un. Les éléments marqués « Sur ce Mac » resteront exclus.";
  }
  function draw() {
    const list = $("repoList");
    list.replaceChildren();
    const query = $("repoFilter").value.toLowerCase().trim();
    const repos = items.filter((r) => r.name.toLowerCase().includes(query));
    if (!repos.includes(selected)) selected = null;
    for (const repo of repos) {
      const b = document.createElement("button");
      b.type = "button";
      b.append(icon("lock"), document.createTextNode(repo.name));
      b.title = repo.name;
      b.setAttribute("aria-pressed", String(repo === selected));
      b.onclick = () => {
        selected = repo;
        for (const btn of list.children)
          btn.setAttribute("aria-pressed", String(btn === b));
        $("connect").disabled = false;
      };
      list.append(b);
    }
    if (!repos.length)
      list.textContent = items.length
        ? "Aucun résultat dans les dépôts chargés."
        : "Aucun dépôt privé disponible sur cette page.";
    $("connect").disabled = mode === "select" && !selected;
  }
  async function load(number = 1, auth = false) {
    const token = ++epoch;
    waiting = true;
    status(
      auth
        ? "Autorise Plume via GitHub CLI dans le navigateur…"
        : "Lecture des dépôts GitHub…",
    );
    view("loading");
    try {
      if (auth) await api.githubLogin();
      if (epoch !== token) return;
      $("deviceCode").textContent = "";
      const result = await api.githubList(number);
      if (epoch !== token) return;
      if (result.needsLogin) {
        if (auth)
          throw Error(
            "Connexion GitHub indisponible. Réessaie ou utilise une URL Git.",
          );
        return load(1, true);
      }
      if (number > 1 && result.login !== login)
        throw Error("Compte modifié. Recharge la liste.");
      login = result.login;
      page = number;
      if (number === 1) {
        items = [];
        selected = null;
        $("repoFilter").value = "";
      }
      items.push(...result.repos);
      $("moreRepos").hidden = !result.more;
      waiting = false;
      status("");
      view(!items.length && !result.more ? "new" : "select");
      draw();
    } catch (e) {
      if (epoch !== token) return;
      waiting = false;
      status(e.message);
      view("login");
    }
  }
  api.onGitHubCode?.((code) => {
    if (!modal.open || !waiting) return;
    $("deviceCode").textContent = code;
    view("device");
  });
  $("account").onclick = () => load();
  $("login").onclick = () => load(1, true);
  $("deviceBrowser").onclick = () =>
    api.githubBrowser().catch((e) => status(e.message));
  $("existing").onclick = () => {
    view("select");
    draw();
  };
  $("newRepo").onclick = () => {
    view("new");
    $("repoName").select();
  };
  $("moreRepos").onclick = () => load(page + 1);
  $("repoFilter").oninput = draw;
  $("manualToggle").onclick = () => {
    status("");
    view("manual");
    $("url").focus();
  };
  $("cancel").onclick = () => modal.close();
  modal.addEventListener("close", () => {
    epoch++;
    if (waiting) api.githubCancel();
    waiting = false;
    $("deviceCode").textContent = "";
  });
  $("repository").onsubmit = (e) => {
    e.preventDefault();
    if (waiting || $("connect").disabled || $("connect").hidden) return;
    let target;
    if (mode === "manual") {
      target = $("url").value.trim();
      if (!target) return status("Indique l’URL du dépôt GitHub.");
    } else if (mode === "select" && selected)
      target = { login, name: selected.name, id: selected.id };
    else if (mode === "new") {
      const name = $("repoName").value.trim();
      if (!/^[a-zA-Z0-9._-]{1,100}$/.test(name) || /^\.+$|\.git$/i.test(name))
        return status(
          "Nom invalide. Utilise des lettres, chiffres, points, tirets ou underscores.",
        );
      target = { login, create: true, name };
    }
    modal.close();
    submit(target);
  };
  return () => {
    login = "";
    selected = null;
    items = [];
    waiting = false;
    $("url").value = "";
    $("repoName").value = "plume-notes";
    status("");
    view("start");
    modal.showModal();
  };
}
