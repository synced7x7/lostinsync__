import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, Dices, Gamepad2, Heart, Plus, Search, Star, X } from "lucide-react";
import type { ReactNode } from "react";
import type { AppData, Game, Status } from "../domain/game";
import { countGameTypes, type GameTypeCount } from "../domain/gametype";
import { getBacklogRecommendations, hasTauri as hasTauriDesktop, type BacklogRecommendation } from "../data/recommendations";
import { CollectionShowcase } from "./overview";
import { RandomPicker } from "./random-picker";

let recsSession: BacklogRecommendation[] | null = null;
let dashboardIntroPlayed = false;
const DAY = 86_400_000;

const lastTouched = (g: Game) =>
  Math.max(
    Date.parse(g.activeSince ?? "") || 0,
    Date.parse(g.finishedAt ?? "") || 0,
    Date.parse(g.startedAt ?? "") || 0
  ) || Date.parse(g.createdAt) || 0;

const ago = (t: number) => {
  const d = Math.floor((Date.now() - t) / DAY);
  return d <= 0 ? "Today" : d === 1 ? "Yesterday" : d < 30 ? `${d}d ago` : d < 365 ? `${Math.floor(d / 30)}mo ago` : `${Math.floor(d / 365)}y ago`;
};

const hours = (s: number) => (s >= 3600 ? `${Math.round(s / 3600)}h` : `${Math.floor(s / 60)}m`);

const pad = (n: number) => String(n).padStart(3, "0");

type ShiftFeature = { name: string; kind: "genre" | "theme" | "perspective"; after: number; prior?: number };
type TasteShift = { game: Game; score: number; features: ShiftFeature[]; beforeTotal: number; afterTotal: number; followed: Game[]; scope: "all" | "recent" };

const playedAt = (g: Game) => Date.parse(g.finishedAt ?? "") || Date.parse(g.startedAt ?? "") || 0;

const featuresOf = (g: Game) => {
  const seen = new Set<string>();
  const out: { key: string; name: string; kind: ShiftFeature["kind"] }[] = [];
  const add = (names: string[] | undefined, kind: ShiftFeature["kind"]) =>
    names?.forEach((n) => {
      const name = n.trim(), key = `${kind}:${name.toLowerCase()}`;
      if (name && !seen.has(key)) { seen.add(key); out.push({ key, name, kind }); }
    });
  add(g.genres?.length ? g.genres : g.genre ? [g.genre] : [], "genre");
  add(g.themes, "theme");
  add(g.playerPerspectives, "perspective");
  return out;
};

const MIN_BEFORE = 4, WINDOW = 10, MIN_HITS = 2, MIN_SHARE = 0.3;
const RECENT_YEARS = 2, RECENT_MS = RECENT_YEARS * 365.25 * DAY;
// A feature counts as "rare" in the recent past when it showed up in at most two games
// or no more than 10% of them — enough to call the later run of games a real change.
const RARE_COUNT = 2, RARE_SHARE = 0.1;

/** A game "changed your taste" if it was the FIRST in your history with a genre/theme/perspective
 *  that then kept showing up in the games you played after it. */
function computeTasteShifts(games: Game[], limit = 3): TasteShift[] {
  const seq = games
    .filter((g) => (g.status === "Completed" || g.status === "Playing") && playedAt(g) > 0)
    .sort((a, b) => playedAt(a) - playedAt(b) || a.id.localeCompare(b.id));
  const feats = seq.map(featuresOf);
  const keys = feats.map((f) => new Set(f.map((x) => x.key)));
  const out: TasteShift[] = [];
  for (let i = MIN_BEFORE; i < seq.length - MIN_HITS; i++) {
    const hi = Math.min(seq.length, i + 1 + WINDOW);
    const afterTotal = hi - i - 1;
    const found: ShiftFeature[] = [];
    const followed = new Set<number>();
    for (const f of feats[i]) {
      let before = 0;
      for (let j = 0; j < i; j++) if (keys[j].has(f.key)) before++;
      if (before) continue; // not new to you
      const hits: number[] = [];
      for (let j = i + 1; j < hi; j++) if (keys[j].has(f.key)) hits.push(j);
      const share = hits.length / afterTotal;
      if (hits.length < MIN_HITS || share < MIN_SHARE) continue; // didn't stick
      found.push({ name: f.name, kind: f.kind, after: share });
      hits.forEach((j) => followed.add(j));
    }
    if (!found.length) continue;
    const g = seq[i];
    const boost =
      1 +
      Math.min(Math.max(((g.rating ?? 0) - 5) / 10, 0), 0.5) +
      (g.favorite ? 0.15 : 0) +
      (g.totalSeconds >= 36000 ? 0.1 : 0);
    out.push({
      game: g,
      score: found.reduce((s, f) => s + f.after, 0) * boost,
      features: found.sort((a, b) => b.after - a.after).slice(0, 3),
      beforeTotal: i,
      afterTotal,
      followed: [...followed].sort((a, b) => a - b).slice(0, 5).map((j) => seq[j]),
      scope: "all",
    });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

/** Recent shifts compare a game against the previous two years, not all of history.
 *  A game qualifies when a genre/theme/perspective had barely appeared in the run-up
 *  to it, then started showing up again and again in the games that followed. */
function computeRecentTasteShifts(games: Game[], exclude: Set<string>, limit = 3): TasteShift[] {
  const seq = games
    .filter((g) => (g.status === "Completed" || g.status === "Playing") && playedAt(g) > 0)
    .sort((a, b) => playedAt(a) - playedAt(b) || a.id.localeCompare(b.id));
  const feats = seq.map(featuresOf);
  const keys = feats.map((f) => new Set(f.map((x) => x.key)));
  const cutoff = Date.now() - RECENT_MS;
  const out: TasteShift[] = [];
  for (let i = MIN_BEFORE; i < seq.length - MIN_HITS; i++) {
    const t = playedAt(seq[i]);
    if (t < cutoff || exclude.has(seq[i].id)) continue;
    // Only the games played in the two years before this one count as "recent history".
    const windowStart = t - RECENT_MS;
    const prior: number[] = [];
    for (let j = 0; j < i; j++) if (playedAt(seq[j]) >= windowStart) prior.push(j);
    if (prior.length < MIN_BEFORE) continue;
    const hi = Math.min(seq.length, i + 1 + WINDOW);
    const afterTotal = hi - i - 1;
    if (afterTotal < MIN_HITS) continue;
    const found: ShiftFeature[] = [];
    const followed = new Set<number>();
    for (const f of feats[i]) {
      let priorCount = 0;
      for (const j of prior) if (keys[j].has(f.key)) priorCount++;
      const priorShare = priorCount / prior.length;
      if (priorCount > RARE_COUNT && priorShare > RARE_SHARE) continue; // already common recently
      const hits: number[] = [];
      for (let j = i + 1; j < hi; j++) if (keys[j].has(f.key)) hits.push(j);
      const share = hits.length / afterTotal;
      if (hits.length < MIN_HITS || share < MIN_SHARE) continue; // didn't stick
      found.push({ name: f.name, kind: f.kind, after: share, prior: priorCount });
      hits.forEach((j) => followed.add(j));
    }
    if (!found.length) continue;
    const g = seq[i];
    const boost =
      1 +
      Math.min(Math.max(((g.rating ?? 0) - 5) / 10, 0), 0.5) +
      (g.favorite ? 0.15 : 0) +
      (g.totalSeconds >= 36000 ? 0.1 : 0);
    out.push({
      game: g,
      score: found.reduce((s, f) => s + f.after, 0) * boost,
      features: found.sort((a, b) => b.after - a.after).slice(0, 3),
      beforeTotal: prior.length,
      afterTotal,
      followed: [...followed].sort((a, b) => a - b).slice(0, 5).map((j) => seq[j]),
      scope: "recent",
    });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

const joinList = (a: string[]) => (a.length < 2 ? a[0] ?? "" : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);

const shiftInfo = (s: TasteShift) => {
  const g = s.game, top = s.features[0];
  const names = s.features.map((f) => f.name);
  const k = Math.round(top.after * s.afterTotal);
  const extras = [
    g.rating ? `you rated it ${g.rating}/10` : "",
    g.favorite ? "you marked it as a favorite" : "",
    g.totalSeconds >= 3600 ? `you logged ${hours(g.totalSeconds)}` : "",
  ].filter(Boolean);
  return {
    names,
    scope: s.scope,
    reason:
      s.scope === "recent"
        ? `In the two years before it, ${joinList(names)} had barely shown up across ${s.beforeTotal} games. ${g.title} is where it clicked, and ${k} of your next ${s.afterTotal} games carried ${top.name} too.`
        : `None of your ${s.beforeTotal} earlier games had ${joinList(names)}. ${g.title} was your first, and ${k} of your next ${s.afterTotal} games had ${top.name} too.`,
    stuck: extras.length ? `It clearly stuck with you: ${joinList(extras)}.` : "",
    when: new Date(playedAt(g)).toLocaleDateString(undefined, { month: "short", year: "numeric" }),
  };
};

function RecommendationEvidence({ games }: { games: Game[] }) {
  if (!games.length) return null;
  return (
    <div className="next-game-insight-evidence">
      <span className="next-game-insights-label">Because you enjoyed</span>
      <div className="next-game-insight-games">
        {games.slice(0, 4).map((game) => (
          <div className="next-game-insight-game" key={game.id}>
            <span className="next-game-insight-cover" role="img" aria-label={`${game.title} cover`} style={game.cover ? { backgroundImage: `url(${game.cover})` } : undefined}>
              {!game.cover && <Gamepad2 size={14} />}
            </span>
            <span className="next-game-insight-game-title">{game.title}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function RecommendationMetric({ label, value }: { label: string; value: number }) {
  const percent = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div className="next-game-score-card">
      <span>{label}</span>
      <strong>{percent}<small>%</small></strong>
    </div>
  );
}

function RecommendationCount({ label, count }: { label: string; count: number }) {
  return (
    <div className="next-game-score-card">
      <span>{label}</span>
      <strong>{count}<small>{count === 1 ? "game" : "games"}</small></strong>
    </div>
  );
}

function RecommendationReasons({ reasons }: { reasons: string[] }) {
  return (
    <div className="next-game-insight-reasons">
      <span className="next-game-insights-label">Why it fits</span>
      {(reasons.length ? reasons : ["No specific matching signals available."])
        .map((reason, index) => <p key={`${reason}-${index}`}>{reason}</p>)}
    </div>
  );
}

function RecommendationInsight({ recommendation, similarGames }: { recommendation: BacklogRecommendation; similarGames: Game[] }) {
  return (
    <aside className="next-game-insights next-game-insights--recommendation" aria-label="Recommendation breakdown">
      <div className="next-game-insights-head"><span>Match breakdown</span><span>Top pick</span></div>
      <div className="next-game-insight-signals">
        <RecommendationCount label="Shared DNA" count={similarGames.length} />
        <RecommendationMetric label="IGDB quality" value={recommendation.qualityScore} />
      </div>
      <RecommendationEvidence games={similarGames} />
    </aside>
  );
}

function TasteShiftInsight({ shift }: { shift: TasteShift }) {
  const feature = shift.features[0];
  if (!feature) return null;
  const followedCount = Math.round(feature.after * shift.afterTotal);
  return (
    <aside className="next-game-insights next-game-insights--taste" aria-label="How this game changed your taste">
      <div className="next-game-insights-head"><span>The ripple effect</span><span>{shift.scope === "recent" ? "Recent" : "All time"}</span></div>
      <div className="taste-shift-feature">
        <span className="next-game-insights-label">New {feature.kind}</span>
        <strong>{feature.name}</strong>
        <div className="taste-shift-stat">
          <strong>{followedCount}<small>/{shift.afterTotal}</small></strong>
          <span>next games picked up this {feature.kind}</span>
        </div>
      </div>
      <div className="taste-shift-followed">
        <span className="next-game-insights-label">A few that followed</span>
        {shift.followed.slice(0, 4).map((game) => (
          <div className="taste-shift-followed-game" key={game.id}>
            <span className="taste-shift-followed-cover" style={game.cover ? { backgroundImage: `url(${game.cover})` } : undefined}>
              {!game.cover && <Gamepad2 size={12} />}
            </span>
            <span>{game.title}</span>
          </div>
        ))}
      </div>
    </aside>
  );
}

function TasteShowcase({ shifts, label, openGame }: { shifts: TasteShift[]; label: string; openGame: (id: string) => void }) {
  if (!shifts.length) return null;
  const [top, ...rest] = shifts;
  const t = shiftInfo(top);
  return (
    <div className="taste-group">
      <div className="taste-group-head">
        <span className="taste-group-label">{label}</span>
        <span className="taste-group-count">{String(shifts.length).padStart(2, "0")}</span>
      </div>
      <div className="next-game">
        <button className="next-game-hero next-game-hero--featured glass" onClick={() => openGame(top.game.id)}>
          <div className="next-game-cover" style={top.game.cover ? { backgroundImage: `url(${top.game.cover})` } : undefined}>
            {!top.game.cover && <Gamepad2 size={34} />}
          </div>
          <div className="next-game-body">
            <span className="next-game-kicker">{t.scope === "recent" ? "Biggest recent shift" : "Biggest shift"} · {t.when}</span>
            <h3>{top.game.title}</h3>
            <p className="next-game-reason">Opened the door to {joinList(t.names)}.</p>
            <p className="next-game-reason">{t.reason}</p>
            {t.stuck && <p className="next-game-because">{t.stuck}</p>}
            <div className="next-game-meta">
              {t.names.map((n) => <span key={n} className="pill">{n}</span>)}
            </div>
          </div>
          <TasteShiftInsight shift={top} />
        </button>
        {rest.length > 0 && (
          <>
            <div className="taste-alts-head">
              <span>More shifts</span>
              <span className="taste-hint">Hover for why</span>
            </div>
            <div className="next-game-alts">
              {rest.map((s) => {
                const g = s.game, i = shiftInfo(s);
                return (
                  <button key={g.id} className="next-game-alt glass" onClick={() => openGame(g.id)}>
                    <div className="next-game-alt-art" style={g.cover ? { backgroundImage: `url(${g.cover})` } : undefined}>{!g.cover && <Gamepad2 size={18} />}</div>
                    <div className="next-game-alt-copy">
                      <strong>{g.title}</strong>
                      <small>Opened the door to {joinList(i.names)}</small>
                    </div>
                    <div className="next-game-alt-because" role="tooltip">
                      <span>Why this game · {i.when}</span>
                      <strong>{i.reason} {i.stuck}</strong>
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// x position (%), dot y (px), card height (px) for the five slots
const SLOTS = [
  { x: 10, y: 390, h: 180 },
  { x: 30, y: 340, h: 200 },
  { x: 50, y: 300, h: 250 },
  { x: 70, y: 340, h: 200 },
  { x: 90, y: 390, h: 180 },
];

const WAVE =
  "M 0 395 C 50 395 50 390 100 390 C 200 390 200 340 300 340 C 400 340 400 300 500 300 C 600 300 600 340 700 340 C 800 340 800 390 900 390 C 950 390 950 395 1000 395";

function useReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setOn(true); io.disconnect(); } }, { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return [ref, on] as const;
}

// Each digit is a 0-9-0-9 reel; it spins one full extra turn, then lands on the digit.
function Odometer({ value, on }: { value: number; on: boolean }) {
  return (
    <>
      {pad(value).split("").map((ch, i) => (
        <span className="odo-col" key={i} aria-hidden="true">
          <span
            className="odo-strip"
            style={{
              transform: `translateY(${on ? -(Number(ch) + 10) * 5 : 0}%)`,
              transitionDelay: `${350 + i * 140}ms`,
              transitionDuration: `${1300 + i * 350}ms`,
            }}
          >
            {Array.from({ length: 20 }, (_, k) => <b key={k}>{k % 10}</b>)}
          </span>
        </span>
      ))}
    </>
  );
}

function BigStat({ value, label, accent, on, typeCounts }: { value: number; label: string; accent?: boolean; on: boolean; typeCounts: GameTypeCount[] }) {
  const breakdownId = useId();
  return (
    <div
      className={`big-stat${accent ? " accent" : ""}`}
      tabIndex={0}
      role="group"
      aria-label={`${label}: ${value}. Focus or hover to view game type counts.`}
      aria-describedby={breakdownId}
    >
      <strong aria-label={pad(value)}><Odometer value={value} on={on} /></strong>
      <span>{label}</span>
      <div id={breakdownId} className="game-type-breakdown" role="tooltip" aria-label="Game counts by type">
        {typeCounts.map((type) => (
          <div className="game-type-count" key={type.label}>
            <span>{type.label}</span>
            <strong>{type.count}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}

function Picker({ games, taken, onPick, onClose }: { games: Game[]; taken: string[]; onPick: (id: string) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const list = games.filter((g) => !taken.includes(g.id) && g.title.toLowerCase().includes(q.toLowerCase()));
  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal glass pick-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div></div>
          <button className="icon-btn" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="pick-search">
          <Search size={15} />
          <input autoFocus placeholder="Search your library…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="pick-list">
          {list.map((g) => (
            <button key={g.id} onClick={() => onPick(g.id)}>
              <i style={g.cover ? { backgroundImage: `url(${g.cover})` } : undefined}>{!g.cover && <Gamepad2 size={14} />}</i>
              <span><strong>{g.title}</strong><small>{g.genre || g.platform || "Game"}</small></span>
            </button>
          ))}
          {!list.length && <p className="muted">No games found.</p>}
        </div>
      </div>
    </div>,
    document.body
  );
}

export function Dashboard({
  data, update, openLibrary, openGame, openDiscoverGame, profile,
}: {
  data: AppData;
  update: (d: AppData) => void;
  openLibrary: (status: Status) => void;
  openGame: (id: string) => void;
  openDiscoverGame: (id: number) => void;
  profile: ReactNode;
}) {
  const [introAlreadyPlayed] = useState(dashboardIntroPlayed);
  useLayoutEffect(() => { dashboardIntroPlayed = true; }, []);
  const [slot, setSlot] = useState<number | null>(null);
  const [picker, setPicker] = useState<Game[] | null>(null);
  const byId = useMemo(() => new Map(data.games.map((g) => [g.id, g])), [data.games]);
  const picks = Array.from({ length: 5 }, (_, i) => byId.get(data.profile.topFive?.[i] ?? ""));
  const savePicks = (next: (string | undefined)[]) =>
    update({ ...data, profile: { ...data.profile, topFive: next.map((x) => x ?? "") } });

  const playing = useMemo(
    () => data.games.filter((g) => g.status === "Playing").sort((a, b) => lastTouched(b) - lastTouched(a)).slice(0, 7),
    [data.games]
  );
  const completedGames = useMemo(
    () =>
      data.games
        .filter((g) => g.status === "Completed")
        .sort((a, b) => (Date.parse(b.finishedAt ?? "") || lastTouched(b)) - (Date.parse(a.finishedAt ?? "") || lastTouched(a)))
        .slice(0, 7),
    [data.games]
  );
  const backlogGames = useMemo(
    () => data.games.filter((g) => g.status === "Backlog").sort((a, b) => lastTouched(b) - lastTouched(a)).slice(0, 7),
    [data.games]
  );
  const gameRow = (list: Game[], empty: string, meta: (g: Game) => string) =>
    list.length ? (
      <div className="recent-row">
        {list.map((g) => (
          <button key={g.id} className="recent-card" onClick={() => openGame(g.id)}>
            <div className="recent-art" style={g.cover ? { backgroundImage: `url(${g.cover})` } : undefined}>
              {!g.cover && <Gamepad2 size={26} />}
              {g.favorite && <Heart size={13} fill="currentColor" className="recent-heart" />}
            </div>
            <strong>{g.title}</strong>
            <small>{meta(g)}</small>
          </button>
        ))}
      </div>
    ) : <p className="muted">{empty}</p>;

  const year = String(new Date().getFullYear());
  const wishlistgames = useMemo(() => data.games.filter((g) => g.status === "Wishlist"), [data.games]);
  const playedThisYearGames = useMemo(
    () => data.games.filter((g) => [g.startedAt, g.finishedAt].some((d) => d?.startsWith(year))),
    [data.games, year]
  );
  const completedTypeGames = useMemo(() => data.games.filter((g) => g.status === "Completed"), [data.games]);
  const backloggdGames = useMemo(() => data.games.filter((g) => Boolean(g.backloggdId)), [data.games]);
  const gameTypeCounts = useMemo(() => countGameTypes(data.games), [data.games]);
  const completedTypeCounts = useMemo(() => countGameTypes(completedTypeGames), [completedTypeGames]);
  const playedThisYearTypeCounts = useMemo(() => countGameTypes(playedThisYearGames), [playedThisYearGames]);
  const wishlistTypeCounts = useMemo(() => countGameTypes(wishlistgames), [wishlistgames]);
  const backloggdTypeCounts = useMemo(() => countGameTypes(backloggdGames), [backloggdGames]);
  const playedThisYear = playedThisYearGames.length;
  const completed = completedTypeGames.length;
  const wishlist = wishlistgames.length;
  const backloggdCount = backloggdGames.length;
  const backlogCount = data.games.filter((g) => g.status === "Backlog").length;
  const playingCount = data.games.filter((g) => g.status === "Playing").length;
  const [stripRef, stripOn] = useReveal<HTMLElement>();
  const [recs, setRecs] = useState<BacklogRecommendation[]>(recsSession ?? []);
  const [recsLoading, setRecsLoading] = useState(hasTauriDesktop && !recsSession);
  useEffect(() => {
    if (!hasTauriDesktop || recsSession) return;
    let stale = false;
    setRecsLoading(true);
    void getBacklogRecommendations(6)
      .then((next) => { if (stale) return; recsSession = next; setRecs(next); })
      .catch(() => { if (stale) return; recsSession = []; setRecs([]); })
      .finally(() => { if (!stale) setRecsLoading(false); });
    return () => { stale = true; };
  }, []);

  const allTimeAll = useMemo(() => computeTasteShifts(data.games, 50), [data.games]);
  const allTimeShifts = useMemo(() => allTimeAll.slice(0, 3), [allTimeAll]);
  const recentShifts = useMemo(
    () => computeRecentTasteShifts(
      data.games,
      new Set(allTimeAll.map((s) => s.game.id)),
      Math.max(3, 6 - allTimeShifts.length)
    ),
    [data.games, allTimeAll, allTimeShifts.length]
  );
  const shiftTotal = allTimeShifts.length + recentShifts.length;


  return (
    <div className={introAlreadyPlayed ? "dashboard-intro dashboard-intro--visited" : "dashboard-intro"}>
      {profile}
      <section className="fav-section">
        <div className="fav-scroll">
          <div
            className="fav-stage"
            onMouseMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`);
              e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`);
            }}
          >
            <svg className="fav-svg" viewBox="0 0 1000 460" preserveAspectRatio="none">
              <defs>
                <linearGradient id="favline" x1="0" x2="1">
                  <stop offset="0" stopColor="#846df4" stopOpacity=".15" />
                  <stop offset=".5" stopColor="#a495ff" />
                  <stop offset="1" stopColor="#67d8e6" stopOpacity=".25" />
                </linearGradient>
                <linearGradient id="favflow" gradientUnits="userSpaceOnUse" x1="-300" y1="0" x2="0" y2="0">
                  <stop offset="0" stopColor="#fff" stopOpacity="0" />
                  <stop offset=".5" stopColor="#fff" stopOpacity=".95" />
                  <stop offset="1" stopColor="#fff" stopOpacity="0" />
                  <animateTransform attributeName="gradientTransform" type="translate" from="0 0" to="1300 0" dur="4.5s" repeatCount="indefinite" />
                </linearGradient>
              </defs>
              <path className="fav-wave-glow" d={WAVE} stroke="url(#favline)" />
              <path className="fav-wave" d={WAVE} stroke="url(#favline)" />
              <path className="fav-wave fav-wave-flow" d={WAVE} stroke="url(#favflow)" />
            </svg>

            {SLOTS.map((s, i) => {
              const g = picks[i];
              const top = s.y - 28 - s.h;
              return (
                <div key={i} className={`fav-slot${i === 2 ? " center" : ""}`} style={{ left: `${s.x}%`, top: 0, "--d": Math.abs(i - 2) } as CSSProperties}>
                  <span className="fav-stem" style={{ top: s.y - 28, height: 28 }} />
                  <span className="fav-dot" style={{ top: s.y - 8 }} />
                  {g ? (
                    <div
                      className="fav-card"
                      style={{ top, height: s.h, backgroundImage: g.cover ? `url(${g.cover})` : undefined }}
                      onClick={() => openGame(g.id)}
                    >
                      {i === 2 && <span className="fav-pill"><Star size={11} fill="currentColor" /> Top pick</span>}
                      <button
                        className="fav-x"
                        title="Remove"
                        onClick={(e) => {
                          e.stopPropagation();
                          const n = picks.map((p) => p?.id);
                          n[i] = undefined;
                          savePicks(n);
                        }}
                      ><X size={12} /></button>
                      {!g.cover && <Gamepad2 size={34} className="fav-ph" />}
                    </div>
                  ) : (
                    <button className="fav-card empty" style={{ top, height: s.h }} onClick={() => setSlot(i)}>
                      <Plus size={22} /><span>Add favorite</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section ref={stripRef} className="stats-strip glass">
        <BigStat on={stripOn} typeCounts={gameTypeCounts} value={data.games.length} label="Games Collected" />
        <BigStat on={stripOn} typeCounts={completedTypeCounts} value={completed} label="Completed" />
        <BigStat on={stripOn} typeCounts={playedThisYearTypeCounts} value={playedThisYear} label={`Played in ${year}`} accent />
        <BigStat on={stripOn} typeCounts={wishlistTypeCounts} value={wishlist} label="Wishlist" />
        <BigStat on={stripOn} typeCounts={backloggdTypeCounts} value={backloggdCount} label="Backloggd" />
      </section>

      

      {/* Wishlist Section */}

      <section className="section">
        <div className="section-title overview-section-heading">
          <div className="overview-heading-label">
            <p className="eyebrow">Wishlist</p>
            <span className="overview-section-count" aria-label={`${wishlist} games`}>{wishlist}</span>
          </div>
          <div className="section-actions">
            <button className="text-button" onClick={() => setPicker(wishlistgames)}><Dices size={14} /> Random</button>
            <button className="text-button" onClick={() => openLibrary("Wishlist")}>View all <ChevronRight size={14} /></button>
          </div>
        </div>
        {wishlistgames.length ? (
          <div className="recent-row">
            {wishlistgames.slice(0, 7).map((g) => (
              <button key={g.id} className="recent-card" onClick={() => openGame(g.id)}>
                <div className="recent-art" style={g.cover ? { backgroundImage: `url(${g.cover})` } : undefined}>
                  {!g.cover && <Gamepad2 size={26} />}
                  {g.favorite && <Heart size={13} fill="currentColor" className="recent-heart" />}
                </div>
                <strong>{g.title}</strong>
              </button>
            ))}
          </div>
        ) : <p className="muted">No games on your wishlist.</p>}
      </section>

      <section className="section">
        <div className="section-title overview-section-heading">
          <div className="overview-heading-label">
            <p className="eyebrow">BACKLOG</p>
            <span className="overview-section-count" aria-label={`${backlogCount} games`}>{backlogCount}</span>
          </div>
          <div className="section-actions">
            <button className="text-button" onClick={() => setPicker(data.games.filter((g) => g.status === "Backlog"))}><Dices size={14} /> Random</button>
            <button className="text-button" onClick={() => openLibrary("Backlog")}>View all <ChevronRight size={14} /></button>
          </div>
        </div>
        {gameRow(backlogGames, "Your backlog is empty.", (g) => g.genre || g.platform)}
      </section>

      <section className="section">
        <div className="section-title overview-section-heading">
          <div className="overview-heading-label">
            <p className="eyebrow">CURRENTLY PLAYING</p>
            <span className="overview-section-count" aria-label={`${playingCount} games`}>{playingCount}</span>
          </div>
          <button className="text-button" onClick={() => openLibrary("Playing")}>View all <ChevronRight size={14} /></button>
        </div>
        {gameRow(playing, "Games you start will show up here.", (g) => `${ago(lastTouched(g))} · ${hours(g.totalSeconds)}`)}
      </section>

      <section className="section">
        <div className="section-title overview-section-heading">
          <div className="overview-heading-label">
            <p className="eyebrow">COMPLETED</p>
            <span className="overview-section-count" aria-label={`${completed} games`}>{completed}</span>
          </div>
          <button className="text-button" onClick={() => openLibrary("Completed")}>View all <ChevronRight size={14} /></button>
        </div>
        {gameRow(completedGames, "No completed games yet.", (g) => `${g.finishedAt ? ago(Date.parse(g.finishedAt) || lastTouched(g)) : ago(lastTouched(g))} · ${hours(g.totalSeconds)}`)}
      </section>

      

      




      {slot !== null && (
        <Picker
          games={data.games}
          taken={picks.map((p) => p?.id ?? "")}
          onClose={() => setSlot(null)}
          onPick={(id) => {
            const n = picks.map((p) => p?.id);
            n[slot] = id;
            savePicks(n);
            setSlot(null);
          }}
        />
      )}

      <CollectionShowcase data={data} update={update} openGame={openGame} openDiscover={openDiscoverGame} />

      {hasTauriDesktop && (
        <section className="section next-game-section">
          <div className="section-title overview-section-heading">
            <div className="taste-heading-label"><p className="eyebrow">FIND MY NEXT GAME</p></div>
          </div>
          {recsLoading && !recs.length ? (
            <p className="muted">Analyzing your play history…</p>
          ) : recs.length ? (() => {
            const [best, ...alts] = recs;
            const bestGame = byId.get(best.gameId);
            if (!bestGame) return <p className="muted">No backlog recommendation right now.</p>;
            const becauseGames = best.similarPlayedGames.map((id) => byId.get(id)).filter((game): game is Game => Boolean(game));
            return (
              <div className="next-game">
                <button className="next-game-hero next-game-hero--featured glass" onClick={() => openGame(bestGame.id)}>
                  <div className="next-game-cover" style={bestGame.cover ? { backgroundImage: `url(${bestGame.cover})` } : undefined}>
                    {!bestGame.cover && <Gamepad2 size={34} />}
                  </div>
                  <div className="next-game-body">
                    <span className="next-game-kicker">Best match</span>
                    <h3>{bestGame.title}</h3>
                    <div className="next-game-score"><strong>{Math.round(best.score * 100)}%</strong><span>Taste match</span></div>
                    <RecommendationReasons reasons={best.reasons} />
                    <div className="next-game-meta">
                      {(bestGame.genres?.length ? bestGame.genres : bestGame.genre ? [bestGame.genre] : []).slice(0, 3).map((g) => <span key={g} className="pill">{g}</span>)}
                    </div>
                  </div>
                  <RecommendationInsight recommendation={best} similarGames={becauseGames} />
                </button>
                {alts.length > 0 && (
                  <div className="next-game-alts">
                    {alts.map((r) => {
                      const g = byId.get(r.gameId);
                      if (!g) return null;
                      const because = r.similarPlayedGames.map((id) => byId.get(id)?.title).filter(Boolean) as string[];
                      return (
                        <button key={r.gameId} className="next-game-alt glass" onClick={() => openGame(g.id)}>
                          <div className="next-game-alt-art" style={g.cover ? { backgroundImage: `url(${g.cover})` } : undefined}>{!g.cover && <Gamepad2 size={18} />}</div>
                          <div className="next-game-alt-copy">
                            <strong>{g.title}</strong>
                            <small>{Math.round(r.score * 100)}% taste match</small>
                          </div>
                          {because.length > 0 && (
                            <div className="next-game-alt-because" role="tooltip">
                              <span>Because you enjoyed</span>
                              <strong>{because.join(", ")}</strong>
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })() : (
            <p className="muted">Add some backlog games and play history to get personalized picks.</p>
          )}
        </section>
      )}

      <section className="section taste-section">
        <div className="section-title overview-section-heading">
          <div className="taste-heading-label"><p className="eyebrow">GAMES THAT CHANGED YOUR TASTE</p></div>
          {shiftTotal > 0 && (
            <span className="taste-count"><strong>{String(shiftTotal).padStart(2, "0")}</strong> shifts</span>
          )}
        </div>
        {shiftTotal > 0 ? (
          <>
            <TasteShowcase shifts={allTimeShifts} label="All time" openGame={openGame} />
            <TasteShowcase shifts={recentShifts} label="Recent · last 2 years" openGame={openGame} />
          </>
        ) : (
          <p className="muted">
            Not enough history yet. Complete or play at least 7 games with dates and IGDB genres, and a game that opened up a new
            taste for you will show up here.
          </p>
        )}
        
      </section>


      {picker && (
        <RandomPicker
          pool={picker}
          onClose={() => setPicker(null)}
          onOpen={openGame}
          onStart={(g) => update({ ...data, games: data.games.map((x) => (x.id === g.id ? { ...x, status: "Playing", startedAt: x.startedAt ?? new Date().toISOString().slice(0, 10) } : x)) })}
        />
      )}



    </div>
  );
}