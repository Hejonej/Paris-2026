// Google photos for saved places, kept light:
// - only places on screen are asked for, a few at a time, and as small pictures;
// - the icon shows until a photo arrives, and stays when there is none, it is slow, or offline;
// - a monthly stop below Google's free 1,000 photos, so photos never cost money;
// - nothing goes into trips or backups. Google allows keeping only the place id, so photo links
//   live in memory until the app closes, and one small record holds ids and this month's count.
import { inChina } from "./chinaMaps";

export const PLACE_PHOTOS_KEY = "afield:placePhotos:v1";
export const MONTHLY_PHOTOS = 900;
const BATCH = 8;
const TIMEOUT_MS = 8000;
const PAUSE_MS = 5 * 60000;
const LINK_FRESH_MS = 60 * 60000;

export type PhotoSize = "thumb" | "large";
export type PhotoTarget = { query: string; googlePlaceId?: string };
export type PlacePhoto = { uri: string; credits: { name: string; uri: string }[] };
type Reply = { status: "ok" | "none" | "error"; googlePlaceId?: string; uri?: string; credits?: PlacePhoto["credits"] };
type Saved = { version: 1; month: string; used: number; ids: Record<string, string> };

/** Only a place whose address is confirmed: a guess from the name alone could show another place. */
export function photoTarget(
  place: { name: string; address?: string; googlePlaceId?: string },
  confirmed: boolean,
): PhotoTarget | undefined {
  const address = place.address?.trim();
  if (!confirmed || !address) return undefined;
  const query = `${place.name.trim()}, ${address}`.slice(0, 400);
  // In China the traveler uses 고덕지도; Google knows little there. Used for hours too.
  if (inChina(query)) return undefined;
  return { query, ...(place.googlePlaceId ? { googlePlaceId: place.googlePlaceId } : {}) };
}

/** Google counts months in Pacific time. */
export const billingMonth = (now: number) => new Date(now - 8 * 3600000).toISOString().slice(0, 7);

function parseSaved(raw: string | null): Saved | undefined {
  try {
    const v = JSON.parse(raw || "null");
    if (v?.version !== 1 || typeof v.month !== "string" || !Number.isFinite(v.used) || !v.ids || typeof v.ids !== "object") return undefined;
    const ids = Object.fromEntries(Object.entries(v.ids).filter(([, id]) => typeof id === "string")) as Record<string, string>;
    return { version: 1, month: v.month, used: Math.max(0, v.used), ids };
  } catch {
    return undefined;
  }
}

export function createPlacePhotos(io: {
  ask: (body: object, signal: AbortSignal) => Promise<{ photos?: Reply[] }>;
  read: () => Promise<string | null>;
  write: (raw: string) => Promise<unknown>;
  now?: () => number;
}) {
  const now = io.now || Date.now;
  // undefined = not asked yet, null = no photo (keep the icon).
  const photos = new Map<string, (PlacePhoto & { at: number }) | null>();
  const listeners = new Set<() => void>();
  const tell = () => listeners.forEach((l) => l());
  const keyOf = (t: PhotoTarget, size: PhotoSize) => size + "|" + t.query;
  let saved: Saved = { version: 1, month: "", used: 0, ids: {} };
  let loading: Promise<void> | undefined;
  let thumbs: PhotoTarget[] = [];
  let larges: PhotoTarget[] = [];
  let running: Promise<void> | undefined;
  let failures = 0;
  let pausedUntil = 0;

  const load = () =>
    (loading ??= io.read().then(
      (raw) => {
        saved = parseSaved(raw) || saved;
      },
      () => undefined,
    ));
  const save = () => io.write(JSON.stringify(saved)).catch(() => undefined);
  const left = () => {
    const month = billingMonth(now());
    if (saved.month !== month) saved = { ...saved, month, used: 0 };
    return MONTHLY_PHOTOS - saved.used;
  };
  const unknown = (list: PhotoTarget[], size: PhotoSize) => {
    const seen = new Set<string>();
    return list.filter((t) => !photos.has(keyOf(t, size)) && !seen.has(t.query) && !!seen.add(t.query));
  };

  async function run() {
    await load();
    while (now() >= pausedUntil) {
      larges = unknown(larges, "large");
      thumbs = unknown(thumbs, "thumb");
      const size: PhotoSize = larges.length ? "large" : "thumb";
      const batch = (larges.length ? larges : thumbs).slice(0, Math.min(BATCH, left()));
      if (!batch.length) return;
      // Counted before asking: if the answer is lost, Google may still have billed it.
      const { month } = saved;
      saved = { ...saved, used: saved.used + batch.length };
      await save();
      const stop = new AbortController();
      const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
      let replies: Reply[] | undefined;
      try {
        const places = batch.map((t) => {
          const googlePlaceId = saved.ids[t.query] || t.googlePlaceId;
          return { query: t.query, ...(googlePlaceId ? { googlePlaceId } : {}) };
        });
        replies = (await io.ask({ places, size }, stop.signal)).photos;
        if (!Array.isArray(replies) || replies.length !== batch.length) replies = undefined;
      } catch {
        replies = undefined;
      } finally {
        clearTimeout(timer);
      }
      const ids = { ...saved.ids };
      let unbilled = 0;
      batch.forEach((t, i) => {
        const r = replies?.[i];
        if (r?.googlePlaceId) ids[t.query] = r.googlePlaceId;
        if (r?.status === "none") unbilled++;
        photos.set(keyOf(t, size), r?.status === "ok" && r.uri ? { uri: r.uri, credits: r.credits || [], at: now() } : null);
      });
      saved = { ...saved, ids, used: saved.month === month ? saved.used - unbilled : saved.used };
      await save();
      // Slow or no connection: leave the icons and try again later instead of holding the list up.
      if (!replies || replies.every((r) => r.status === "error")) {
        batch.forEach((t) => photos.delete(keyOf(t, size)));
        if (++failures >= 2) {
          failures = 0;
          pausedUntil = now() + PAUSE_MS;
        }
      } else failures = 0;
      tell();
      if (!replies) return;
    }
  }
  const start = () => (running ??= run().finally(() => { running = undefined; }));

  return {
    /** The rows on screen now. Rows scrolled past before their turn are dropped. */
    show(targets: PhotoTarget[]) {
      thumbs = targets;
      return start();
    },
    /** One big photo for a place page. */
    open(target: PhotoTarget) {
      larges = [target];
      return start();
    },
    /** Big photos for the covers on screen, after any already waiting. */
    covers(targets: PhotoTarget[]) {
      larges = [...larges, ...targets];
      return start();
    },
    get: (t: PhotoTarget, size: PhotoSize): PlacePhoto | undefined => photos.get(keyOf(t, size)) || undefined,
    any: () => [...photos.values()].some(Boolean),
    /** The link did not load: show the icon. An old link may just have expired, so it can be asked again. */
    failed(t: PhotoTarget, size: PhotoSize) {
      const p = photos.get(keyOf(t, size));
      if (!p) return;
      if (now() - p.at > LINK_FRESH_MS) photos.delete(keyOf(t, size));
      else photos.set(keyOf(t, size), null);
      tell();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
