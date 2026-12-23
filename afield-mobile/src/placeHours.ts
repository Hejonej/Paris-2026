// Google opening hours for confirmed places, inside the free amount:
// - one lookup per place; the app counts them and stops below Google's free 1,000 a month;
// - lists (the day on screen) stop first, then AI plans, so a place the traveler opens still gets its hours;
// - Google allows keeping only the place id, so hours live in memory until the app closes.
import { billingMonth } from "./placePhotos";
import type { PhotoTarget } from "./placePhotos";

export const PLACE_HOURS_KEY = "afield:placeHours:v1";
export const MONTHLY_HOURS = 900;
export const MONTHLY_HOURS_LISTS = 750;
export const MONTHLY_HOURS_PLANS = 850;
const BATCH = 8;
const TIMEOUT_MS = 10000;
const RETRY_MS = 60000;
const FRESH_MS = 12 * 3600000;
const DAY = 1440;

export type HoursTarget = PhotoTarget;
export type PlaceHours = {
  name: string;
  /** Google's businessStatus. */
  business: string;
  /** The place's minutes from UTC now. */
  offset?: number;
  /** A usual week: [weekday 0-6, open, close] in minutes from that midnight; close can pass 1440. */
  week?: [number, number, number][];
  /** The next 7 days with holiday hours. cut marks hours Google cut at the edge of those 7 days. */
  dated?: { from: string; special: string[]; open: [string, number, number, ("start" | "end" | "both")?][] };
};
type Reply = Partial<PlaceHours> & { status: "ok" | "none" | "error"; googlePlaceId?: string };
export type HoursState = PlaceHours | "loading" | "none" | "error" | "limit" | undefined;

const dayNumber = (iso: string) => Math.round(Date.parse(iso + "T00:00:00Z") / 86400000);
const isoDay = (n: number) => new Date(n * 86400000).toISOString().slice(0, 10);
const clock = (m: number) => {
  const t = ((m % DAY) + DAY) % DAY;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};

type Span = { open: number; close: number; cut?: string };
export type DayHours = {
  /** "unknown": Google has no hours for this place. */
  kind: "open" | "allday" | "closed" | "unknown";
  text: string;
  /** Google has holiday hours for this very date. */
  special: boolean;
  /** Only the usual week is known for this date (more than 7 days ahead). */
  usual: boolean;
  /** A date around Christmas or New Year without holiday hours on Google: they may be missing there. */
  holidayUnsure: boolean;
  /** Everything touching this date, in minutes from its midnight. */
  spans: Span[];
};

const GONE: Record<string, string> = {
  CLOSED_PERMANENTLY: "폐업한 곳이에요",
  CLOSED_TEMPORARILY: "임시 휴업 중이에요",
  FUTURE_OPENING: "아직 문을 열지 않았어요",
};
const HOLIDAYS = /-(12-(24|25|26|31)|01-01)$/;

export function hoursOn(h: PlaceHours, date: string): DayHours {
  const n = dayNumber(date);
  const special = !!h.dated?.special.includes(date);
  const flags = (usual: boolean) => ({ special, usual, holidayUnsure: !special && HOLIDAYS.test(date) });
  if (GONE[h.business]) return { kind: "closed", text: GONE[h.business], special: false, usual: false, holidayUnsure: false, spans: [] };
  const first = h.dated ? dayNumber(h.dated.from) : NaN;
  const inWindow = n >= first && n < first + 7;
  let spans: Span[] = [];
  if (inWindow)
    spans = h.dated!.open.map(([d, open, close, cut]) => {
      const shift = (dayNumber(d) - n) * DAY;
      return { open: open + shift, close: close + shift, cut };
    });
  else if (h.week) {
    const weekday = new Date(n * 86400000).getUTCDay();
    for (const [d, open, close] of h.week)
      for (const w of [-7, 0, 7]) spans.push({ open: open + (d - weekday + w) * DAY, close: close + (d - weekday + w) * DAY });
  } else return { kind: "unknown", text: "", ...flags(false), holidayUnsure: false, spans: [] };
  spans = spans.filter((s) => s.close > 0 && s.open < DAY).sort((a, b) => a.open - b.open);
  const usual = !inWindow;
  if (spans.some((s) => s.open <= 0 && s.close >= DAY)) return { kind: "allday", text: "24시간", ...flags(usual), spans };
  // Hours that began the night before belong to that day's line.
  const own = spans.filter((s) => s.open >= 0 && s.cut !== "start" && s.cut !== "both");
  if (!own.length) return { kind: "closed", text: "휴무", ...flags(usual), spans };
  const text = own.map((s) => (s.cut === "end" ? `${clock(s.open)}부터` : `${clock(s.open)}–${clock(s.close)}`)).join(", ");
  return { kind: "open", text, ...flags(usual), spans };
}

/** The next 7 days for a place page. */
export function weekAhead(h: PlaceHours, now = Date.now()): string[] {
  const from = dayNumber(placeToday(h, now));
  return Array.from({ length: 7 }, (_, i) => isoDay(from + i));
}
export const placeToday = (h: PlaceHours, now = Date.now()) =>
  new Date(now + (h.offset ?? -new Date(now).getTimezoneOffset()) * 60000).toISOString().slice(0, 10);

/** "지금 영업 중 · 17:00까지", by the place's own clock. "" when it cannot be told. */
export function openNow(h: PlaceHours, now = Date.now()): string {
  if (h.offset === undefined || GONE[h.business]) return "";
  const local = new Date(now + h.offset * 60000);
  const day = hoursOn(h, placeToday(h, now));
  if (day.kind === "unknown") return "";
  if (day.kind === "allday") return "지금 영업 중";
  const m = local.getUTCHours() * 60 + local.getUTCMinutes();
  const here = day.spans.find((s) => s.open <= m && m < s.close);
  if (here) return here.cut === "end" || here.cut === "both" ? "지금 영업 중" : `지금 영업 중 · ${clock(here.close)}까지`;
  const next = day.spans.find((s) => s.open > m);
  return next ? `지금은 닫혀 있어요 · ${clock(next.open)}에 열어요` : day.kind === "closed" ? "오늘은 쉬어요" : "오늘은 영업이 끝났어요";
}

const PART_SPANS: Record<string, [number, number]> = {
  아침: [300, 660],
  오전: [540, 720],
  점심: [660, 870],
  오후: [870, 1050],
  저녁: [1050, 1260],
  밤: [1260, 1740],
};
/**
 * Why a planned stop does not fit the hours, or "". A stop planned by part of the day fits when the
 * place is open at any point in that part; one with a clock time must be open at that time.
 */
export function hoursProblem(day: DayHours, when: string): string {
  if (day.kind === "unknown" || day.kind === "allday") return "";
  if (day.kind === "closed") return day.text === "휴무" ? "이날은 쉬는 날이에요" : day.text;
  const part = PART_SPANS[when];
  if (part) return day.spans.some((s) => s.open < part[1] && s.close > part[0]) ? "" : `${when}에는 문을 열지 않아요`;
  const at = /^(\d{1,2}):(\d{2})$/.exec(when);
  if (!at) return "";
  const m = Number(at[1]) * 60 + Number(at[2]);
  return day.spans.some((s) => s.open <= m && m < s.close) ? "" : `${when}에는 문을 열지 않아요`;
}

type Saved = { version: 1; month: string; used: number; ids: Record<string, string> };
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

export function createPlaceHours(io: {
  ask: (body: object, signal: AbortSignal) => Promise<{ hours?: Reply[] }>;
  read: () => Promise<string | null>;
  write: (raw: string) => Promise<unknown>;
  now?: () => number;
}) {
  const now = io.now || Date.now;
  const known = new Map<string, { state: Exclude<HoursState, undefined>; at: number }>();
  const listeners = new Set<() => void>();
  let saved: Saved = { version: 1, month: "", used: 0, ids: {} };
  let loading: Promise<void> | undefined;
  let opened: HoursTarget[] = [];
  let planned: HoursTarget[] = [];
  let listed: HoursTarget[] = [];
  let running: Promise<void> | undefined;

  const put = (t: HoursTarget, state: Exclude<HoursState, undefined>) => known.set(t.query, { state, at: now() });
  const tell = () => listeners.forEach((l) => l());
  const load = () =>
    (loading ??= io.read().then(
      (raw) => {
        saved = parseSaved(raw) || saved;
      },
      () => undefined,
    ));
  const save = () => io.write(JSON.stringify(saved)).catch(() => undefined);
  const left = (limit: number) => {
    const month = billingMonth(now());
    if (saved.month !== month) saved = { ...saved, month, used: 0 };
    return Math.max(0, limit - saved.used);
  };
  const wanted = (list: HoursTarget[], limit: number) => {
    const seen = new Set<string>();
    return list.filter((t) => {
      const k = known.get(t.query);
      const age = k ? now() - k.at : Infinity;
      const again = !k || (k.state === "limit" ? left(limit) > 0 : age > (k.state === "error" ? RETRY_MS : FRESH_MS));
      return again && !seen.has(t.query) && !!seen.add(t.query);
    });
  };

  async function run() {
    await load();
    for (;;) {
      opened = wanted(opened, MONTHLY_HOURS);
      planned = wanted(planned, MONTHLY_HOURS_PLANS);
      listed = wanted(listed, MONTHLY_HOURS_LISTS);
      const [queue, limit] = opened.length
        ? [opened, MONTHLY_HOURS]
        : planned.length
          ? [planned, MONTHLY_HOURS_PLANS]
          : [listed, MONTHLY_HOURS_LISTS];
      if (!queue.length) return;
      const batch = queue.slice(0, Math.min(BATCH, left(limit)));
      if (!batch.length) {
        queue.forEach((t) => put(t, "limit"));
        tell();
        if (queue === listed) return;
        if (queue === opened) opened = [];
        else planned = [];
        continue;
      }
      batch.forEach((t) => put(t, "loading"));
      tell();
      // Counted before asking: if the answer is slow or the app closes, Google may still have billed it.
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
        replies = (await io.ask({ places }, stop.signal)).hours;
        if (!Array.isArray(replies) || replies.length !== batch.length) replies = undefined;
      } catch {
        replies = undefined;
        // Offline or refused by our server: Google was never asked. A timeout stays counted.
        if (!stop.signal.aborted && saved.month === month) saved = { ...saved, used: Math.max(0, saved.used - batch.length) };
      } finally {
        clearTimeout(timer);
      }
      const ids = { ...saved.ids };
      let unbilled = 0;
      batch.forEach((t, i) => {
        const r = replies?.[i];
        if (r?.googlePlaceId) ids[t.query] = r.googlePlaceId;
        if (r?.status === "none") unbilled++;
        if (r?.status === "ok") put(t, { name: r.name || "", business: r.business || "", offset: r.offset, week: r.week, dated: r.dated });
        else put(t, r?.status === "none" ? "none" : "error");
      });
      saved = { ...saved, ids, used: saved.month === month ? Math.max(0, saved.used - unbilled) : saved.used };
      await save();
      tell();
      if (!replies) {
        planned = [];
        return; // offline or slow: asked again the next time it is shown
      }
    }
  }
  const start = () => (running ??= run().finally(() => { running = undefined; }));

  return {
    /** The stops of the day on screen. */
    show(targets: HoursTarget[]) {
      listed = targets;
      return start();
    },
    /** One place the traveler opened: goes first. */
    open(target: HoursTarget) {
      opened = [target];
      return start();
    },
    /** The places of an AI plan, most wanted first. Done when they are all asked, or it stops working. */
    plan(targets: HoursTarget[]) {
      planned = targets;
      return start();
    },
    get: (t: HoursTarget): HoursState => known.get(t.query)?.state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
