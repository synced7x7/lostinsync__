import { describe, expect, it } from "vitest";
import type { Game } from "./game";
import { getMemories } from "./memories";

const game = (patch: Partial<Game> = {}): Game => ({
  id: "game",
  title: "Game",
  platform: "PC",
  genre: "Adventure",
  tags: [],
  status: "Backlog",
  notes: "",
  favorite: false,
  totalSeconds: 0,
  createdAt: "2020-01-01T12:00:00.000Z",
  ...patch,
});

describe("getMemories", () => {
  it("collects dated library events and sorts the newest year first", () => {
    const games = [
      game({ id: "older", title: "Older", startedAt: "2020-06-12", releaseDate: "2018-06-12" }),
      game({ id: "newer", title: "Newer", finishedAt: "2024-06-12", lastPlayedAt: "2023-06-12" }),
      game({ id: "added", title: "Added", createdAt: "2022-06-12" }),
    ];

    expect(getMemories(games, new Date(2025, 5, 12)).map(({ kind, year }) => [kind, year])).toEqual([
      ["completed", 2024],
      ["last-played", 2023],
      ["added", 2022],
      ["started", 2020],
      ["released", 2018],
    ]);
  });

  it("excludes the selected year and dates on other days", () => {
    const games = [
      game({ id: "same-year", createdAt: "2025-06-12T10:00:00.000Z" }),
      game({ id: "future", startedAt: "2026-06-12" }),
      game({ id: "other-day", finishedAt: "2024-06-13" }),
    ];

    expect(getMemories(games, new Date(2025, 5, 12))).toEqual([]);
  });

  it("ignores invalid dates and returns no results for an invalid selected date", () => {
    expect(getMemories([game({ releaseDate: "2021-02-29" })], new Date(2025, 1, 28))).toEqual([]);
    expect(getMemories([game()], new Date(Number.NaN))).toEqual([]);
  });
});
