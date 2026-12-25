import { useMemo, useState } from "react";
import {
  ArrowUpRight,
  CalendarDays,
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Gamepad2,
  Heart,
  Play,
  Plus,
  Sparkles,
  Star,
  CheckSquare,
  Link2,
} from "lucide-react";
import type { Game } from "../domain/game";
import { formatPlaytime } from "../domain/game";
import { getMemories, type GameMemory, type MemoryKind } from "../domain/memories";
import { YearlyRecapExperience } from "./yearly-recap";
import "./memories.css";

const EVENT_COPY: Record<MemoryKind, { label: string; icon: typeof Play; className: string }> = {
  started: { label: "You started", icon: Play, className: "started" },
  completed: { label: "You completed", icon: Check, className: "completed" },
  added: { label: "You added", icon: Plus, className: "added" },
  released: { label: "Released", icon: CalendarPlus, className: "released" },
  "last-played": { label: "You last played", icon: Clock3, className: "last-played" },
};

const MEMORY_SECTIONS: { id: string; title: string; icon: typeof Play; kinds: MemoryKind[] }[] = [
  { id: "started", title: "You started", icon: Play, kinds: ["started"] },
  { id: "completed", title: "You completed", icon: Check, kinds: ["completed"] },
  { id: "released", title: "Released", icon: CalendarPlus, kinds: ["released"] },
  { id: "other", title: "Other moments", icon: Sparkles, kinds: ["added", "last-played"] },
];

const dateLabel = (date: Date, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(undefined, options).format(date);

function MemoryCard({
  memory,
  todayYear,
  onOpen,
}: {
  memory: GameMemory;
  todayYear: number;
  onOpen: (id: string) => void;
}) {
  const { game, kind, year } = memory;
  const copy = EVENT_COPY[kind];
  const Icon = copy.icon;
  const age = todayYear - year;
  const playtime = formatPlaytime(game.totalSeconds);
  const note = game.notes.trim();

  return (
    <article className={`memory-card memory-card--${copy.className}`}>
      <button className="memory-card__button" type="button" onClick={() => onOpen(game.id)}>
        <div className="memory-card__art">
          {game.cover
            ? <img src={game.cover} alt="" loading="lazy" />
            : <div className="memory-card__placeholder"><Gamepad2 size={42} /></div>}
          {game.favorite && <span className="memory-card__favorite" title="Favorite"><Heart size={14} fill="currentColor" /></span>}
        </div>
        <div className="memory-card__body">
          <p className="memory-card__eyebrow">
            <span className="memory-card__event"><Icon size={14} /> {copy.label}</span>
            <span className="memory-card__age">{age} {age === 1 ? "year" : "years"} ago</span>
          </p>
          <h2>{game.title}</h2>
          {note
            ? <p className="memory-card__note">“{note}”</p>
            : <p className="memory-card__note memory-card__note--empty">{kind === "released" ? "A new adventure began." : "A chapter in your gaming story."}</p>}
          <div className="memory-card__meta">
            <span><CalendarDays size={14} /> {dateLabel(new Date(`${memory.date}T12:00:00`), { month: "short", day: "numeric", year: "numeric" })}</span>
            {playtime && <span><Clock3 size={14} /> {playtime}</span>}
          </div>
          <div className="memory-card__footer">
            <span className="memory-card__platform">
              {game.platform || "Game"}
              {game.backloggdId && (
                <span className="memory-card__source">
                  <Link2 size={12} />
                  <span>IGDB ID:</span>
                  <strong>{game.igdbId}</strong>
                </span>
              )}
            </span>
            {game.rating ? <span className="memory-card__rating"><Star size={13} fill="currentColor" /> {game.rating}/10</span> : <span className="memory-card__open">Revisit <ChevronRight size={14} /></span>}
          </div>
        </div>
      </button>
    </article>
  );
}

export function MemoriesView({ games, openGame }: {
  games: Game[];
  openGame: (id: string) => void;
}) {
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const [showYearlyRecap, setShowYearlyRecap] = useState(false);
  const memories = useMemo(() => getMemories(games, selectedDate), [games, selectedDate]);
  const groups = useMemo(() => MEMORY_SECTIONS.map((section) => ({
    ...section,
    memories: memories.filter((memory) => section.kinds.includes(memory.kind)),
  })).filter((group) => group.memories.length > 0), [memories]);
  const years = useMemo(() => new Set(memories.map((memory) => memory.year)).size, [memories]);
  const today = new Date();
  const isToday = today.getMonth() === selectedDate.getMonth() && today.getDate() === selectedDate.getDate();
  const featuredImage = memories[0]?.game.backgroundCover || memories[0]?.game.cover;

  const shiftDay = (amount: number) => {
    setSelectedDate((current) => {
      const next = new Date(current);
      next.setDate(next.getDate() + amount);
      return next;
    });
  };

  return (
    <>
      {showYearlyRecap && (
        <YearlyRecapExperience
          games={games}
          onClose={() => setShowYearlyRecap(false)}
          onOpenGame={openGame}
        />
      )}
      <section className="memories-page">
      <div className="memories-mode-bar">
        <span><CalendarDays size={14} /> ON THIS DAY</span>
        <button type="button" onClick={() => setShowYearlyRecap(true)}><Sparkles size={15} /> ENTER GAMING YEARS <ArrowUpRight size={15} /></button>
      </div>
      <header className="memories-hero" style={featuredImage ? { backgroundImage: `linear-gradient(90deg, rgba(10, 7, 17, .96) 0%, rgba(12, 8, 20, .84) 48%, rgba(12, 8, 20, .34) 100%), url("${featuredImage}")` } : undefined}>
        <div className="memories-hero__ornament" aria-hidden="true"><span>✦</span></div>
        <div className="memories-hero__content">
          <div className="memories-hero__icon"><CalendarDays size={26} /></div>
          <p className="memories-eyebrow"><Sparkles size={13} /> YOUR PERSONAL GAME ARCHIVE</p>
          <h1>On this day</h1>
          <p className="memories-hero__subtitle">A little glimpse into your gaming past.</p>
          <div className="memories-date-control" aria-label="Choose a day">
            <button type="button" aria-label="Previous day" onClick={() => shiftDay(-1)}><ChevronLeft size={19} /></button>
            <span><CalendarDays size={16} /> {dateLabel(selectedDate, { month: "long", day: "numeric" })}</span>
            <button type="button" aria-label="Next day" onClick={() => shiftDay(1)}><ChevronRight size={19} /></button>
            {!isToday && <button className="memories-today" type="button" onClick={() => setSelectedDate(new Date())}>Today</button>}
          </div>
        </div>
        <div className="memories-hero__count">
          <strong>{memories.length.toString().padStart(2, "0")}</strong>
          <span>{memories.length === 1 ? "memory found" : "memories found"}</span>
          {memories.length > 0 && <small>across {years} {years === 1 ? "year" : "years"}</small>}
        </div>
      </header>

      <div className="memories-section-heading">
        <div>
          <p className="memories-eyebrow">THE ARCHIVE</p>
          <h2>{memories.length ? "Your moments, remembered" : "Waiting for a memory"}</h2>
        </div>
        {memories.length > 0 && <span className="memories-section-count">{memories.length} {memories.length === 1 ? "entry" : "entries"}</span>}
      </div>

      {memories.length ? (
        <div className="memories-groups">
          {groups.map(({ id, title, icon: Icon, memories: entries }) => (
            <section className="memories-group" key={id} aria-labelledby={`memory-group-${id}`}>
              <header className="memories-group__heading">
                <h3 id={`memory-group-${id}`}><Icon size={17} /> {title}</h3>
                <span>{entries.length} {entries.length === 1 ? "memory" : "memories"}</span>
              </header>
              <div className="memories-grid">
                {entries.map((memory) => <MemoryCard key={memory.id} memory={memory} todayYear={selectedDate.getFullYear()} onOpen={openGame} />)}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="memories-empty">
          <div className="memories-empty__sigil"><CalendarDays size={28} /><Sparkles size={13} /></div>
          <h3>No echoes from this day… yet</h3>
          <p>As your collection grows, this space will gather the games you started, finished, added, played, or discovered were released on this date.</p>
          <span><Gamepad2 size={15} /> Dates and notes from your library make each memory yours.</span>
        </div>
      )}

      <footer className="memories-footnote"><span /> Every game has a story. This is yours. <span /></footer>
      </section>
    </>
  );
}
