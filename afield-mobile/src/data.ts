import type { SkippedStop } from "./skipped";
import type { PlanningConditions, PlanDraft } from "./planner";
import type { LeftOutRecord } from "./leftOut";
/** What a place picked from a post says until something is known about it: the app's words, not the traveler's. */
export const PICKED_FROM_POST = "게시물에서 고른 장소예요. 지도에서 방문할 지점이 맞는지 확인해 주세요.";
export type TravelMode = "walking" | "transit" | "driving";
export type EntryLocation = {
  label: string;
  query: string;
  description: string;
  placeId?: string;
};
export type ActivityTag =
  "shopping" | "sightseeing" | "meal" | "cafe" | "stay" | "transport" | "other";
export type Entry = {
  visitedOn?: string;
  needsTransitCheck?: boolean;
  durationMinutes?: number;
  origin?: "ai";
  anchorKey?: string;
  id: string;
  time: string;
  name: string;
  placeId?: string;
  must?: boolean;
  tag?: ActivityTag;
  customTag?: string;
  location?: EntryLocation;
  /** One-line description of a stop that has no address yet; with an address it lives in location.description. */
  note?: string;
  /** Part of the day the traveler set by hand (e.g. dinner was really 저녁); wins over the clock. */
  part?: string;
  /** The meal slot (아침 · 점심 · 저녁) this stop fills. */
  meal?: string;
};
export type Day = {
  date: string;
  items: Entry[];
  travelModes?: Record<string, TravelMode>;
  /** Meal slots were set by hand on this day (otherwise they are guessed from the plan). */
  mealsSet?: boolean;
  /** Meal slots skipped on this day, e.g. no breakfast. */
  skipMeals?: string[];
};
export type JournalEntry = {
  id: string;
  entryId: string;
  date: string;
  placeName: string;
  note: string;
  photoUri?: string;
  createdAt: string;
};
export type MoveHistory = {
  id: string;
  createdAt: string;
  changes: {
    entryId: string;
    name: string;
    fromDate: string;
    fromTime: string;
    toDate: string;
    toTime: string;
  }[];
};
export type Trip = {
  // Pairs ("idA|idB") the traveler said are different places, so 겹치는 장소 doesn't ask again.
  notDuplicates?: string[];
  replanHistory?: MoveHistory[];
  journal?: JournalEntry[];
  /** 못 간 곳: planned for a day but not done. Never part of `days`. */
  skipped?: SkippedStop[];
  coverUri?: string;
  planning?: PlanningConditions;
  planDraft?: PlanDraft;
  // Why the last applied plan left places out, shown in 가고 싶은 곳.
  leftOut?: LeftOutRecord;
  deletedAt?: string;
  id: string;
  name: string;
  city: string;
  start: string;
  end: string;
  country?: string;
  // Cities by date within one chapter (e.g. Sydney 12/19–12/30, Shanghai 12/30–1/5).
  // Absent on older chapters: the whole chapter is trip.city. When present, trip.city
  // mirrors the first segment so older code paths keep a sensible single city.
  segments?: TripSegment[];
  inspirations?: InspirationPost[];
  importedPlaces?: ImportedPlace[];
  days: Day[];
  candidates: string[];
};
export type TripSegment = {
  id: string;
  city: string;
  country?: string;
  // Inclusive local dates. Neighbouring segments may share the travel day.
  start: string;
  end: string;
};
export type Place = {
  id: string;
  name: string;
  category: string;
  area: string;
  description: string;
  image: string;
  query: string;
};
export type ExtractedCandidate = {
  id: string;
  name: string;
  // "screen": read from screenshot / screen-recording text by the extraction service.
  kind: "mention" | "caption" | "manual" | "screen";
  confidence: "high" | "medium" | "low";
  // Text actually seen on screen that suggested this name (screen candidates only).
  evidence?: string;
  // What the screen says about this place (subtitles/stickers on its images), for the memo.
  description?: string;
  mediaIds?: string[];
};
// Where an inspiration came from. Missing means Instagram (posts saved before sources were generalized).
export type SourcePlatform =
  | "instagram"
  | "xiaohongshu"
  | "youtube"
  | "tiktok"
  | "web"
  | "other";
export type CaptureMedia = {
  id: string;
  // Durable private copy under the app document directory (file://).
  uri: string;
  width?: number;
  height?: number;
  // Present for frames sampled from a screen recording.
  frameAtMs?: number;
};
export type CaptureExtraction = {
  status: "not_requested" | "done" | "failed" | "unavailable";
  at?: string;
  message?: string;
};
export type CaptureSource = {
  kind: "screenshots" | "screen_recording";
  media: CaptureMedia[];
  note: string;
  createdAt: string;
  videoDurationMs?: number;
  // Raw on-screen text returned by the extraction service, kept for review.
  screenText?: string;
  extraction: CaptureExtraction;
};
export type InspirationPost = {
  id: string;
  name: string;
  url: string;
  caption: string;
  owner: string;
  username: string;
  collection: string;
  category: string;
  candidates: ExtractedCandidate[];
  platform?: SourcePlatform;
  capture?: CaptureSource;
  // The traveler went through this post: "skipped" = no place worth saving. A post with a
  // saved place counts as seen without this.
  reviewed?: "skipped" | "saved";
};
export type ImportedPlace = Place & {
  sourcePostIds: string[];
  address?: string;
  googlePlaceId?: string;
  // The trip city the traveler chose while confirming; used when the address itself names none.
  city?: string;
  matchStatus: "needs_confirmation" | "confirmed";
  // The user's own memo ("브런치는 주말만", "친구 추천"). Optional; older data has none.
  note?: string;
  // "또 가고 싶어요": a second visit to this place id (the first visit stays recorded).
  revisitOf?: string;
};
export function tripPlaces(trip?: Trip): (Place | ImportedPlace)[] {
  return [
    ...new Map(
      [...places, ...(trip?.importedPlaces || [])].map((p) => [p.id, p]),
    ).values(),
  ];
}

export const cover = (city: string) =>
  city.toLowerCase().includes("paris") || city.includes("파리")
    ? "https://images.unsplash.com/photo-1502602898657-3e91760cbb34?w=1000&q=80"
    : city.toLowerCase().includes("berlin") || city.includes("베를린")
      ? "https://images.unsplash.com/photo-1560969184-10fe8719e047?w=1000&q=80"
      : "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=1000&q=80";
export const places = [
  {
    id: "ofr",
    name: "Ofr. Paris",
    category: "아트북 · 독립서점",
    area: "Le Marais",
    description:
      "작은 책장 사이에서 만나는 아트북과 독립출판물. 마레 산책 중 천천히 들르기 좋은 발견이에요.",
    image:
      "https://images.unsplash.com/photo-1507842217343-583bb7270b66?w=900&q=80",
    query: "Ofr Paris bookstore",
  },
  {
    id: "carnavalet",
    name: "Musée Carnavalet",
    category: "박물관 · 도시의 역사",
    area: "Le Marais",
    description:
      "파리의 시간을 따라 걷는 공간. 전시 관람 시간과 운영 여부는 방문 전에 지도에서 확인해 주세요.",
    image:
      "https://images.unsplash.com/photo-1561214115-f2f134cc4912?w=900&q=80",
    query: "Musee Carnavalet Paris",
  },
];
export function makeDays(start: string, end: string): Day[] {
  const result: Day[] = [];
  const first = Date.parse(start + "T00:00:00Z");
  const last = Date.parse(end + "T00:00:00Z");
  if (!Number.isFinite(first) || !Number.isFinite(last) || last < first)
    return result;
  for (let d = first; d <= last; d += 86400000)
    result.push({ date: new Date(d).toISOString().slice(0, 10), items: [] });
  return result;
}
export const trips: Trip[] = [
  {
    id: "paris",
    name: "Paris",
    city: "Paris",
    start: "2026-11-12",
    end: "2026-11-16",
    candidates: [],
    days: makeDays("2026-11-12", "2026-11-16").map((d, i) => ({
      ...d,
      items:
        i === 0
          ? [
              {
                id: "original-1",
                time: "10:00",
                name: "Le Marais 탐색",
                must: true,
              },
              { id: "original-2", time: "14:00", name: "독립서점 방문" },
            ]
          : i === 1
            ? [
                {
                  id: "original-3",
                  time: "10:00",
                  name: "Musée Carnavalet",
                  placeId: "carnavalet",
                },
                { id: "original-4", time: "13:00", name: "Le Marais 산책" },
              ]
            : [],
    })),
  },
  {
    id: "berlin",
    name: "Berlin",
    city: "Berlin",
    start: "",
    end: "",
    days: [],
    candidates: [],
  },
];
export const dateLabel = (date: string) =>
  new Date(date + "T00:00:00").toLocaleDateString("ko-KR", {
    month: "long",
    day: "numeric",
    weekday: "short",
  });
export const tripDates = (t: Trip) =>
  t.start
    ? `${t.start.replaceAll("-", ".")} — ${t.end.replaceAll("-", ".")}`
    : "날짜 미정";
export function tripState(t: Trip) {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return !t.start
    ? "구상 중"
    : today < t.start
      ? "준비 중"
      : today > t.end
        ? "다녀온 여행"
        : "여행 중";
}
