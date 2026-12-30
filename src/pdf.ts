import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { extname } from "node:path";

// Paths selected in the native dialog never come from the renderer.
export function pdfExport(
  choose: (
    options: Electron.SaveDialogOptions,
  ) => Promise<Electron.SaveDialogReturnValue>,
  print: () => Promise<Buffer>,
  timeoutMs = 45000,
  choiceTimeoutMs = 180000,
) {
  let pending: { id: string; file: string } | undefined;
  let busy = false;
  async function choosePDF(title: string) {
    if (busy) throw Error("Un export est déjà en cours.");
    busy = true;
    pending = undefined;
    let timer: ReturnType<typeof setTimeout>;
    try {
      const name =
        String(title)
          .replace(/[\\/:*?"<>|\x00-\x1f]/g, "-")
          .trim()
          .slice(0, 90) || "Note";
      const expired = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              Error("Sélection du fichier expirée. Relance l’export PDF."),
            ),
          choiceTimeoutMs,
        );
      });
      const { canceled, filePath } = await Promise.race([
        expired,
        choose({
          title: "Exporter en PDF",
          defaultPath: name + ".pdf",
          filters: [{ name: "PDF", extensions: ["pdf"] }],
        }),
      ]);
      if (canceled || !filePath) return null;
      if (extname(filePath).toLowerCase() !== ".pdf")
        throw Error("Choisis un fichier .pdf");
      pending = { id: randomUUID(), file: filePath };
      return pending.id;
    } finally {
      clearTimeout(timer);
      busy = false;
    }
  }
  async function pdf(id: string) {
    if (!pending || pending.id !== id || busy)
      throw Error("Choisis à nouveau un fichier PDF.");
    const { file } = pending;
    pending = undefined;
    busy = true;
    let timer: ReturnType<typeof setTimeout>;
    try {
      const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              Error("L’impression a pris trop de temps. Réessaie l’export."),
            ),
          timeoutMs,
        );
      });
      const bytes = await Promise.race([print(), deadline]);
      if (bytes.subarray(0, 5).toString() !== "%PDF-")
        throw Error("Le PDF généré est invalide.");
      await writeFile(file, bytes);
      return true;
    } finally {
      clearTimeout(timer);
      busy = false;
    }
  }
  return { choosePDF, pdf };
}
