import { describe, expect, it } from "vitest";
import type { Game } from "./game";
import { buildYearlyRecap, yearlyRecapYears } from "./yearly-recap";

const game = (patch: Partial<Game> = {}): Game => ({
  id: "game",
  title: "Game",
  platform: "PC",
  genre: "RPG",
  tags: [],
  status: "Completed",
  notes: "",
  favorite: false,
  totalSeconds: 0,
  createdAt: "2024-01-01",
  ...patch,
});

describe("yearly retrospective data", () => {
  it("separates starts, finishes and library additions while counting unique played games", () => {
    const games = [
      game({ id: "a", title: "A", createdAt: "2023-12-01", startedAt: "2024-01-02", finishedAt: "2024-02-03" }),
      game({ id: "b", title: "B", createdAt: "2024-03-01", startedAt: "2024-03-02", status: "Playing" }),
    ];

    const recap = buildYearlyRecap(games, 2024);

    expect(recap.startedGames.map(({ id }) => id)).toEqual(["a", "b"]);
    expect(recap.completedGames.map(({ id }) => id)).toEqual(["a"]);
    expect(recap.addedGames.map(({ id }) => id)).toEqual(["b"]);
    expect(recap.playedGames.map(({ id }) => id)).toEqual(["a", "b"]);
    expect(recap.activeDays).toBe(3);
    expect(recap.months[0].started).toBe(1);
    expect(recap.months[1].completed).toBe(1);
    expect(recap.months[2].added).toBe(1);
  });

  it("derives comparison-ready taste and a journey without treating lifetime playtime as yearly", () => {
    const games = [
      game({ id: "past", startedAt: "2022-01-01", genres: ["RPG"] }),
      game({ id: "year", startedAt: "2024-01-01", finishedAt: "2024-01-03", genres: ["RPG", "Adventure"], totalSeconds: 7200 }),
    ];

    const recap = buildYearlyRecap(games, 2024);

    expect(recap.newGenres).toEqual(["Adventure"]);
    expect(recap.longestJourney).toEqual({ game: games[1], days: 3 });
    expect(recap.lifetimeSeconds).toBe(7200);
    expect(recap.identity.title).toBe("The First Chapter");
  });

  it("offers years with recorded events and includes the current year", () => {
    const games = [game({ createdAt: "2023-12-31", startedAt: "invalid", finishedAt: "2028-01-01" })];

    expect(yearlyRecapYears(games, 2025)).toEqual([2025, 2023]);
  });
});
