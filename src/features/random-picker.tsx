import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight, Dices, Gamepad2, Sparkles, Star, X } from "lucide-react";
import type { Game } from "../domain/game";
import "./random-picker.css";

const CARD = 120, GAP = 12, STEP = CARD + GAP, WIN = 36, LEN = 44, SPIN_MS = 3800;
const BURST = [Sparkles, Star, Gamepad2];

type Roll = { reel: Game[]; winner: Game; jitter: number };
const rollOnce = (pool: Game[], exclude?: string): Roll => {
  const pick = (list: Game[]) => list[Math.floor(Math.random() * list.length)];
  const winner = pick(pool.length > 1 ? pool.filter((g) => g.id !== exclude) : pool);
  return {
    winner,
    jitter: (Math.random() - 0.5) * 70,
    reel: Array.from({ length: LEN }, (_, i) => (i === WIN ? winner : pick(pool))),
  };
};

type Props = { pool: Game[]; onClose: () => void; onOpen: (id: string) => void; onStart: (game: Game) => void };

export function RandomPicker(props: Props) {
  const { onClose } = props;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div className="rp-backdrop" onClick={onClose}>
      <div className="rp-card glass" role="dialog" aria-modal="true" aria-label="Random game picker" onClick={(e) => e.stopPropagation()}>
        {props.pool.length ? <Roller {...props} /> : (
          <div className="rp-empty"><Dices size={34} /><h3>Nothing to roll</h3><p className="muted">There are no games in this list yet.</p></div>
        )}
      </div>
    </div>,
    document.body
  );
}

function Roller({ pool, onClose, onOpen }: Props) {
  const skip = pool.length <= 2;
  const [roll, setRoll] = useState(() => rollOnce(pool));
  const [done, setDone] = useState(skip);
  const [go, setGo] = useState(false);
  const viewRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (skip) { setDone(true); return; }
    setDone(false); setGo(false);
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => setGo(true)));
    const t = window.setTimeout(() => setDone(true), SPIN_MS + 200);
    return () => { cancelAnimationFrame(raf); window.clearTimeout(t); };
  }, [roll, skip]);

  const burst = useMemo(
    () => Array.from({ length: 8 }, (_, i) => ({ left: 8 + Math.random() * 84, delay: i * 70, Icon: BURST[i % BURST.length] })),
    [roll]
  );
  const w = roll.winner;
  const x = go ? -(WIN * STEP + CARD / 2 - (viewRef.current?.clientWidth ?? 640) / 2 + roll.jitter) : 0;
  const chips = [
    w.genre,
    w.platform,
    w.releaseDate,
    w.timeMainSeconds ? `${Math.round(w.timeMainSeconds / 3600)}h to beat` : "",
    w.igdbRating ? `IGDB ${Math.round(w.igdbRating)}` : "",
  ].filter(Boolean);

  return (
    <>
      {!skip && (
        <div className={`rp-view${done ? " done" : ""}`} ref={viewRef}>
          <div className="rp-track" style={{ transform: `translateX(${x}px)`, transition: go ? `transform ${SPIN_MS}ms cubic-bezier(.1,.7,.1,1)` : "none" }}>
            {roll.reel.map((g, i) => (
              <div key={i} className={`rp-item${done && i === WIN ? " win" : ""}`} style={g.cover ? { backgroundImage: `url(${g.cover})` } : undefined}>
                {!g.cover && <Gamepad2 size={28} />}
              </div>
            ))}
          </div>
          <span className="rp-marker" />
        </div>
      )}
      {done ? (
        <div className="rp-reveal" key={roll.winner.id + roll.jitter}>
          <div className="rp-cover" style={w.cover ? { backgroundImage: `url(${w.cover})` } : undefined}>{!w.cover && <Gamepad2 size={34} />}</div>
          <div className="rp-info">
            <p className="eyebrow">{w.status.toUpperCase()}</p>
            <h2>{w.title}</h2>
            {chips.length > 0 && <div className="rp-meta">{chips.map((c) => <span key={c}>{c}</span>)}</div>}
            {w.description && <p className="muted rp-desc">{w.description}</p>}
            <div className="rp-actions">
              <button className="button primary" onClick={() => { onClose(); onOpen(w.id); }}><ArrowUpRight size={15} /> Open game</button>
              <button className="button soft" onClick={() => setRoll(rollOnce(pool, w.id))}><Dices size={15} /> Re-roll</button>
            </div>
          </div>
          <div className="rp-burst" aria-hidden="true">
            {burst.map(({ left, delay, Icon }, i) => <span key={i} style={{ left: `${left}%`, animationDelay: `${delay}ms` }}><Icon size={22} /></span>)}
          </div>
        </div>
      ) : <p className="rp-rolling">Rolling…</p>}
    </>
  );
}
