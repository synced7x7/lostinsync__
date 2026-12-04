import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, Gamepad2, Heart, Plus, Search, Star, X } from "lucide-react";
import type { ReactNode } from "react";
import type { AppData, Game } from "../domain/game";
import { getBacklogRecommendations, hasTauri as hasTauriDesktop, type BacklogRecommendation } from "../data/recommendations";
import { CollectionShowcase } from "./overview";

let recsSession: BacklogRecommendation[] | null = null;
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

function BigStat({ value, label, accent, on }: { value: number; label: string; accent?: boolean; on: boolean }) {
  return (
    <div className={`big-stat${accent ? " accent" : ""}`}>
      <strong aria-label={pad(value)}><Odometer value={value} on={on} /></strong>
      <span>{label}</span>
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
  openLibrary: () => void;
  openGame: (id: string) => void;
  openDiscoverGame: (id: number) => void;
  profile: ReactNode;
}) {
  const [slot, setSlot] = useState<number | null>(null);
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

  const wishlistgames = useMemo(() => data.games.filter((g) => g.status === "Wishlist"), [data.games]);

  const year = String(new Date().getFullYear());
  const playedThisYear = data.games.filter((g) => [g.startedAt, g.finishedAt].some((d) => d?.startsWith(year))).length;
  const completed = data.games.filter((g) => g.status === "Completed").length;
  const wishlist = data.games.filter((g) => g.status === "Wishlist").length;
  const [showWishlistAll, setShowWishlistAll] = useState(false);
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


  return (
    <>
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
        <BigStat on={stripOn} value={data.games.length} label="Games Collected" />
        <BigStat on={stripOn} value={completed} label="Completed" />
        <BigStat on={stripOn} value={playedThisYear} label={`Played in ${year}`} accent />
        <BigStat on={stripOn} value={wishlist} label="Wishlist" />
      </section>

      {hasTauriDesktop && (
        <section className="section next-game-section">
          <div className="section-title">
            <div><p className="eyebrow" style={{ marginTop: "15px" }}>FIND MY NEXT GAME</p></div>
          </div>
          {recsLoading && !recs.length ? (
            <p className="muted">Analyzing your play history…</p>
          ) : recs.length ? (() => {
            const [best, ...alts] = recs;
            const bestGame = byId.get(best.gameId);
            if (!bestGame) return <p className="muted">No backlog recommendation right now.</p>;
            const because = best.similarPlayedGames.map((id) => byId.get(id)?.title).filter(Boolean) as string[];
            return (
              <div className="next-game">
                <button className="next-game-hero glass" onClick={() => openGame(bestGame.id)}>
                  <div className="next-game-cover" style={bestGame.cover ? { backgroundImage: `url(${bestGame.cover})` } : undefined}>
                    {!bestGame.cover && <Gamepad2 size={34} />}
                  </div>
                  <div className="next-game-body">
                    <span className="next-game-kicker">Best match</span>
                    <h3>{bestGame.title}</h3>
                    <div className="next-game-score"><strong>{Math.round(best.score * 100)}%</strong><span>Taste match</span></div>
                    <p className="next-game-reason">{best.reasons[0] ?? "A strong match from your backlog."}</p>
                    {because.length > 0 && <p className="next-game-because">Because you enjoyed {because.join(", ")}.</p>}
                    <div className="next-game-meta">
                      {(bestGame.genres?.length ? bestGame.genres : bestGame.genre ? [bestGame.genre] : []).slice(0, 3).map((g) => <span key={g} className="pill">{g}</span>)}
                    </div>
                  </div>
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

      <section className="section">
        <div className="section-title">
          <div><p className="eyebrow" style={{ marginTop: "15px" }}>Wishlist</p></div>
          <button className="text-button" onClick={() => setShowWishlistAll(true)}>View all <ChevronRight size={14} /></button>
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
        <div className="section-title">
          <div><p className="eyebrow" style={{ marginTop: "15px" }}>BACKLOG</p></div>
          <button className="text-button" onClick={openLibrary}>View all <ChevronRight size={14} /></button>
        </div>
        {gameRow(backlogGames, "Your backlog is empty.", (g) => g.genre || g.platform)}
      </section>

      <section className="section">
        <div className="section-title">
          <div><p className="eyebrow" style={{ marginTop: "15px" }}>CURRENTLY PLAYING</p></div>
          <button className="text-button" onClick={openLibrary}>View all <ChevronRight size={14} /></button>
        </div>
        {gameRow(playing, "Games you start will show up here.", (g) => `${ago(lastTouched(g))} · ${hours(g.totalSeconds)}`)}
      </section>

      <section className="section">
        <div className="section-title">
          <div><p className="eyebrow" style={{ marginTop: "15px" }}>COMPLETED</p></div>
          <button className="text-button" onClick={openLibrary}>View all <ChevronRight size={14} /></button>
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

      {showWishlistAll && (
        <div className="modal-backdrop" onClick={() => setShowWishlistAll(false)}>
          <div className="modal glass wishlist-modal" onClick={(e) => e.stopPropagation()} style={{ width: "min(700px, 90vw)", maxHeight: "80vh", overflowY: "auto", padding: "24px" }}>
            <div className="modal-head">
              <h2>Wishlist</h2> <p className="eyebrow" style={{ marginRight: "70%" }}>{wishlistgames.length} {wishlistgames.length === 1 ? "game" : "games"}</p>
              <button className="icon-btn" onClick={() => setShowWishlistAll(false)}><X size={18} /></button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gap: "14px" }}>
              {wishlistgames.map((g) => (
                <button key={g.id} className="recent-card" onClick={() => { setShowWishlistAll(false); openGame(g.id); }}>
                  <div className="recent-art" style={g.cover ? { backgroundImage: `url(${g.cover})` } : undefined}>
                    {!g.cover && <Gamepad2 size={26} />}
                  </div>
                  <strong>{g.title}</strong>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      <CollectionShowcase data={data} update={update} openGame={openGame} openDiscover={openDiscoverGame} />
    </>
  );
}