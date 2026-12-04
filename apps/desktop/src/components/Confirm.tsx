import { useEffect, useState } from "react";
import { Modal } from "./ui";

/**
 * One confirmation dialog for the whole app (archive, remove, reject …), in the app's own style
 * instead of the browser's grey window.confirm. Call `askConfirm` from anywhere; the dialog is drawn
 * by the single <ConfirmHost /> in the shell.
 */
export interface ConfirmOptions {
  /** The question, e.g. "Arkivér bilen?". */
  title: string;
  /** What happens, e.g. "Data bevares og kan findes i eksporten." */
  message?: string;
  /** The confirming button, e.g. "Arkivér"; default "OK". */
  confirmLabel?: string;
  /** The cancelling button; default "Annullér". */
  cancelLabel?: string;
}

interface Pending extends ConfirmOptions {
  resolve(ok: boolean): void;
}

let show: ((p: Pending) => void) | null = null;

/** Asks the user and resolves to true when they confirm. Without a host (outside the shell) the browser's dialog is used. */
export function askConfirm(opts: ConfirmOptions): Promise<boolean> {
  if (!show) return Promise.resolve(window.confirm([opts.title, opts.message].filter(Boolean).join(" ")));
  const open = show;
  return new Promise((resolve) => open({ ...opts, resolve }));
}

/** Draws the dialog asked for with askConfirm; mounted once in the shell. */
export function ConfirmHost() {
  const [pending, setPending] = useState<Pending | null>(null);
  useEffect(() => {
    const own = (p: Pending) =>
      setPending((prev) => {
        // A new question replaces one that was never answered (counts as cancelled).
        prev?.resolve(false);
        return p;
      });
    show = own;
    return () => {
      if (show === own) show = null;
    };
  }, []);
  if (!pending) return null;
  const answer = (ok: boolean) => {
    pending.resolve(ok);
    setPending(null);
  };
  return (
    <Modal title={pending.title} onClose={() => answer(false)}>
      <div className="confirm">
        {pending.message && <p>{pending.message}</p>}
        <div className="row">
          <button type="button" className="primary" onClick={() => answer(true)}>
            {pending.confirmLabel ?? "OK"}
          </button>
          <button type="button" onClick={() => answer(false)}>
            {pending.cancelLabel ?? "Annullér"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
