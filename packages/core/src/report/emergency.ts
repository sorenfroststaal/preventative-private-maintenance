/**
 * Nødmappe (Beredskab, schemaVersion 36): a printable PDF with the crisis plan, contacts, health,
 * insurance, the grab-and-go bag, the stock and contact cards for the children. Made locally; no
 * network. Another user's private health and private items are left out.
 */
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import type { DbAdapter } from "../db/adapter";
import { crisisPlan, GRAB_BAG_CHECKLIST, householdChildren } from "../repo/crisisPlan";
import { preparednessStatus } from "../repo/preparedness";
import { formatQuantity } from "../repo/stock";
import { fmtDate, safe, Writer } from "./insurance";

export interface EmergencyFolderOptions {
  today: string;
  userId: string;
  hiddenItems?: Set<string>;
}

export async function generateEmergencyFolder(db: DbAdapter, opts: EmergencyFolderOptions): Promise<Uint8Array> {
  const plan = await crisisPlan(db, { userId: opts.userId, today: opts.today, hiddenItems: opts.hiddenItems });
  const status = await preparednessStatus(db, opts.today, { hiddenItems: opts.hiddenItems });
  const children = await householdChildren(db, opts.today);
  const doc = await PDFDocument.create();
  doc.setTitle("Nødmappe");
  doc.setCreator("PPM");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const w = new Writer(doc, font, bold);
  const grey: [number, number, number] = [0.4, 0.4, 0.4];
  const h1 = (t: string) => w.text(t, { size: 18, bold: true });
  const h2 = (t: string) => {
    w.ensure(40);
    w.gap(8);
    w.text(t, { size: 13, bold: true });
  };
  const line = (t: string, extra: { bold?: boolean; size?: number } = {}) => w.text(t, { size: extra.size ?? 10.5, bold: extra.bold });

  // 1. Cover and numbers
  w.text("Nødmappe", { size: 28, bold: true });
  w.gap(4);
  w.text(`Udskrevet ${fmtDate(opts.today)}${plan.address ? ` · ${plan.address}` : ""}`, { size: 11, color: grey });
  w.gap(10);
  w.text("Opbevar mappen et kendt sted, fx sammen med beredskabstasken, og print en ny, når noget ændrer sig.", { size: 10, color: grey });
  h2("Vigtige numre");
  for (const n of plan.official) line(`${n.phone}   ${n.label}`, { bold: n.phone === "112" });
  if (plan.householdContacts.length || plan.contacts.length) {
    h2("Kontakter");
    for (const c of [...plan.householdContacts, ...plan.contacts]) line(`${c.name}${c.role ? ` (${c.role})` : ""}${c.phone ? `   ${c.phone}` : ""}`);
  }
  if (plan.policies.length) {
    h2("Forsikringer");
    for (const p of plan.policies) line(`${p.title}${p.insurer ? ` – ${p.insurer}` : ""}${p.policy_number ? `, police ${p.policy_number}` : ""}${p.phone ? `   Skadetelefon: ${p.phone}` : ""}`);
  }

  // 2. Plan per scenario
  w.newPage();
  h1("Kriseplan");
  for (const s of plan.scenarios) {
    h2(s.label);
    if (s.responsible) line(`Ansvarlig: ${s.responsible}`);
    if (s.meeting_point) line(`Mødested: ${s.meeting_point}`, { bold: true });
    for (const step of s.steps.split("\n").filter((x) => x.trim())) line(`•  ${step.trim()}`);
    for (const p of s.places) line(`Placering – ${p.label}: ${[p.where, p.note].filter(Boolean).join(". ") || "ikke angivet"}`);
  }

  // 3. Health
  w.newPage();
  h1("Helbred");
  w.text("Medicin, allergier og blodtype til redningsfolk og læger.", { size: 10, color: grey });
  for (const h of plan.health) {
    h2(`${h.name}${h.birth ? ` (født ${h.birth.length === 4 ? h.birth : fmtDate(h.birth)})` : ""}`);
    if (h.hidden) {
      line("Helbredsoplysningerne er private.", {});
      continue;
    }
    line(`Blodtype: ${h.blood_type ?? "ikke angivet"}`);
    line(`Medicin: ${h.medication.length ? h.medication.join("; ") : "ingen registreret"}`);
    line(`Allergier: ${h.allergies.length ? h.allergies.join("; ") : "ingen registreret"}`);
  }

  // 4. Bag and stock
  w.newPage();
  h1("Beredskabstaske og lager");
  if (plan.bags.length === 0) line("Ingen opbevaring er markeret som beredskabstaske.");
  for (const b of plan.bags) {
    h2(`${b.name}${b.where && b.where !== b.name ? ` (${b.where})` : ""}`);
    if (!b.items.length) line("Tasken er tom i PPM.");
    for (const i of b.items) line(`[  ]  ${i.name}${i.quantity ? `, ${formatQuantity(i.quantity, i.unit)}` : ""}${i.expiry_date ? `, holdbar til ${fmtDate(i.expiry_date)}` : ""}`);
  }
  h2("Huskeliste til tasken");
  for (const t of GRAB_BAG_CHECKLIST) line(`[  ]  ${t}`);
  h2(`Lager til ${status.days} døgn (${status.persons} personer)`);
  for (const l of status.lines.filter((x) => x.required || x.items.length)) {
    const amount = l.need !== null ? `${(l.have ?? 0).toLocaleString("da-DK")} af ${l.need.toLocaleString("da-DK")} ${l.unit}` : `${l.items.filter((i) => !i.expired).length} varer`;
    line(`${l.ok ? "OK" : "MANGLER"}  ${l.label}: ${amount}`, { bold: !l.ok });
  }

  // 5. Contact cards for the children (cut out)
  if (children.length) {
    w.newPage();
    h1("Kontaktkort til børn");
    w.text("Klip kortene ud, og læg dem i skoletasken eller jakken.", { size: 10, color: grey });
    w.gap(10);
    const people = [...plan.householdContacts, ...plan.contacts.filter((c) => c.on_child_card)].slice(0, 5);
    for (const child of children) {
      w.ensure(150);
      const top = w.y;
      w.page.drawRectangle({ x: w.margin, y: top - 140, width: 260, height: 140, borderColor: rgb(0.5, 0.5, 0.5), borderWidth: 1, borderDashArray: [4, 3] });
      const at = (t: string, dy: number, size = 10, isBold = false) =>
        w.page.drawText(safe(isBold ? bold : font, t), { x: w.margin + 10, y: top - dy, size, font: isBold ? bold : font, color: rgb(0.1, 0.1, 0.1) });
      at(child.name, 20, 13, true);
      if (plan.address) at(plan.address, 36, 9);
      let dy = 54;
      if (!people.length) at("Skriv mor og fars telefonnumre her:", dy, 9.5);
      for (const c of people) {
        at(`${c.name}${c.role ? ` (${c.role})` : ""}: ${c.phone ?? ""}`, dy, 9.5);
        dy += 14;
      }
      at("Ved fare: ring 112", 130, 10, true);
      w.y = top - 155;
    }
  }

  w.gap(16);
  w.text("Kilder: borger.dk (Forberedt på kriser) og Beredskabsstyrelsen (brs.dk). Tjek dem for de nyeste råd.", { size: 9, color: grey });
  return doc.save();
}
