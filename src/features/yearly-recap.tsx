import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Activity, ArrowLeft, ArrowRight, Award, BarChart3, CalendarDays, Check, ChevronDown,
  Clock3, Compass, Crown, Download, Gamepad2, Heart, Layers, Medal, Music2, Sparkles,
  Star, Trophy, X,
} from "lucide-react";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import type { Game } from "../domain/game";
import { buildYearlyRecap, yearlyRecapYears, type YearlyEvent, type YearlyEventKind, type YearlyRecapData } from "../domain/yearly-recap";
import "./yearly-recap.css";

const CHAPTERS = [
  { id: "overview", short: "Overview", title: "A year in your games" },
  { id: "games", short: "Top games", title: "The games that stayed with you" },
  { id: "habits", short: "Activity", title: "Your year in motion" },
  { id: "taste", short: "Your taste", title: "Worlds you explored" },
  { id: "milestones", short: "Milestones", title: "What you accomplished" },
  { id: "timeline", short: "Timeline", title: "Your story, in order" },
  { id: "compare", short: "Compare", title: "A year apart" },
] as const;

const EVENT_LABEL: Record<YearlyEventKind, string> = {
  started: "Started playing",
  completed: "Completed",
  added: "Added to library",
};

const EVENT_ICON: Record<YearlyEventKind, typeof Gamepad2> = {
  started: Gamepad2,
  completed: Check,
  added: Layers,
};

type Props = {
  games: Game[];
  onClose: () => void;
};

const formatNumber = (value: number) => new Intl.NumberFormat().format(value);
const formatHours = (seconds: number) => {
  if (!seconds) return "—";
  const hours = seconds / 3600;
  return `${hours >= 10 ? Math.round(hours) : Math.round(hours * 10) / 10}h`;
};

function monthName(year: number, month: number, style: "long" | "short" = "long") {
  return new Intl.DateTimeFormat(undefined, { month: style, timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, 1)));
}

function dateName(date: string) {
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
}

function latestYearlyGames(recap: YearlyRecapData) {
  return [...recap.playedGames].sort((a, b) => {
    const recent = (game: Game) => Date.parse(game.finishedAt ?? game.startedAt ?? "") || 0;
    return recent(b) - recent(a);
  });
}

function recapCoverGames(recap: YearlyRecapData) {
  return [...new Map(
    [...recap.topRatedGames, ...latestYearlyGames(recap), ...recap.addedGames]
      .map((game) => [game.id, game]),
  ).values()].slice(0, 4);
}

function loadShareCover(cover?: string): Promise<HTMLImageElement | undefined> {
  if (!cover) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const image = new Image();
    const timeout = window.setTimeout(() => resolve(undefined), 5000);
    image.crossOrigin = "anonymous";
    image.onload = () => { window.clearTimeout(timeout); resolve(image); };
    image.onerror = () => { window.clearTimeout(timeout); resolve(undefined); };
    image.src = cover;
  });
}

function roundedRectPath(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  const r = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + r, y);
  context.lineTo(x + width - r, y);
  context.quadraticCurveTo(x + width, y, x + width, y + r);
  context.lineTo(x + width, y + height - r);
  context.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  context.lineTo(x + r, y + height);
  context.quadraticCurveTo(x, y + height, x, y + height - r);
  context.lineTo(x, y + r);
  context.quadraticCurveTo(x, y, x + r, y);
  context.closePath();
}

function drawShareCover(
  context: CanvasRenderingContext2D,
  game: Game,
  image: HTMLImageElement | undefined,
  x: number,
  y: number,
  width: number,
  height: number,
  paletteIndex: number,
) {
  context.save();
  context.shadowColor = "rgba(0, 0, 0, .48)";
  context.shadowBlur = 26;
  context.shadowOffsetY = 16;
  roundedRectPath(context, x, y, width, height, 18);
  context.fillStyle = "rgba(4, 10, 19, .8)";
  context.fill();
  context.restore();

  context.save();
  roundedRectPath(context, x, y, width, height, 18);
  context.clip();

  if (image) {
    const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
    const imageWidth = image.naturalWidth * scale;
    const imageHeight = image.naturalHeight * scale;
    context.drawImage(image, x + (width - imageWidth) / 2, y + (height - imageHeight) / 2, imageWidth, imageHeight);
  } else {
    const palettes = [
      ["#473769", "#182b4b"],
      ["#18525a", "#13243c"],
      ["#773b52", "#2d2348"],
      ["#67522d", "#242942"],
    ];
    const [start, end] = palettes[paletteIndex % palettes.length];
    const fallback = context.createLinearGradient(x, y, x + width, y + height);
    fallback.addColorStop(0, start);
    fallback.addColorStop(1, end);
    context.fillStyle = fallback;
    context.fillRect(x, y, width, height);
    context.strokeStyle = "rgba(223, 242, 255, .2)";
    context.lineWidth = 2;
    context.beginPath();
    context.arc(x + width * .76, y + height * .3, width * .28, 0, Math.PI * 2);
    context.stroke();
    context.textAlign = "center";
    context.fillStyle = "rgba(236, 247, 255, .8)";
    context.font = "800 72px system-ui, sans-serif";
    context.fillText(game.title.slice(0, 1).toLocaleUpperCase(), x + width / 2, y + height * .42);
    context.textAlign = "left";
  }

  const shade = context.createLinearGradient(0, y + height * .48, 0, y + height);
  shade.addColorStop(0, "rgba(3, 8, 18, 0)");
  shade.addColorStop(1, "rgba(3, 8, 18, .94)");
  context.fillStyle = shade;
  context.fillRect(x, y + height * .42, width, height * .58);
  context.fillStyle = "#f5fbff";
  context.font = "700 17px system-ui, sans-serif";
  let title = game.title;
  while (title.length > 1 && context.measureText(title).width > width - 28) {
    title = `${title.slice(0, -2).trimEnd()}…`;
  }
  context.fillText(title, x + 14, y + height - 54);
  context.fillStyle = "rgba(227, 239, 255, .7)";
  context.font = "700 10px system-ui, sans-serif";
  context.fillText(image ? "IN YOUR YEAR" : "COVER ART UNAVAILABLE", x + 14, y + height - 30);
  context.restore();

  context.save();
  roundedRectPath(context, x, y, width, height, 18);
  context.strokeStyle = "rgba(224, 243, 255, .32)";
  context.lineWidth = 2;
  context.stroke();
  context.restore();
}

function activityCalendar(year: number, days: Record<string, number>) {
  const firstDay = new Date(Date.UTC(year, 0, 1));
  const length = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86_400_000;
  const firstWeekday = (firstDay.getUTCDay() + 6) % 7;
  return Array.from({ length }, (_, index) => {
    const date = new Date(Date.UTC(year, 0, index + 1)).toISOString().slice(0, 10);
    const count = days[date] ?? 0;
    return {
      date,
      count,
      week: Math.floor((index + firstWeekday) / 7),
      weekday: (firstWeekday + index) % 7,
    };
  });
}

export function YearlyRecapExperience({ games, onClose }: Props) {
  const prefersReducedMotion = useReducedMotion();
  const years = useMemo(() => yearlyRecapYears(games), [games]);
  const [year, setYear] = useState(years[0] ?? new Date().getFullYear());
  const recap = useMemo(() => buildYearlyRecap(games, year), [games, year]);
  const previous = useMemo(() => buildYearlyRecap(games, year - 1), [games, year]);
  const [begun, setBegun] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [chapter, setChapter] = useState(0);
  const [direction, setDirection] = useState(1);
  const [isExporting, setIsExporting] = useState(false);
  const [shareError, setShareError] = useState("");
  const coverGames = useMemo(() => recapCoverGames(recap), [recap]);
  const featured = coverGames[0];
  const transition = prefersReducedMotion ? { duration: 0 } : { duration: 0.48, ease: [0.22, 1, 0.36, 1] as const };

  useEffect(() => {
    const prior = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prior; };
  }, []);

  useEffect(() => {
    if (!launching) return;
    const timeout = window.setTimeout(() => {
      setLaunching(false);
      setBegun(true);
    }, prefersReducedMotion ? 500 : 2500);
    return () => window.clearTimeout(timeout);
  }, [launching, prefersReducedMotion]);

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") { onClose(); return; }
      if (!begun) return;
      const target = event.target as HTMLElement | null;
      const editing = target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.tagName === "SELECT" || target?.isContentEditable;
      if (editing) return;
      if (event.key === "ArrowRight") { event.preventDefault(); goTo(chapter + 1); }
      if (event.key === "ArrowLeft") { event.preventDefault(); goTo(chapter - 1); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [begun, chapter, onClose]);

  const goTo = (next: number) => {
    if (next < 0 || next >= CHAPTERS.length || next === chapter) return;
    setDirection(next > chapter ? 1 : -1);
    setChapter(next);
  };

  const exportShareCard = async () => {
    if (isExporting) return;
    setIsExporting(true);
    setShareError("");
    try {
      const artwork = await Promise.all(coverGames.map(async (game) => ({
        game,
        image: await loadShareCover(game.cover),
      })));
      const canvas = document.createElement("canvas");
      canvas.width = 1200;
      canvas.height = 1600;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("This browser could not create the share card.");

      const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#90e9e4";
      const background = context.createLinearGradient(0, 0, 1200, 1600);
      background.addColorStop(0, "#09111f");
      background.addColorStop(0.48, "#10152d");
      background.addColorStop(1, "#081a20");
      context.fillStyle = background;
      context.fillRect(0, 0, canvas.width, canvas.height);
      const glow = context.createRadialGradient(980, 160, 10, 980, 160, 720);
      glow.addColorStop(0, accent);
      glow.addColorStop(1, "rgba(92, 221, 219, 0)");
      context.fillStyle = glow;
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.globalAlpha = .13;
      context.strokeStyle = "rgba(193, 223, 255, .2)";
      context.lineWidth = 1;
      for (let x = 70; x < 1200; x += 48) {
        context.beginPath();
        context.moveTo(x, 40);
        context.lineTo(x, 1560);
        context.stroke();
      }
      for (let y = 40; y < 1600; y += 48) {
        context.beginPath();
        context.moveTo(40, y);
        context.lineTo(1160, y);
        context.stroke();
      }
      context.globalAlpha = 1;
      context.strokeStyle = "rgba(190, 240, 255, .2)";
      context.lineWidth = 2;
      context.strokeRect(36, 36, 1128, 1528);
      context.textBaseline = "top";
      context.fillStyle = accent;
      context.font = "700 20px system-ui, sans-serif";
      context.fillText("LOST IN SYNC  /  MEMORY ARCHIVE", 80, 76);
      context.fillStyle = "rgba(233, 244, 255, .65)";
      context.font = "700 18px system-ui, sans-serif";
      context.fillText("YOUR GAMING YEAR", 82, 143);
      context.fillStyle = "#f4fbff";
      context.font = "800 120px system-ui, sans-serif";
      context.fillText(String(year), 76, 169);
      context.fillStyle = "rgba(233, 244, 255, .72)";
      context.font = "400 26px system-ui, sans-serif";
      context.fillText("A year worth remembering.", 82, 300);

      context.fillStyle = accent;
      context.font = "700 16px system-ui, sans-serif";
      context.fillText("GAMES IN THIS YEAR'S STORY", 82, 357);
      if (artwork.length) {
        const gap = 18;
        const coverWidth = Math.min(230, (1040 - gap * (artwork.length - 1)) / artwork.length);
        const coverHeight = 330;
        const left = (canvas.width - (coverWidth * artwork.length + gap * (artwork.length - 1))) / 2;
        artwork.forEach(({ game, image }, index) => {
          const x = left + index * (coverWidth + gap);
          const angle = (index - (artwork.length - 1) / 2) * .025;
          context.save();
          context.translate(x + coverWidth / 2, 565);
          context.rotate(angle);
          drawShareCover(context, game, image, -coverWidth / 2, -coverHeight / 2, coverWidth, coverHeight, index);
          context.restore();
        });
      } else {
        roundedRectPath(context, 250, 400, 700, 330, 22);
        const emptyArt = context.createLinearGradient(250, 400, 950, 730);
        emptyArt.addColorStop(0, "rgba(143, 123, 255, .17)");
        emptyArt.addColorStop(1, "rgba(83, 218, 214, .08)");
        context.fillStyle = emptyArt;
        context.fill();
        context.strokeStyle = "rgba(223, 242, 255, .24)";
        context.stroke();
        context.fillStyle = accent;
        context.font = "700 20px system-ui, sans-serif";
        context.textAlign = "center";
        context.fillText("NO COVER ART RECORDED FOR THIS YEAR", 600, 545);
        context.fillStyle = "#f4fbff";
        context.font = "800 46px system-ui, sans-serif";
        context.fillText("YOUR STORY STARTS HERE", 600, 590);
        context.textAlign = "left";
      }

      const cards = [
        ["GAMES PLAYED*", formatNumber(recap.playedGames.length)],
        ["STARTED", formatNumber(recap.startedGames.length)],
        ["COMPLETED", formatNumber(recap.completedGames.length)],
        ["ADDED TO LIBRARY", formatNumber(recap.addedGames.length)],
      ];
      cards.forEach(([label, value], index) => {
        const x = 80 + (index % 2) * 540;
        const y = 770 + Math.floor(index / 2) * 148;
        roundedRectPath(context, x, y, 500, 128, 18);
        const panel = context.createLinearGradient(x, y, x + 500, y + 128);
        panel.addColorStop(0, "rgba(235, 247, 255, .1)");
        panel.addColorStop(1, "rgba(235, 247, 255, .035)");
        context.fillStyle = panel;
        context.fill();
        context.strokeStyle = "rgba(220, 242, 255, .16)";
        context.stroke();
        context.fillStyle = accent;
        context.font = "700 17px system-ui, sans-serif";
        context.fillText(label, x + 22, y + 20);
        context.fillStyle = "#ffffff";
        context.font = "800 54px system-ui, sans-serif";
        context.fillText(value, x + 22, y + 55);
      });

      context.fillStyle = "rgba(233, 244, 255, .62)";
      context.font = "700 17px system-ui, sans-serif";
      context.fillText("YOUR YEARLY IDENTITY", 82, 1090);
      context.fillStyle = accent;
      context.font = "800 55px system-ui, sans-serif";
      context.fillText(recap.identity.title, 82, 1127);
      context.fillStyle = "rgba(233, 244, 255, .76)";
      context.font = "400 22px system-ui, sans-serif";
      context.fillText(recap.identity.reason.slice(0, 92), 82, 1203);

      const highlights = [
        ["RECORDED ACTIVITY DAYS", formatNumber(recap.activeDays)],
        ["TOP RECORDED GENRE", recap.genres[0]?.name ?? "Not recorded"],
      ];
      highlights.forEach(([label, value], index) => {
        const x = 80 + index * 540;
        roundedRectPath(context, x, 1290, 500, 100, 15);
        context.fillStyle = "rgba(4, 10, 19, .32)";
        context.fill();
        context.strokeStyle = "rgba(220, 242, 255, .12)";
        context.stroke();
        context.fillStyle = "rgba(233, 244, 255, .56)";
        context.font = "700 13px system-ui, sans-serif";
        context.fillText(label, x + 20, 1308);
        context.fillStyle = "#f4fbff";
        context.font = "700 27px system-ui, sans-serif";
        context.fillText(value, x + 20, 1340);
      });

      context.fillStyle = "rgba(233, 244, 255, .52)";
      context.font = "400 17px system-ui, sans-serif";
      context.fillText("*Games played means games with a recorded start or finish. Annual playtime is not tracked.", 82, 1480);

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((result) => result ? resolve(result) : reject(new Error("Could not encode the share card.")), "image/png");
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `lost-in-sync-${year}-recap.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setShareError(error instanceof Error ? error.message : "Could not export the share card.");
    } finally {
      setIsExporting(false);
    }
  };

  const renderChapter = () => {
    switch (CHAPTERS[chapter].id) {
      case "overview": return <OverviewChapter recap={recap} />;
      case "games": return <TopGamesChapter recap={recap} />;
      case "habits": return <HabitsChapter recap={recap} />;
      case "taste": return <TasteChapter recap={recap} previous={previous} />;
      case "milestones": return <MilestonesChapter recap={recap} />;
      case "timeline": return <TimelineChapter events={recap.events} />;
      case "compare": return <CompareChapter recap={recap} previous={previous} />;
      default: return null;
    }
  };

  const intro = (
    <motion.div className="yr-opening" key="opening" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transition}>
      <div className="yr-opening__content">
        <motion.div className="yr-opening__mark" initial={{ scale: 0.75, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ ...transition, delay: prefersReducedMotion ? 0 : 0.15 }}>
          <span className="yr-opening__mark-ring" />
          <Gamepad2 size={32} />
        </motion.div>
        <motion.p className="yr-kicker" initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ ...transition, delay: prefersReducedMotion ? 0 : 0.25 }}>LOST IN SYNC PRESENTS</motion.p>
        <motion.h1 initial={{ y: 28, opacity: 0, filter: "blur(10px)" }} animate={{ y: 0, opacity: 1, filter: "blur(0px)" }} transition={{ ...transition, delay: prefersReducedMotion ? 0 : 0.35 }}>
          YOUR GAMING<br /><span>YEAR</span>
        </motion.h1>
        <motion.p className="yr-opening__lead" initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ ...transition, delay: prefersReducedMotion ? 0 : 0.5 }}>
          The worlds you entered. The games you finished.<br />Your year, remembered in play.
        </motion.p>
        <div className="yr-opening__controls">
          <label className="yr-year-picker">
            <span>CHOOSE YOUR YEAR</span>
            <select value={year} onChange={(event) => setYear(Number(event.target.value))} aria-label="Choose retrospective year">
              {years.map((availableYear) => <option key={availableYear} value={availableYear}>{availableYear}{availableYear === new Date().getFullYear() ? " · NOW" : ""}</option>)}
            </select>
            <ChevronDown size={16} />
          </label>
          <motion.button className="yr-start-button" type="button" onClick={() => setLaunching(true)} whileHover={prefersReducedMotion ? undefined : { scale: 1.035 }} whileTap={{ scale: 0.97 }}>
            <span>BEGIN YOUR RECAP</span><ArrowRight size={18} />
          </motion.button>
        </div>
        <p className="yr-opening__hint"><span /> PRESS START <span /></p>
      </div>
      <motion.div className="yr-opening__art" initial={{ x: 50, opacity: 0, rotateY: -16 }} animate={{ x: 0, opacity: 1, rotateY: 0 }} transition={{ ...transition, delay: prefersReducedMotion ? 0 : 0.25 }}>
        {featured?.cover
          ? <img src={featured.cover} alt="" />
          : <div className="yr-opening__art-placeholder"><Gamepad2 size={58} /><span>YOUR COLLECTION</span></div>}
        <div className="yr-opening__art-label"><span>PLAYER ARCHIVE</span><strong>{year}</strong></div>
        <div className="yr-opening__art-scan" />
      </motion.div>
      <div className="yr-opening__bottom"><span>LOCAL ARCHIVE · PERSONAL HISTORY</span><span>01 / {String(CHAPTERS.length).padStart(2, "0")}</span></div>
    </motion.div>
  );

  const launch = (
    <motion.div className="yr-launch" key="launch" role="status" aria-label={`Preparing your ${year} gaming recap`} initial={{ opacity: 0, scale: .96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 1.04 }} transition={transition}>
      <div className="yr-launch__flare" aria-hidden="true" />
      <div className="yr-launch__sigil" aria-hidden="true"><span /><Gamepad2 size={42} /></div>
      <p className="yr-kicker">LOST IN SYNC // MEMORY SEQUENCE</p>
      <motion.h1 initial={{ opacity: 0, y: 18, filter: "blur(12px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} transition={{ ...transition, delay: prefersReducedMotion ? 0 : .18 }}>
        ENTERING <span>{year}</span>
      </motion.h1>
      <p className="yr-launch__subtitle">Reassembling the worlds you explored.</p>
      <div className="yr-launch__covers" aria-hidden="true">
        {coverGames.length
          ? coverGames.map((game, index) => (
            <motion.div
              className="yr-launch__cover"
              key={game.id}
              initial={{ opacity: 0, y: 38, rotate: (index - (coverGames.length - 1) / 2) * 8, scale: .92 }}
              animate={{ opacity: 1, y: 0, rotate: (index - (coverGames.length - 1) / 2) * 4, scale: 1 }}
              transition={{ ...transition, delay: prefersReducedMotion ? 0 : .2 + index * .12 }}
            >
              {game.cover
                ? <img src={game.cover} alt="" />
                : <span><Gamepad2 size={25} />{game.title}</span>}
            </motion.div>
          ))
          : <div className="yr-launch__empty"><Sparkles size={28} /><span>YOUR ARCHIVE AWAITS</span></div>}
      </div>
      <div className="yr-launch__progress" aria-hidden="true">
        <motion.span initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: prefersReducedMotion ? 0 : 2.15, ease: "easeInOut" }} />
      </div>
      <p className="yr-launch__status">REVEALING YOUR YEAR</p>
    </motion.div>
  );

  return createPortal(
    <motion.div className="yr-screen" role="dialog" aria-modal="true" aria-label="Gaming year retrospective" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transition}>
      <div className="yr-atmosphere" aria-hidden="true"><i /><i /><i /><span /></div>
      <div className="yr-screen__grain" aria-hidden="true" />
      <div className="yr-screen__frame" aria-hidden="true" />
      <AnimatePresence mode="wait" initial={false}>
        {!begun ? (launching ? launch : intro) : (
          <motion.div className="yr-experience" key="experience" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transition}>
            <header className="yr-topbar">
              <div className="yr-brand"><span className="yr-brand__sigil"><Gamepad2 size={17} /></span><span>GAMING YEARS<small>PERSONAL ARCHIVE</small></span></div>
              <label className="yr-top-year"><span>YEAR</span><select value={year} onChange={(event) => { setYear(Number(event.target.value)); setChapter(0); }} aria-label="Change retrospective year">
                {years.map((availableYear) => <option key={availableYear} value={availableYear}>{availableYear}</option>)}
              </select><ChevronDown size={14} /></label>
              <div className="yr-top-actions">
                <button type="button" className="yr-icon-button yr-share-button" onClick={() => void exportShareCard()} aria-label={isExporting ? "Preparing yearly recap card" : "Export yearly recap card"} title="Download share card" disabled={isExporting}>{isExporting ? <Sparkles size={17} /> : <Download size={17} />}<span>{isExporting ? "BUILDING…" : "SHARE CARD"}</span></button>
                <button type="button" className="yr-icon-button" onClick={onClose} aria-label="Exit yearly recap" title="Exit recap (Esc)"><X size={19} /></button>
              </div>
            </header>
            <nav className="yr-chapter-progress" aria-label="Retrospective chapters">
              {CHAPTERS.map((item, index) => (
                <button key={item.id} className={index === chapter ? "active" : index < chapter ? "visited" : ""} onClick={() => goTo(index)} aria-label={`Chapter ${index + 1}: ${item.short}`} aria-current={index === chapter ? "step" : undefined}>
                  <span /><small>{item.short}</small>
                </button>
              ))}
            </nav>
            <AnimatePresence mode="wait" custom={direction} initial={false}>
              <motion.section
                className="yr-chapter"
                key={`${year}-${chapter}`}
                custom={direction}
                initial={{ opacity: 0, x: prefersReducedMotion ? 0 : direction * 64, filter: prefersReducedMotion ? "none" : "blur(6px)" }}
                animate={{ opacity: 1, x: 0, filter: "blur(0px)" }}
                exit={{ opacity: 0, x: prefersReducedMotion ? 0 : direction * -44, filter: prefersReducedMotion ? "none" : "blur(4px)" }}
                transition={transition}
                drag={prefersReducedMotion ? false : "x"}
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={0.12}
                onDragEnd={(_, info) => {
                  if (info.offset.x < -90) goTo(chapter + 1);
                  else if (info.offset.x > 90) goTo(chapter - 1);
                }}
              >
                <div className="yr-chapter__scroll">
                  <div className="yr-chapter__heading">
                    <p className="yr-kicker">CHAPTER {String(chapter + 1).padStart(2, "0")} <span>·</span> {year}</p>
                    <h1>{CHAPTERS[chapter].title}</h1>
                  </div>
                  {renderChapter()}
                </div>
              </motion.section>
            </AnimatePresence>
            <footer className="yr-footer">
              <button className="yr-footer__nav" type="button" onClick={() => goTo(chapter - 1)} disabled={chapter === 0}><ArrowLeft size={17} /><span>PREVIOUS</span></button>
              <div className="yr-footer__center"><span>{String(chapter + 1).padStart(2, "0")}</span><i>/</i>{String(CHAPTERS.length).padStart(2, "0")}<small>DRAG · ARROWS · TAP</small></div>
              {chapter < CHAPTERS.length - 1
                ? <button className="yr-footer__nav yr-footer__nav--next" type="button" onClick={() => goTo(chapter + 1)}><span>NEXT CHAPTER</span><ArrowRight size={17} /></button>
                : <button className="yr-footer__nav yr-footer__nav--next" type="button" onClick={onClose}><span>FINISH RECAP</span><Check size={17} /></button>}
            </footer>
            {shareError && <div className="yr-toast" role="alert">{shareError}<button type="button" onClick={() => setShareError("")}>Dismiss</button></div>}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>,
    document.body,
  );
}

function Metric({ label, value, detail, icon: Icon }: { label: string; value: string; detail?: string; icon: typeof Activity }) {
  return (
    <article className="yr-metric">
      <span className="yr-metric__icon"><Icon size={16} /></span>
      <small>{label}</small>
      <strong>{value}</strong>
      {detail && <span>{detail}</span>}
    </article>
  );
}

function OverviewChapter({ recap }: { recap: YearlyRecapData }) {
  const summary = recap.playedGames.length
    ? `${recap.playedGames.length} games touched your story. ${recap.completedGames.length} reached their final chapter.`
    : "Every great story begins with a first save.";
  return (
    <div className="yr-overview">
      <p className="yr-narrative">{summary}</p>
      <div className="yr-metrics-grid">
        <Metric label="Games played*" value={formatNumber(recap.playedGames.length)} detail="Unique games with a recorded start or finish" icon={Gamepad2} />
        <Metric label="Started" value={formatNumber(recap.startedGames.length)} detail="First-play dates recorded this year" icon={Activity} />
        <Metric label="Completed" value={formatNumber(recap.completedGames.length)} detail="Finish dates recorded this year" icon={Check} />
        <Metric label="Added" value={formatNumber(recap.addedGames.length)} detail="Joined your library this year" icon={Layers} />
        <Metric label="Recorded days" value={formatNumber(recap.activeDays)} detail="Days with a start or completion event" icon={CalendarDays} />
        <Metric label="Lifetime on these games" value={formatHours(recap.lifetimeSeconds)} detail="Current total—not playtime from this year" icon={Clock3} />
      </div>
      <p className="yr-footnote">*“Played” means a game has a recorded start or completion date. Lost in Sync does not yet record individual play sessions or annual playtime.</p>
    </div>
  );
}

function GameTile({ game, rank }: { game: Game; rank: number }) {
  return (
    <article className="yr-game-tile">
      <span className="yr-game-tile__rank">{String(rank).padStart(2, "0")}</span>
      <span className="yr-game-tile__art">{game.cover ? <img src={game.cover} alt="" loading="lazy" /> : <Gamepad2 size={26} />}</span>
      <span className="yr-game-tile__copy"><strong>{game.title}</strong><small>{game.platform || "Platform not recorded"}</small></span>
      {game.rating ? <span className="yr-game-tile__rating"><Star size={13} fill="currentColor" /> {game.rating}/10</span> : <span className="yr-game-tile__rating yr-game-tile__rating--empty">UNRATED</span>}
      {game.favorite && <span className="yr-game-tile__favorite" title="Favorite now"><Heart size={13} fill="currentColor" /></span>}
    </article>
  );
}

function TopGamesChapter({ recap }: { recap: YearlyRecapData }) {
  const mostLifetime = [...recap.playedGames].sort((a, b) => b.totalSeconds - a.totalSeconds)[0];
  return (
    <div className="yr-two-column yr-games-chapter">
      <div className="yr-panel">
        <div className="yr-panel__title"><Star size={16} /><div><h2>Highest rated</h2><p>Your current ratings for games with a recorded event this year</p></div></div>
        {recap.topRatedGames.length
          ? <div className="yr-game-list">{recap.topRatedGames.map((game, index) => <GameTile key={game.id} game={game} rank={index + 1} />)}</div>
          : <EmptyState icon={Star} title="No ratings yet" copy="Rate a game in your library to see it highlighted here." />}
      </div>
      <div className="yr-panel yr-games-side">
        <div className="yr-panel__title"><Crown size={17} /><div><h2>Still on your mind</h2><p>Games you currently mark as favorites</p></div></div>
        <div className="yr-favorites">
          {recap.playedGames.filter((game) => game.favorite).slice(0, 4).map((game) => (
            <div key={game.id}>
              {game.cover ? <img src={game.cover} alt="" loading="lazy" /> : <Gamepad2 size={22} />}
              <span>{game.title}<small>Favorite now</small></span>
              <Heart size={14} fill="currentColor" />
            </div>
          ))}
          {!recap.playedGames.some((game) => game.favorite) && <EmptyState icon={Heart} title="No current favorites in this year" copy="Favorite a game to keep it close." />}
        </div>
        {mostLifetime && mostLifetime.totalSeconds > 0 && (
          <div className="yr-lifetime-callout">
            <Clock3 size={16} /><span><small>Most tracked lifetime time in this year’s games</small><strong>{mostLifetime.title} · {formatHours(mostLifetime.totalSeconds)}</strong></span>
          </div>
        )}
        <p className="yr-footnote">This ranking uses current ratings and favorites, not a historical snapshot from the selected year.</p>
      </div>
    </div>
  );
}

function EmptyState({ icon: Icon, title, copy }: { icon: typeof Activity; title: string; copy: string }) {
  return <div className="yr-empty-state"><Icon size={23} /><strong>{title}</strong><p>{copy}</p></div>;
}

function HabitsChapter({ recap }: { recap: YearlyRecapData }) {
  const cells = activityCalendar(recap.year, recap.activityByDay);
  const maxMonth = Math.max(1, ...recap.months.map((month) => month.started + month.completed));
  const busiest = recap.months.reduce((best, month) =>
    month.started + month.completed > best.started + best.completed ? month : best, recap.months[0]);
  return (
    <div className="yr-habits">
      <div className="yr-habit-highlights">
        <div><small>BUSIEST RECORDED MONTH</small><strong>{busiest.started + busiest.completed ? monthName(recap.year, busiest.month) : "—"}</strong><span>{busiest.started + busiest.completed} start/finish events</span></div>
        <div><small>LONGEST MILESTONE STREAK</small><strong>{recap.longestRecordedStreak ? `${recap.longestRecordedStreak} days` : "—"}</strong><span>Consecutive dates with recorded starts or finishes</span></div>
        <div><small>MOST COMMON EVENT DAY</small><strong>{recap.busiestWeekday ?? "—"}</strong><span>Based on recorded activity dates, not sessions</span></div>
      </div>
      <div className="yr-panel yr-activity-panel">
        <div className="yr-panel__title"><CalendarDays size={17} /><div><h2>Your activity map</h2><p>Each illuminated square marks a recorded game start or completion.</p></div><span className="yr-legend">LESS <i /> <i /> <i /> <i /> MORE</span></div>
        <div className="yr-calendar-scroll">
          <div className="yr-calendar">
            <div className="yr-calendar__days"><span>Mon</span><span>Wed</span><span>Fri</span></div>
            <div className="yr-calendar__grid">
              {cells.map((cell) => (
                <span
                  key={cell.date}
                  className={`yr-calendar__cell${cell.count ? ` level-${Math.min(4, cell.count)}` : ""}`}
                  style={{ gridColumnStart: cell.week + 1, gridRowStart: cell.weekday + 1 } as CSSProperties}
                  title={`${dateName(cell.date)} · ${cell.count} recorded ${cell.count === 1 ? "event" : "events"}`}
                  aria-label={`${dateName(cell.date)}: ${cell.count} recorded events`}
                />
              ))}
            </div>
          </div>
        </div>
        <p className="yr-footnote">This is a milestone calendar, not a play-session heatmap. Session duration and daily playtime are not stored.</p>
      </div>
      <div className="yr-panel yr-month-panel">
        <div className="yr-panel__title"><BarChart3 size={17} /><div><h2>Month by month</h2><p>Recorded starts and completions</p></div></div>
        <div className="yr-month-chart">
          {recap.months.map((month) => {
            const starts = month.started / maxMonth * 100;
            const finishes = month.completed / maxMonth * 100;
            return (
              <div className="yr-month-chart__item" key={month.month} title={`${monthName(recap.year, month.month)}: ${month.started} started, ${month.completed} completed`}>
                <div className="yr-month-chart__bars"><i style={{ height: `${Math.max(3, starts)}%` }} /><i style={{ height: `${Math.max(3, finishes)}%` }} /></div>
                <small>{monthName(recap.year, month.month, "short")}</small>
              </div>
            );
          })}
        </div>
        <div className="yr-chart-legend"><span><i /> Started</span><span><i /> Completed</span></div>
      </div>
    </div>
  );
}

function RankedBars({ title, icon: Icon, items }: { title: string; icon: typeof Activity; items: { name: string; count: number }[] }) {
  const max = Math.max(1, ...items.map((item) => item.count));
  return (
    <div className="yr-rank-card">
      <div className="yr-panel__title"><Icon size={16} /><div><h2>{title}</h2></div></div>
      {items.length
        ? <ol>{items.slice(0, 6).map((item, index) => (
          <li key={item.name}>
            <span className="yr-rank-card__number">{String(index + 1).padStart(2, "0")}</span>
            <span className="yr-rank-card__name">{item.name}<i style={{ width: `${Math.max(7, item.count / max * 100)}%` }} /></span>
            <strong>{item.count}</strong>
          </li>
        ))}</ol>
        : <p className="yr-muted">Not enough recorded data yet.</p>}
    </div>
  );
}

function TasteChapter({ recap, previous }: { recap: YearlyRecapData; previous: YearlyRecapData }) {
  const priorGenres = new Set(previous.genres.map((item) => item.name.toLocaleLowerCase()));
  const hasPrevious = previous.events.some((event) => event.kind !== "added");
  return (
    <div className="yr-taste">
      <div className="yr-taste__ranks">
        <RankedBars title="Genres" icon={Compass} items={recap.genres} />
        <RankedBars title="Platforms" icon={Gamepad2} items={recap.platforms} />
        <RankedBars title="Franchises" icon={Layers} items={recap.franchises} />
      </div>
      <div className="yr-taste__insights">
        <article className="yr-insight-card yr-insight-card--accent"><Sparkles size={18} /><small>NEW TO YOUR RECORDED HISTORY</small><strong>{recap.newGenres.length ? recap.newGenres.join(" · ") : "No new genres recorded"}</strong><p>Based on earlier start/completion dates in the current library.</p></article>
        <article className="yr-insight-card"><Star size={18} /><small>MOST REPRESENTED DEVELOPER</small><strong>{recap.developers[0]?.name ?? "Not recorded"}</strong><p>{recap.developers[0] ? `${recap.developers[0].count} games in your year` : "Developer data is missing for these games."}</p></article>
        <article className="yr-insight-card"><CalendarDays size={18} /><small>RELEASED & PLAYED THIS YEAR</small><strong>{recap.sameYearReleases.length} {recap.sameYearReleases.length === 1 ? "game" : "games"}</strong><p>Release year and a recorded start/completion year both match {recap.year}.</p></article>
        <article className="yr-insight-card"><Activity size={18} /><small>TASTE SHIFT</small><strong>{hasPrevious ? `${recap.genres.length} genres · ${previous.genres.length} last year` : "No previous-year comparison"}</strong><p>{hasPrevious && recap.genres[0] ? `${recap.genres[0].name} is your most represented genre this year${priorGenres.has(recap.genres[0].name.toLocaleLowerCase()) ? " too" : " for the first recorded time"}.` : "Recorded events from the previous year are needed to compare."}</p></article>
      </div>
      <p className="yr-footnote">Genre, franchise, and developer labels use the game metadata currently in your library; they may reflect later edits.</p>
    </div>
  );
}

function MilestonesChapter({ recap }: { recap: YearlyRecapData }) {
  return (
    <div className="yr-milestones">
      <div className="yr-milestone-grid">
        <article><span><Trophy size={18} /></span><small>GAMES COMPLETED</small><strong>{recap.completedGames.length}</strong><p>Games with a finish date in {recap.year}</p></article>
        <article><span><Clock3 size={18} /></span><small>LONGEST RECORDED JOURNEY</small><strong>{recap.longestJourney ? `${recap.longestJourney.days} days` : "—"}</strong><p>{recap.longestJourney?.game.title ?? "A game needs both start and finish dates"}</p></article>
        <article><span><Compass size={18} /></span><small>GENRES EXPLORED</small><strong>{recap.genres.length}</strong><p>{recap.newGenres.length ? `${recap.newGenres.length} new to your recorded history` : "Based on games with dated activity"}</p></article>
        <article><span><Award size={18} /></span><small>FIRST RECORDED UNLOCKS</small><strong>{recap.firstUnlockGames.length || "—"}</strong><p>Games whose earliest imported Steam achievement falls in {recap.year}</p></article>
      </div>
      {recap.currentAchievements.total > 0 && (
        <div className="yr-achievement-progress">
          <div><Medal size={18} /><span><small>CURRENT ACHIEVEMENT PROGRESS ON THIS YEAR’S GAMES</small><strong>{recap.currentAchievements.achieved} / {recap.currentAchievements.total}</strong></span></div>
          <div className="yr-achievement-progress__track"><i style={{ width: `${Math.min(100, recap.currentAchievements.achieved / recap.currentAchievements.total * 100)}%` }} /></div>
        </div>
      )}
      <div className="yr-data-note"><Award size={18} /><p><strong>A note about achievements</strong><br />Individual achievement unlock dates are not stored, so this recap cannot claim an annual unlock total or identify the rarest unlock. The progress above is current progress on games with recorded activity in this year.</p></div>
    </div>
  );
}

function TimelineChapter({ events }: { events: YearlyEvent[] }) {
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? events : events.slice(0, 32);
  return (
    <div className="yr-timeline">
      <div className="yr-timeline__intro"><p>These moments come from dates you recorded in your library—starts, completions, and additions.</p><span>{events.length} recorded {events.length === 1 ? "moment" : "moments"}</span></div>
      {events.length ? (
        <div className="yr-timeline__list">
          {visible.map((event) => {
            const Icon = EVENT_ICON[event.kind];
            return (
              <article className={`yr-timeline__event yr-timeline__event--${event.kind}`} key={event.id}>
                <time>{dateName(event.date)}</time><i className="yr-timeline__node"><Icon size={13} /></i>
                <span><small>{EVENT_LABEL[event.kind]}</small><strong>{event.game.title}</strong><em>{event.game.platform || "Platform not recorded"}</em></span>
                {event.game.cover && <img src={event.game.cover} alt="" loading="lazy" />}
              </article>
            );
          })}
          {events.length > 32 && <button className="yr-show-more" type="button" onClick={() => setShowAll((value) => !value)}>{showAll ? "Show fewer moments" : `Show all ${events.length} moments`}</button>}
        </div>
      ) : <EmptyState icon={CalendarDays} title="No dated moments for this year" copy="Add start, finish, or library-added dates to build a timeline." />}
    </div>
  );
}

function CompareChapter({ recap, previous }: { recap: YearlyRecapData; previous: YearlyRecapData }) {
  const previousHasEvents = previous.events.length > 0;
  const current = [
    { label: "Games played*", now: recap.playedGames.length, before: previous.playedGames.length },
    { label: "Started", now: recap.startedGames.length, before: previous.startedGames.length },
    { label: "Completed", now: recap.completedGames.length, before: previous.completedGames.length },
    { label: "Added", now: recap.addedGames.length, before: previous.addedGames.length },
    { label: "Recorded activity days", now: recap.activeDays, before: previous.activeDays },
    { label: "Genres explored", now: recap.genres.length, before: previous.genres.length },
  ];
  const max = Math.max(1, ...current.flatMap((item) => [item.now, item.before]));
  return (
    <div className="yr-compare">
      {!previousHasEvents && <div className="yr-compare__notice"><Sparkles size={16} /> No start, completion, or addition events are currently recorded for {previous.year}; it appears as zero for comparison.</div>}
      <div className="yr-compare__legend"><span><i /> {previous.year}</span><span><i /> {recap.year}</span></div>
      <div className="yr-compare__rows">
        {current.map((item) => {
          const delta = item.now - item.before;
          return (
            <article key={item.label}>
              <div className="yr-compare__label"><strong>{item.label}</strong><span className={delta > 0 ? "positive" : delta < 0 ? "negative" : ""}>{delta > 0 ? "+" : ""}{delta}</span></div>
              <div className="yr-compare__bars"><i className="before" style={{ width: `${item.before / max * 100}%` }} /><i className="now" style={{ width: `${item.now / max * 100}%` }} /></div>
              <div className="yr-compare__values"><span>{item.before}</span><strong>{item.now}</strong></div>
            </article>
          );
        })}
      </div>
      <p className="yr-footnote">These comparisons use recorded events and current library data. They do not compare annual playtime or historical ownership snapshots.</p>
    </div>
  );
}

