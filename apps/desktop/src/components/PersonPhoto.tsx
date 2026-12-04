import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { UserRound } from "lucide-react";
import { documentRelPath, importDocument, PHOTO_EXTS, setPersonPhoto } from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { pickFiles } from "../platform/tauri";
import { useToast } from "../layout/Shell";
import { useThumbnails } from "./RowThumb";
import { askConfirm } from "./Confirm";

/** A person's picture with "Vælg billede", "Skift billede" and "Fjern billede" (migration 0016). */
export function PersonPhoto({ personId, name }: { personId: string; name: string }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const doc = useThumbnails("person")?.get(personId) ?? null;
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!doc) {
      setUrl(null);
      return;
    }
    let made: string | null = null;
    let cancelled = false;
    session.env.fs
      .readFile(session.archive.path(documentRelPath(doc.sha256, doc.ext)))
      .then((bytes) => {
        if (cancelled || typeof URL.createObjectURL !== "function") return;
        made = URL.createObjectURL(new Blob([bytes.slice()], { type: doc.mime }));
        setUrl(made);
      })
      .catch(() => !cancelled && setUrl(null));
    return () => {
      cancelled = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [doc, session.env, session.archive]);

  const refresh = () => qc.invalidateQueries({ queryKey: ["documents"] });
  const choose = useMutation({
    mutationFn: async () => {
      const [p] = await pickFiles(`Vælg billede af ${name}`, { filterName: "Billeder", extensions: PHOTO_EXTS });
      if (!p) return;
      const r = await importDocument(session.env, session.archive, session.ctx(), p, { source: "drop", title: name });
      await setPersonPhoto(session.ctx(), personId, String(r.document.id));
    },
    onSuccess: refresh,
    onError: (e) => toast(errorText(e), "error"),
  });
  const remove = useMutation({
    mutationFn: () => setPersonPhoto(session.ctx(), personId, null),
    onSuccess: refresh,
    onError: (e) => toast(errorText(e), "error"),
  });
  const ro = session.archive.readOnly;

  return (
    <div className="person-photo row">
      <span className="person-photo-frame">
        {url ? <img src={url} alt={`Billede af ${name}`} /> : <UserRound size={40} aria-hidden="true" />}
      </span>
      <span className="row tight">
        <button type="button" onClick={() => choose.mutate()} disabled={ro || choose.isPending}>
          {doc ? "Skift billede" : "Vælg billede"}
        </button>
        {doc && (
          <button type="button" onClick={async () => (await askConfirm({ title: `Fjern billedet af ${name}?`, message: "Selve billedet bevares under Dokumenter.", confirmLabel: "Fjern billede" })) && remove.mutate()} disabled={ro || remove.isPending}>
            Fjern billede
          </button>
        )}
      </span>
    </div>
  );
}
