import { useMutation, useQueryClient } from "@tanstack/react-query";
import { archiveEntity, type EntityType } from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { useToast } from "../layout/Shell";
import { askConfirm } from "./Confirm";

/** Archives (never deletes) a primary entity (spec README "Sletning"), after the shared confirmation dialog. */
export function ArchiveButton({ type, id, label, onDone }: { type: EntityType; id: string; label: string; onDone?(): void }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const m = useMutation({
    mutationFn: () => archiveEntity(session.ctx(), type, id),
    onSuccess: async () => {
      await qc.invalidateQueries();
      toast(`${label} er arkiveret`);
      onDone?.();
    },
    onError: (e) => toast(errorText(e), "error"),
  });
  return (
    <button
      type="button"
      className="link"
      disabled={session.archive.readOnly || m.isPending}
      onClick={async () => {
        const ok = await askConfirm({ title: `Arkivér ${label.toLowerCase()}?`, message: "Data bevares og kan findes i eksporten.", confirmLabel: "Arkivér" });
        if (ok) m.mutate();
      }}
    >
      Arkivér
    </button>
  );
}
