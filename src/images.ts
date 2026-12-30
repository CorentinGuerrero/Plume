import * as fs from "node:fs";
import * as path from "node:path";
import { createHash } from "node:crypto";
const prefix = "Notes/.plume-images/";
const filename = /^[a-f0-9]{64}\.(?:png|jpg|gif|webp)$/;
const limit = 12 * 1024 * 1024;
const references = (body: string) =>
  [
    ...body.matchAll(
      /\]\(\/Notes\/\.plume-images\/([a-f0-9]{64}\.(?:png|jpg|gif|webp))\)/g,
    ),
  ].map((m) => m[1]);
function identify(bytes: Buffer) {
  if (!bytes.length || bytes.length > limit)
    throw Error("Choisis une image de 12 Mo maximum.");
  const header = bytes.subarray(0, 12).toString("hex");
  let ext;
  if (header.startsWith("89504e470d0a1a0a")) ext = "png";
  else if (header.startsWith("ffd8ff")) ext = "jpg";
  else if (/^474946383[79]61/.test(header)) ext = "gif";
  else if (/^52494646.{8}57454250/.test(header)) ext = "webp";
  else throw Error("Image non reconnue. Utilise PNG, JPEG, GIF ou WebP.");
  return createHash("sha256").update(bytes).digest("hex") + "." + ext;
}
class Images {
  readonly dir: string;
  constructor(dir: string) {
    this.dir = path.join(dir, ".plume-images");
  }
  file(name: string) {
    if (!filename.test(name)) throw Error("Référence d’image invalide.");
    const folder = fs.lstatSync(this.dir, { throwIfNoEntry: false });
    if (folder && !folder.isDirectory())
      throw Error("Dossier d’images invalide.");
    const file = path.join(this.dir, name);
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (stat && (!stat.isFile() || stat.size > limit))
      throw Error("Fichier image invalide.");
    return file;
  }
  add(input: Uint8Array, expected?: string) {
    const bytes = Buffer.from(input);
    const name = identify(bytes);
    if (expected && expected !== name)
      throw Error("Image distante endommagée.");
    const file = this.file(name);
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    if (!fs.existsSync(file))
      fs.writeFileSync(file, bytes, { flag: "wx", mode: 0o600, flush: true });
    else this.read(name);
    return name;
  }
  read(name: string) {
    const bytes = fs.readFileSync(this.file(name));
    if (identify(bytes) !== name) throw Error("Image endommagée.");
    return bytes;
  }
  url(name: string) {
    const mime = name.endsWith(".jpg") ? "jpeg" : name.split(".").pop();
    return (
      "data:image/" + mime + ";base64," + this.read(name).toString("base64")
    );
  }
  // Files are immutable. Never delete an attachment another note may still use.
  async sync(
    vault: import("./vault").Vault,
    remote: Map<string, string>,
    files: Iterable<{ body: string }>,
  ) {
    const needed = new Set([...files].flatMap((n) => references(n.body)));
    for (const name of needed) {
      const file = this.file(name),
        oid = remote.get(name);
      if (oid) {
        if (!fs.existsSync(file))
          this.add(await vault.gitBytes("cat-file", "blob", oid), name);
      } else if (fs.existsSync(file)) {
        const blob = await vault.blob(this.read(name));
        await vault.git(
          "update-index",
          "--add",
          "--cacheinfo",
          "100644",
          blob,
          prefix + name,
        );
      }
    }
  }
}
export { Images, prefix, filename };
