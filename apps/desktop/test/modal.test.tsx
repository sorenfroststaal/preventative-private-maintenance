import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Modal } from "../src/components/ui";

/** A parent that re-renders on demand, with an inline onClose (a new function every render). */
function Harness({ onClose }: { onClose(): void }) {
  const [n, setN] = useState(0);
  return (
    <div>
      <button onClick={() => setN((x) => x + 1)}>Opdatér {n}</button>
      <Modal title="Ny kontakt" onClose={() => onClose()}>
        <label>
          Navn
          <input aria-label="Navn" />
        </label>
      </Modal>
    </div>
  );
}

describe("Modal", () => {
  it("focuses the first field (not Luk) and keeps focus there when the page behind re-renders", () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    const input = screen.getByLabelText("Navn");
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: "Netbutik" } });
    // A background refresh re-renders the parent; focus must stay in the field being typed in.
    act(() => screen.getByRole("button", { name: /^Opdatér/ }).click());
    act(() => screen.getByRole("button", { name: /^Opdatér/ }).click());
    input.focus();
    act(() => screen.getByRole("button", { name: /^Opdatér/ }).click());
    expect(document.activeElement).toBe(input);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
