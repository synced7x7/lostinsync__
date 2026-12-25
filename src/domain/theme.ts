export const THEME_IDS = ["aurora", "moonlight", "rose", "solarized", "graphite", "arctic", "matrix", "canopy", "glacier", "contrast", "onyx", "porcelain"] as const;
export type ThemeId = (typeof THEME_IDS)[number];

export type ThemeMeta = {
  id: ThemeId;
  label: string;
  description: string;
  color: string;
};

export const THEMES: ThemeMeta[] = [
  { id: "aurora", label: "Aurora", description: "Purple glass with cyan accents", color: "#a495ff" },
  { id: "moonlight", label: "Moonlight", description: "Cool midnight with silver blue", color: "#8ec5ff" },
  { id: "rose", label: "Rose", description: "Pinkish dark with magenta glow", color: "#ff7eb8" },
  { id: "solarized", label: "Solarized", description: "Solarized dark with teal accents", color: "#2aa198" },
  { id: "graphite", label: "Graphite", description: "Charcoal with silver accents", color: "#c0cad4" },
  { id: "arctic", label: "Arctic", description: "Ice white with steel blue glacier glow", color: "#7DD3FC" },
  { id: "matrix", label: "Matrix", description: "Dark terminal with phosphor green accents", color: "#00F746" },
  { id: "canopy", label: "Canopy", description: "Forest black with moss and golden olive", color: "#A3B85A" },
  { id: "glacier", label: "Glacier", description: "Ice white with frozen silver and pale glacier blue", color: "#A8D8F0" },
  { id: "contrast", label: "High Contrast", description: "Full black with high-contrast accents", color: "#111111" },
    { id: "onyx", label: "Modern Black", description: "True black with crisp neutral panels and electric blue", color: "#4f8cff" },
  { id: "porcelain", label: "Modern White", description: "Clean white with soft shadows and indigo accents", color: "#4f46e5" },
];

export const DEFAULT_THEME: ThemeId = "aurora";

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === "string" && (THEME_IDS as readonly string[]).includes(value);
}

export function normalizeTheme(value: unknown): ThemeId {
  return isThemeId(value) ? value : DEFAULT_THEME;
}

export function applyTheme(theme: unknown) {
  document.documentElement.dataset.theme = normalizeTheme(theme);
}
