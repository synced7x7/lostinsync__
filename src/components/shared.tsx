import { useState, useRef, useEffect, useLayoutEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Star,
  Trophy,
  X,
} from "lucide-react";

export function Header({
  eyebrow,
  title,
  action,
}: {
  eyebrow: string;
  title?: string;
  action?: React.ReactNode;
}) {
  const compact = title === undefined;
  return (
    <div className={`page-heading${compact ? " page-heading--compact" : ""}`}>
      <div className={compact ? "eyebrow-heading" : undefined}>
        <p className="eyebrow">{eyebrow}</p>
        {title !== undefined && <h1>{title}</h1>}
      </div>
      {action}
    </div>
  );
}

export function Empty({
  icon,
  title,
  text,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  text: string;
  action?: () => void;
}) {
  return (
    <div className="empty glass">
      {icon}
      <h3>{title}</h3>
      <p>{text}</p>
      {action && (
        <button className="button soft" onClick={action}>
          Open library
        </button>
      )}
    </div>
  );
}

const RATING_LABELS: Record<number, string> = {
  1: "1/10 · Abysmal",
  2: "2/10 · Terrible",
  3: "3/10 · Bad",
  4: "4/10 · Subpar",
  5: "5/10 · Mediocre",
  6: "6/10 · Decent",
  7: "7/10 · Good",
  8: "8/10 · Great",
  9: "9/10 · Amazing",
  10: "10/10 · Masterpiece",
};

export function StarRating({
  value,
  onChange,
  readOnly = false,
  size = 18,
  showLabel = true,
}: {
  value?: number;
  onChange?: (val: number | undefined) => void;
  readOnly?: boolean;
  size?: number;
  showLabel?: boolean;
}) {
  const [hovered, setHovered] = useState<number | null>(null);

  const displayScore = hovered !== null ? hovered : (value ?? 0);

  const handleClick = (starNum: number) => {
    if (readOnly || !onChange) return;
    if (value === starNum) {
      onChange(undefined);
    } else {
      onChange(starNum);
    }
  };

  return (
    <div className={`star-rating-box ${readOnly ? "readonly" : ""}`}>
      <div className="star-rating-header">
        <span className="star-rating-title">Rating</span>
        {showLabel && (
          <div className="star-rating-score">
            {displayScore > 0 ? (
              <span className="rating-desc active">
                {RATING_LABELS[displayScore] || `${displayScore}/10`}
              </span>
            ) : (
              <span className="rating-desc muted">Not rated</span>
            )}
            {!readOnly && value !== undefined && value > 0 && (
              <button
                type="button"
                className="star-rating-clear"
                onClick={() => onChange?.(undefined)}
                title="Reset rating"
              >
                Clear
              </button>
            )}
          </div>
        )}
      </div>

      <div
        className="star-rating-stars"
        onMouseLeave={() => !readOnly && setHovered(null)}
      >
        <div className="star-cluster">
          {[1, 2, 3, 4, 5].map((starNum) => {
            const isFilled = starNum <= displayScore;
            return (
              <button
                key={starNum}
                type="button"
                className={`star-btn ${isFilled ? "filled" : "empty"}`}
                onClick={() => handleClick(starNum)}
                onMouseEnter={() => !readOnly && setHovered(starNum)}
                disabled={readOnly}
                aria-label={`Rate ${starNum} out of 10`}
                title={`${starNum}/10`}
              >
                <Star size={size} />
              </button>
            );
          })}
        </div>
        <div className="star-cluster-divider" />
        <div className="star-cluster">
          {[6, 7, 8, 9, 10].map((starNum) => {
            const isFilled = starNum <= displayScore;
            return (
              <button
                key={starNum}
                type="button"
                className={`star-btn ${isFilled ? "filled" : "empty"}`}
                onClick={() => handleClick(starNum)}
                onMouseEnter={() => !readOnly && setHovered(starNum)}
                disabled={readOnly}
                aria-label={`Rate ${starNum} out of 10`}
                title={`${starNum}/10`}
              >
                <Star size={size} />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}



export function TrophyToggle({
  value,
  onChange,
  readOnly = false,
}: {
  value?: boolean;
  onChange?: (val: boolean) => void;
  readOnly?: boolean;
}) {
  const active = value === true;
  return (
    <button
      type="button"
      className={`trophy-toggle${active ? " active" : ""}`}
      onClick={() => !readOnly && onChange?.(!active)}
      disabled={readOnly}
      title={active ? "100% Completed — click to unmark" : "Mark as 100% Completed"}
      aria-label={active ? "Platinum achieved" : "Mark platinum"}
    >
      <Trophy size={16} />
      <span>{active ? "100% Mastered" : "100% Mastery"}</span>
    </button>
  );
}


const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const FULL_MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const pad = (n: number) => String(n).padStart(2, "0");
const toIso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const parseIsoParts = (v?: string): [number, number, number] | null => {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const [y, m, d] = v.split("-").map(Number);
  return [y, m - 1, d];
};

export const formatDate = (v?: string) => {
  if (!v) return "";
  const [y, m, d] = v.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]}, ${y}`;
};

export const parseDate = (raw: string): string | undefined => {
  const s = raw.trim();
  if (!s) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  let m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/);
  if (m) return `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`;
  m = s.match(/^(\d{1,2})\s+([A-Za-z]{3,9}),?\s+(\d{4})$/);
  if (m) {
    const mi = MONTHS.findIndex((x) => x.toLowerCase() === m![2].slice(0, 3).toLowerCase());
    if (mi >= 0) return `${m[3]}-${pad(mi + 1)}-${pad(+m[1])}`;
  }
  const d = new Date(s);
  return isNaN(d.getTime()) ? undefined : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

function CalendarPopover({
  anchorRef,
  value,
  todayValue,
  min,
  max,
  onSelect,
  onClose,
}: {
  anchorRef: React.RefObject<HTMLDivElement | null>;
  value?: string;
  todayValue: string;
  min?: string;
  max?: string;
  onSelect: (iso: string | undefined) => void;
  onClose: () => void;
}) {
  const initial = parseIsoParts(value) ?? parseIsoParts(max && todayValue > max ? max : todayValue) ?? [2026, 0, 1];
  const [viewYear, setViewYear] = useState(initial[0]);
  const [viewMonth, setViewMonth] = useState(initial[1]);
  const [mode, setMode] = useState<"days" | "months" | "years">("days");
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number }>({ left: 0, top: 0 });
  const popRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const updatePos = () => {
      const el = anchorRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const width = 286;
      const estHeight = 336;
      const left = Math.max(12, Math.min(r.right - width, window.innerWidth - width - 12));
      const spaceBelow = window.innerHeight - r.bottom - 12;
      const spaceAbove = r.top - 12;
      if (spaceBelow < estHeight && spaceAbove >= estHeight) {
        setPos({ left, bottom: window.innerHeight - r.top + 8 });
      } else {
        setPos({ left, top: Math.min(r.bottom + 8, Math.max(12, window.innerHeight - estHeight - 12)) });
      }
    };
    updatePos();
    window.addEventListener("resize", updatePos);
    return () => window.removeEventListener("resize", updatePos);
  }, [anchorRef]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (popRef.current?.contains(t) || anchorRef.current?.contains(t)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [anchorRef, onClose]);

  const cells = useMemo(() => {
    const firstDow = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const prevMonthDays = new Date(viewYear, viewMonth, 0).getDate();
    const list: { iso: string; day: number; outside: boolean }[] = [];
    for (let i = firstDow - 1; i >= 0; i--) {
      const d = prevMonthDays - i;
      const pm = viewMonth === 0 ? 11 : viewMonth - 1;
      const py = viewMonth === 0 ? viewYear - 1 : viewYear;
      list.push({ iso: toIso(py, pm, d), day: d, outside: true });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      list.push({ iso: toIso(viewYear, viewMonth, d), day: d, outside: false });
    }
    let nextDay = 1;
    while (list.length < 42) {
      const nm = viewMonth === 11 ? 0 : viewMonth + 1;
      const ny = viewMonth === 11 ? viewYear + 1 : viewYear;
      list.push({ iso: toIso(ny, nm, nextDay), day: nextDay, outside: true });
      nextDay++;
    }
    return list;
  }, [viewYear, viewMonth]);

  const yearBase = Math.floor(viewYear / 12) * 12;
  const isDisabled = (iso: string) => Boolean((min && iso < min) || (max && iso > max));
  const todayDisabled = isDisabled(todayValue);

  const stepMonth = (delta: number) => {
    const d = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  };

  return createPortal(
    <div
      ref={popRef}
      className="cal-popover glass"
      role="dialog"
      aria-label="Choose date"
      style={{ left: pos.left, top: pos.top, bottom: pos.bottom }}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="cal-head">
        <button
          type="button"
          className="cal-nav"
          aria-label={mode === "days" ? "Previous month" : mode === "months" ? "Previous year" : "Previous 12 years"}
          onClick={() => {
            if (mode === "days") stepMonth(-1);
            else if (mode === "months") setViewYear((y) => y - 1);
            else setViewYear((y) => y - 12);
          }}
        >
          <ChevronLeft size={15} />
        </button>

        <div className="cal-title-group">
          {mode === "days" && (
            <>
              <button type="button" className="cal-title-btn" onClick={() => setMode("months")}>
                {FULL_MONTHS[viewMonth]}
              </button>
              <button type="button" className="cal-title-btn muted" onClick={() => setMode("years")}>
                {viewYear}
              </button>
            </>
          )}
          {mode === "months" && (
            <button type="button" className="cal-title-btn" onClick={() => setMode("years")}>
              {viewYear}
            </button>
          )}
          {mode === "years" && (
            <span className="cal-title-label">{yearBase} – {yearBase + 11}</span>
          )}
        </div>

        <button
          type="button"
          className="cal-nav"
          aria-label={mode === "days" ? "Next month" : mode === "months" ? "Next year" : "Next 12 years"}
          onClick={() => {
            if (mode === "days") stepMonth(1);
            else if (mode === "months") setViewYear((y) => y + 1);
            else setViewYear((y) => y + 12);
          }}
        >
          <ChevronRight size={15} />
        </button>
      </div>

      {mode === "days" && (
        <>
          <div className="cal-weekdays">
            {WEEKDAYS.map((w) => <span key={w}>{w}</span>)}
          </div>
          <div className="cal-grid">
            {cells.map((c) => {
              const disabled = isDisabled(c.iso);
              const selected = c.iso === value;
              const isToday = c.iso === todayValue;
              return (
                <button
                  key={c.iso}
                  type="button"
                  disabled={disabled}
                  className={`cal-day${c.outside ? " outside" : ""}${selected ? " selected" : ""}${isToday ? " today" : ""}`}
                  onClick={() => { onSelect(c.iso); onClose(); }}
                >
                  {c.day}
                </button>
              );
            })}
          </div>
        </>
      )}

      {mode === "months" && (
        <div className="cal-pick-grid">
          {MONTHS.map((m, idx) => {
            const first = toIso(viewYear, idx, 1);
            const last = toIso(viewYear, idx, new Date(viewYear, idx + 1, 0).getDate());
            const disabled = Boolean((min && last < min) || (max && first > max));
            const active = idx === viewMonth;
            return (
              <button
                key={m}
                type="button"
                disabled={disabled}
                className={`cal-pick-item${active ? " selected" : ""}`}
                onClick={() => { setViewMonth(idx); setMode("days"); }}
              >
                {m}
              </button>
            );
          })}
        </div>
      )}

      {mode === "years" && (
        <div className="cal-pick-grid">
          {Array.from({ length: 12 }, (_, i) => yearBase + i).map((yr) => {
            const first = toIso(yr, 0, 1);
            const last = toIso(yr, 11, 31);
            const disabled = Boolean((min && last < min) || (max && first > max));
            const active = yr === viewYear;
            return (
              <button
                key={yr}
                type="button"
                disabled={disabled}
                className={`cal-pick-item${active ? " selected" : ""}`}
                onClick={() => { setViewYear(yr); setMode("months"); }}
              >
                {yr}
              </button>
            );
          })}
        </div>
      )}

      <div className="cal-foot">
        <button
          type="button"
          className="cal-foot-btn"
          disabled={todayDisabled}
          onClick={() => { onSelect(todayValue); onClose(); }}
        >
          Today
        </button>
        <button
          type="button"
          className="cal-foot-btn subtle"
          disabled={!value}
          onClick={() => { onSelect(undefined); onClose(); }}
        >
          Clear
        </button>
      </div>
    </div>,
    document.body
  );
}

export function DateField({
  label, value, onChange, min, max, capAtToday = false,
}: {
  label: string;
  value?: string;
  onChange: (v: string | undefined) => void;
  min?: string;
  max?: string;
  capAtToday?: boolean;
}) {
  const [text, setText] = useState(formatDate(value));
  const [saved, setSaved] = useState(false);
  const [invalid, setInvalid] = useState("");
  const [open, setOpen] = useState(false);
  const fieldRef = useRef<HTMLDivElement>(null);
  const today = new Date();
  const todayValue = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  const effectiveMax = capAtToday ? (max && max < todayValue ? max : todayValue) : max;
  useEffect(() => setText(formatDate(value)), [value])
  
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(false), 2200);
    return () => clearTimeout(t);
  }, [saved]);
  const save = (v: string | undefined) => { onChange(v); setSaved(true); };
  const commit = (raw: string) => {
    const parsed = parseDate(raw);
    if (raw.trim() && !parsed) { setText(formatDate(value)); return; }
    const capped = parsed && capAtToday && parsed > todayValue ? todayValue : parsed;
    if (capped && min && capped < min) {
      setInvalid(`Must be on or after ${formatDate(min)}`);
      setText(formatDate(value));
      return;
    }
    if (capped && effectiveMax && capped > effectiveMax) {
      setInvalid(`Must be on or before ${formatDate(effectiveMax)}`);
      setText(formatDate(value));
      return;
    }
    setInvalid("");
    setText(formatDate(capped));
    if (capped !== value) save(capped);
  };
  return (
    <>
      <label>
        {label}
        <div className="date-field" ref={fieldRef}>
          <input
            type="text"
            className={saved ? "saved" : ""}
            placeholder="e.g. 1 Oct, 2026"
            value={text}
            onChange={(e) => { setText(e.target.value); setSaved(false); setInvalid(""); }}
            onBlur={(e) => commit(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && commit(text)}
            onPaste={(e) => {
              const parsed = parseDate(e.clipboardData.getData("text"));
              if (parsed) { e.preventDefault(); setText(formatDate(parsed)); commit(parsed); }
            }}
          />
          <button
            type="button"
            className={saved ? "icon-btn active" : open ? "icon-btn open" : "icon-btn"}
            title="Open calendar"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
          >
            {saved ? <Check size={16} /> : <CalendarDays size={16} />}
          </button>
        </div>
        {invalid && <span className="date-error">{invalid}</span>}
      </label>
      {open && (
        <CalendarPopover
          anchorRef={fieldRef}
          value={value}
          todayValue={todayValue}
          min={min}
          max={effectiveMax}
          onSelect={(iso) => {
            setInvalid("");
            setText(formatDate(iso));
            if (iso !== value) save(iso);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

export function PlatformPicker({
  label, value, onChange, options, hint, single = false,
}: {
  label: string;
  value: string[];
  onChange: (v: string[]) => void;
  options: string[];
  hint?: string;
  single?: boolean;
}) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const list = useMemo(
    () => options.filter((o) => (single || !value.includes(o)) && o.toLowerCase().includes(q.toLowerCase())).slice(0, 40),
    [options, value, q, single]
  );
  const add = (o: string) => {
    onChange(single ? [o] : [...value, o]);
    setQ("");
    if (single) setOpen(false);
  };
  return (
    <div className="pf">
      <span className="pf-label">{label}</span>
      <div className="pf-box">
        {value.length > 0 && (
          <div className="pf-chips">
            {value.map((v) => (
              <span className="pill pf-chip" key={v}>
                {v}
                <button type="button" onClick={() => onChange(value.filter((x) => x !== v))}><X size={10} /></button>
              </span>
            ))}
          </div>
        )}
        <input
          value={q}

          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onChange={(e) => { setQ(e.target.value); setOpen(true); }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              const typed = q.trim();
              if (!typed) return;
              const exact = options.find((o) => o.toLowerCase() === typed.toLowerCase());
              add(exact ?? (list[0] && list[0].toLowerCase().startsWith(typed.toLowerCase()) ? list[0] : typed));
            }
            if (e.key === "Backspace" && !q && value.length) onChange(value.slice(0, -1));
          }}
        />
      </div>
      {open && list.length > 0 && (
        <div className="pf-menu glass">
          {list.map((o) => (
            <button type="button" key={o} onMouseDown={(e) => { e.preventDefault(); add(o); }}>{o}</button>
          ))}
            {q.trim() && !options.some((o) => o.toLowerCase() === q.trim().toLowerCase()) && (
            <button type="button" onMouseDown={(e) => { e.preventDefault(); add(q.trim()); }}>
              + Add '{q.trim()}'
            </button>
          )}
        </div>
      )}
      {hint && <span className="pf-hint">{hint}</span>}
    </div>
  );
}