import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Field } from "./ui";

describe("Field accessibility", () => {
  it("links label to control via generated id when htmlFor is absent", () => {
    render(
      <Field label="Patient name">
        <input className="input" />
      </Field>,
    );
    const input = screen.getByLabelText("Patient name");
    expect(input.id).toBeTruthy();
  });

  it("exposes required state via aria-required without native required", () => {
    render(
      <Field label="Dose" required>
        <input className="input" />
      </Field>,
    );
    const input = screen.getByLabelText(/Dose/);
    expect(input).toHaveAttribute("aria-required", "true");
    expect(input).not.toHaveAttribute("required");
  });

  it("optional fields get no required semantics", () => {
    render(
      <Field label="Notes">
        <input className="input" />
      </Field>,
    );
    expect(screen.getByLabelText("Notes")).not.toHaveAttribute("aria-required");
  });

  it("error sets aria-invalid, role=alert message, and aria-describedby link", () => {
    render(
      <Field label="Fee" error="Fee must be positive" required>
        <input className="input" />
      </Field>,
    );
    const input = screen.getByLabelText(/Fee/);
    expect(input).toHaveAttribute("aria-invalid", "true");
    const describedBy = input.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    const errorEl = document.getElementById(describedBy);
    expect(errorEl).toHaveTextContent("Fee must be positive");
    expect(errorEl).toHaveAttribute("role", "alert");
  });

  it("clearing the error removes invalid state and stale description", () => {
    const { rerender } = render(
      <Field label="Fee" error="bad" required>
        <input className="input" />
      </Field>,
    );
    const input = screen.getByLabelText(/Fee/);
    expect(input).toHaveAttribute("aria-invalid", "true");
    rerender(
      <Field label="Fee" required>
        <input className="input" />
      </Field>,
    );
    expect(input).not.toHaveAttribute("aria-invalid");
    expect(input.getAttribute("aria-describedby") || "").not.toContain("-error");
  });

  it("generates unique error ids for multiple Fields", () => {
    render(
      <div>
        <Field label="A" error="e1"><input className="input" /></Field>
        <Field label="B" error="e2"><input className="input" /></Field>
      </div>,
    );
    const ids = [...document.querySelectorAll(".field-error")].map((el) => el.id);
    expect(new Set(ids).size).toBe(2);
  });

  it("preserves a child's own aria-describedby by merging", () => {
    render(
      <Field label="X" hint="helper" error="oops">
        <input className="input" aria-describedby="custom-hint" />
      </Field>,
    );
    const input = screen.getByLabelText("X");
    expect(input.getAttribute("aria-describedby")).toContain("custom-hint");
    expect(input.getAttribute("aria-describedby")).toContain("-error");
  });

  it("retains an explicit child id that matches htmlFor", () => {
    render(
      <Field label="Code" htmlFor="code-input">
        <input className="input" id="code-input" />
      </Field>,
    );
    expect(screen.getByLabelText("Code")).toHaveAttribute("id", "code-input");
  });

  it("htmlFor wins over a mismatched child id so the label still associates", () => {
    render(
      <Field label="Code" htmlFor="code-input">
        <input className="input" id="other-id" />
      </Field>,
    );
    expect(screen.getByLabelText("Code")).toHaveAttribute("id", "code-input");
  });

  it("every aria-describedby token resolves to a real element", () => {
    render(
      <div>
        <span id="custom">c</span>
        <Field label="X" hint="helper" error="oops">
          <input className="input" aria-describedby="custom" />
        </Field>
      </div>,
    );
    const tokens = screen.getByLabelText("X").getAttribute("aria-describedby").split(" ");
    tokens.forEach((id) => expect(document.getElementById(id)).not.toBeNull());
    expect(tokens).toEqual(expect.arrayContaining(["custom"]));
    expect(tokens.some((t) => t.endsWith("-error"))).toBe(true);
    expect(tokens.some((t) => t.endsWith("-hint"))).toBe(true);
  });

  it("clearing an error preserves hint and child descriptions", () => {
    const { rerender } = render(
      <div>
        <span id="custom">c</span>
        <Field label="X" hint="helper" error="oops">
          <input className="input" aria-describedby="custom" />
        </Field>
      </div>,
    );
    const input = screen.getByLabelText("X");
    rerender(
      <div>
        <span id="custom">c</span>
        <Field label="X" hint="helper">
          <input className="input" aria-describedby="custom" />
        </Field>
      </div>,
    );
    const tokens = input.getAttribute("aria-describedby").split(" ");
    expect(tokens).toContain("custom");
    expect(tokens.some((t) => t.endsWith("-hint"))).toBe(true);
    expect(tokens.some((t) => t.endsWith("-error"))).toBe(false);
    tokens.forEach((id) => expect(document.getElementById(id)).not.toBeNull());
  });

  it("renders no error element or alert role when error is absent", () => {
    render(
      <Field label="Y">
        <input className="input" />
      </Field>,
    );
    expect(document.querySelector(".field-error")).toBeNull();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
