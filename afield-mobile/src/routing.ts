import { PICKED_FROM_POST, places, tripPlaces } from "./data";
import type { Entry, EntryLocation, ImportedPlace, Trip, TravelMode } from "./data";
import { amapUrl, inChina, type Here } from "./chinaMaps";
export const travelModes: TravelMode[] = ["walking", "transit", "driving"];
export const modeLabels: Record<TravelMode, string> = {
  walking: "도보",
  transit: "대중교통",
  driving: "차",
};
export const legKey = (fromId: string, toId: string) =>
  JSON.stringify([fromId, toId]);
export function entryLocation(entry: Entry): EntryLocation | undefined {
  if (entry.location) return entry.location;
  const place = places.find((p) => p.id === entry.placeId);
  return place
    ? {
        label: place.name,
        query: place.query,
        description: place.description,
        placeId: place.id,
      }
    : undefined;
}
/** Shown where a stop has neither a place nor a memo; the schedule offers 메모 쓰기 there instead. */
export const NOTHING_YET = "방문할 장소와 짧은 메모를 정해 보세요.";
export function entryDescription(entry: Entry): string {
  const linked = entryLocation(entry);
  if (linked) return linked.description;
  if (entry.note?.trim()) return entry.note.trim();
  if (entry.id === "original-1" || entry.id === "original-4")
    return "골목과 작은 상점을 따라 천천히 둘러보는 동네 산책";
  if (entry.id === "original-2")
    return "마음에 드는 책과 독립출판물을 찾아보는 시간";
  return NOTHING_YET;
}
/** The line the traveler typed when adding this stop from the + button (never an AI description). */
export function typedLine(entry: Entry): string {
  const line = entry.note || (entry.id.startsWith("quick-") && !entry.location?.placeId ? entry.location?.description : "");
  return line?.trim() === PICKED_FROM_POST ? "" : line?.trim() || "";
}
/** The app's "check it on the map" line, which only helps while the place's address is unchecked and nothing is written yet. */
export function outdatedAutoLine(entry: Entry, trip?: Trip): boolean {
  if (entryDescription(entry).trim() !== PICKED_FROM_POST) return false;
  const id = entry.placeId || entry.location?.placeId;
  const place = trip?.importedPlaces?.find((p) => p.id === id);
  return !!entryNote(entry, trip) || place?.matchStatus !== "needs_confirmation";
}
// The traveler's own memo on the saved place behind a schedule entry ("브런치는 주말만").
// Matches by place id first; a hand-typed entry with the same name as a saved place also counts.
export function entryNote(entry: Entry, trip?: Trip): string {
  return notePlace(entry, trip)?.note?.trim() || "";
}
/** The saved place whose memo a schedule entry shows. */
export function notePlace(entry: Entry, trip?: Trip): ImportedPlace | undefined {
  const saved = trip?.importedPlaces || [];
  if (!saved.length) return undefined;
  const id = entry.placeId || entry.location?.placeId;
  const key = (v?: string) =>
    (v || "").toLowerCase().replace(/[\s·.,'’"()\-]/g, "");
  const byId = id ? saved.find((p) => p.id === id) : undefined;
  return (
    byId ||
    (key(entry.name)
      ? saved.find((p) => !!p.note?.trim() && key(p.name) === key(entry.name))
      : undefined)
  );
}
/** `here`: the cities the traveler is in that day. Places in mainland China open in 고덕지도 (Amap). */
export function mapSearchUrl(name: string, query: string, here?: Here): string {
  if (inChina(`${name}, ${query}`, here)) return amapUrl(name, query, here);
  return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(query);
}
export const mapName = (text: string, here?: Here) => (inChina(text, here) ? "고덕지도" : "구글 지도");
export const locationUrl = (location: EntryLocation, here?: Here) => mapSearchUrl(location.label, location.query, here);
/** The place's own Google Maps page (rating, hours, photos): exact when its Google id is known. */
export function placePageUrl(place: { name: string; query: string; googlePlaceId?: string }, here?: Here): string {
  const text = place.query.toLocaleLowerCase().includes(place.name.toLocaleLowerCase())
    ? place.query
    : `${place.name}, ${place.query}`;
  const url = mapSearchUrl(place.name, text, here);
  return url.includes("google.com") && place.googlePlaceId ? url + "&query_place_id=" + encodeURIComponent(place.googlePlaceId) : url;
}
export function navigationUrl(
  location: EntryLocation,
  mode: TravelMode = "walking",
  here?: Here,
): string {
  // Amap opens on the place, where 路线 starts the route: its route link needs coordinates to be dependable.
  if (inChina(`${location.label}, ${location.query}`, here)) return amapUrl(location.label, location.query, here);
  return (
    "https://www.google.com/maps/dir/?api=1&destination=" +
    encodeURIComponent(location.query) +
    "&travelmode=" +
    mode +
    "&dir_action=navigate"
  );
}
/** A route between two addresses; in China, the place to go to. */
export function routeUrl(from: string, to: string, mode: TravelMode, here?: Here, toName = ""): string {
  if (inChina(`${toName}, ${to}`, here)) return amapUrl(toName, to, here);
  return (
    "https://www.google.com/maps/dir/?api=1&origin=" +
    encodeURIComponent(from) +
    "&destination=" +
    encodeURIComponent(to) +
    "&travelmode=" +
    mode
  );
}
export function directionsUrl(
  from: Entry,
  to: Entry,
  mode: TravelMode,
  here?: Here,
): string | undefined {
  const origin = entryLocation(from);
  const destination = entryLocation(to);
  if (!origin || !destination || !travelModes.includes(mode)) return undefined;
  return routeUrl(origin.query, destination.query, mode, here, destination.label);
}
export function bindEntryLocation(
  trips: Trip[],
  tripId: string,
  date: string,
  entryId: string,
  location: EntryLocation,
) {
  const fail = (message: string) => ({ trips, ok: false, message });
  const trip = trips.find((t) => t.id === tripId);
  const day = trip?.days.find((d) => d.date === date);
  if (!day?.items.some((e) => e.id === entryId))
    return fail("일정을 찾을 수 없어요. 일정 화면에서 다시 열어 주세요.");
  if (!location.label.trim() || !location.query.trim())
    return fail("장소 이름과 주소 또는 지도 검색어를 입력해 주세요.");
  if (
    location.label.length > 80 ||
    location.query.length > 300 ||
    location.description.length > 160
  )
    return fail(
      "장소 이름은 80자, 주소는 300자, 설명은 160자 이내로 입력해 주세요.",
    );
  const linked = location.placeId
    ? tripPlaces(trip).find((p) => p.id === location.placeId)
    : undefined;
  if (linked && "matchStatus" in linked && linked.matchStatus !== "confirmed")
    return fail("장소 위치를 먼저 확인해 주세요.");
  if (location.placeId && !linked) return fail("선택한 장소를 찾을 수 없어요.");
  const next: EntryLocation = linked
    ? {
        label: linked.name,
        query: linked.query,
        description: location.description.trim(),
        placeId: linked.id,
      }
    : {
        label: location.label.trim(),
        query: location.query.trim(),
        description: location.description.trim(),
      };
  return {
    ok: true,
    message: "장소를 연결했어요.",
    trips: trips.map((t) =>
      t.id === tripId
        ? {
            ...t,
            days: t.days.map((d) =>
              d.date === date
                ? {
                    ...d,
                    items: d.items.map((e) =>
                      // The editor starts from the stop's own line, so it moves into the location.
                      e.id === entryId ? { ...e, location: next, note: undefined } : e,
                    ),
                  }
                : d,
            ),
          }
        : t,
    ),
  };
}
/** The traveler's own line on a stop that is not a saved place. */
export function setEntryLine(trips: Trip[], tripId: string, date: string, entryId: string, line: string) {
  const text = line.trim();
  const day = trips.find((t) => t.id === tripId && !t.deletedAt)?.days.find((d) => d.date === date);
  if (!day?.items.some((e) => e.id === entryId)) return { trips, ok: false, message: "일정을 찾을 수 없어요. 일정 화면에서 다시 열어 주세요." };
  if (text.length > 500) return { trips, ok: false, message: "메모는 500자까지 적을 수 있어요." };
  return {
    ok: true,
    message: text ? "메모를 저장했어요." : "메모를 지웠어요.",
    trips: trips.map((t) =>
      t.id !== tripId
        ? t
        : {
            ...t,
            days: t.days.map((d) =>
              d.date !== date
                ? d
                : {
                    ...d,
                    items: d.items.map((e) =>
                      e.id !== entryId
                        ? e
                        : { ...e, note: text || undefined, ...(e.location ? { location: { ...e.location, description: "" } } : {}) },
                    ),
                  },
            ),
          },
    ),
  };
}
export function setLegMode(
  trips: Trip[],
  tripId: string,
  date: string,
  fromId: string,
  toId: string,
  mode: TravelMode,
) {
  const fail = (message: string) => ({ trips, ok: false, message });
  const day = trips
    .find((t) => t.id === tripId)
    ?.days.find((d) => d.date === date);
  const index = day?.items.findIndex((e) => e.id === fromId) ?? -1;
  if (!day || index < 0 || day.items[index + 1]?.id !== toId)
    return fail("이어지는 두 일정의 이동수단만 변경할 수 있어요.");
  if (!travelModes.includes(mode))
    return fail("이동수단을 다시 선택해 주세요.");
  return {
    ok: true,
    message: "이동수단을 저장했어요.",
    trips: trips.map((t) =>
      t.id === tripId
        ? {
            ...t,
            days: t.days.map((d) =>
              d.date === date
                ? {
                    ...d,
                    travelModes: {
                      ...d.travelModes,
                      [legKey(fromId, toId)]: mode,
                    },
                  }
                : d,
            ),
          }
        : t,
    ),
  };
}
// A suggested stop's note names the stop it was timed from ("X에서 도보 3분…"). When that
// stop is no longer before it on the day (deleted or moved), the note would mislead.
const noteKey = (v: string) => v.toLowerCase().replace(/[^a-z0-9가-힣]/g, "");
export function currentRouteNote(note: string, earlierNames: string[]): string {
  const m = note.match(/^(.+?)(?:에서 (?:도보|대중교통|차) |에서 대중교통으로 이동할|와 같은 주소에서)/);
  if (!m) return note;
  const from = noteKey(m[1].replace(/^(체크인|체크아웃|도착|출발)\s*·\s*/, ""));
  if (!from) return note;
  const still = earlierNames.some((n) => {
    const k = noteKey(n);
    return !!k && (k === from || k.includes(from) || from.includes(k));
  });
  return still
    ? note
    : "앞 일정이 바뀌어서, 처음 배치할 때 기준이던 출발지가 지금 일정에 없어요. 실제 이동 시간은 바로 앞 일정의 '다음 장소까지'에서 확인해 주세요.";
}
