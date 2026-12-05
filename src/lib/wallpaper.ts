import {
  DEFAULT_WALLPAPER_ID,
  WALLPAPERS,
  type WallpaperEntry,
} from "../../wallpapers.js";

export type { WallpaperEntry };

export const ALL_WALLPAPERS: WallpaperEntry[] = WALLPAPERS;

const LAST_WALLPAPER_KEY = "smrititab:last-wallpaper-id";
export const DEFAULT_WALLPAPER_LOAD_TIMEOUT_MS = 12_000;

let memoryLastId: string | null = null;

/** The wallpaper used when the selected one cannot be loaded. */
export function getDefaultWallpaper(): WallpaperEntry {
  return (
    WALLPAPERS.find((entry) => entry.id === DEFAULT_WALLPAPER_ID) ??
    WALLPAPERS[0] ?? {
      id: "fallback",
      title: "Fallback",
      src: "",
      source: "local",
    }
  );
}

/**
 * Returns bundled local candidates in fallback order. The configured default
 * is always tried first, followed by the remaining local assets. The failed
 * selection is excluded so the caller cannot retry the same URL forever.
 */
export function getFallbackWallpapers(
  excludedId?: string,
): WallpaperEntry[] {
  const fallback = getDefaultWallpaper();
  const candidates = [
    fallback,
    ...WALLPAPERS.filter(
      (entry) => entry.source === "local" && entry.id !== fallback.id,
    ),
  ];
  const seen = new Set<string>();
  return candidates.filter((entry) => {
    if (!entry.src || entry.id === excludedId || seen.has(entry.id)) return false;
    seen.add(entry.id);
    return true;
  });
}

export function getWallpaperById(id: string | null | undefined): WallpaperEntry {
  if (id) {
    const found = WALLPAPERS.find((entry) => entry.id === id);
    if (found) return found;
  }
  return getDefaultWallpaper();
}

/**
 * Picks a random wallpaper, never repeating `lastId` when the pool has more
 * than one entry. Pure and seedable for tests.
 */
export function pickRandomWallpaper(
  entries: WallpaperEntry[],
  lastId: string | null,
  random: () => number = Math.random,
): WallpaperEntry {
  if (entries.length === 0) return getDefaultWallpaper();
  const pool =
    entries.length > 1 && lastId
      ? entries.filter((entry) => entry.id !== lastId)
      : entries;
  const index = Math.min(pool.length - 1, Math.floor(random() * pool.length));
  return pool[index];
}

/** Resolves an entry to a loadable URL (external entries are already absolute). */
export function resolveWallpaperUrl(entry: WallpaperEntry, baseUrl: string): string {
  if (/^https:\/\//i.test(entry.src)) return entry.src;
  if (/^[a-z][a-z0-9+.-]*:/i.test(entry.src) || entry.src.startsWith("//")) return "";
  const base = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  return `${base}${entry.src.replace(/^\//, "")}`;
}

/** Id of the wallpaper shown on the previous tab (for repeat avoidance). */
export function readLastWallpaperId(): string | null {
  try {
    return window.localStorage.getItem(LAST_WALLPAPER_KEY) ?? memoryLastId;
  } catch {
    return memoryLastId;
  }
}

export function saveLastWallpaperId(id: string): void {
  memoryLastId = id;
  try {
    window.localStorage.setItem(LAST_WALLPAPER_KEY, id);
  } catch {
    /* storage unavailable — the in-memory value still covers this session */
  }
}

/**
 * Loads one image with a finite timeout. Event handlers and the timeout are
 * always cleaned up, including on network errors and slow/stalled CDNs.
 */
export function loadWallpaperImage(
  url: string,
  timeoutMs = DEFAULT_WALLPAPER_LOAD_TIMEOUT_MS,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!url) {
      reject(new Error("Empty wallpaper URL"));
      return;
    }

    const image = new Image();
    let settled = false;
    let timeout: ReturnType<typeof setTimeout>;
    const cleanup = () => {
      clearTimeout(timeout);
      image.onload = null;
      image.onerror = null;
    };
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else resolve();
    };
    timeout = setTimeout(() => {
      finish(new Error(`Wallpaper load timed out after ${timeoutMs}ms: ${url}`));
    }, Math.max(0, timeoutMs));

    image.onload = () => finish();
    image.onerror = () => finish(new Error(`Could not load wallpaper: ${url}`));
    image.src = url;
  });
}
