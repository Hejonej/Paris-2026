// 보기 전용 여행 링크: what a companion gets to see, picked field by field from the trip.
// Only what is listed here ever leaves the phone: no journal, photos, saved posts, shopping,
// planning notes or AI drafts. Text that looks like a booking number or a door code is masked.
import type { Entry, Trip } from "./data";
import type { Flight } from "./planner";
import { PICKED_FROM_POST, tripPlaces } from "./data";
import { entryLocation, entryNote, typedLine } from "./routing";
import { cityName, citiesOn, tripSegments } from "./segments";
import { multiCity, placeCity } from "./tripCity";
import { whenLabels } from "./timeOfDay";
import { placeText } from "./placeText";
import { CHAPTERS, chapterLabel, guessChapters, kindsInOrder } from "./placeBook";

export const SHARE_SERVER = "https://afield-share.luckyjungheywon.workers.dev";
export const TRIP_SHARE_KEY = "afield:trip-share:v1";

/** `dates`: only these days are shown. Without it, the whole trip (days added later too). */
export type ShareOptions = { stays: boolean; flights: boolean; wish: boolean; notes: boolean; dates?: string[] };
export const DEFAULT_OPTIONS: ShareOptions = { stays: true, flights: true, wish: true, notes: false };

export type SharedStop = { when?: string; name: string; map?: string; gid?: string; line?: string; note?: string; must?: true; move?: true };
export type SharedTrip = {
  v: 1;
  name: string;
  start: string;
  end: string;
  /** Only some days of the trip. */
  part?: true;
  cities: { name: string; start: string; end: string }[];
  days: { date: string; city?: string; items: SharedStop[] }[];
  stays?: { name: string; address?: string; checkIn: string; checkOut: string }[];
  flights?: { from?: string; to?: string; depart: string; arrive?: string; flight?: string }[];
  wish?: { kind: string; city?: string; name: string; map?: string; gid?: string; note?: string; must?: true }[];
};

const HIDDEN = "(가림)";
const SECRET =
  /(?<![A-Za-z])(예약|확인|컨펌|바우처|티켓|booking|reservation|confirmation|voucher|e-?ticket|pnr|비밀번호|비번|도어락|현관|금고|passcode|password|door ?code|pin(?![a-z]))((?:\s*(?:번호|코드|number|code|no\.?|ref(?:erence)?\.?|id))?\s*(?:[:：#=]|은|는|is)?\s*)([A-Za-z0-9*#][A-Za-z0-9*#-]{2,})/gi;
const DATE = /^(\d{4}-\d{1,2}(-\d{1,2})?|\d{1,2}-\d{1,2})$/;
/** Booking numbers, door codes and e-mail addresses are masked wherever text was typed. */
export function maskSecrets(text: string): string {
  return text
    .replace(SECRET, (all, word: string, middle: string, code: string) => {
      const named = /번호|코드|비번|도어락|number|code|no\.?|ref|id|[:：#=]/i.test(word + middle);
      // "예약 필수", "reservation required", "예약 12-25" say nothing secret.
      const secret = /\d/.test(code) ? !DATE.test(code) && (named || code.length >= 5) : code.length >= 5 && code === code.toUpperCase();
      return secret ? word + middle + HIDDEN : all;
    })
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, HIDDEN);
}

const clean = (v: string | undefined, max: number) => {
  const chars = [...maskSecrets((v || "").replace(/\s+/g, " ").trim())];
  return chars.length > max ? chars.slice(0, max - 1).join("") + "…" : chars.join("");
};
/** Leaves out empty fields, so the same trip always gives the same text. */
const pack = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== "" && v !== false)) as T;
const same = (a?: string, b?: string) => !!a?.trim() && a.trim().toLowerCase() === b?.trim().toLowerCase();

function stop(trip: Trip, entry: Entry, when: string, o: ShareOptions): SharedStop | undefined {
  const key = entry.anchorKey || "";
  const place = entryLocation(entry);
  const stays = trip.planning?.stays || [];
  const isStay =
    /^(in|out|drop)-/.test(key) || entry.tag === "stay" || stays.some((s) => same(s.query, place?.query) || same(s.name, entry.name));
  const isFlight = key.startsWith("flight-");
  if (isStay && !o.stays) {
    const name = key.startsWith("out-") || /체크아웃/.test(entry.name) ? "숙소 체크아웃" : key.startsWith("drop-") ? "숙소에 짐 맡기기" : key.startsWith("in-") || /체크인/.test(entry.name) ? "숙소 체크인" : "숙소";
    return pack({ when, name });
  }
  if (isFlight && !o.flights) return { name: "비행기 이동", move: true };
  const id = entry.placeId || place?.placeId;
  const saved = trip.importedPlaces?.find((p) => p.id === id);
  const typed = typedLine(entry);
  return pack({
    when,
    name: clean(placeText(entry.name), 120) || "일정",
    map: clean(place?.query, 300),
    gid: saved?.googlePlaceId,
    line: typed ? (o.notes ? clean(typed, 300) : "") : place?.description.trim() === PICKED_FROM_POST ? "" : clean(place?.description, 300),
    note: o.notes ? clean(entryNote(entry, trip), 600) : "",
    must: entry.must || undefined,
    move: isFlight || entry.tag === "transport" || undefined,
  });
}

const at = (date?: string, time?: string) => [date, time].filter(Boolean).join(" ");
function flight(f: Flight) {
  return pack({
    from: clean(f.fromAirport, 80),
    to: clean(f.toAirport || (f.fromAirport ? "" : f.query), 80),
    depart: at(f.departDate || f.date, f.departTime || (f.kind === "arrival" ? "" : f.time)),
    arrive: at(f.arriveDate || (f.kind === "arrival" ? f.date : ""), f.arriveTime || (f.kind === "arrival" ? f.time : "")),
    flight: clean([f.airline, f.number].filter(Boolean).join(" "), 60),
  });
}

/** `kinds`: the traveler's own sorting of saved places (place book), by place id. */
export function sharedTrip(trip: Trip, o: ShareOptions, kinds: (id: string) => string[] | undefined = () => undefined): SharedTrip {
  const many = multiCity(trip);
  const picked = o.dates && new Set(o.dates);
  const days = picked ? trip.days.filter((d) => picked.has(d.date)) : trip.days;
  const shown = (from?: string, to = from) => !picked || days.some((d) => (from || "") <= d.date && d.date <= (to || ""));
  // Places to go only for the cities of the picked days.
  const near = picked && many ? new Set(days.flatMap((d) => citiesOn(trip, d.date).map((c) => cityName(c.city)))) : undefined;
  const scheduled = new Set(trip.days.flatMap((d) => d.items.map((e) => e.placeId || e.location?.placeId)));
  const order = (label: string) => {
    const i = CHAPTERS.findIndex((c) => c.label === label);
    return i < 0 ? 99 : i;
  };
  return pack({
    v: 1 as const,
    name: clean(trip.name, 80) || "여행",
    start: picked ? days[0]?.date || "" : trip.start,
    end: picked ? days[days.length - 1]?.date || "" : trip.end,
    part: picked ? true : undefined,
    cities: tripSegments(trip).flatMap((s) => {
      if (!picked) return [{ name: cityName(s.city), start: s.start, end: s.end }];
      const here = days.filter((d) => !s.start || (s.start <= d.date && d.date <= s.end));
      return here.length ? [{ name: cityName(s.city), start: here[0].date, end: here[here.length - 1].date }] : [];
    }),
    days: days.map((d) => {
      const when = whenLabels(trip, d.date, d.items);
      return pack({
        date: d.date,
        city: many ? [...new Set(citiesOn(trip, d.date).map((c) => cityName(c.city)))].join(" → ") : "",
        items: d.items.flatMap((e, i) => stop(trip, e, when[i], o) || []),
      });
    }),
    stays: o.stays
      ? (trip.planning?.stays || [])
          .filter((s) => (s.name || s.query) && shown(s.checkIn, s.checkOut))
          .map((s) => pack({ name: clean(s.name || s.query, 120), address: clean(s.query, 300), checkIn: at(s.checkIn, s.inTime), checkOut: at(s.checkOut, s.outTime) }))
          .sort((a, b) => a.checkIn.localeCompare(b.checkIn))
      : undefined,
    flights: o.flights
      ? (trip.planning?.flights || []).filter((f) => !f.pending && (shown(f.departDate || f.date) || shown(f.arriveDate || f.date))).map(flight).sort((a, b) => (a.depart || a.arrive).localeCompare(b.depart || b.arrive))
      : undefined,
    wish: o.wish
      ? tripPlaces(trip)
          .filter((p) => trip.candidates.includes(p.id) && !scheduled.has(p.id))
          .map((p) => {
            const name = placeText(p.name);
            const note = "note" in p ? p.note : undefined;
            const chapters = kinds(name) || kindsInOrder(name, guessChapters({ name, category: p.category, note, description: p.description }));
            const kind = chapters.filter((k) => k !== "etc").map((k) => chapterLabel(k as Parameters<typeof chapterLabel>[0]))[0] || "그 밖에";
            const city = many ? placeCity(trip, p) : "";
            const known = !("matchStatus" in p) || p.matchStatus === "confirmed";
            return pack({
              kind,
              city: city ? cityName(city) : "",
              name: clean(name, 120) || "장소",
              map: clean(known ? p.query : [name, city && cityName(city)].filter(Boolean).join(" "), 300),
              gid: known && "googlePlaceId" in p ? p.googlePlaceId : undefined,
              note: o.notes ? clean(note, 600) : "",
              must: trip.planning?.mustIds?.includes(p.id) || undefined,
            });
          })
          .filter((p) => !near || near.has(p.city))
          .sort((a, b) => order(a.kind) - order(b.kind))
          .slice(0, 1000)
      : undefined,
  }) as SharedTrip;
}

/** Tapping a day while choosing which days to send. The last picked day stays: no days is not "all days". */
export function toggleDate(all: string[], dates: string[] | undefined, date: string): string[] | undefined {
  // From "all days", the first tap means "only this one".
  if (!dates) return all.length > 1 ? [date] : undefined;
  const now = all.filter((d) => (d === date ? !dates.includes(d) : dates.includes(d)));
  if (!now.length) return dates;
  return now.length === all.length ? undefined : now;
}
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
/** "전체 12일", "12/23–12/25 · 3일", "12/23, 12/27 · 2일" */
export function datesLabel(all: string[], dates?: string[]): string {
  if (!dates) return all.length ? `전체 ${all.length}일` : "전체";
  const on = all.filter((d) => dates.includes(d));
  if (!on.length) return "날짜를 골라 주세요";
  if (on.length === 1) return `${md(on[0])} 하루`;
  const from = all.indexOf(on[0]);
  const inRow = on.every((d, i) => all[from + i] === d);
  const text = inRow ? `${md(on[0])}–${md(on[on.length - 1])}` : on.length <= 3 ? on.map(md).join(", ") : `${md(on[0])} 외`;
  return `${text} · ${on.length}일`;
}

/** Short fingerprint (cyrb53) to tell whether the link already shows this version. */
export function fingerprint(text: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

export type TripShare = { id: string; editKey: string; options: ShareOptions; sent: string; sentAt: string };
export type TripShares = Record<string, TripShare>;
export const shareUrl = (s: Pick<TripShare, "id">) => `${SHARE_SERVER}/t/${s.id}`;

/** A damaged list of days shows nothing rather than the whole trip. */
function savedOptions(o?: ShareOptions): ShareOptions {
  const { dates, ...rest } = { ...DEFAULT_OPTIONS, ...o };
  return dates == null ? rest : { ...rest, dates: Array.isArray(dates) ? dates.filter((d) => typeof d === "string") : [] };
}
export function parseShares(raw: string | null): TripShares {
  try {
    const v = JSON.parse(raw || "{}");
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    return Object.fromEntries(
      Object.entries(v as TripShares)
        .filter(([, s]) => s && typeof s.id === "string" && typeof s.editKey === "string")
        .map(([k, s]) => [k, { ...s, sent: s.sent || "", sentAt: s.sentAt || "", options: savedOptions(s.options) }]),
    );
  } catch {
    return {};
  }
}

type Deps = {
  fetch: typeof fetch;
  read: () => Promise<string | null>;
  write: (raw: string) => Promise<unknown>;
  now?: () => number;
};
type Result = { ok: boolean; message: string };
const OFFLINE = "링크 서버에 연결하지 못했어요. 인터넷을 확인하고 다시 눌러 주세요.";
const NEW_LINK_GRACE = 10 * 60_000;

/** The links made on this phone. Kept under its own key: trips themselves are never touched. */
export function createTripShares({ fetch, read, write, now = Date.now }: Deps) {
  let state: TripShares = {};
  let failed: Record<string, boolean> = {};
  let loading: Promise<void> | undefined;
  let queue: Promise<unknown> = Promise.resolve();
  let writes: Promise<unknown> = Promise.resolve();
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  const load = () =>
    (loading ??= read()
      .catch(() => null)
      .then((raw) => {
        state = parseShares(raw);
        emit();
      }));
  async function set(tripId: string, share: TripShare | undefined) {
    const { [tripId]: _, ...rest } = state;
    state = share ? { ...rest, [tripId]: share } : rest;
    emit();
    const raw = JSON.stringify(state);
    const saved = writes.then(() => write(raw));
    writes = saved.catch(() => undefined);
    await saved;
  }
  function fail(tripId: string, on: boolean) {
    if (!!failed[tripId] === on) return;
    failed = { ...failed, [tripId]: on };
    emit();
  }
  async function call(method: string, path: string, editKey?: string, body?: string) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 15_000);
    try {
      return await fetch(SHARE_SERVER + path, {
        method,
        headers: { "Content-Type": "application/json", ...(editKey ? { "X-Edit-Key": editKey } : {}) },
        body,
        signal: stop.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }
  // One request at a time, so an older version can never land after a newer one.
  const inTurn = <T,>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work);
    queue = next.catch(() => undefined);
    return next;
  };
  const stamp = () => new Date(now()).toISOString();

  return {
    load,
    subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
    all: () => state,
    failures: () => failed,
    create: (tripId: string, options: ShareOptions, shared: SharedTrip): Promise<Result> =>
      inTurn(async () => {
        await load();
        if (state[tripId]) return { ok: true, message: "" };
        const body = JSON.stringify(shared);
        try {
          const r = await call("POST", "/trips", undefined, body);
          if (r.status === 429) return { ok: false, message: "링크를 너무 자주 만들었어요. 조금 뒤에 다시 눌러 주세요." };
          if (!r.ok) return { ok: false, message: "링크를 만들지 못했어요. 잠시 뒤 다시 눌러 주세요." };
          const { id, editKey } = await r.json();
          const share = { id, editKey, options, sent: fingerprint(body), sentAt: stamp() };
          try {
            await set(tripId, share);
          } catch {
            // Without the key on this phone the link could never be turned off: take it back.
            const { [tripId]: _, ...rest } = state;
            state = rest;
            emit();
            await call("DELETE", `/trips/${id}`, editKey).catch(() => undefined);
            return { ok: false, message: "기기에 저장하지 못해 링크를 만들지 않았어요. 저장 공간을 확인해 주세요." };
          }
          fail(tripId, false);
          return { ok: true, message: "" };
        } catch {
          return { ok: false, message: OFFLINE };
        }
      }),
    // Right away, not in turn: quick taps must each build on the one before, even while sending.
    setOptions: async (tripId: string, options: ShareOptions) => {
      if (state[tripId]) await set(tripId, { ...state[tripId], options }).catch(() => undefined);
    },
    /** Sends the trip when it differs from what the link shows. False: not sent, try again later. */
    push: (tripId: string, build: (o: ShareOptions) => SharedTrip): Promise<boolean> =>
      inTurn(async () => {
        const share = state[tripId];
        if (!share) return true;
        const body = JSON.stringify(build(share.options));
        const print = fingerprint(body);
        if (print === share.sent) {
          fail(tripId, false);
          return true;
        }
        try {
          const r = await call("PUT", `/trips/${share.id}`, share.editKey, body);
          // The link ran out (trip long over). A brand-new link may just not have spread yet.
          if (r.status === 404 && now() - Date.parse(share.sentAt) > NEW_LINK_GRACE) {
            await set(tripId, undefined).catch(() => undefined);
            return true;
          }
          if (!r.ok) throw Error("share " + r.status);
          await set(tripId, { ...(state[tripId] || share), sent: print, sentAt: stamp() }).catch(() => undefined);
          fail(tripId, false);
          return true;
        } catch {
          fail(tripId, true);
          return false;
        }
      }),
    remove: (tripId: string): Promise<Result> =>
      inTurn(async () => {
        const share = state[tripId];
        if (!share) return { ok: true, message: "" };
        try {
          const r = await call("DELETE", `/trips/${share.id}`, share.editKey);
          if (!r.ok && r.status !== 404) return { ok: false, message: "링크를 끄지 못했어요. 잠시 뒤 다시 눌러 주세요." };
          await set(tripId, undefined).catch(() => undefined);
          fail(tripId, false);
          return { ok: true, message: "" };
        } catch {
          return { ok: false, message: OFFLINE };
        }
      }),
  };
}
