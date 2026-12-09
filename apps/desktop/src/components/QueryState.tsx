import { errorText } from "../app/session";

/** The part of a query result the components below read. */
interface QueryLike {
  isPending: boolean;
  isError: boolean;
  error: unknown;
  refetch(): unknown;
}

/** "Indlæser…" in the same place and style everywhere. */
export function Loading({ text = "Indlæser…" }: { text?: string }) {
  return (
    <p className="muted loading" role="status">
      {text}
    </p>
  );
}

/**
 * A spinner with a text ("Eksporterer…", "Importerer…") while a long job runs, so the user can see
 * that something happens. Announced to screen readers (role="status").
 */
export function BusyIndicator({ text }: { text: string }) {
  return (
    <p className="busy-indicator" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      {text}
    </p>
  );
}

/** Resolves after the browser has had a chance to paint, so a BusyIndicator shows before heavy work starts. */
export function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => setTimeout(resolve, 0));
    else setTimeout(resolve, 0);
  });
}

/** "<What> kunne ikke hentes: <reason>" with Prøv igen, instead of an empty table. */
export function LoadError({ what, error, onRetry }: { what: string; error: unknown; onRetry?(): void }) {
  return (
    <p className="error load-failed" role="alert">
      {what} kunne ikke hentes: {errorText(error)}
      {onRetry && (
        <>
          {" "}
          <button type="button" className="link" onClick={onRetry}>
            Prøv igen
          </button>
        </>
      )}
    </p>
  );
}

/** Loading or the error for a query, or nothing once the data is there. */
export function QueryStatus({ query, what }: { query: QueryLike; what: string }) {
  if (query.isError) return <LoadError what={what} error={query.error} onRetry={() => void query.refetch()} />;
  if (query.isPending) return <Loading />;
  return null;
}

/** The same as a table row (inside <tbody>), spanning every column. */
export function QueryRow({ query, what, span }: { query: QueryLike; what: string; span: number }) {
  if (!query.isError && !query.isPending) return null;
  return (
    <tr className="query-state">
      <td colSpan={span}>
        <QueryStatus query={query} what={what} />
      </td>
    </tr>
  );
}
