import type { Game } from "./game";

export type MemoryKind = "started" | "completed" | "added" | "released" | "last-played";

export type GameMemory = {
  id: string;
  game: Game;
  kind: MemoryKind;
  date: string;
  year: number;
};

function calendarParts(value?: string): { year: number; month: number; day: number } | undefined {
  if (!value) return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})(.*)$/.exec(value.trim());
  if (!match) return undefined;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const suffix = match[4];
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;

  if (suffix) {
    const instant = new Date(value);
    if (Number.isNaN(instant.getTime())) return undefined;
    return { year: instant.getFullYear(), month: instant.getMonth() + 1, day: instant.getDate() };
  }

  const check = new Date(year, month - 1, day);
  if (check.getFullYear() !== year || check.getMonth() !== month - 1 || check.getDate() !== day) return undefined;
  return { year, month, day };
}

export function getMemories(games: Game[], selectedDate: Date): GameMemory[] {
  if (Number.isNaN(selectedDate.getTime())) return [];
  const month = selectedDate.getMonth() + 1;
  const day = selectedDate.getDate();
  const year = selectedDate.getFullYear();
  const fields: [MemoryKind, keyof Pick<Game, "startedAt" | "finishedAt" | "createdAt" | "releaseDate" | "lastPlayedAt">][] = [
    ["started", "startedAt"],
    ["completed", "finishedAt"],
    ["added", "createdAt"],
    ["released", "releaseDate"],
    ["last-played", "lastPlayedAt"],
  ];
  const memories: GameMemory[] = [];

  for (const game of games) {
    for (const [kind, field] of fields) {
      const parts = calendarParts(game[field]);
      if (!parts || parts.year >= year || parts.month !== month || parts.day !== day) continue;
      memories.push({
        id: `${game.id}:${kind}:${parts.year}-${parts.month}-${parts.day}`,
        game,
        kind,
        date: `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`,
        year: parts.year,
      });
    }
  }

  return memories.sort((a, b) => b.year - a.year || a.game.title.localeCompare(b.game.title));
}
