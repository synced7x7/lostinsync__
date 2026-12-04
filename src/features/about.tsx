import { useEffect, useRef, useState } from "react";
import { Backpack, Dices, Drama, Gamepad2, Heart, Link2, Quote, Rainbow, Shuffle, Sparkles, Star, Trophy, AppWindow, Cpu, HardDrive, MemoryStick, Monitor, Zap, type LucideIcon } from "lucide-react";
import type { AppData } from "../domain/game";
import { Header } from "../components/shared";
import "./about.css";

const ABOUT = {
  name: "Tasnif Emran Ekanto",
  tagline: "lostinsync__",
  bio: "She became the little girl you wanted, and you became the mother she needed. Forgetting who you are, to become what someone needs you to be... Maybe that's what it means to be alive.",
  version: "v3.0.0 · Nocturne Binding",
  links: [
    { label: "LinkTree", href: "https://lostinsync.carrd.co/", icon: Link2 },
  ],
  details: [
    { label: "Based in", value: "Bangladesh" },
    { label: "Weight / Height", value: "76kg / 5'11''" },
    { label: "Currently into", value: "Football & Gym" },
    { label: "Favorite Anime", value: "Fullmetal Alchemist Brotherhood" },
    { label: "Favorite Song", value: "M. - Anıl Emre Daldal" },

  ],
  stats: [
    { icon: Backpack, label: "Favorite Game", value: "Lies of P" },
    { icon: Drama, label: "Favorite genre", value: "Adventure" },
    { icon: Gamepad2, label: "Currently playing", value: "Uncharted 1" },
    { icon: Trophy, label: "Games completed", value: "539" },
  ],
  quotes: [
    { text: "What is a man? A miserable little pile of secrets!", author: "Dracula · Castlevania: Symphony of the Night" },
    { text: "Nothing is true, everything is permitted.", author: "Assassin's Creed · The Assassin Brotherhood's Creed" },
    { text: "The right man in the wrong place can make all the difference in the world.", author: "G-Man · Half-Life 2" },
    { text: "Stand in the ashes of a trillion dead souls and ask the ghosts if honor matters.", author: "Javik · Mass Effect 3" },
    { text: "Wanting something does not give you the right to have it.", author: "Ezio Auditore · Assassin's Creed II" },
    { text: "Love is just a chemical. We give it meaning by choice.", author: "Eleanor Lamb · BioShock 2" },
    { text: "Compassion is a luxury we can no longer afford.", author: "Veronica · The Saboteur" },
    { text: "Rather than letting your past define you, take action to learn from it, to grow through and to become stronger because of it. After all, every man dies, but not every man truly lives.", author: "Unknown" },
    { text: "If no one remembers us, if no one bears witness, then in the eyes of the universe, we were never here at all.", author: "Okabe Rintarou · Steins;Gate" },
    { text: "Why does anyone commit acts others deem unspeakable? For love.", author: "Singed · Arcane" },
    { text: "We've lived a lot of lives. Let's just live this one from now on.", author: "Abigail Roberts & John Marston · Red Dead Redemption 2" },
    { text: "Right then, more than anything, I wanted her.", author: "Max Payne · Max Payne 2: The Fall of Max Payne" },
    { text: "The truth is a bitter medicine, but a lie is a sweet poison.", author: "Antonia · Lies of P" },
    { text: "Hesitation is defeat.", author: "Isshin Ashina · Sekiro: Shadows Die Twice" },
    { text: "Don't let anyone tell you who you should be.", author: "Carl Manfred · Detroit: Become Human" },
    { text: "Why did you choose freedom, when you could live without asking questions?", author: "Connor-60 · Detroit: Become Human" },
    { text: "The past is a puzzle, like a broken mirror. As you piece it together, you cut yourself. Your image keeps shifting. And you change with it. It could destroy you, drive you mad. It could set you free.", author: "Max Payne · Max Payne 2: The Fall of Max Payne" },
    { text: "I lied to myself that it was over. I was still alive. My loved ones were still dead. It wasn't over.", author: "Max Payne · Max Payne 2: The Fall of Max Payne" },
    { text: "The trouble with wanting something is the fear of losing it, or never getting it. The thought makes you weak.", author: "Max Payne · Max Payne 2: The Fall of Max Payne" },
    { text: "I don't know about angels, but it's fear that gives men wings.", author: "Max Payne · Max Payne" },
    { text: "I am Malenia. Blade of Miquella. And I have never known defeat.", author: "Malenia · Elden Ring" },
    { text: "I dreamt for so long. My flesh was dull gold... and my blood, rotted.", author: "Malenia · Elden Ring" },
    { text: "The scarlet bloom flowers once more. You will witness true horror. Now, rot!", author: "Malenia · Elden Ring" },
    { text: "She became the little girl you wanted, and you became the mother she needed. Forgetting who you are, to become what someone needs you to be... Maybe that's what it means to be alive.", author: "Markus · Detroit: Become Human" },
  ],
  specs: [
    { icon: Cpu, label: "Processor", value: "AMD Ryzen 5 3550H" },
    { icon: Zap, label: "Graphics", value: "NVIDIA GeForce GTX 1650" },
    { icon: MemoryStick, label: "Memory", value: "16GB" },
    { icon: HardDrive, label: "Storage", value: "Corsair MP600 PRO NH 1TB" },
    { icon: Monitor, label: "Display", value: "1080P" },
    { icon: AppWindow, label: "OS", value: "Windows 10" },
  ],
  releases: [
    {
      version: "2.0.0", name: "Eclipse Awakening", date: "Nov 24, 2026",
      notes: [
        "Overview: UI improvements, plus a new section that picks your next game from your backlog based on your taste",
        "Library: redesigned How Long to Beat section (IGDB data), store info and IGDB IDs in game details, removed the Shelved status, fixed the persistent dropdown search bug when adding games",
        "Discover: live countdown on Most Anticipated, removed Hidden Gems, enriched ranking algorithm (Bayesian-adjusted rating)",
        "Game Journey: better strand quality, ordering in Fit mode, UI improvements",
        "Franchises (new): tracks every franchise you've played",
        "Stats: playtime section is back",
        "Trophies: smoother transition animation",
        "Settings: 8 more themes, Steam and Epic Games sync, CSV import",
        "Under the hood: code cleanup, better consistency and usability",
      ],
    },
    {
      version: "1.1.0", name: "Genesis Crypt", date: "Nov 15, 2026",
      notes: [
        "Manual cover uploads now process at 480 × 640 (up from 192 × 256) for sharp covers on high-DPI displays",
        "IGDB 2x covers (t_cover_big_2x), and existing library covers upgrade automatically",
        "Web app that syncs the local database with Google Drive; data moves between desktop and web",
      ],
    },
    {
      version: "1.0.0", name: "Genesis Crypt", date: "Nov 11, 2026",
      notes: ["First release"],
    },
  ],
};

const randomQuote = (exclude = -1) => {
  const n = ABOUT.quotes.length;
  if (n < 2) return 0;
  let i: number;
  do { i = Math.floor(Math.random() * n); } while (i === exclude);
  return i;
};

const EGGS = ["mascot", "konami", "version", "button"] as const;
type Egg = (typeof EGGS)[number];
const KONAMI = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"];

async function openUrl(url: string) {
  try {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  } catch { window.open(url, "_blank"); }
}

export function AboutView({ data }: { data: AppData }) {
  const [msg, setMsg] = useState("");
  const [party, setParty] = useState(false);
  const [pops, setPops] = useState<{ id: number; x: number; Icon: LucideIcon }[]>([]);
  const [quote, setQuote] = useState(() => randomQuote());
  const clicks = useRef({ mascot: 0, version: 0 });
  const timer = useRef<number | undefined>(undefined);

  const say = (text: string) => {
    setMsg(text);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMsg(""), 3500);
  };
  const unlock = (_egg: Egg, text: string) => say(text);
  const burst = (icons: LucideIcon[]) => {
    const base = Date.now();
    setPops(icons.map((Icon, i) => ({ id: base + i, x: 8 + Math.random() * 84, Icon })));
    window.setTimeout(() => setPops([]), 2200);
  };

  // Egg 2: Konami code toggles party mode
  useEffect(() => {
    let i = 0;
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      i = k === KONAMI[i] ? i + 1 : k === KONAMI[0] ? 1 : 0;
      if (i === KONAMI.length) {
        i = 0;
        setParty((p) => !p);
        burst([Rainbow, Sparkles, Gamepad2, Rainbow, Sparkles]);
        unlock("konami", "↑↑↓↓←→←→BA — party mode toggled");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); window.clearTimeout(timer.current); };
  }, []);

  // Egg 1: poke the mascot 5 times
  const poke = () => {
    const n = ++clicks.current.mascot;
    if (n >= 5) {
      clicks.current.mascot = 0;
      burst([Heart, Sparkles, Gamepad2, Star, Heart, Sparkles]);
      unlock("mascot", "You found me! +1 Sync");
    } else say(["*blink*", "hehe, that tickles", "ok that's enough", "..."][n - 1]);
  };

  // Egg 3: tap the version 7 times
  const tapVersion = () => {
    const n = ++clicks.current.version;
    if (n === 7) {
      clicks.current.version = 0;
      unlock("version", "Developer mode enabled. Just kidding, go play something.");
    } else if (n >= 4) say(`${7 - n} more taps to become a developer…`);
  };

  // Egg 4: backlog roulette
  const roulette = () => {
    const backlog = data.games.filter((g) => g.status === "Backlog");
    const pick = backlog[Math.floor(Math.random() * backlog.length)];
    burst([Dices, Gamepad2, Dices]);
    unlock("button", pick ? `I told you not to. Fine, play ${pick.title}.` : "Backlog empty?! Who are you, and how?");
  };

  return (
    <>
      <div className={`about${party ? " party" : ""}`}>
        <Header eyebrow="ABOUT THE MAKER" title="About" />
        <section className="glass about-hero">
          <button type="button" className="mascot" onClick={poke} aria-label="Say hi to the mascot">
            <span className="mascot-eye" /><span className="mascot-eye" /><span className="mascot-mouth" />
            <i className="mascot-cheek l" /><i className="mascot-cheek r" />
          </button>
          <div className="about-hero-text">
            <h2>{ABOUT.name}</h2>
            <p className="about-tagline">{ABOUT.tagline}</p>
            <p className="muted">{ABOUT.bio}</p>
            <div className="about-links">
              {ABOUT.links.map(({ label, href, icon: Icon }) => (
                <button type="button" key={label} className="about-chip" onClick={() => void openUrl(href)}>
                  <Icon size={14} /> {label}
                </button>
              ))}
              <button type="button" className="about-chip version" onClick={tapVersion} title="Version">{ABOUT.version}</button>
            </div>
          </div>
        </section>

        <div className="about-grid">
          <section className="glass about-card">
            <p className="eyebrow">A LITTLE ABOUT ME</p><h2>lostinsync__</h2>
            <dl className="about-details">
              {ABOUT.details.map((d) => <div key={d.label}><dt>{d.label}</dt><dd>{d.value}</dd></div>)}
            </dl>
          </section>

          <section className="glass about-card">
            <p className="eyebrow">PLAYER STATS</p><h2>The person behind the app</h2>
            <div className="about-stats">
              {ABOUT.stats.map((s, i) => {
                const Icon = s.icon;
                return (
                  <div key={s.label} className="about-stat" onClick={i === 0 ? roulette : undefined}>
                    <Icon size={22} /><strong>{s.value}</strong><small>{s.label}</small>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="glass about-card about-quotes">
            <p className="eyebrow">WORDS TO LIVE BY</p><h2>Quotes</h2>
            <figure key={quote}>
              <Quote size={26} className="about-quote-mark" />
              <blockquote>{ABOUT.quotes[quote].text}</blockquote>
              <figcaption>— {ABOUT.quotes[quote].author}</figcaption>
            </figure>
            <button type="button" className="button soft" onClick={() => setQuote((q) => randomQuote(q))}>
              <Shuffle size={15} /> Another quote
            </button>
          </section>

          <section className="glass about-card about-specs">
            <div className="about-specs-head">
              <div className="spec-core" aria-hidden="true">
                <span className="spec-ring r1" /><span className="spec-ring r2" /><span className="spec-scan" />
                <Cpu size={46} strokeWidth={1.5} />
              </div>
              <div>
                <p className="eyebrow">TESTED ON</p><h2>My PC specs</h2>
                <p className="muted">
                  The machine lostinsync__ <em>v3.0.0 Nocturne Binding</em> was built and tested on.
                </p>
              </div>
            </div>
            <div className="about-specs-grid">
              {ABOUT.specs.map(({ icon: Icon, label, value }) => (
                <div key={label} className="about-spec">
                  <Icon size={40} strokeWidth={1.5} />
                  <small>{label}</small>
                  <strong>{value}</strong>
                </div>
              ))}
            </div>
          </section>

          <section className="glass about-card about-releases">
            <p className="eyebrow">RELEASES</p><h2>Changelog</h2>
            <ol>
              {ABOUT.releases.map((r) => (
                <li key={r.version}>
                  <strong>{r.version} · {r.name}</strong><small>{r.date}</small>
                  <ul>{r.notes.map((n) => <li key={n}>{n}</li>)}</ul>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
      {msg && <div className="about-toast glass" role="status">{msg}</div>}
      <div className="about-pops" aria-hidden="true">
        {pops.map(({ id, x, Icon }) => <span key={id} style={{ left: `${x}%` }}><Icon size={28} /></span>)}
      </div>
    </>
  );
}