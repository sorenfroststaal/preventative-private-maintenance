import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { EMPTY_CELL, emptyCell } from "../src/components/ColumnMenu";
import { rowProps } from "../src/components/ui";
import { NewButton } from "../src/components/visual";
import { LoadError, QueryRow } from "../src/components/QueryState";
import { ALL_LABEL, CHOOSE_LABEL, emptyChoice, NONE_LABEL, newOptionLabel } from "../src/lib/choices";
import { MODULE_LABELS } from "../src/lib/format";
import { modernSearch, routeFor } from "../src/lib/routes";

/** The shared pieces of the second UI review (v0.5.0): each test fails if its piece is removed. */
describe("uniform UI (review 2)", () => {
  it("11: dropdowns use the same empty choices and the same '+ Ny …' option", () => {
    expect(CHOOSE_LABEL).toBe("– vælg –");
    expect(NONE_LABEL).toBe("– ingen –");
    expect(ALL_LABEL).toBe("Alle");
    expect(emptyChoice(true)).toBe("– vælg –");
    expect(emptyChoice(false)).toBe("– ingen –");
    expect(newOptionLabel("Nyt rum")).toBe("+ Nyt rum…");
  });

  it("12: an empty table cell, or one with only '–', shows the grey dash", () => {
    const { container } = render(
      <table>
        <tbody>
          <tr>
            {emptyCell(<td>{null}</td>)}
            {emptyCell(<td>–</td>)}
            {emptyCell(<td>{""}</td>)}
            {emptyCell(<td>Indhold</td>)}
          </tr>
        </tbody>
      </table>,
    );
    const cells = [...container.querySelectorAll("td")];
    expect(cells.map((c) => c.textContent)).toEqual(["–", "–", "–", "Indhold"]);
    expect(cells.slice(0, 3).every((c) => c.querySelector(".empty-cell.muted"))).toBe(true);
    expect(cells[3]!.querySelector(".empty-cell")).toBeNull();
    expect(EMPTY_CELL).toBeTruthy();
  });

  it("7: a row opens on click, Enter and Space, but not on keys pressed in a control inside it", () => {
    const open = vi.fn();
    render(
      <table>
        <tbody>
          <tr {...rowProps(false, open)} data-testid="row">
            <td>
              <input aria-label="Felt" />
            </td>
          </tr>
        </tbody>
      </table>,
    );
    const row = screen.getByTestId("row");
    fireEvent.click(row);
    fireEvent.keyDown(row, { key: "Enter" });
    fireEvent.keyDown(row, { key: " " });
    expect(open).toHaveBeenCalledTimes(3);
    fireEvent.keyDown(screen.getByLabelText("Felt"), { key: " " });
    expect(open).toHaveBeenCalledTimes(3);
  });

  it("5: the Ny-button is primary with a plus icon", () => {
    render(<NewButton>Ny bil</NewButton>);
    const b = screen.getByRole("button", { name: "Ny bil" });
    expect(b).toHaveClass("primary", "new-button");
    expect(b.querySelector("svg[aria-hidden='true']")).not.toBeNull();
  });

  it("13: loading and a failed load are shown in the table instead of an empty list", () => {
    const refetch = vi.fn();
    const { rerender } = render(
      <table>
        <tbody>
          <QueryRow query={{ isPending: true, isError: false, error: null, refetch }} what="Bilerne" span={3} />
        </tbody>
      </table>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Indlæser…");
    rerender(
      <table>
        <tbody>
          <QueryRow query={{ isPending: false, isError: true, error: new Error("Databasen er låst"), refetch }} what="Bilerne" span={3} />
        </tbody>
      </table>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Bilerne kunne ikke hentes: Databasen er låst");
    fireEvent.click(screen.getByRole("button", { name: "Prøv igen" }));
    expect(refetch).toHaveBeenCalled();
    rerender(<LoadError what="Sagerne" error="nej" />);
    expect(screen.queryByRole("button", { name: "Prøv igen" })).toBeNull();
  });

  it("9: the task module 'maintenance' has the menu's name", () => {
    expect(MODULE_LABELS.maintenance).toBe("Arbejdsordrer");
  });

  it("14: every page names its tab ?tab= and the chosen row ?id=; old links are rewritten", () => {
    expect(routeFor("task", "t1")).toBe("/opgaver?id=t1");
    expect(routeFor("gift", "g1")).toBe("/bolig?tab=gifts&id=g1");
    expect(routeFor("loan", "l1")).toBe("/okonomi?tab=loans&id=l1");
    expect(routeFor("comm_case", "c1")).toBe("/kommunikation?id=c1");
    expect(modernSearch("?task=t1")).toBe("?id=t1");
    expect(modernSearch("?part=p1")).toBe("?id=p1&tab=parts");
    expect(modernSearch("?tab=pets&pet=p2")).toBe("?tab=pets&id=p2");
    expect(modernSearch("?liste=person")).toBe("?tab=person");
    expect(modernSearch("?sag=c1&fane=contacts")).toBe("?tab=contacts&id=c1");
    expect(modernSearch("?tab=loans&id=l1")).toBeNull();
    expect(modernSearch("")).toBeNull();
  });
});
