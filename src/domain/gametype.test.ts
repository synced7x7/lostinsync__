import { describe, expect, it } from "vitest";
import { countGameTypes } from "./gametype";

describe("countGameTypes", () => {
  it("counts known game types, unset types, and the total", () => {
    const counts = countGameTypes([
      { gameType: "main_game" },
      { gameType: "Main Game" },
      { gameType: "expansion" },
      {},
    ]);

    expect(counts.find((type) => type.label === "All types")?.count).toBe(4);
    expect(counts.find((type) => type.label === "Main game")?.count).toBe(2);
    expect(counts.find((type) => type.label === "Expansion")?.count).toBe(1);
    expect(counts.find((type) => type.label === "Type not set")?.count).toBe(1);
  });
});
