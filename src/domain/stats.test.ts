import { describe, expect, it } from "vitest";
import type { Game } from "./game";
import { build, index } from "./stats";

const game = (patch: Partial<Game> = {}): Game => ({
  id: "game",
  title: "Game",
  platform: "PC",
  genre: "Adventure",
  tags: [],
  status: "Completed",
  notes: "",
  favorite: false,
  totalSeconds: 0,
  createdAt: "2006-01-01",
  ...patch,
});

const activityCalendar = (games: Game[], year?: number) =>
  build("activity", index(games), games, year).charts.find((chart) => chart.id === "calendar")!;

describe("Activity calendar year filtering", () => {
  it("shows only events from the selected year for games spanning multiple years", () => {
    const games = [
      game({ startedAt: "2006-04-12", finishedAt: "2016-08-02" }),
      game({ id: "second", startedAt: "2006-04-12", finishedAt: "2006-04-13" }),
    ];

    const calendar = activityCalendar(games, 2006);

    expect(calendar.title).toBe("Activity calendar · 2006");
    expect(calendar.option?.calendar.range).toBe("2006");
    expect(calendar.option?.series[0].data).toEqual([
      ["2006-04-12", 2],
      ["2006-04-13", 1],
    ]);
  });

  it("keeps the latest event year for the all-time calendar", () => {
    const games = [game({ startedAt: "2006-04-12", finishedAt: "2016-08-02" })];

    const calendar = activityCalendar(games);

    expect(calendar.title).toBe("Activity calendar · 2016");
    expect(calendar.option?.series[0].data).toEqual([["2016-08-02", 1]]);
  });
});
