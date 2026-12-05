import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { TabPanel, Tabs } from "./ui";

const tabs = [
  { key: "a", label: "Alpha" },
  { key: "b", label: "Beta" },
];

function Harness({ prefix = "t1", showPanel = true }) {
  const [active, setActive] = useState("a");
  return (
    <div>
      <Tabs tabs={tabs} active={active} onChange={setActive} idPrefix={prefix} />
      {showPanel && (
        <TabPanel prefix={prefix} tabKey={active}>
          <p>panel-{active}</p>
        </TabPanel>
      )}
    </div>
  );
}

describe("Tabs ↔ TabPanel ARIA relationships", () => {
  it("active tab's aria-controls resolves to a mounted tabpanel", () => {
    render(<Harness />);
    const tab = screen.getByRole("tab", { name: "Alpha" });
    const controls = tab.getAttribute("aria-controls");
    expect(controls).toBe("t1-panel-a");
    const panel = document.getElementById(controls);
    expect(panel).not.toBeNull();
    expect(panel).toHaveAttribute("role", "tabpanel");
    expect(panel).toHaveAttribute("aria-labelledby", "t1-tab-a");
    expect(panel).toHaveAttribute("tabindex", "0");
  });

  it("inactive tab has no aria-controls while its panel is unmounted", () => {
    render(<Harness />);
    expect(screen.getByRole("tab", { name: "Beta" })).not.toHaveAttribute("aria-controls");
  });

  it("switching tabs updates aria-selected and the panel relationship", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("tab", { name: "Beta" }));
    const beta = screen.getByRole("tab", { name: "Beta" });
    expect(beta).toHaveAttribute("aria-selected", "true");
    expect(beta.getAttribute("aria-controls")).toBe("t1-panel-b");
    expect(document.getElementById("t1-panel-b")).toHaveTextContent("panel-b");
    expect(screen.getByRole("tab", { name: "Alpha" })).not.toHaveAttribute("aria-controls");
  });

  it("no dangling aria-controls when the panel is not rendered", () => {
    render(<Harness showPanel={false} />);
    for (const tab of screen.getAllByRole("tab")) {
      const id = tab.getAttribute("aria-controls");
      if (id) expect(document.getElementById(id)).not.toBeNull();
    }
    expect(document.querySelectorAll("[role='tabpanel']")).toHaveLength(0);
  });

  it("two Tabs instances produce unique IDs", () => {
    render(
      <div>
        <Harness prefix="one" />
        <Harness prefix="two" />
      </div>,
    );
    const ids = [...document.querySelectorAll("[id]")].map((el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(screen.getAllByRole("tab")).toHaveLength(4);
  });

  it("keyboard navigation still works with idPrefix", () => {
    render(<Harness />);
    const alpha = screen.getByRole("tab", { name: "Alpha" });
    alpha.focus();
    fireEvent.keyDown(alpha, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "Beta" })).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(document.activeElement, { key: "Home" });
    expect(screen.getByRole("tab", { name: "Alpha" })).toHaveAttribute("aria-selected", "true");
  });
});
