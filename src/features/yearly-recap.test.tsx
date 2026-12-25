// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { YearlyRecapExperience } from "./yearly-recap";

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("yearly recap experience", () => {
  it("opens without optional yearbook note data", () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({
      matches: false,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })));
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

    const root = createRoot(document.createElement("div"));
    act(() => root.render(
      <YearlyRecapExperience
        games={[]}
        onClose={() => {}}
        onOpenGame={() => {}}
      />,
    ));

    expect(document.querySelector('[role="dialog"][aria-label="Gaming year retrospective"]')).not.toBeNull();
    expect(document.body.textContent).toContain("01 / 07");

    act(() => root.unmount());
  });
});
