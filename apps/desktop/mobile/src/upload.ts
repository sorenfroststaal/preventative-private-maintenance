/** Sends pictures (or PDFs) to an item in the archive on the computer, one at a time. */
import { api } from "./api";

export async function uploadToItem(itemId: string, files: File[], role: "photo" | "receipt"): Promise<number> {
  let saved = 0;
  const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, "");
  for (const [n, f] of files.entries()) {
    const ext = (f.name.match(/\.\w+$/)?.[0] ?? (f.type === "image/png" ? ".png" : ".jpg")).toLowerCase();
    const name = `${role === "receipt" ? "kvittering" : "foto"}-${stamp}-${n + 1}${ext}`;
    await api(`/api/upload?name=${encodeURIComponent(name)}&item=${itemId}&role=${role}`, { raw: f });
    saved++;
  }
  return saved;
}
