import type { Game } from "./game";

export type YearlyEventKind = "started" | "completed" | "added";
export type YearlyEvent = { id: string; date: string; kind: YearlyEventKind; game: Game };
export type YearlyCount = { name: string; count: number };
export type YearlyMonth = { month: number; started: number; completed: number; added: number; activeDays: number };

export type YearlyRecapData = {
  year: number;
  events: YearlyEvent[];
  activityByDay: Record<string, number>;
  months: YearlyMonth[];
  startedGames: Game[];
  completedGames: Game[];
  addedGames: Game[];
  playedGames: Game[];
  activeDays: number;
  longestRecordedStreak: number;
  busiestWeekday?: string;
  genres: YearlyCount[];
  platforms: YearlyCount[];
  franchises: YearlyCount[];
  developers: YearlyCount[];
  newGenres: string[];
  topRatedGames: Game[];
  sameYearReleases: Game[];
  lifetimeSeconds: number;
  currentAchievements: { achieved: number; total: number };
  firstUnlockGames: Game[];
  longestJourney?: { game: Game; days: number };
  identity: { title: string; reason: string };
};

const DAY_MS = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function dateStamp(value?: string): string | undefined {
  if (!value) return undefined;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString().slice(0, 10) : undefined;
}

function yearOf(value?: string): number | undefined {
  const stamp = dateStamp(value);
  return stamp ? Number(stamp.slice(0, 4)) : undefined;
}

function uniqueNames(values: string[]): string[] {
  const names = new Map<string, string>();
  for (const value of values) {
    const clean = value.trim();
    if (clean && !names.has(clean.toLocaleLowerCase())) names.set(clean.toLocaleLowerCase(), clean);
  }
  return [...names.values()];
}

function gameGenres(game: Game): string[] {
  return uniqueNames(game.genres?.length ? game.genres : (game.genre ?? "").split(","));
}

function rankCounts(games: Game[], getNames: (game: Game) => string[]): YearlyCount[] {
  const counts = new Map<string, number>();
  games.forEach((game) => uniqueNames(getNames(game)).forEach((name) => counts.set(name, (counts.get(name) ?? 0) + 1)));
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function yearlyRecapYears(games: Game[], currentYear = new Date().getFullYear()): number[] {
  const years = new Set<number>([currentYear]);
  for (const game of games) {
    for (const value of [game.startedAt, game.finishedAt, game.createdAt]) {
      const year = yearOf(value);
      if (year !== undefined && year <= currentYear) years.add(year);
    }
  }
  return [...years].sort((a, b) => b - a);
}

export function buildYearlyRecap(games: Game[], year: number): YearlyRecapData {
  const events: YearlyEvent[] = [];
  const fields: [YearlyEventKind, keyof Pick<Game, "startedAt" | "finishedAt" | "createdAt">][] = [
    ["started", "startedAt"],
    ["completed", "finishedAt"],
    ["added", "createdAt"],
  ];

  for (const game of games) {
    for (const [kind, field] of fields) {
      const date = dateStamp(game[field]);
      if (date?.startsWith(String(year))) events.push({ id: `${game.id}:${kind}:${date}`, date, kind, game });
    }
  }

  events.sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind) || a.game.title.localeCompare(b.game.title));
  const startedGames = events.filter((event) => event.kind === "started").map((event) => event.game);
  const completedGames = events.filter((event) => event.kind === "completed").map((event) => event.game);
  const addedGames = events.filter((event) => event.kind === "added").map((event) => event.game);
  const playedGames = [...new Map(
    events.filter((event) => event.kind !== "added").map((event) => [event.game.id, event.game])
  ).values()];
  const activityByDay: Record<string, number> = {};
  const months = MONTHS.map((_, index) => ({
    month: index + 1,
    started: 0,
    completed: 0,
    added: 0,
    activeDays: 0,
  }));

  for (const event of events) {
    if (event.kind === "added") continue;
    activityByDay[event.date] = (activityByDay[event.date] ?? 0) + 1;
    const month = months[Number(event.date.slice(5, 7)) - 1];
    if (event.kind === "started") month.started++;
    else month.completed++;
  }
  events.forEach((event) => {
    if (event.kind === "added") months[Number(event.date.slice(5, 7)) - 1].added++;
  });
  Object.keys(activityByDay).forEach((date) => { months[Number(date.slice(5, 7)) - 1].activeDays++; });

  const dayStamps = Object.keys(activityByDay).sort();
  let longestRecordedStreak = 0;
  let streak = 0;
  let previous = 0;
  const weekdays = new Map<number, number>();
  for (const stamp of dayStamps) {
    const [y, m, d] = stamp.split("-").map(Number);
    const time = Date.UTC(y, m - 1, d);
    streak = previous && time - previous === DAY_MS ? streak + 1 : 1;
    longestRecordedStreak = Math.max(longestRecordedStreak, streak);
    previous = time;
    const weekday = new Date(time).getUTCDay();
    weekdays.set(weekday, (weekdays.get(weekday) ?? 0) + 1);
  }
  const busiestWeekdayIndex = [...weekdays].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0];
  const genres = rankCounts(playedGames, gameGenres);
  const historicalGenres = new Set<string>();
  for (const game of games) {
    const startedYear = yearOf(game.startedAt);
    const completedYear = yearOf(game.finishedAt);
    if ((startedYear !== undefined && startedYear < year) || (completedYear !== undefined && completedYear < year)) {
      gameGenres(game).forEach((genre) => historicalGenres.add(genre.toLocaleLowerCase()));
    }
  }
  const newGenres = genres.map(({ name }) => name).filter((name) => !historicalGenres.has(name.toLocaleLowerCase()));
  const currentAchievements = playedGames.reduce((totals, game) => ({
    achieved: totals.achieved + (game.storeAchievements?.achieved ?? 0),
    total: totals.total + (game.storeAchievements?.total ?? 0),
  }), { achieved: 0, total: 0 });
  const firstUnlockGames = playedGames.filter((game) =>
    game.storeAchievements?.firstUnlockUnix !== undefined &&
    new Date(game.storeAchievements.firstUnlockUnix * 1000).getUTCFullYear() === year
  );
  const longestJourney = completedGames
    .map((game) => {
      const start = Date.parse(game.startedAt ?? "");
      const finish = Date.parse(game.finishedAt ?? "");
      return Number.isFinite(start) && Number.isFinite(finish) && finish >= start
        ? { game, days: Math.floor((finish - start) / DAY_MS) + 1 }
        : undefined;
    })
    .filter((entry): entry is { game: Game; days: number } => entry !== undefined)
    .sort((a, b) => b.days - a.days)[0];
  const identity = identifyYear(playedGames, startedGames, completedGames, addedGames, genres, newGenres);

  return {
    year,
    events,
    activityByDay,
    months,
    startedGames,
    completedGames,
    addedGames,
    playedGames,
    activeDays: dayStamps.length,
    longestRecordedStreak,
    busiestWeekday: busiestWeekdayIndex === undefined ? undefined : WEEKDAYS[busiestWeekdayIndex],
    genres,
    platforms: rankCounts(playedGames, (game) => game.playedPlatforms?.length ? game.playedPlatforms : [game.platform]),
    franchises: rankCounts(playedGames, (game) => game.franchises ?? []),
    developers: rankCounts(playedGames, (game) => game.developer ? [game.developer] : []),
    newGenres,
    topRatedGames: [...playedGames].filter((game) => (game.rating ?? 0) > 0).sort((a, b) =>
      (b.rating ?? 0) - (a.rating ?? 0) || Number(b.favorite) - Number(a.favorite) || a.title.localeCompare(b.title)
    ).slice(0, 5),
    sameYearReleases: playedGames.filter((game) => yearOf(game.releaseDate) === year),
    lifetimeSeconds: playedGames.reduce((total, game) => total + Math.max(0, game.totalSeconds || 0), 0),
    currentAchievements,
    firstUnlockGames,
    longestJourney,
    identity,
  };
}

function identifyYear(
  played: Game[],
  started: Game[],
  completed: Game[],
  added: Game[],
  genres: YearlyCount[],
  newGenres: string[],
): YearlyRecapData["identity"] {
  if (played.length < 3 && completed.length < 2 && added.length < 3) {
    return { title: "The First Chapter", reason: "A few recorded moments are the start of a story." };
  }
  if (added.length >= 4 && added.length > played.length) {
    return { title: "The Collector", reason: `${added.length} games joined your library this year.` };
  }
  if (completed.length >= 3 && completed.length >= started.length) {
    return { title: "The Finisher", reason: `${completed.length} games have a recorded completion this year.` };
  }
  if (genres.length >= 4 && newGenres.length >= 2) {
    return { title: "The Explorer", reason: `You explored ${genres.length} genres, including ${newGenres.length} new-to-your-recorded-history.` };
  }
  if (played.length >= 3 && genres[0] && genres[0].count / played.length >= 0.65) {
    return { title: "The Specialist", reason: `${genres[0].name} shaped most of your recorded game activity.` };
  }
  return { title: "The All-Rounder", reason: "Your recorded activity crossed different games and experiences." };
}
