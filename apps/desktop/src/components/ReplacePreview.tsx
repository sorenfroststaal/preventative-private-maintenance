import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { documentRelPath, extOf, getEntity, MIME_BY_EXT, type DraftRow } from "@ppm/core";
import { useSession } from "../app/session";

/** Before and after of an AI proposal that replaces an image, so it can be judged before approval. */
export function ReplacePreview({ draft }: { draft: DraftRow }) {
  const { archive } = useSession();
  const ref = useRef<HTMLDivElement>(null);
  // A proposal can hold 100 images: files are only read when the row is on the screen.
  const [visible, setVisible] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const el = ref.current;
    if (!el || visible) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setVisible(true), { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);
  const p = draft.payload;
  // The copy in indbakke/ai/ is gone once the draft is approved; then the imported document is shown.
  const newId = draft.result_entity_id ?? p.document_id;
  const oldFile = useDocumentFile(p.replaces?.document_id);
  const newFile = useDocumentFile(newId ?? undefined);
  const after = newId ? newFile : p.file && draft.status !== "rejected" ? { path: archive.path(p.file), ext: extOf(p.file) } : null;
  return (
    <div ref={ref} className="replace-preview">
      <Picture label="Før" file={visible ? oldFile : null} />
      <Picture label="Efter" file={visible ? after : null} />
    </div>
  );
}

interface ImageFile {
  path: string;
  ext: string;
}

function useDocumentFile(id: string | undefined): ImageFile | null {
  const { archive } = useSession();
  const q = useQuery({ queryKey: ["documents", "row", id], enabled: Boolean(id), queryFn: () => getEntity(archive.db, "document", id!) });
  return q.data ? { path: archive.path(documentRelPath(String(q.data.sha256), String(q.data.ext))), ext: String(q.data.ext) } : null;
}

function Picture({ label, file }: { label: string; file: ImageFile | null }) {
  const { env } = useSession();
  const [url, setUrl] = useState<string | null>(null);
  const [size, setSize] = useState("");
  const path = file?.path;
  const ext = file?.ext;
  useEffect(() => {
    if (!path || !ext) return;
    let made: string | null = null;
    let cancelled = false;
    env.fs
      .readFile(path)
      .then((bytes) => {
        if (cancelled) return;
        made = URL.createObjectURL(new Blob([bytes.slice()], { type: MIME_BY_EXT[ext] }));
        setUrl(made);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      setUrl(null);
      if (made) URL.revokeObjectURL(made);
    };
  }, [env, path, ext]);
  return (
    <figure>
      <div className="replace-image">
        {url && <img src={url} alt={label} onLoad={(e) => setSize(`${e.currentTarget.naturalWidth} × ${e.currentTarget.naturalHeight}`)} />}
      </div>
      <figcaption className="small muted">
        {label}
        {size && ` · ${size}`}
      </figcaption>
    </figure>
  );
}
