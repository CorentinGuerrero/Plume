type PickedFile = {
  name: string;
  relative: string;
  size: number;
  content?: string;
  key?: string;
};
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { randomUUID } from "node:crypto";

const documents = ["md", "markdown", "txt"];
const images = ["png", "jpg", "jpeg", "webp", "gif"];

// The renderer receives only relative names and opaque handles to selected images.
function localPicker(
  openDialog: (
    options: Electron.OpenDialogOptions,
  ) => Promise<Electron.OpenDialogReturnValue>,
) {
  const selected = new Map<
    string,
    { file: string; dev: number; ino: number }
  >();
  async function pick(kind: "Files" | "Directory") {
    if (!["Files", "Directory"].includes(kind))
      throw Error("Sélection invalide.");
    const directory = kind === "Directory";
    const result = await openDialog(
      directory
        ? {
            title: "Importer un dossier dans Plume",
            properties: ["openDirectory"],
            buttonLabel: "Choisir ce dossier",
          }
        : {
            title: "Importer des notes dans Plume",
            properties: ["openFile", "multiSelections"],
            filters: [
              {
                name: "Notes et images",
                extensions: [...documents, ...images],
              },
            ],
            buttonLabel: "Choisir",
          },
    );
    selected.clear();
    if (result.canceled || !result.filePaths.length) return null;
    const files: PickedFile[] = [];
    let count = 0,
      bytes = 0;
    async function visit(file: string, relative: string) {
      const name = path.basename(file);
      if (name.startsWith(".") || name === "node_modules") return;
      const stat = await fs.lstat(file);
      if (stat.isDirectory() && directory) {
        for (const entry of await fs.readdir(file, { withFileTypes: true })) {
          if (entry.isDirectory() || entry.isFile())
            await visit(
              path.join(file, entry.name),
              relative + "/" + entry.name,
            );
        }
        return;
      }
      if (!stat.isFile()) return;
      const ext = path.extname(file).slice(1).toLowerCase();
      const info: PickedFile = { name, relative, size: stat.size };
      if (documents.includes(ext)) {
        if (
          ++count > 500 ||
          stat.size > 3000000 ||
          (bytes += stat.size) > 25000000
        )
          throw Error(
            "Limite de 500 notes, 3 Mo par fichier et 25 Mo de texte par lot.",
          );
        const data = await fs.readFile(file);
        try {
          info.content = new TextDecoder("utf-8", { fatal: true }).decode(data);
        } catch {
          throw Error("Fichier non UTF-8 : " + relative);
        }
      } else if (images.includes(ext)) {
        info.key = randomUUID();
        selected.set(info.key, { file, dev: stat.dev, ino: stat.ino });
      } else return;
      files.push(info);
    }
    for (const file of result.filePaths) await visit(file, path.basename(file));
    return files;
  }
  async function image(key: string) {
    const ref = selected.get(key);
    if (!ref) throw Error("Image hors sélection.");
    const stat = await fs.lstat(ref.file);
    if (
      !stat.isFile() ||
      stat.dev !== ref.dev ||
      stat.ino !== ref.ino ||
      stat.size > 12 * 1024 * 1024
    )
      throw Error("Image modifiée ou trop volumineuse.");
    return fs.readFile(ref.file);
  }
  return { pick, image, clear: () => selected.clear() };
}
export { localPicker };
