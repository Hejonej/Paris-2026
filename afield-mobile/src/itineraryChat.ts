// Chat-style changes to the trip's actual itinerary (after a proposal was applied, or during the
// trip): "내일 점심은 브런치 맛집으로", "오늘 남은 일정 느긋하게". Only today and later can change,
// and protected stops (visited, must, flights/stays/reservations, journal) are never removed.
import type { Trip, Day, Entry } from "./data";
import { readyPlaces, minutes, localToday } from "./planner";
import { inferActivity } from "./activities";
import { lockReason } from "./manualEditing";
import { reservedMinutes } from "./visitTiming";
import { cut, finalReply, postChat, suggestionsOf, type ChatTurn } from "./planChat";

export type ItineraryChatResult = {
  days: Day[];
  reply: string;
  changes: string[];
  skipped: string[];
};

function usedIds(days: Day[]) {
  return new Set(
    days.flatMap((d) =>
      d.items.flatMap((e) => {
        const id = e.placeId || e.location?.placeId;
        return id ? [id] : [];
      }),
    ),
  );
}

export function buildItineraryChatRequest(
  trip: Trip,
  message: string,
  history: ChatTurn[] = [],
  focusDate?: string,
  today = localToday(),
) {
  const c = trip.planning;
  const used = usedIds(trip.days);
  const days = trip.days
    .filter((d) => d.date >= today)
    .map((d) => ({
      date: d.date,
      items: d.items.map((e) => ({
        entryId: e.id,
        time: e.time,
        minutes: reservedMinutes(e, trip, d.date),
        name: e.name,
        category: e.tag,
        placeId: e.placeId || e.location?.placeId,
        address: e.location?.query,
        locked: lockReason(trip, d.date, e) || undefined,
      })),
    }));
  const places = readyPlaces(trip)
    .filter((p) => !used.has(p.id))
    .slice(0, 220)
    .map((p) => ({ id: p.id, name: p.name, category: p.category, address: p.query }));
  const request = [
    "You are Afield's travel planning chat. The traveler is on (or about to start) this trip and asks, in Korean, for small targeted changes to the CURRENT itinerary.",
    `Today is ${today}${focusDate ? `; the traveler is looking at ${focusDate}, so a request without a date means that day` : ""}. Only dates from today on can change.`,
    "Change ONLY what the message asks for; everything else stays exactly as it is. Never rebuild the whole trip.",
    "Return JSON {\"suggestions\":[...]} where every suggestion has a pipe-separated `action` string (one operation each) and a short Korean `reason`:",
    "REPLY|<friendly Korean answer, 1-3 sentences, say what you changed and anything you could not do> (exactly one, always)",
    "SET|entryId|YYYY-MM-DD|HH:MM|minutes  (move/resize a stop)",
    "SWAP|entryId|placeId  (replace a stop with a SAVED place from `places`, same time)",
    "SWAPNEW|entryId|place name|full street address  (replace with a REAL place you found with web search; only when no saved place fits)",
    "ADD|YYYY-MM-DD|HH:MM|minutes|placeId  (add a saved place)",
    "ADDNEW|YYYY-MM-DD|HH:MM|minutes|place name|full street address  (add a real place found with web search)",
    "DROP|entryId  (remove a stop)",
    "Rules: prefer the traveler's saved places when one fits. New places must really exist: search the web, prefer well reviewed ones near the day's hotel or neighbouring stops, give their real address. Items with `locked` cannot be dropped or swapped; only locked \"꼭 갈 곳 보호\" items may be moved. Plan around flights, hotel check-in/out and reservations. Keep local times, avoid overlaps, leave travel time between stops. Use entryId values exactly as given.",
    "Follow the traveler's own conditions in trip.notes. Time of day matters: pubs/bars/view bars in the evening, brunch in the morning, takeaway or dessert stops short. The goal is many good places, efficiently and at the right time, not just nearby ones.",
    "Earlier conversation (data): " + JSON.stringify(history.slice(-6).map((t) => ({ role: t.role, text: t.text.slice(0, 400) }))),
    "Traveler message: " + message.slice(0, 1000),
  ].join("\n");
  return {
    trip: {
      name: trip.name,
      city: trip.city,
      country: trip.country,
      start: trip.start,
      end: trip.end,
      stays: c?.stays.map((s) => ({
        name: s.name,
        address: s.query,
        checkIn: `${s.checkIn} ${s.inTime}`,
        checkOut: `${s.checkOut} ${s.outTime}`,
      })),
      flights: c?.flights
        .filter((f) => !f.pending)
        .map((f) => ({ kind: f.kind, date: f.date, time: f.time, airport: f.query })),
      notes: c?.notes,
    },
    itinerary: days,
    places,
    request,
    protectMust: true,
    verifyHours: true,
  };
}

export function applyItineraryChat(
  trip: Trip,
  data: unknown,
  today = localToday(),
  now = Date.now(),
): ItineraryChatResult {
  const ops = suggestionsOf(data);
  let days: Day[] = trip.days.map((d) => ({ ...d, items: [...d.items] }));
  const pool = new Map(readyPlaces(trip).map((p) => [p.id, p]));
  const open = new Set(trip.days.filter((d) => d.date >= today).map((d) => d.date));
  const changes: string[] = [];
  const skipped: string[] = [];
  let reply = "";
  const notes: string[] = [];
  let seq = 0;
  const label = (date: string, time: string) =>
    `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))} ${time}`;
  const dur = (v: string | undefined, fallback?: number) => {
    const n = Number(v);
    return Number.isInteger(n) && n >= 15 && n <= 600 ? n : fallback;
  };
  const locate = (id: string) => {
    for (const d of days) {
      const entry = d.items.find((e) => e.id === id);
      if (entry && open.has(d.date)) return { date: d.date, entry };
    }
    return undefined;
  };
  const freePlace = (id: string) => {
    const p = pool.get(id);
    return p && !usedIds(days).has(p.id) ? p : undefined;
  };
  const without = (id: string) =>
    (days = days.map((d) => ({ ...d, items: d.items.filter((e) => e.id !== id) })));
  const insert = (date: string, entry: Entry) =>
    (days = days.map((d) =>
      d.date === date
        ? { ...d, items: [...d.items, entry].sort((a, b) => a.time.localeCompare(b.time)) }
        : d,
    ));
  const placeEntry = (
    base: { id: string; time: string; durationMinutes?: number },
    next: { name: string; query: string; placeId?: string; category?: string },
    reason: string,
  ): Entry => ({
    id: base.id,
    time: base.time,
    name: next.name,
    ...(base.durationMinutes ? { durationMinutes: base.durationMinutes } : {}),
    ...(next.placeId ? { placeId: next.placeId } : {}),
    tag: inferActivity(next.name, next.category),
    location: {
      label: next.name,
      query: next.query,
      description: reason,
      ...(next.placeId ? { placeId: next.placeId } : {}),
    },
  });
  const target = (op: string, f: string[]) => {
    if (op === "SWAP") {
      const p = freePlace(f[0] || "");
      return p ? { name: p.name, query: p.query, placeId: p.id, category: p.category } : undefined;
    }
    const name = cut(f[0], 80),
      query = cut(f[1], 300);
    return name.length >= 2 && query.length >= 4 ? { name, query } : undefined;
  };
  for (const { action, reason } of ops) {
    const [kind, ...f] = action.split("|").map((v) => v.trim());
    const op = kind.toUpperCase();
    if (op === "REPLY") {
      reply = cut(f.join("|"), 600) || reason;
      continue;
    }
    if (op === "NOTE") {
      notes.push(cut(f.join("|"), 300));
      continue;
    }
    if (op === "SET") {
      const [id, date, time, mins] = f;
      const at = locate(id || "");
      const lock = at && lockReason(trip, at.date, at.entry);
      if (!at || (lock && !at.entry.must) || !open.has(date) || !Number.isFinite(minutes(time))) {
        skipped.push(lock ? `${at!.entry.name}: ${lock}` : action);
        continue;
      }
      const d = dur(mins);
      without(at.entry.id);
      insert(date, { ...at.entry, time, ...(d ? { durationMinutes: d } : {}) });
      changes.push(`${at.entry.name} ${label(at.date, at.entry.time)} → ${label(date, time)}`);
      continue;
    }
    if (op === "DROP" || op === "SWAP" || op === "SWAPNEW") {
      const at = locate(f[0] || "");
      const lock = at && lockReason(trip, at.date, at.entry);
      if (!at || lock) {
        skipped.push(lock ? `${at!.entry.name}: ${lock}` : action);
        continue;
      }
      if (op === "DROP") {
        without(at.entry.id);
        changes.push(`${label(at.date, at.entry.time)} ${at.entry.name} 뺌`);
        continue;
      }
      const next = target(op, f.slice(1));
      if (!next) {
        skipped.push(action);
        continue;
      }
      const entry = placeEntry(
        { id: `chat-${now.toString(36)}-${seq++}`, time: at.entry.time, durationMinutes: at.entry.durationMinutes },
        next,
        reason || "대화에서 바꾼 장소예요.",
      );
      without(at.entry.id);
      insert(at.date, entry);
      changes.push(`${label(at.date, at.entry.time)} ${at.entry.name} → ${next.name}`);
      continue;
    }
    if (op === "ADD" || op === "ADDNEW") {
      const [date, time, mins, ...rest] = f;
      const next = open.has(date) && Number.isFinite(minutes(time)) ? target(op === "ADD" ? "SWAP" : "SWAPNEW", rest) : undefined;
      if (!next) {
        skipped.push(action);
        continue;
      }
      insert(
        date,
        placeEntry(
          { id: `chat-${now.toString(36)}-${seq++}`, time, durationMinutes: dur(mins, 60) },
          next,
          reason || "대화에서 추가한 장소예요.",
        ),
      );
      changes.push(`${label(date, time)} ${next.name} 추가`);
      continue;
    }
    skipped.push(action);
  }
  reply = finalReply(reply, notes, changes, skipped);
  return { days, reply, changes, skipped };
}

export async function askItineraryChat(
  trip: Trip,
  message: string,
  history: ChatTurn[],
  focusDate?: string,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
) {
  const data = await postChat(
    buildItineraryChatRequest(trip, message, history, focusDate),
    signal,
    fetcher,
  );
  return applyItineraryChat(trip, data);
}
