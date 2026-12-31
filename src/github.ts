import { spawn, execFile } from "node:child_process";
const run = require("node:util").promisify(execFile);
import { toolPath } from "./platform";
const env: NodeJS.ProcessEnv = {
  ...process.env,
  PATH: toolPath(),
  GH_HOST: "github.com",
  GH_PROMPT_DISABLED: "1",
  GH_NO_UPDATE_NOTIFIER: "1",
  NO_COLOR: "1",
  GH_PAGER: "cat",
};
delete env.GH_DEBUG;
const credentials = [
  "-c",
  "credential.helper=",
  "-c",
  "credential.https://github.com.helper=!gh auth git-credential",
];
const ownerPattern = /^[a-z0-9][a-z0-9-]{0,38}$/i;
const namePattern = /^[a-z0-9_.-]{1,100}$/i;
function validName(name: string) {
  return (
    typeof name === "string" &&
    namePattern.test(name) &&
    !/^\.+$|\.git$/i.test(name)
  );
}
function validate(repo: string) {
  const [owner, name, ...extra] = String(repo).split("/");
  if (!ownerPattern.test(owner) || !validName(name) || extra.length)
    throw Error("Nom de dépôt invalide.");
  return repo;
}
async function cli(args: string[]) {
  try {
    const { stdout } = await run("gh", args, {
      env,
      timeout: 30000,
      windowsHide: true,
      maxBuffer: 8 * 1024 * 1024,
    });
    return stdout.trim();
  } catch (e) {
    if (e.code === 4 || e.stderr?.includes("gh auth login"))
      throw Object.assign(Error("Connexion à GitHub requise."), {
        needsLogin: true,
      });
    if (e.code === "ENOENT")
      throw Error(
        "GitHub CLI est introuvable. Installe gh ou utilise une URL Git.",
      );
    if (e.stderr?.includes("HTTP 422"))
      throw Error(
        "Nom indisponible. Choisis un autre nom ou sélectionne le dépôt existant.",
      );
    if (e.stderr?.includes("HTTP 403"))
      throw Error(
        "GitHub refuse cet accès. Vérifie les permissions de ton compte.",
      );
    throw Error(
      "GitHub est inaccessible. Vérifie la connexion et les autorisations du compte.",
    );
  }
}
interface ApiRepo {
  id: number;
  full_name: string;
  private: boolean;
  visibility: string;
  archived: boolean;
  disabled: boolean;
  permissions?: { push?: boolean };
}
function canWrite(r: ApiRepo) {
  return (
    r.private === true &&
    r.visibility !== "internal" &&
    !r.archived &&
    !r.disabled &&
    r.permissions?.push === true
  );
}
class GitHub {
  private command: typeof cli;
  private loginProcess: import("node:child_process").ChildProcess | null;
  constructor(command = cli) {
    this.command = command;
    this.loginProcess = null;
  }
  async account() {
    const login = await this.command(["api", "user", "--jq", ".login"]);
    if (!ownerPattern.test(login)) throw Error("Compte GitHub non reconnu.");
    return login;
  }
  async list(page = 1) {
    if (!Number.isSafeInteger(page) || page < 1) throw Error("Page invalide.");
    let login;
    try {
      login = await this.account();
    } catch (error) {
      if (error.needsLogin) return { needsLogin: true };
      throw error;
    }
    const repos: ApiRepo[] = JSON.parse(
      await this.command([
        "api",
        "user/repos?visibility=private&sort=pushed&per_page=100&page=" + page,
      ]),
    );
    return {
      login,
      repos: repos
        .filter(canWrite)
        .map((r) => ({ name: r.full_name, id: r.id })),
      more: repos.length === 100,
    };
  }
  async verify(repo: string, id: number) {
    validate(repo);
    const r = JSON.parse(await this.command(["api", "repos/" + repo]));
    if (
      !canWrite(r) ||
      !Number.isSafeInteger(id) ||
      r.id !== id ||
      r.full_name.toLowerCase() !== repo.toLowerCase()
    )
      throw Error(
        "Dépôt modifié ou inaccessible. Sélectionne un dépôt privé en écriture.",
      );
    return { name: r.full_name, id: r.id };
  }
  async connect(
    choice: import("./models").RepoChoice,
    confirm: (name: string, create: boolean) => Promise<boolean>,
  ) {
    const login = await this.account();
    if (login !== choice.login)
      throw Error("Le compte GitHub a changé. Recharge les dépôts.");
    const create = choice.create === true;
    if (create && !validName(choice.name))
      throw Error(
        "Utilise un nom de 1 à 100 caractères avec lettres, chiffres, points, tirets ou underscores.",
      );
    const name = create ? login + "/" + choice.name : validate(choice.name);
    if (!create) await this.verify(name, choice.id);
    if (!(await confirm(name, create))) return null;
    if ((await this.account()) !== login)
      throw Error("Le compte GitHub a changé.");
    let id = choice.id;
    if (create) {
      const repo = JSON.parse(
        await this.command([
          "api",
          "--method",
          "POST",
          "user/repos",
          "-f",
          "name=" + choice.name,
          "-F",
          "private=true",
          "-F",
          "auto_init=false",
        ]),
      );
      id = repo.id;
    }
    try {
      return await this.verify(name, id);
    } catch (e) {
      if (create)
        throw Error(
          "Dépôt créé. Sélectionne " +
            name +
            " dans la liste pour terminer la connexion.",
        );
      throw e;
    }
  }
  login(onCode: (code: string) => void) {
    if (this.loginProcess) throw Error("Connexion déjà en cours.");
    return new Promise<boolean>((resolve, reject) => {
      const child = spawn(
        "gh",
        [
          "auth",
          "login",
          "--hostname",
          "github.com",
          "--web",
          "--skip-ssh-key",
        ],
        {
          env,
          stdio: ["ignore", "pipe", "pipe"],
          timeout: 900000,
          windowsHide: true,
        },
      );
      this.loginProcess = child;
      let output = "",
        sent = false;
      const inspect = (chunk: Buffer) => {
        output = (output + chunk).slice(-2000);
        const code = output.match(/\b[A-Z0-9]{4}-[A-Z0-9]{4}\b/);
        if (!sent && code) {
          sent = true;
          onCode(code[0]);
        }
      };
      child.stdout.on("data", inspect);
      child.stderr.on("data", inspect);
      child.once("error", () =>
        reject(
          Error(
            "Impossible de lancer GitHub CLI. Utilise une URL Git ou installe gh.",
          ),
        ),
      );
      child.once("close", (code) => {
        if (this.loginProcess === child) this.loginProcess = null;
        if (code === 0) resolve(true);
        else
          reject(Error("Connexion annulée ou expirée. Réessaie avec GitHub."));
      });
    });
  }
  cancel() {
    this.loginProcess?.kill();
  }
}
export { GitHub, env, credentials };
