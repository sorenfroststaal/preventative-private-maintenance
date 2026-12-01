import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { bbrLabel, bbrOverview, type BuildingRow, type Row } from "@ppm/core";
import { useSession } from "../app/session";
import { EntityForm } from "./EntityForm";
import { ArchiveButton } from "./ArchiveButton";
import { Empty, Modal } from "./ui";
import { formatDate } from "../lib/format";
import { PROPERTY_BBR_FIELDS } from "../lib/entityFields";

const m2 = (v: unknown) => (typeof v === "number" ? `${v.toLocaleString("da-DK")} m²` : "");
const val = (v: unknown) => (v === null || v === undefined || v === "" ? "" : String(v));

/** Label/value pairs, leaving out empty values. */
function Facts({ items }: { items: [string, string][] }) {
  const shown = items.filter(([, v]) => v !== "");
  if (shown.length === 0) return null;
  return (
    <dl className="kv">
      {shown.map(([k, v]) => (
        <div key={k} style={{ display: "contents" }}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function buildingFacts(b: BuildingRow): [string, string][] {
  return [
    ["Bygningsnummer", val(b.bbr_building_number)],
    ["Anvendelse", bbrLabel("use_code", b.use_code)],
    ["Opført", val(b.construction_year)],
    ["Om- eller tilbygget", val(b.rebuild_year)],
    ["Bebygget areal", m2(b.built_area_m2)],
    ["Samlet bygningsareal", m2(b.total_floor_area_m2)],
    ["Boligareal", m2(b.residential_area_m2)],
    ["Erhvervsareal", m2(b.commercial_area_m2)],
    ["Kælder", m2(b.basement_area_m2)],
    ["Udnyttet tagetage", m2(b.attic_area_m2)],
    ["Etager", val(b.floors)],
    ["Ydervæg", bbrLabel("wall_material", b.wall_material)],
    ["Tag", bbrLabel("roof_material", b.roof_material)],
    ["Varmeinstallation", bbrLabel("heating_installation", b.heating_installation)],
    ["Opvarmningsmiddel", bbrLabel("heating_medium", b.heating_medium)],
    ["Supplerende varme", bbrLabel("supplementary_heating", b.supplementary_heating)],
    ["Vandforsyning", bbrLabel("water_supply", b.water_supply)],
    ["Afløb", bbrLabel("drainage", b.drainage)],
    ["Boligenheder", val(b.units)],
    ["Værelser", val(b.rooms)],
    ["Toiletter", val(b.toilets)],
    ["Badeværelser", val(b.bathrooms)],
    ["Noter", val(b.notes)],
  ];
}

/** BBR data for one property: its own data, its buildings, totals and maintenance hints (migration 0022). */
export function PropertyBbr({ property }: { property: Row }) {
  const { archive } = useSession();
  const pid = String(property.id);
  const [editProperty, setEditProperty] = useState(false);
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const q = useQuery({ queryKey: ["property_building", "bbr", pid], queryFn: () => bbrOverview(archive.db, pid) });
  const o = q.data;
  return (
    <div className="bbr">
      <div className="header-row">
        <h4>BBR</h4>
        <button className="link" onClick={() => setEditProperty(true)} disabled={archive.readOnly}>
          Redigér BBR-oplysninger
        </button>
      </div>
      <Facts
        items={[
          ["BFE-nummer", val(property.bfe_number)],
          ["Matrikel", val(property.cadastral_number)],
          ["Kommune", val(property.municipality)],
          ["Grundareal", m2(property.plot_area_m2)],
          ["BBR-meddelelse", property.bbr_date ? formatDate(String(property.bbr_date)) : ""],
          ["Bygninger", o && o.totals.buildings > 0 ? String(o.totals.buildings) : ""],
          ["Bebygget areal i alt", o && o.totals.built_area_m2 > 0 ? m2(o.totals.built_area_m2) : ""],
          ["Boligareal i alt", o && o.totals.residential_area_m2 > 0 ? m2(o.totals.residential_area_m2) : ""],
          ["Erhvervsareal i alt", o && o.totals.commercial_area_m2 > 0 ? m2(o.totals.commercial_area_m2) : ""],
          ["Ældste bygning", val(o?.totals.oldest_construction_year)],
        ]}
      />
      {o && o.attention.length > 0 && (
        <div className="warning" role="note" aria-label="Opmærksomhedspunkter fra BBR">
          <strong>Værd at vide ved vedligehold</strong>
          <ul>
            {o.attention.map((a) => (
              <li key={a.key}>{a.text}</li>
            ))}
          </ul>
        </div>
      )}
      {(o?.buildings ?? []).map((b) => (
        <details key={b.id} className="bbr-building">
          <summary>
            <strong>{b.name}</strong>
            <span className="muted">
              {[bbrLabel("use_code", b.use_code), b.construction_year ? `opført ${b.construction_year}` : "", m2(b.built_area_m2)].filter(Boolean).join(" · ")}
            </span>
          </summary>
          <Facts items={buildingFacts(b)} />
          <span className="row tight">
            <button className="link" onClick={() => setEditing(b)} disabled={archive.readOnly}>
              Redigér
            </button>
            <ArchiveButton type="property_building" id={b.id} label="Bygningen" />
          </span>
        </details>
      ))}
      {o && o.buildings.length === 0 && <Empty>Ingen bygninger endnu. Tast dem ind fra boligens BBR-meddelelse (bbr.dk).</Empty>}
      <button onClick={() => setEditing("new")} disabled={archive.readOnly}>
        Tilføj bygning
      </button>
      {editProperty && (
        <Modal title="BBR-oplysninger" onClose={() => setEditProperty(false)}>
          <EntityForm type="property" row={property} fields={PROPERTY_BBR_FIELDS} onSaved={() => setEditProperty(false)} onCancel={() => setEditProperty(false)} />
        </Modal>
      )}
      {editing && (
        <Modal title={editing === "new" ? "Ny bygning" : "Redigér bygning"} onClose={() => setEditing(null)}>
          <EntityForm
            type="property_building"
            row={editing === "new" ? null : editing}
            fixed={{ property_id: pid }}
            onSaved={() => setEditing(null)}
            onCancel={() => setEditing(null)}
          />
        </Modal>
      )}
    </div>
  );
}
