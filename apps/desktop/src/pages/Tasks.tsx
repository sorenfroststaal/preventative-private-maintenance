import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import {
  completeOccurrence,
  createTask,
  listOccurrenceHistory,
  listTasksWithOpen,
  parseRecurrence,
  setOccurrenceDueDate,
  updateEntity,
  type TaskListRow,
} from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { describeRecurrence, formatDate, MODULE_LABELS, MONTH_NAMES } from "../lib/format";
import { emptyRecurrenceForm, toRecurrence, type RecurrenceFormState } from "../lib/recurrenceForm";
import { useToast } from "../layout/Shell";
import { useModuleOn } from "../lib/moduleSwitches";
import { EmptyState, PageTitle, NewButton } from "../components/visual";
import { Cells, useColumnTable, type ColumnDef } from "../components/ColumnMenu";
import { includesText, Modal, rowProps } from "../components/ui";
import { DetailPanel } from "../components/DetailPanel";
import { NoMatchRow, TableToolbar } from "../components/TableToolbar";
import { askConfirm } from "../components/Confirm";
import { QueryRow } from "../components/QueryState";
import { useHideTargets } from "../app/privacy";

/** Columns of the task list, with the shared sort and filter menu (Excel-style). */
const TASK_COLUMNS: ColumnDef<TaskListRow>[] = [
  { key: "title", label: "Opgave", text: (t) => t.title },
  { key: "type", label: "Opgavetype", text: (t) => t.task_type },
  { key: "module", label: "Modul", text: (t) => MODULE_LABELS[t.module] ?? t.module },
  { key: "category", label: "Kategori", text: (t) => t.category ?? "" },
  { key: "recurrence", label: "Gentagelse", text: (t) => describeRecurrence(parseRecurrence(t.recurrence_json)) },
  {
    key: "next",
    label: "Næste",
    type: "date",
    text: (t) => (t.occurrence_id ? (t.due_date ? formatDate(t.due_date) : "Dato mangler") : "Afsluttet"),
    value: (t) => (t.occurrence_id ? (t.due_date ?? null) : null),
    group: (t) => (t.occurrence_id ? (t.due_date ? t.due_date.slice(0, 4) : "Dato mangler") : "Afsluttet"),
  },
];

export function Tasks() {
  const { archive } = useSession();
  const [params, setParams] = useSearchParams();
  const [showNew, setShowNew] = useState(false);
  const [q, setQ] = useState("");
  const hideTargets = useHideTargets();
  const tasks = useQuery({ queryKey: ["tasks"], queryFn: async () => hideTargets(await listTasksWithOpen(archive.db), (t) => [t.target_type, t.target_id]) });
  const selectedId = params.get("id");
  const all = useMemo(() => tasks.data ?? [], [tasks.data]);
  const searched = useMemo(() => all.filter((t) => includesText(t as unknown as Record<string, unknown>, ["title", "task_type", "category"], q)), [all, q]);
  const table = useColumnTable(searched, TASK_COLUMNS, { id: "tasks" });
  const rows = table.rows;
  const selected = tasks.data?.find((t) => t.task_id === selectedId) ?? null;

  return (
    <section>
      <div className="page-header">
        <PageTitle module="tasks" />
        <NewButton onClick={() => setShowNew(true)} disabled={archive.readOnly}>
          Ny opgave
        </NewButton>
      </div>
      {showNew && <NewTaskForm onClose={() => setShowNew(false)} />}
      <TableToolbar search={q} onSearch={setQ} table={table} total={all.length} shown={rows.length} noun="opgaver" />
      <div className="split">
        <table className="list" aria-label="Opgaver">
          <thead>
            <tr>
              {table.heads()}
            </tr>
          </thead>
          <tbody>
            <QueryRow query={tasks} what="Opgaverne" span={table.span} />
            {rows.map((t) => (
              <tr key={t.task_id} {...rowProps(t.task_id === selectedId, () => setParams({ id: t.task_id }))}>
                <Cells table={table}>
                  <td>{t.title}</td>
                  <td>{t.task_type}</td>
                  <td>{MODULE_LABELS[t.module] ?? t.module}</td>
                  <td>{t.category}</td>
                  <td>{describeRecurrence(parseRecurrence(t.recurrence_json))}</td>
                  <td>{t.occurrence_id ? (t.due_date ? formatDate(t.due_date) : <span className="muted">Dato mangler</span>) : "Afsluttet"}</td>
                </Cells>
              </tr>
            ))}
            <NoMatchRow span={table.span} noun="opgaver" show={all.length > 0 && rows.length === 0} />
            {tasks.data && all.length === 0 && (
              <tr>
                <td colSpan={table.span}>
                  <EmptyState module="tasks" text="Saml tilbagevendende opgaver med påmindelser ét sted." action="Opret din første opgave" onAction={() => setShowNew(true)} disabled={archive.readOnly} />
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {selected && <TaskDetail key={`${selected.task_id}:${selected.occurrence_id ?? ""}`} task={selected} onClose={() => setParams({})} />}
      </div>
    </section>
  );
}

function TaskDetail({ task, onClose }: { task: TaskListRow; onClose(): void }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const today = session.env.clock.today();
  const [completedDate, setCompletedDate] = useState(today);
  const [note, setNote] = useState("");
  const [postpone, setPostpone] = useState(task.due_date ?? "");
  const history = useQuery({
    queryKey: ["task-history", task.task_id],
    queryFn: () => listOccurrenceHistory(session.archive.db, task.task_id),
  });
  const refresh = () =>
    Promise.all([qc.invalidateQueries({ queryKey: ["tasks"] }), qc.invalidateQueries({ queryKey: ["task-history", task.task_id] })]);

  const complete = useMutation({
    mutationFn: (skip: boolean) =>
      completeOccurrence(session.ctx(), task.occurrence_id!, { completedDate, note: note || null, skip }),
    onSuccess: async (r) => {
      setNote("");
      toast(r.next ? `Næste gang: ${formatDate(r.next.due_date as string)}` : "Opgaven er afsluttet");
      await refresh();
    },
    onError: (e) => toast(errorText(e), "error"),
  });
  const archiveTask = useMutation({
    mutationFn: () => updateEntity(session.ctx(), "task", task.task_id, { status: "archived" }),
    onSuccess: async () => {
      toast("Opgaven er arkiveret");
      onClose();
      await qc.invalidateQueries({ queryKey: ["tasks"] });
      await qc.invalidateQueries({ queryKey: ["dashboard"] });
      await qc.invalidateQueries({ queryKey: ["calendar"] });
    },
    onError: (e) => toast(errorText(e), "error"),
  });
  const move = useMutation({
    mutationFn: () => setOccurrenceDueDate(session.ctx(), task.occurrence_id!, postpone || null),
    onSuccess: refresh,
    onError: (e) => toast(errorText(e), "error"),
  });

  return (
    <DetailPanel
      title={task.title}
      label="Opgavedetaljer"
      onClose={onClose}
      actions={
        <button
          type="button"
          className="link"
          disabled={session.archive.readOnly || archiveTask.isPending}
          onClick={async () => (await askConfirm({ title: "Arkivér opgaven?", message: "Den forsvinder fra listen og kalenderen, men historikken bevares og kan findes i eksporten.", confirmLabel: "Arkivér" })) && archiveTask.mutate()}
        >
          Arkivér
        </button>
      }
    >
      <p className="muted">
        {task.task_type} · {describeRecurrence(parseRecurrence(task.recurrence_json))}
      </p>
      {task.occurrence_id ? (
        <>
          <p>
            Forfalder: <strong>{task.due_date ? formatDate(task.due_date) : "dato mangler"}</strong>
          </p>
          <fieldset disabled={session.archive.readOnly}>
            <legend>Markér som udført</legend>
            <label>
              Udført dato
              <input type="date" value={completedDate} onChange={(e) => setCompletedDate(e.target.value)} />
            </label>
            <label>
              Note
              <input value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            <div className="row">
              <button className="primary" onClick={() => complete.mutate(false)} disabled={complete.isPending}>
                Udført
              </button>
              <button onClick={() => complete.mutate(true)} disabled={complete.isPending}>
                Spring over
              </button>
            </div>
          </fieldset>
          <fieldset disabled={session.archive.readOnly}>
            <legend>{task.due_date ? "Udskyd" : "Angiv dato"}</legend>
            <div className="row">
              <input type="date" aria-label="Ny dato" value={postpone} onChange={(e) => setPostpone(e.target.value)} />
              <button onClick={() => move.mutate()} disabled={move.isPending}>
                Gem dato
              </button>
            </div>
          </fieldset>
        </>
      ) : (
        <p className="muted">Ingen åben forekomst.</p>
      )}
      <h3>Historik</h3>
      <ul className="plain">
        {(history.data ?? []).map((o) => (
          <li key={String(o.id)} className="line">
            <span>{formatDate(o.completed_date as string)}</span>
            <span>{o.status === "done" ? "Udført" : "Sprunget over"}</span>
            <span className="muted">{(o.note as string) ?? ""}</span>
          </li>
        ))}
        {history.data?.length === 0 && <li className="muted">Ingen historik endnu.</li>}
      </ul>
    </DetailPanel>
  );
}

function NewTaskForm({ onClose }: { onClose(): void }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [title, setTitle] = useState("");
  const moduleOn = useModuleOn();
  const [module, setModule] = useState(() => (moduleOn("maintenance") ? "maintenance" : "custom"));
  const [description, setDescription] = useState("");
  const [due, setDue] = useState("");
  const [rec, setRec] = useState<RecurrenceFormState>(emptyRecurrenceForm);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = toRecurrence(rec);
    if ("error" in r) return setError(r.error);
    try {
      await createTask(session.ctx(), {
        title,
        module: module as never,
        description: description || null,
        recurrence: r.value,
        firstDueDate: due || null,
      });
      await qc.invalidateQueries({ queryKey: ["tasks"] });
      toast("Opgaven er oprettet");
      onClose();
    } catch (err) {
      setError(errorText(err));
    }
  }

  const set = (patch: Partial<RecurrenceFormState>) => setRec((r) => ({ ...r, ...patch }));

  return (
    <Modal title="Ny opgave" onClose={onClose} wide>
    <form onSubmit={submit} aria-label="Ny opgave">
      <div className="grid2">
        <label>
          Titel
          <input required value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>
          Modul
          <select value={module} onChange={(e) => setModule(e.target.value)}>
            {Object.entries(MODULE_LABELS).filter(([k]) => k === module || moduleOn(k)).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="span2">
          Beskrivelse
          <input value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <label>
          Gentagelse
          <select value={rec.kind} onChange={(e) => set({ kind: e.target.value as RecurrenceFormState["kind"] })}>
            <option value="none">Ingen (engangsopgave)</option>
            <option value="fixed">Fast dato</option>
            <option value="interval">Interval efter udførelse</option>
          </select>
        </label>
        {rec.kind !== "none" && (
          <div className="row">
            <label>
              Hver
              <input type="number" min={1} value={rec.every} onChange={(e) => set({ every: e.target.value })} className="short" />
            </label>
            <label>
              Enhed
              <select value={rec.unit} onChange={(e) => set({ unit: e.target.value as RecurrenceFormState["unit"] })}>
                <option value="day">dag(e)</option>
                <option value="week">uge(r)</option>
                <option value="month">måned(er)</option>
                <option value="year">år</option>
              </select>
            </label>
            {rec.kind === "fixed" && rec.unit === "year" && (
              <label>
                Måned
                <select value={rec.month} onChange={(e) => set({ month: e.target.value })}>
                  {MONTH_NAMES.map((m, i) => (
                    <option key={m} value={i + 1}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {rec.kind === "fixed" && (rec.unit === "year" || rec.unit === "month") && (
              <label>
                Dag
                <input type="number" min={1} max={31} value={rec.day} onChange={(e) => set({ day: e.target.value })} className="short" />
              </label>
            )}
          </div>
        )}
        <label>
          Første forfaldsdato
          <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          <span className="small muted">
            {rec.kind === "fixed" ? "Tom: beregnes ud fra den faste dato." : "Tom: markeres som manglende dato."}
          </span>
        </label>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row">
        <button className="primary" type="submit">
          Opret
        </button>
        <button type="button" onClick={onClose}>
          Annullér
        </button>
      </div>
    </form>
    </Modal>
  );
}
