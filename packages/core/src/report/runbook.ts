/**
 * Køreplan som PDF (Beredskab, schemaVersion 37): the runbook for a death, serious illness or fire, for
 * survivors who do not use PPM. For a death it also has the person's funeral wishes, who to tell and what
 * PPM knows (testaments, pensions, insurance, loans, recurring expenses, homes, accounts and cars). Made
 * locally; no network.
 */
import { PDFDocument, StandardFonts } from "pdf-lib";
import type { DbAdapter } from "../db/adapter";
import {
  deathNotifyList,
  estateOverview,
  funeralWish,
  FUNERAL_CEREMONIES,
  FUNERAL_FORMS,
  PHASE_LABELS,
  PHASES,
  RUNBOOK_INTRO,
  RUNBOOK_LABELS,
  runbookEvents,
  runbookSteps,
  type EstateLine,
  type Runbook,
} from "../repo/runbooks";
import { fmtDate, Writer } from "./insurance";

export interface RunbookPdfOptions {
  today: string;
  runbook: Runbook;
  /** The person it is about (the deceased or the ill); null = the household in general. */
  personId?: string | null;
  /** A running event: its checklist with dates and what is done is printed instead of the plan. */
  eventId?: string | null;
}

const fmtDue = (days: number | null) => (days === null ? "" : days === 0 ? "Samme dag" : days === 1 ? "Inden 1 dag" : `Inden ${days} dage`);

export async function generateRunbookPdf(db: DbAdapter, opts: RunbookPdfOptions): Promise<Uint8Array> {
  const event = opts.eventId ? (await runbookEvents(db, { today: opts.today, includeClosed: true, id: opts.eventId }))[0] : undefined;
  const runbook = event?.runbook ?? opts.runbook;
  const personId = event?.person_id ?? opts.personId ?? null;
  const [person] = personId ? await db.select<{ name: string }>("SELECT name FROM person WHERE id = ?", [personId]) : [];
  const doc = await PDFDocument.create();
  doc.setTitle(`Køreplan – ${RUNBOOK_LABELS[runbook]}`);
  doc.setCreator("PPM");
  const w = new Writer(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));
  const grey: [number, number, number] = [0.4, 0.4, 0.4];
  const h2 = (t: string) => {
    w.ensure(40);
    w.gap(8);
    w.text(t, { size: 13, bold: true });
  };
  const line = (t: string, bold = false) => w.text(t, { size: 10.5, bold });
  const small = (t: string) => w.text(t, { size: 9.5, color: grey });

  w.text(`Køreplan: ${RUNBOOK_LABELS[runbook]}`, { size: 24, bold: true });
  w.gap(4);
  w.text([person?.name, event ? `${fmtDate(event.event_date)}` : null, `udskrevet ${fmtDate(opts.today)}`].filter(Boolean).join(" · "), { size: 11, color: grey });
  w.gap(6);
  small(RUNBOOK_INTRO[runbook]);

  if (event) {
    for (const phase of PHASES) {
      const steps = event.steps.filter((s) => s.phase === phase);
      if (!steps.length) continue;
      h2(PHASE_LABELS[phase]);
      for (const s of steps) {
        line(`${s.done_date ? "[x]" : "[  ]"}  ${s.title}${s.due_date ? ` – senest ${fmtDate(s.due_date)}` : ""}`, s.overdue);
        const extra = [s.responsible ? `Ansvarlig: ${s.responsible}` : null, s.note].filter(Boolean).join(". ");
        if (extra) small(`       ${extra}`);
      }
    }
  } else {
    const steps = await runbookSteps(db, runbook);
    for (const phase of PHASES) {
      const inPhase = steps.filter((s) => s.phase === phase);
      if (!inPhase.length) continue;
      h2(PHASE_LABELS[phase]);
      for (const s of inPhase) {
        line(`[  ]  ${s.title}${s.due_days !== null ? ` – ${fmtDue(s.due_days).toLowerCase()}` : ""}`);
        const extra = [s.responsible ? `Ansvarlig: ${s.responsible}` : null, s.note].filter(Boolean).join(". ");
        if (extra) small(`       ${extra}`);
      }
    }
  }

  if (runbook === "death") {
    if (personId) {
      const wish = await funeralWish(db, personId);
      w.newPage();
      w.text(`Ønsker til begravelsen${person ? ` – ${person.name}` : ""}`, { size: 18, bold: true });
      if (!wish) line("Ingen ønsker er skrevet ned i PPM.");
      else {
        const rows: [string, unknown][] = [
          ["Form", wish.form ? FUNERAL_FORMS[String(wish.form)] : null],
          ["Ceremoni", wish.ceremony ? FUNERAL_CEREMONIES[String(wish.ceremony)] : null],
          ["Sted", wish.place],
          ["Gravsted", wish.resting_place],
          ["Musik og salmer", wish.music],
          ["Bedemand", [wish.undertaker, wish.undertaker_phone].filter(Boolean).join(", ") || null],
          ["Øvrige ønsker", wish.wishes],
        ];
        for (const [k, v] of rows) if (v) line(`${k}: ${String(v)}`);
        if (wish.registered === 1) small("Ønskerne er også registreret hos myndighederne.");
      }
    }
    const notify = await deathNotifyList(db, personId);
    h2("Hvem skal have besked");
    if (!notify.length) line("Ingen er skrevet på listen i PPM.");
    for (const n of notify) line(`[  ]  ${n.name}${n.relation ? ` (${n.relation})` : ""}${n.phone ? `   ${n.phone}` : ""}${n.email ? `   ${n.email}` : ""}`);

    const estate = await estateOverview(db, personId);
    w.newPage();
    w.text("Det ved PPM", { size: 18, bold: true });
    small("Oplysningerne er fra PPM på udskriftsdatoen. Kontakt selskaberne for de nyeste tal.");
    const section = (title: string, lines: EstateLine[]) => {
      if (!lines.length) return;
      h2(title);
      for (const l of lines) {
        line(l.title, true);
        if (l.detail) small(`   ${l.detail}`);
      }
    };
    section("Testamente, ægtepagt og fuldmagt", estate.testaments);
    section("Pension og livsforsikring", estate.pensions);
    section("Forsikringer", estate.policies);
    section("Lån", estate.loans);
    section("Faste udgifter og abonnementer", estate.recurring);
    section("Boliger", estate.properties);
    section("Konti", estate.accounts);
    section("Biler", estate.vehicles);
  }

  w.gap(16);
  w.text("Kilde: borger.dk (Når livet slutter). Frister og regler kan ændre sig – tjek dem for jeres egen situation.", { size: 9, color: grey });
  return doc.save();
}
