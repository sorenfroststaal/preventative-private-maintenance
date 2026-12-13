import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import { StatusBar } from "../src/components/StatusBar";
import { setStatusInfo, transactionCountText } from "../src/lib/statusInfo";
import {
  _resetZoomForTests,
  clampZoom,
  getZoom,
  handleZoomKey,
  handleZoomWheel,
  initZoom,
  stepZoom,
} from "../src/lib/zoom";
import { _resetPageForTests, getPage, handlePrintKey, initPage, normalizePage, pageRule, printPage, setPage } from "../src/lib/printing";

const css = readFileSync(join(__dirname, "../src/styles.css"), "utf8");
const printCss = css.slice(css.indexOf("@media print"));

function key(k: string, opts: KeyboardEventInit = {}) {
  return new KeyboardEvent("keydown", { key: k, ctrlKey: true, cancelable: true, ...opts });
}

beforeEach(() => {
  localStorage.clear();
  _resetZoomForTests();
  _resetPageForTests();
});
afterEach(cleanup);

describe("UI zoom (status bar)", () => {
  it("clamps to 50–200 % and steps between the Office-like presets", () => {
    expect(clampZoom(0.1)).toBe(0.5);
    expect(clampZoom(3)).toBe(2);
    expect(clampZoom(Number.NaN)).toBe(1);
    expect(stepZoom(1, 1)).toBe(1.1);
    expect(stepZoom(1, -1)).toBe(0.9);
    expect(stepZoom(1.17, 1)).toBe(1.25);
    expect(stepZoom(1.17, -1)).toBe(1.1);
    expect(stepZoom(2, 1)).toBe(2);
    expect(stepZoom(0.5, -1)).toBe(0.5);
  });

  it("Ctrl +, Ctrl − and Ctrl 0 change the level, which is applied and saved", () => {
    const plus = key("+");
    expect(handleZoomKey(plus)).toBe(true);
    expect(plus.defaultPrevented).toBe(true);
    expect(getZoom()).toBe(1.1);
    expect(document.documentElement.style.getPropertyValue("--ui-zoom")).toBe("1.1");
    expect(localStorage.getItem("ppm.zoom")).toBe("1.1");
    handleZoomKey(key("-"));
    handleZoomKey(key("-"));
    expect(getZoom()).toBe(0.9);
    handleZoomKey(key("0"));
    expect(getZoom()).toBe(1);
    expect(document.documentElement.style.getPropertyValue("--ui-zoom")).toBe("");
    // Without Ctrl nothing happens.
    expect(handleZoomKey(new KeyboardEvent("keydown", { key: "+" }))).toBe(false);
    expect(getZoom()).toBe(1);
  });

  it("Ctrl + wheel zooms; a plain wheel does not", () => {
    handleZoomWheel(new WheelEvent("wheel", { deltaY: -100, ctrlKey: true, cancelable: true }));
    expect(getZoom()).toBe(1.1);
    handleZoomWheel(new WheelEvent("wheel", { deltaY: 100, cancelable: true }));
    expect(getZoom()).toBe(1.1);
  });

  it("the saved level is restored at start-up", () => {
    localStorage.setItem("ppm.zoom", "1.5");
    initZoom();
    expect(getZoom()).toBe(1.5);
    expect(document.documentElement.style.getPropertyValue("--ui-zoom")).toBe("1.5");
  });

  it("the status bar shows the version, and its buttons, slider and menu set the zoom", () => {
    render(<StatusBar version="9.8.7" />);
    expect(screen.getByText("PPM version 9.8.7")).toBeInTheDocument();
    const pct = screen.getByRole("combobox", { name: "Zoom i procent" }) as HTMLSelectElement;
    expect(pct.selectedOptions[0]!.textContent).toBe("100 %");
    fireEvent.click(screen.getByRole("button", { name: "Zoom ind" }));
    expect(pct.selectedOptions[0]!.textContent).toBe("110 %");
    fireEvent.click(screen.getByRole("button", { name: "Zoom ud" }));
    fireEvent.click(screen.getByRole("button", { name: "Zoom ud" }));
    expect(pct.selectedOptions[0]!.textContent).toBe("90 %");
    fireEvent.change(screen.getByRole("slider", { name: "Zoomniveau" }), { target: { value: "135" } });
    expect(getZoom()).toBe(1.35);
    // A level between the presets is shown in the menu too.
    expect(pct.selectedOptions[0]!.textContent).toBe("135 %");
    fireEvent.change(pct, { target: { value: "2" } });
    expect(getZoom()).toBe(2);
    expect(screen.getByRole("button", { name: "Zoom ind" })).toBeDisabled();
  });
});

describe("Page layout and printing", () => {
  it("view and orientation are normalized, applied to <html> and saved", () => {
    expect(normalizePage({ view: "x", orientation: 3 })).toEqual({ view: "normal", orientation: "portrait" });
    setPage({ view: "page", orientation: "landscape" });
    expect(document.documentElement.dataset.view).toBe("page");
    expect(document.documentElement.dataset.orientation).toBe("landscape");
    expect(document.getElementById("ppm-page-style")!.textContent).toContain("size: A4 landscape");
    expect(JSON.parse(localStorage.getItem("ppm.page")!)).toEqual({ view: "page", orientation: "landscape" });
    _resetPageForTests();
    initPage();
    expect(getPage()).toEqual({ view: "page", orientation: "landscape" });
  });

  it("the @page rules set A4 in the chosen orientation, margins and page numbers", () => {
    expect(pageRule("portrait")).toBe("@page { size: A4 portrait; }");
    expect(css).toMatch(/@page \{\s*margin: 14mm 12mm 16mm;/);
    expect(css).toContain('content: "Side " counter(page) " af " counter(pages);');
  });

  it("Udskriv and Ctrl+P open the print dialog with the chosen orientation", () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => undefined);
    render(<StatusBar version="1" />);
    fireEvent.change(screen.getByRole("combobox", { name: "Papirretning" }), { target: { value: "landscape" } });
    fireEvent.click(screen.getByRole("button", { name: /Udskriv/ }));
    expect(print).toHaveBeenCalledTimes(1);
    expect(document.getElementById("ppm-page-style")!.textContent).toContain("A4 landscape");
    const e = key("p");
    handlePrintKey(e);
    expect(e.defaultPrevented).toBe(true);
    expect(print).toHaveBeenCalledTimes(2);
    printPage();
    expect(print).toHaveBeenCalledTimes(3);
    print.mockRestore();
  });

  it("the Sidelayout button switches the view and shows which is chosen", () => {
    render(<StatusBar version="1" />);
    const normal = screen.getByRole("button", { name: "Normal visning" });
    const page = screen.getByRole("button", { name: "Sidelayout" });
    expect(normal).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(page);
    expect(page).toHaveAttribute("aria-pressed", "true");
    expect(normal).toHaveAttribute("aria-pressed", "false");
    expect(document.documentElement.dataset.view).toBe("page");
  });

  it("the print stylesheet hides the menu and status bar, prints scroll areas in full and repeats table headings", () => {
    expect(printCss).toMatch(/\.sidebar,[\s\S]*\.statusbar,[\s\S]*display: none !important/);
    expect(printCss).toMatch(/\.scroll-x,[\s\S]*overflow: visible !important;\s*max-height: none !important/);
    expect(printCss).toMatch(/thead \{\s*display: table-header-group;/);
    expect(printCss).toMatch(/tr,[\s\S]*break-inside: avoid/);
    expect(printCss).toMatch(/zoom: 1 !important/);
    expect(css).toMatch(/zoom: var\(--ui-zoom, 1\)/);
    expect(printCss).toMatch(/\.print-header \{\s*display: flex;/);
    expect(css).toMatch(/html\[data-view="page"\] \.sheet \{\s*width: 210mm;/);
  });
});

describe("page info in the status bar (13.12.2026)", () => {
  it("formats the shown count out of the total", () => {
    expect(transactionCountText(5000, 12345)).toBe("Viser 5.000 af 12.345 posteringer");
    expect(transactionCountText(120, 120)).toBe("Viser 120 posteringer");
    expect(transactionCountText(1, undefined)).toBe("Viser 1 postering");
  });

  it("shows the info a page publishes next to the version, and hides it again", () => {
    render(<StatusBar version="1.2.3" />);
    expect(screen.queryByRole("status")).toBeNull();
    act(() => setStatusInfo("Viser 2 af 3 posteringer"));
    expect(screen.getByRole("status")).toHaveTextContent("Viser 2 af 3 posteringer");
    act(() => setStatusInfo(null));
    expect(screen.queryByRole("status")).toBeNull();
  });
});
