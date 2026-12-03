import { ExternalLink, FolderOpen } from "lucide-react";
import { documentRelPath, type Row } from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { openFile, revealFile } from "../platform/tauri";
import { useToast } from "../layout/Shell";
import { IconButton, TextIconButton } from "./visual";

/**
 * "Åbn originalt dokument" and "Vis i Stifinder" for a document in the archive. Opening and
 * revealing are read-only, so they also work in a read-only archive.
 * `compact` shows icon buttons (lists of attachments), otherwise buttons with text.
 */
export function DocumentFileActions({ doc, compact = false }: { doc: Row; compact?: boolean }) {
  const { archive } = useSession();
  const toast = useToast();
  const name = String(doc.title ?? doc.filename);
  const path = () => archive.path(documentRelPath(String(doc.sha256), String(doc.ext)));
  const run = (action: (p: string) => Promise<void>) => () => {
    action(path()).catch((e: unknown) => toast(errorText(e), "error"));
  };
  if (compact)
    return (
      <span className="row-actions">
        <IconButton icon={ExternalLink} label={`Åbn originalt dokument: ${name}`} onClick={run(openFile)} />
        <IconButton icon={FolderOpen} label={`Vis i Stifinder: ${name}`} onClick={run(revealFile)} />
      </span>
    );
  return (
    <div className="row">
      <TextIconButton icon={ExternalLink} onClick={run(openFile)}>
        Åbn originalt dokument
      </TextIconButton>
      <TextIconButton icon={FolderOpen} onClick={run(revealFile)}>
        Vis i Stifinder
      </TextIconButton>
    </div>
  );
}
