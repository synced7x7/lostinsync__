import { useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  X,
} from "lucide-react";
import type { AppData, View } from "../domain/game";
import logo from "../images/logo/lostinsynclogosmall.png";
import { RarityBadge } from "../components/rarity-badge";
import { navigation } from "./navigation";


export function AppLayout({
  data,
  view,
  onNavigate,
  error,
  bootExiting = false,
  children,
}: {
  data: AppData;
  view: View;
  onNavigate: (view: View) => void;
  error: string;
  bootExiting?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="app-shell">
      <Sidebar data={data} view={view} onNavigate={onNavigate} />
      <main className="main">
        {error && (
          <div className="toast error">
            <X size={15} />
            {error}
          </div>
        )}
        <div className="page">{children}</div>
      </main>
      {bootExiting && <BootSplash exiting />}
    </div>
  );
}

export function BootSplash({ exiting = false }: { exiting?: boolean }) {
  return (
    <div
      className={`boot-splash${exiting ? " boot-splash--exiting" : ""}`}
      role={exiting ? undefined : "status"}
      aria-live={exiting ? undefined : "polite"}
      aria-hidden={exiting || undefined}
    >
      <div className="boot-splash__content">
        <div className="boot-splash__emblem" aria-hidden="true">
          <svg className="boot-splash__art" viewBox="0 0 320 320" fill="none">
            <circle className="boot-splash__halo" cx="160" cy="160" r="126" />
            <g className="boot-splash__orbit-rotator">
              <ellipse className="boot-splash__orbit" cx="160" cy="160" rx="111" ry="49" transform="rotate(-31 160 160)" />
              <circle className="boot-splash__orbit-point" cx="160" cy="111" r="3.5" />
            </g>
            <g className="boot-splash__orbit-rotator boot-splash__orbit-rotator--reverse">
              <ellipse className="boot-splash__orbit boot-splash__orbit--fine" cx="160" cy="160" rx="82" ry="119" transform="rotate(34 160 160)" />
              <circle className="boot-splash__orbit-point boot-splash__orbit-point--cyan" cx="160" cy="41" r="2.5" />
            </g>
            <path className="boot-splash__constellation" d="M55 92 71 83 81 98M239 224l13 8 14-11M67 232l9-7 9 9" />
            <circle className="boot-splash__star" cx="55" cy="92" r="2" />
            <circle className="boot-splash__star boot-splash__star--late" cx="266" cy="221" r="2" />
            <circle className="boot-splash__star boot-splash__star--late" cx="85" cy="234" r="1.5" />
          </svg>
          <span className="boot-splash__logo-frame">
            <img src={logo} alt="" />
          </span>
        </div>
        <div className="boot-splash__wordmark">
          <span className="boot-splash__eyebrow"><i /> PERSONAL GAME ARCHIVE <i /></span>
          <h1><span>LOST</span><i>IN</i><span>SYNC</span></h1>
          <p>Every game has a story.</p>
        </div>
        <div className="boot-splash__loading">
          <span className="boot-splash__loading-dot" />
          <span>Gathering your library</span>
        </div>
        <div className="boot-splash__track" aria-hidden="true"><span /></div>
      </div>
      <span className="boot-splash__footnote" aria-hidden="true">LOCAL FIRST <i /> YOURS TO KEEP</span>
    </div>
  );
}

function Sidebar({
  data,
  view,
  onNavigate,
}: {
  data: AppData;
  view: View;
  onNavigate: (view: View) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);

  const handleNavigate = (id: View) => {
    onNavigate(id);
    if (typeof window !== "undefined" && window.innerWidth <= 750) {
      setIsOpen(false);
    }
  };

  return (
    <>
      {isOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => setIsOpen(false)}
          aria-hidden="true"
        />
      )}
      <aside
        className={`sidebar ${isOpen ? "open" : "closed"}`}
        aria-label="Sidebar navigation"
      >
        <div className="sidebar-header">
          <div
            className="brand"
            onClick={() => !isOpen && setIsOpen(true)}
            title={isOpen ? "Lost in Sync" : "Lost in Sync (Click to expand)"}
            style={{ cursor: !isOpen ? "pointer" : "default" }}
          >
            <span>
              <img src={logo} alt="" className="brand-logo" />
            </span>
            {isOpen && (
              <span className="brand-text">
                LOST IN SYNC
                <small>GAME TRACKER</small>
              </span>
            )}
          </div>
      
        </div>

        <div className="profile-mini" title={data.profile.displayName}>
          <div className="avatar">
            {data.profile.picture
              ? <img src={data.profile.picture} alt="" />
              : data.profile.displayName.slice(0, 1)}
          </div>
          {isOpen && (
            <div className="profile-info">
              <strong>{data.profile.displayName}</strong>
              <RarityBadge games={data.games} />
            </div>
          )}
        </div>

        <nav>
          {navigation.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              className={view === id ? "nav-item active" : "nav-item"}
              onClick={() => handleNavigate(id)}
              title={label}
              aria-label={label}
            >
              <Icon size={18} />
              {isOpen && <span className="nav-label">{label}</span>}
              {isOpen && id === "library" && data.games.length > 0 && (
                <em>{data.games.length}</em>
              )}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="offline">
            <span title="Local-first workspace"></span>
          </div>
          {isOpen && <small>v3.0.0 · Nocturne Binding</small>}
        </div>
      </aside>
      {!isOpen && (
        <button
          type="button"
          className="fullscreen-sidebar-toggle glass"
          onClick={() => setIsOpen(true)}
          title="Open sidebar"
          aria-label="Open sidebar"
        >
          <ChevronRight size={18} />
        </button>
      )}
    </>
  );
}


